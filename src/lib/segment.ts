import md5 from 'js-md5';

import type { ChapterBlock } from '@/types';

export const SEG_VERSION = 'seg-v1';

function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function blockHashOf(block: ChapterBlock): string {
  if (block.type === 'img') {
    return md5(`img:${block.src ?? ''}`);
  }
  return md5(`${block.type}:${normalizeText(block.text ?? '')}`);
}

/**
 * seg-v1: the single place that turns parsed chapter blocks into the stable
 * block list used by the reader, summaries, citations and future RAG chunks.
 *
 * The same chapter content must always produce the same block IDs and hashes.
 * Do not add locale-dependent sorting or "smart" merging here.
 */
export function segmentChapter(blocks: ChapterBlock[]): ChapterBlock[] {
  const result: ChapterBlock[] = [];
  let charOffset = 0;

  for (const block of blocks) {
    const text =
      block.type === 'img' ? undefined : normalizeText(block.text ?? '');
    const src = block.type === 'img' ? block.src?.trim() : undefined;
    if (block.type === 'img' ? !src : !text) continue;

    const index = result.length;
    const junk =
      block.type === 'p' &&
      (/^\[\[[A-Z0-9]+:/.test(text ?? '') || /^\]\]+$/.test(text ?? ''));
    const normalized: ChapterBlock = {
      ...block,
      text,
      src,
      blockIndex: index,
      blockId: `b${String(index).padStart(4, '0')}`,
      blockHash: blockHashOf({ ...block, text, src }),
      charOffset,
      ...(junk ? { hidden: true } : {}),
    };
    result.push(normalized);
    charOffset += (text?.length ?? 0) + 2;
  }

  return result;
}

/**
 * Anything shorter than this reads as a title / short line, not a paragraph
 * worth another model call. At the default reader size this is roughly the
 * point where a paragraph starts spanning three lines.
 */
export const SUMMARY_MIN_CHARS = 60;

export function isSummaryTarget(block: ChapterBlock): boolean {
  if (block.hidden || block.type !== 'p') return false;
  const text = block.text?.replace(/\s+/g, '') ?? '';
  return text.length >= SUMMARY_MIN_CHARS;
}
