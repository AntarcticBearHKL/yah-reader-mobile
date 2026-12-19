import type {
  BlockSummary,
  ChapterBlock,
  ChapterContent,
  ChapterSummary,
} from '@/types';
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

export async function readChapterSummaries(
  bookId: string,
  chapterUid: number,
  blocks: ChapterBlock[]
): Promise<{
  chapterSummary: ChapterSummary | null;
  blockSummaries: Record<string, BlockSummary>;
}> {
  const targets = blocks.filter(
    (block) => isSummaryTarget(block) && block.blockId
  );
  const [chapterSummary, entries] = await Promise.all([
    dbGet<ChapterSummary>(`cs:${bookId}:${chapterUid}`),
    Promise.all(
      targets.map(async (block) => {
        const summary = await dbGet<BlockSummary>(
          `bs:${bookId}:${chapterUid}:${block.blockId}`
        );
        return summary && summary.blockHash === block.blockHash
          ? ([block.blockId as string, summary] as const)
          : null;
      })
    ),
  ]);
  const blockSummaries: Record<string, BlockSummary> = {};
  for (const entry of entries) {
    if (entry) blockSummaries[entry[0]] = entry[1];
  }
  return { chapterSummary, blockSummaries };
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

export interface SummaryChapterSets {
  /** Chapters that have a saved chapter summary (cs:). */
  summarized: Set<number>;
  /** Chapters proven to contain no summary targets (csx:). */
  skipped: Set<number>;
  /** Chapters with at least one paragraph summary but no chapter summary yet. */
  partial: Set<number>;
}

/**
 * Separates saved summaries, chapters that need no summary at all, and
 * partially summarized chapters so progress can exclude non-summary parts.
 */
export async function readSummaryChapterSets(
  bookId: string
): Promise<SummaryChapterSets> {
  await backfillSkippedChapterMarkers(bookId);
  const summaryPrefix = `cs:${bookId}:`;
  const markerPrefix = `csx:${bookId}:`;
  const blockPrefix = `bs:${bookId}:`;
  const [summaryKeys, markerKeys, blockKeys] = await Promise.all([
    dbKeys(summaryPrefix),
    dbKeys(markerPrefix),
    dbKeys(blockPrefix),
  ]);
  const summarized = uidsFromKeys(summaryPrefix, summaryKeys);
  const skipped = new Set<number>();
  for (const uid of uidsFromKeys(markerPrefix, markerKeys)) {
    if (!summarized.has(uid)) skipped.add(uid);
  }
  const partial = new Set<number>();
  for (const key of blockKeys) {
    const rest = key.slice(blockPrefix.length);
    const uid = Number(rest.split(':')[0]);
    if (Number.isFinite(uid) && !summarized.has(uid) && !skipped.has(uid)) {
      partial.add(uid);
    }
  }
  return { summarized, skipped, partial };
}

/**
 * Chapters with at least one cached paragraph summary but no chapter overview
 * yet. A paused summary run leaves these behind, so the TOC can say
 * "部分摘要" instead of "未摘要".
 */
export async function partiallySummarizedChapterUids(
  bookId: string
): Promise<Set<number>> {
  const prefix = `bs:${bookId}:`;
  const keys = await dbKeys(prefix);
  const result = new Set<number>();
  for (const key of keys) {
    const rest = key.slice(prefix.length);
    const uid = Number(rest.split(':')[0]);
    if (Number.isFinite(uid)) result.add(uid);
  }
  return result;
}
