import * as FileSystem from 'expo-file-system/legacy';
import md5 from 'js-md5';

import type { ChapterBlock } from '@/types';
import { ORIGIN, UA } from './constants';

const IMAGE_DIR = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}chapter-images/`
  : null;

const pending = new Map<string, Promise<string | null>>();
let directoryReady: Promise<void> | null = null;

function isPlaceholderImage(src: string): boolean {
  return /\/Images\/(?:note|blank|spacer|loading)\.(?:png|gif|jpe?g|webp)(?:[?#]|$)/i.test(
    src
  );
}

function ensureDirectory(): Promise<void> {
  if (!IMAGE_DIR) return Promise.resolve();
  if (!directoryReady) {
    directoryReady = (async () => {
      const info = await FileSystem.getInfoAsync(IMAGE_DIR);
      if (!info.exists) {
        await FileSystem.makeDirectoryAsync(IMAGE_DIR, { intermediates: true });
      }
    })().catch(() => {
      directoryReady = null;
    });
  }
  return directoryReady;
}

function extensionFor(url: string): string {
  const path = url.split('?')[0].split('#')[0];
  const match = path.match(/\.(jpe?g|png|gif|webp|bmp|avif|heic)$/i);
  return match ? `.${match[1].toLowerCase()}` : '.jpg';
}

async function downloadOne(src: string, cookie?: string): Promise<string | null> {
  if (!IMAGE_DIR) return null;
  await ensureDirectory();
  const target = `${IMAGE_DIR}${md5(src)}${extensionFor(src)}`;
  const info = await FileSystem.getInfoAsync(target);
  if (info.exists && (info.size ?? 0) > 0) return target;

  const existing = pending.get(src);
  if (existing) return existing;

  const work = (async () => {
    try {
      const result = await FileSystem.downloadAsync(src, target, {
        headers: {
          'User-Agent': UA,
          Referer: `${ORIGIN}/`,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      });
      if (result.status >= 200 && result.status < 300) return target;
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined);
      return null;
    } catch {
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined);
      return null;
    }
  })();

  pending.set(src, work);
  try {
    return await work;
  } finally {
    pending.delete(src);
  }
}

/**
 * Copies every remote chapter image into the app's document directory and
 * rewrites the block source to the local file. Returns `complete: false` if any
 * image could not be fetched, so the chapter can be retried later.
 */
export async function cacheChapterImages(
  blocks: ChapterBlock[],
  cookie?: string
): Promise<{ blocks: ChapterBlock[]; complete: boolean }> {
  const cleaned = blocks.map((block) =>
    block.type === 'img' && block.src && isPlaceholderImage(block.src)
      ? { ...block, hidden: true }
      : block
  );
  const targets = cleaned.filter(
    (block) =>
      block.type === 'img' &&
      !block.hidden &&
      /^https?:\/\//i.test(block.src ?? '')
  );
  if (!targets.length) return { blocks: cleaned, complete: true };

  const replacements = new Map<string, string>();
  let complete = true;

  for (let offset = 0; offset < targets.length; offset += 4) {
    await Promise.all(
      targets.slice(offset, offset + 4).map(async (block) => {
        const src = block.src as string;
        if (replacements.has(src)) return;
        const local = await downloadOne(src, cookie);
        if (local) replacements.set(src, local);
        else complete = false;
      })
    );
  }

  if (!replacements.size) return { blocks: cleaned, complete };
  return {
    blocks: cleaned.map((block) =>
      block.type === 'img' && block.src && replacements.has(block.src)
        ? { ...block, src: replacements.get(block.src) }
        : block
    ),
    complete,
  };
}
