import type { ChapterContent } from '@/types';
import { dbGet, dbKeys, dbSet } from './db';
import { isSummaryTarget, SUMMARY_MIN_CHARS } from './segment';

const SCAN_VERSION = SUMMARY_MIN_CHARS;

function uidsFromKeys(prefix: string, keys: string[]): Set<number> {
  const result = new Set<number>();
  for (const key of keys) {
    const value = Number(key.slice(prefix.length));
    if (Number.isFinite(value)) result.add(value);
  }
  return result;
}

export async function downloadedChapterUids(bookId: string): Promise<Set<number>> {
  const chapterPrefix = `chapter:${bookId}:`;
  const imagePrefix = `imgs:${bookId}:`;
  const [chapterKeys, imageKeys] = await Promise.all([
    dbKeys(chapterPrefix),
    dbKeys(imagePrefix),
  ]);
  const imagesReady = uidsFromKeys(imagePrefix, imageKeys);
  const result = new Set<number>();
  for (const uid of uidsFromKeys(chapterPrefix, chapterKeys)) {
    if (imagesReady.has(uid)) result.add(uid);
  }
  return result;
}

/**
 * Chapters whose paragraphs are all below the summary threshold never need a
 * model call. Mark them as covered once, so the TOC does not show them as
 * "未摘要" forever after a whole-book summary.
 */
export async function backfillSkippedChapterMarkers(bookId: string): Promise<void> {
  const scan = await dbGet<{ version: number }>(`sumscan:${bookId}`);
  if (scan?.version === SCAN_VERSION) return;

  const chapterPrefix = `chapter:${bookId}:`;
  const summaryPrefix = `cs:${bookId}:`;
  const markerPrefix = `csx:${bookId}:`;
  const [chapterKeys, summaryKeys, markerKeys] = await Promise.all([
    dbKeys(chapterPrefix),
    dbKeys(summaryPrefix),
    dbKeys(markerPrefix),
  ]);
  if (!chapterKeys.length) return;

  const chapterUids = uidsFromKeys(chapterPrefix, chapterKeys);
  const covered = new Set<number>([
    ...uidsFromKeys(summaryPrefix, summaryKeys),
    ...uidsFromKeys(markerPrefix, markerKeys),
  ]);

  for (const uid of chapterUids) {
    if (covered.has(uid)) continue;
    const content = await dbGet<ChapterContent>(`${chapterPrefix}${uid}`);
    if (content?.blocks?.length && !content.blocks.some(isSummaryTarget)) {
      await dbSet(`${markerPrefix}${uid}`, {
        skipped: true,
        backfilled: true,
        updatedAt: Date.now(),
      });
      covered.add(uid);
    }
  }

  await dbSet(`sumscan:${bookId}`, {
    version: SCAN_VERSION,
    at: Date.now(),
  });
}

export async function summarizedChapterUids(bookId: string): Promise<Set<number>> {
  await backfillSkippedChapterMarkers(bookId);
  const summaryPrefix = `cs:${bookId}:`;
  const markerPrefix = `csx:${bookId}:`;
  const [summaryKeys, markerKeys] = await Promise.all([
    dbKeys(summaryPrefix),
    dbKeys(markerPrefix),
  ]);
  const result = uidsFromKeys(summaryPrefix, summaryKeys);
  for (const uid of uidsFromKeys(markerPrefix, markerKeys)) {
    result.add(uid);
  }
  return result;
}
