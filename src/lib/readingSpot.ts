import type { Chapter, ChapterContent } from '@/types';
import { dbGet, dbKeys } from './db';

type SavedPosition = {
  blockIndex: number;
  lineIndex: number;
  lineCount: number;
  charOffset: number;
  updatedAt: number;
};

export type ReadingSpot = {
  chapterUid: number;
  chapterTitle?: string;
  sentence: string;
};

function sentenceAt(text: string, rawOffset: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const offset = Math.max(0, Math.min(rawOffset, clean.length - 1));
  const boundary = /[。！？!?；;…\n]/;

  let start = 0;
  for (let index = offset; index >= 0; index -= 1) {
    if (boundary.test(clean[index])) {
      start = index + 1;
      break;
    }
  }

  let end = clean.length;
  for (let index = offset; index < clean.length; index += 1) {
    if (boundary.test(clean[index])) {
      end = index + 1;
      break;
    }
  }

  let sentence = clean.slice(start, end).trim();
  if (sentence.length > 56) {
    const local = Math.max(0, offset - start);
    const from = Math.max(0, local - 16);
    sentence = `${from > 0 ? '…' : ''}${sentence.slice(from, from + 56)}${
      from + 56 < sentence.length ? '…' : ''
    }`;
  }
  return sentence;
}

function sentenceFromContent(
  content: ChapterContent,
  position: SavedPosition
): string {
  const blocks = content.blocks;
  if (!blocks.length) return '';
  let index = position.blockIndex;
  const usable = (value: number) => {
    const block = blocks[value];
    return Boolean(
      block && !block.hidden && block.type !== 'img' && block.text?.trim()
    );
  };

  if (!usable(index)) {
    index = blocks.findIndex(
      (block, blockIndex) =>
        blockIndex >= position.blockIndex &&
        !block.hidden &&
        block.type !== 'img' &&
        Boolean(block.text?.trim())
    );
  }
  if (index < 0) {
    for (let cursor = blocks.length - 1; cursor >= 0; cursor -= 1) {
      if (usable(cursor)) {
        index = cursor;
        break;
      }
    }
  }
  if (index < 0) return '';

  const text = blocks[index].text ?? '';
  return sentenceAt(text, index === position.blockIndex ? position.charOffset : 0);
}

export async function latestReadingSpot(
  bookId: string,
  chapters: Chapter[]
): Promise<ReadingSpot | null> {
  const prefix = `position:${bookId}:`;
  const keys = await dbKeys(prefix);
  let latest: { chapterUid: number; position: SavedPosition } | null = null;

  for (const key of keys) {
    const chapterUid = Number(key.slice(prefix.length));
    if (!Number.isFinite(chapterUid)) continue;
    const position = await dbGet<SavedPosition>(key);
    if (!position || position.blockIndex < 0 || !position.updatedAt) continue;
    if (!latest || position.updatedAt > latest.position.updatedAt) {
      latest = { chapterUid, position };
    }
  }

  if (!latest) return null;
  const chapterTitle = chapters.find(
    (chapter) => chapter.chapterUid === latest.chapterUid
  )?.title;
  const content = await dbGet<ChapterContent>(
    `chapter:${bookId}:${latest.chapterUid}`
  );
  const sentence = content ? sentenceFromContent(content, latest.position) : '';
  if (!chapterTitle && !sentence) return null;
  return {
    chapterUid: latest.chapterUid,
    chapterTitle,
    sentence,
  };
}
