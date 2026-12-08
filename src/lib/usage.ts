import { dbGet, dbSet } from './db';

export type UsageScope = 'summary' | 'chat';

export interface UsageTotals {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
  costCny: number;
  updatedAt: number;
}

export interface BookUsage {
  summary: UsageTotals;
  chat: UsageTotals;
}

export const EMPTY_USAGE: UsageTotals = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheHitTokens: 0,
  cacheMissTokens: 0,
  costCny: 0,
  updatedAt: 0,
};

/**
 * DeepSeek official list price for deepseek-flash / V4.1-Flash.
 * CNY per 1M tokens, split by peak / off-peak hours (Beijing time).
 * https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
 */
export const DEEPSEEK_FLASH_PRICING = {
  peak: { cacheHit: 0.04, cacheMiss: 2, output: 8 },
  offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 4 },
} as const;

/** Beijing time, Mon–Fri 09:00–12:00 and 14:00–18:00. */
export function isDeepSeekPeak(at = new Date()): boolean {
  const beijing = new Date(at.getTime() + 8 * 60 * 60 * 1000);
  const day = beijing.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes();
  return (
    (minutes >= 9 * 60 && minutes < 12 * 60) ||
    (minutes >= 14 * 60 && minutes < 18 * 60)
  );
}

function tokenCount(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/**
 * Normalize OpenAI / Anthropic / DeepSeek usage shapes into one cost record.
 * When cache details are absent, the whole prompt is charged as a cache miss,
 * which keeps the estimate on the safe side.
 */
export function normalizeUsage(usage: unknown, at = new Date()): UsageTotals | null {
  if (!usage || typeof usage !== 'object') return null;
  const value = usage as Record<string, any>;
  let input = tokenCount(value.prompt_tokens ?? value.input_tokens);
  const output = tokenCount(value.completion_tokens ?? value.output_tokens);
  if (!input && !output) {
    input = tokenCount(value.total_tokens);
  }
  const details = value.prompt_tokens_details ?? value.input_tokens_details;
  const cached = tokenCount(
    value.prompt_cache_hit_tokens ??
      value.cache_read_input_tokens ??
      (details && typeof details === 'object' ? details.cached_tokens : 0)
  );
  const cacheHit = Math.min(cached, input);
  let cacheMiss = Math.max(
    tokenCount(value.prompt_cache_miss_tokens),
    input - cacheHit
  );
  if (cacheHit + cacheMiss > input) {
    cacheMiss = Math.max(0, input - cacheHit);
  }
  if (!input && !output && !cacheHit && !cacheMiss) return null;

  const rate = isDeepSeekPeak(at)
    ? DEEPSEEK_FLASH_PRICING.peak
    : DEEPSEEK_FLASH_PRICING.offPeak;
  const costCny =
    (cacheHit * rate.cacheHit +
      cacheMiss * rate.cacheMiss +
      output * rate.output) /
    1_000_000;

  return {
    calls: 1,
    inputTokens: input,
    outputTokens: output,
    cacheHitTokens: cacheHit,
    cacheMissTokens: cacheMiss,
    costCny,
    updatedAt: at.getTime(),
  };
}

function mergeUsage(base: UsageTotals, delta: UsageTotals): UsageTotals {
  return {
    calls: base.calls + delta.calls,
    inputTokens: base.inputTokens + delta.inputTokens,
    outputTokens: base.outputTokens + delta.outputTokens,
    cacheHitTokens: base.cacheHitTokens + delta.cacheHitTokens,
    cacheMissTokens: base.cacheMissTokens + delta.cacheMissTokens,
    costCny: base.costCny + delta.costCny,
    updatedAt: delta.updatedAt,
  };
}

export async function readUsage(
  scope: UsageScope,
  bookId: string
): Promise<UsageTotals> {
  return (await dbGet<UsageTotals>(`usage:${scope}:${bookId}`)) ?? EMPTY_USAGE;
}

const usageQueues = new Map<string, Promise<UsageTotals | null>>();

export function addUsage(
  scope: UsageScope,
  bookId: string,
  usage: unknown,
  at = new Date()
): Promise<UsageTotals | null> {
  const delta = normalizeUsage(usage, at);
  if (!delta) return Promise.resolve(null);
  const key = `usage:${scope}:${bookId}`;
  const previous = usageQueues.get(key) ?? Promise.resolve(null);
  const task = previous.catch(() => null).then(async () => {
    const current = await readUsage(scope, bookId);
    const next = mergeUsage(current, delta);
    await dbSet(key, next);
    return next;
  });
  usageQueues.set(key, task);
  const cleanup = () => {
    if (usageQueues.get(key) === task) usageQueues.delete(key);
  };
  task.then(cleanup, cleanup);
  return task;
}

export async function readBookUsage(bookId: string): Promise<BookUsage> {
  const [summary, chat] = await Promise.all([
    readUsage('summary', bookId),
    readUsage('chat', bookId),
  ]);
  return { summary, chat };
}

export function formatCostCny(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '¥0.00';
  if (value < 0.01) return `¥${value.toFixed(4)}`;
  if (value < 1) return `¥${value.toFixed(3)}`;
  return `¥${value.toFixed(2)}`;
}

export function usageTokens(usage: UsageTotals): number {
  return usage.inputTokens + usage.outputTokens;
}
