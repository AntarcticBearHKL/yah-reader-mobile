import { dbKeys } from './db';

function uidsFromKeys(prefix: string, keys: string[]): Set<number> {
  const result = new Set<number>();
  for (const key of keys) {
    const value = Number(key.slice(prefix.length));
    if (Number.isFinite(value)) result.add(value);
  }
  return result;
}

export async function downloadedChapterUids(bookId: string): Promise<Set<number>> {
  const prefix = `chapter:${bookId}:`;
  return uidsFromKeys(prefix, await dbKeys(prefix));
}

export async function summarizedChapterUids(bookId: string): Promise<Set<number>> {
  const prefix = `cs:${bookId}:`;
  return uidsFromKeys(prefix, await dbKeys(prefix));
}
