import type { AgentPhase } from '@/types';

export function formatCount(value?: number): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number) || number <= 0) return '0';
  if (number >= 100_000_000) return `${(number / 100_000_000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (number >= 10_000) return `${(number / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(Math.round(number));
}

export function formatHours(seconds?: number): string {
  const value = Math.max(0, Math.round(seconds ?? 0));
  if (!value) return '还没有记录';
  const hours = Math.floor(value / 3600);
  const minutes = Math.round((value % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  return `${minutes} 分钟`;
}

export function formatDate(ts?: number): string {
  if (!ts) return '—';
  const date = new Date(ts * 1000);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export function timeAgo(ts?: number): string {
  if (!ts) return '—';
  const diff = Math.max(0, Date.now() - ts);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

export function formatRating(value?: number): string {
  if (!value) return '—';
  let rating = value;
  while (rating > 100) rating /= 10;
  return `${rating.toFixed(1)}%`;
}

export function phaseLabel(phase: AgentPhase): string {
  switch (phase) {
    case 'syncing':
      return '同步书籍';
    case 'thinking':
      return '组织回答';
    case 'tools':
      return '检索材料';
    case 'writing':
      return '写入回答';
    case 'done':
      return '本轮完成';
    case 'error':
      return '本轮出错';
    default:
      return '等待提问';
  }
}

export function truncate(text: string, length: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length)}…` : clean;
}

export function progressLabel(value?: number): string {
  const progress = Math.max(0, Math.min(100, Math.round(value ?? 0)));
  if (progress >= 100) return '已读完';
  if (progress <= 0) return '还没开始';
  return `读到 ${progress}%`;
}

export function isFinished(book: { finishReading?: boolean; progress?: number }): boolean {
  return Boolean(book.finishReading) || (book.progress ?? 0) >= 100;
}

export function isReading(book: {
  finishReading?: boolean;
  progress?: number;
  readUpdateTime?: number;
}): boolean {
  if (isFinished(book)) return false;
  return (book.progress ?? 0) > 0 || Boolean(book.readUpdateTime);
}
