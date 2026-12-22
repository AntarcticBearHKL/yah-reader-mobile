import { fetch as expoFetch } from 'expo/fetch';

import type { LlmSettings } from '@/types';

const OPENCODE_SESSION = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export interface LlmToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: LlmToolCall[];
  tool_call_id?: string;
}

export interface LlmTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LlmDelta {
  content?: string;
  reasoning?: string;
}

export interface LlmResult {
  content: string;
  reasoning: string;
  toolCalls: LlmToolCall[];
  usage?: unknown;
}

export interface LlmRequestOptions {
  /**
   * DeepSeek V4 reasoning models spend output tokens on hidden reasoning by
   * default. Summaries are plain extraction work, so they turn it off to cut
   * latency and cost roughly in half.
   */
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  /**
   * Omit `max_tokens` so the provider does not impose the app's own output
   * cap. Used by the AI chat, where answers should run to the model's limit.
   */
  unlimitedOutput?: boolean;
  /**
   * When set, the request asks the provider for an SSE stream and reports each
   * reasoning/content fragment as it arrives. The final assembled result is
   * still returned so callers keep the same parsing path.
   */
  onDelta?: (delta: LlmDelta) => void;
}

export class LlmError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
  }
}

interface ParsedPayload {
  content: string;
  reasoning: string;
  toolCalls: LlmToolCall[];
  usage?: unknown;
}

function endpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (!clean) throw new LlmError('还没有填写模型 Base URL');
  if (clean.endsWith('/chat/completions')) return clean;
  if (/openai\.com$/i.test(clean)) return `${clean}/v1/chat/completions`;
  return `${clean}/chat/completions`;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function extractText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
      .join('');
  }
  return '';
}

function parsePayload(payload: any, raw: string): ParsedPayload {
  const message = payload?.choices?.[0]?.message;
  if (!message) {
    throw new LlmError(`模型响应缺少 choices：${raw.slice(0, 240)}`);
  }
  const toolCalls: LlmToolCall[] = Array.isArray(message.tool_calls)
    ? message.tool_calls
        .filter((call: any) => call?.function?.name)
        .map((call: any, index: number) => ({
          id: String(call.id ?? `call_${index}`),
          type: 'function' as const,
          function: {
            name: String(call.function.name),
            arguments:
              typeof call.function.arguments === 'string'
                ? call.function.arguments
                : JSON.stringify(call.function.arguments ?? {}),
          },
        }))
    : [];
  const reasoning =
    typeof message.reasoning_content === 'string'
      ? message.reasoning_content
      : typeof message.reasoning === 'string'
        ? message.reasoning
        : typeof message.thinking === 'string'
          ? message.thinking
          : '';
  return {
    content: extractText(message.content),
    reasoning,
    toolCalls,
    usage: payload?.usage,
  };
}

function emitParsed(parsed: ParsedPayload, onDelta?: (delta: LlmDelta) => void) {
  if (!onDelta) return;
  if (parsed.reasoning) onDelta({ reasoning: parsed.reasoning });
  if (parsed.content) onDelta({ content: parsed.content });
}

/**
 * Incremental UTF-8 decoder. Hermes does not guarantee TextDecoder, and a
 * network chunk can split a multi-byte Chinese character, so bytes that do
 * not yet form a complete code point are held for the next chunk.
 */
function createUtf8StreamDecoder() {
  let pending: number[] = [];
  return {
    decode(bytes?: Uint8Array, flush = false): string {
      const incoming = bytes && bytes.length ? Array.from(bytes) : [];
      const data = pending.length ? pending.concat(incoming) : incoming;
      pending = [];
      let output = '';
      let index = 0;
      while (index < data.length) {
        const first = data[index];
        if (first < 0x80) {
          output += String.fromCharCode(first);
          index += 1;
          continue;
        }
        let needed = 0;
        if ((first & 0xe0) === 0xc0) needed = 2;
        else if ((first & 0xf0) === 0xe0) needed = 3;
        else if ((first & 0xf8) === 0xf0) needed = 4;
        else {
          output += '\ufffd';
          index += 1;
          continue;
        }
        if (index + needed > data.length) {
          if (flush) {
            output += '\ufffd';
            index += 1;
            continue;
          }
          pending = data.slice(index);
          break;
        }
        const second = data[index + 1];
        const third = needed >= 3 ? data[index + 2] : 0;
        const fourth = needed >= 4 ? data[index + 3] : 0;
        let valid = (second & 0xc0) === 0x80;
        if (needed >= 3) valid = valid && (third & 0xc0) === 0x80;
        if (needed >= 4) valid = valid && (fourth & 0xc0) === 0x80;
        if (!valid) {
          output += '\ufffd';
          index += 1;
          continue;
        }
        let codePoint: number;
        if (needed === 2) {
          codePoint = ((first & 0x1f) << 6) | (second & 0x3f);
        } else if (needed === 3) {
          codePoint =
            ((first & 0x0f) << 12) |
            ((second & 0x3f) << 6) |
            (third & 0x3f);
        } else {
          codePoint =
            ((first & 0x07) << 18) |
            ((second & 0x3f) << 12) |
            ((third & 0x3f) << 6) |
            (fourth & 0x3f);
        }
        if (codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
          codePoint = 0xfffd;
        }
        output += String.fromCodePoint(codePoint);
        index += needed;
      }
      return output;
    },
  };
}

