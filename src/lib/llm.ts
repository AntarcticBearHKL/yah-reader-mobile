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

export interface LlmResult {
  content: string;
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
}

export class LlmError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
  }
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

async function send(
  settings: LlmSettings,
  apiKey: string,
  body: Record<string, unknown>
): Promise<{ response: Response; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(endpoint(settings.baseUrl), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'WeRead/0.1 (Android)',
        'x-opencode-session': OPENCODE_SESSION,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { response, text: await response.text() };
  } catch (error) {
    throw new LlmError(
      `模型请求失败：${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function chat(
  settings: LlmSettings,
  apiKey: string,
  messages: LlmMessage[],
  tools: LlmTool[],
  options: LlmRequestOptions = {}
): Promise<LlmResult> {
  if (!apiKey.trim()) throw new LlmError('还没有填写 API key');

  const body: Record<string, unknown> = {
    model: settings.model,
    messages,
    temperature: settings.temperature,
    stream: false,
  };
  if (!options.unlimitedOutput) {
    body.max_tokens = settings.maxTokens;
  }
  if (tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  if (options.reasoningEffort) {
    body.reasoning_effort = options.reasoningEffort;
  }

  let response: Response | undefined;
  let text = '';
  let networkFailures = 0;
  let retries = 0;
  let retryWithoutReasoning = Boolean(body.reasoning_effort);

  // Network hiccups, 429 and 5xx are retried a couple of times. Reasoning
  // switches are optional for third-party gateways, so an "unknown parameter"
  // rejection drops the switch and retries instead of failing the summary.
  while (!response) {
    let result: { response: Response; text: string };
    try {
      result = await send(settings, apiKey, body);
    } catch (error) {
      networkFailures += 1;
      if (networkFailures < 2) {
        await wait(700);
        continue;
      }
      throw error;
    }
    response = result.response;
    text = result.text;
    if (response.ok) break;

    if (
      retryWithoutReasoning &&
      (response.status === 400 || response.status === 422) &&
      /reasoning[-_ ]effort|thinking|unknown (parameter|field)|unsupported (parameter|field)|unrecognized|extra inputs/i.test(
        text
      )
    ) {
      retryWithoutReasoning = false;
      delete body.reasoning_effort;
      response = undefined;
      continue;
    }

    if ((response.status === 429 || response.status >= 500) && retries < 2) {
      retries += 1;
      await wait(800 * retries);
      response = undefined;
      continue;
    }
    break;
  }

  if (!response) throw new LlmError('模型没有返回响应');
  if (!response.ok) {
    throw new LlmError(
      `模型返回 HTTP ${response.status}：${text.slice(0, 240)}`,
      response.status
    );
  }

  let payload: any;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new LlmError('模型返回的不是 JSON');
  }

  const message = payload?.choices?.[0]?.message;
  if (!message) {
    throw new LlmError(`模型响应缺少 choices：${text.slice(0, 240)}`);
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

  return {
    content:
      typeof message.content === 'string'
        ? message.content
        : Array.isArray(message.content)
          ? message.content.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('')
          : '',
    toolCalls,
    usage: payload?.usage,
  };
}
