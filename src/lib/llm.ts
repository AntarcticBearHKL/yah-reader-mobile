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

export async function chat(
  settings: LlmSettings,
  apiKey: string,
  messages: LlmMessage[],
  tools: LlmTool[]
): Promise<LlmResult> {
  if (!apiKey.trim()) throw new LlmError('还没有填写 API key');

  const body: Record<string, unknown> = {
    model: settings.model,
    messages,
    temperature: settings.temperature,
    max_tokens: settings.maxTokens,
    stream: false,
  };
  if (tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  let response: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    response = await fetch(endpoint(settings.baseUrl), {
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
  } catch (error) {
    throw new LlmError(`模型请求失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  if (!response.ok) {
    throw new LlmError(`模型返回 HTTP ${response.status}：${text.slice(0, 240)}`, response.status);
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