async function readEventStream(
  response: any,
  onDelta: (delta: LlmDelta) => void
): Promise<LlmResult> {
  const body = response.body;
  if (!body) {
    const text = await response.text();
    let payload: any;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new LlmError('模型返回的不是 JSON');
    }
    const parsed = parsePayload(payload, text);
    emitParsed(parsed, onDelta);
    return parsed;
  }

  const reader = body.getReader();
  const decoder = createUtf8StreamDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  const callMap = new Map<number, { id: string; name: string; arguments: string }>();
  let usage: unknown;
  let finished = false;
  let streamError = '';
  let eventLines: string[] = [];

  const handleData = (rawData: string) => {
    const data = rawData.trim();
    if (!data) return;
    if (data === '[DONE]') {
      finished = true;
      return;
    }
    let chunk: any;
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    if (chunk?.error) {
      const error = chunk.error;
      streamError =
        typeof error === 'string'
          ? error
          : typeof error?.message === 'string'
            ? error.message
            : JSON.stringify(error);
      return;
    }
    if (chunk?.usage) usage = chunk.usage;
    const choice = chunk?.choices?.[0];
    if (!choice) return;
    const delta = choice.delta ?? choice.message;
    if (!delta) return;

    const contentDelta = extractText(delta.content);
    const reasoningDelta =
      typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : typeof delta.thinking === 'string'
            ? delta.thinking
            : '';
    if (reasoningDelta) reasoning += reasoningDelta;
    if (contentDelta) content += contentDelta;
    if (contentDelta || reasoningDelta) {
      onDelta({
        content: contentDelta || undefined,
        reasoning: reasoningDelta || undefined,
      });
    }

    if (Array.isArray(delta.tool_calls)) {
      delta.tool_calls.forEach((part: any, partIndex: number) => {
        const index =
          typeof part?.index === 'number' ? part.index : partIndex;
        const existing = callMap.get(index) ?? {
          id: '',
          name: '',
          arguments: '',
        };
        if (part?.id) existing.id = String(part.id);
        const fn = part?.function;
        if (typeof fn?.name === 'string' && fn.name) {
          existing.name += fn.name;
        }
        if (fn?.arguments !== undefined) {
          existing.arguments +=
            typeof fn.arguments === 'string'
              ? fn.arguments
              : JSON.stringify(fn.arguments ?? {});
        }
        callMap.set(index, existing);
      });
    }
  };

  const processEvent = () => {
    if (!eventLines.length) return;
    const raw = eventLines.join('\n');
    eventLines = [];
    handleData(raw);
  };

  const handleLine = (line: string) => {
    if (!line) {
      processEvent();
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('data:')) {
      eventLines.push(line.slice(5).replace(/^ /, ''));
      if (eventLines.length === 1) {
        const candidate = eventLines[0].trim();
        if (candidate === '[DONE]') {
          eventLines = [];
          finished = true;
          return;
        }
        try {
          JSON.parse(candidate);
          processEvent();
        } catch {
          // Multi-line SSE data: wait for the blank separator or stream end.
        }
      }
      return;
    }
    if (
      line.startsWith('event:') ||
      line.startsWith('id:') ||
      line.startsWith('retry:')
    ) {
      return;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('{')) {
      eventLines.push(trimmed);
      processEvent();
    }
  };

  const drainBuffer = (flush: boolean) => {
    let newlineIndex: number;
    while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
      const line = buffer
        .slice(0, newlineIndex)
        .replace(/\r$/, '')
        .replace(/^\ufeff/, '');
      buffer = buffer.slice(newlineIndex + 1);
      handleLine(line);
    }
    if (flush) {
      if (buffer) {
        handleLine(buffer.replace(/\r$/, '').replace(/^\ufeff/, ''));
        buffer = '';
      }
      processEvent();
    }
  };

  try {
    while (!finished && !streamError) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) buffer += decoder.decode(value);
      drainBuffer(false);
    }
    buffer += decoder.decode(undefined, true);
    drainBuffer(true);
  } catch (error) {
    if (error instanceof LlmError) throw error;
    throw new LlmError(`模型请求失败：${errorText(error)}`);
  } finally {
    if (streamError || finished) {
      await reader.cancel().catch(() => undefined);
    }
  }

  if (streamError) {
    throw new LlmError(`模型返回错误：${streamError.slice(0, 240)}`);
  }
  if (!content && !reasoning && callMap.size === 0 && !usage) {
    throw new LlmError('模型没有返回可用的流式内容');
  }

  const toolCalls: LlmToolCall[] = Array.from(callMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([index, call]) => ({
      id: call.id || `call_${index}`,
      type: 'function' as const,
      function: {
        name: call.name,
        arguments: call.arguments || '{}',
      },
    }))
    .filter((call) => call.function.name);

  return { content, reasoning, toolCalls, usage };
}

export async function chat(
  settings: LlmSettings,
  apiKey: string,
  messages: LlmMessage[],
  tools: LlmTool[],
  options: LlmRequestOptions = {}
): Promise<LlmResult> {
  if (!apiKey.trim()) throw new LlmError('还没有填写 API key');

  let streaming = Boolean(options.onDelta);
  const body: Record<string, unknown> = {
    model: settings.model,
    messages,
    temperature: settings.temperature,
    stream: streaming,
  };
  if (streaming) {
    body.stream_options = { include_usage: true };
  }
  if (!options.unlimitedOutput) {
    body.max_tokens = settings.maxTokens;
  }
  if (tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
    body.parallel_tool_calls = true;
  }
  if (options.reasoningEffort) {
    body.reasoning_effort = options.reasoningEffort;
  }

  const url = endpoint(settings.baseUrl);
  let networkFailures = 0;
  let retries = 0;
  let retryWithoutReasoning = Boolean(body.reasoning_effort);
  let retryWithoutParallelToolCalls = Boolean(body.parallel_tool_calls);
  let retryWithoutStreamOptions = Boolean(body.stream_options);
  let retryPlainStream = streaming;

  // Network hiccups, 429 and 5xx are retried a couple of times. Reasoning
  // switches and streaming options are optional for third-party gateways, so
  // an "unknown parameter" rejection drops the switch and retries instead.
  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      streaming ? 300_000 : 120_000
    );
    try {
      const init = {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
          Accept: streaming ? 'text/event-stream' : 'application/json',
          'User-Agent': 'PageHound/0.1 (Android)',
          'x-opencode-session': OPENCODE_SESSION,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      };
      let response: any;
      try {
        response = streaming
          ? await expoFetch(url, init as any)
          : await fetch(url, init);
      } catch (error) {
        networkFailures += 1;
        if (networkFailures < 2) {
          await wait(700);
          continue;
        }
        throw new LlmError(`模型请求失败：${errorText(error)}`);
      }

      if (!response.ok) {
        const failureText = await response.text().catch(() => '');
        if (
          retryWithoutReasoning &&
          (response.status === 400 || response.status === 422) &&
          /reasoning[-_ ]effort|thinking|unknown (parameter|field)|unsupported (parameter|field)|unrecognized|extra inputs/i.test(
            failureText
          )
        ) {
          retryWithoutReasoning = false;
          delete body.reasoning_effort;
          continue;
        }
        if (
          retryWithoutParallelToolCalls &&
          (response.status === 400 || response.status === 422) &&
          /parallel_tool_calls/i.test(failureText)
        ) {
          retryWithoutParallelToolCalls = false;
          delete body.parallel_tool_calls;
          continue;
        }
        if (
          retryWithoutStreamOptions &&
          (response.status === 400 || response.status === 422) &&
          /stream_options|include_usage/i.test(failureText)
        ) {
          retryWithoutStreamOptions = false;
          delete body.stream_options;
          continue;
        }
        if (
          retryPlainStream &&
          (response.status === 400 || response.status === 422) &&
          /(unknown|unrecognized|unsupported|invalid).{0,60}\bstream\b|\bstream\b.{0,60}(not supported|unsupported|unknown|unrecognized)/i.test(
            failureText
          ) &&
          !/stream_options/i.test(failureText)
        ) {
          retryPlainStream = false;
          streaming = false;
          body.stream = false;
          delete body.stream_options;
          continue;
        }
        if (
          (response.status === 429 || response.status >= 500) &&
          retries < 2
        ) {
          retries += 1;
          await wait(800 * retries);
          continue;
        }
        throw new LlmError(
          `模型返回 HTTP ${response.status}：${failureText.slice(0, 240)}`,
          response.status
        );
      }

      const contentType = String(
        response.headers.get('content-type') ?? ''
      ).toLowerCase();
      if (streaming && contentType.includes('text/event-stream')) {
        return await readEventStream(response, options.onDelta!);
      }

      const raw = await response.text();
      let payload: any;
      try {
        payload = JSON.parse(raw);
      } catch {
        throw new LlmError('模型返回的不是 JSON');
      }
      const parsed = parsePayload(payload, raw);
      emitParsed(parsed, options.onDelta);
      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }
}
