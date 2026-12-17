import type { Book, BookDetail } from '@/types';
import { dbGet, dbKeys } from './db';

export interface ShelfCoverage {
  total: number;
  downloadedBooks: number;
  partialDownloadBooks: number;
  summarizedBooks: number;
  partialSummaryBooks: number;
}

function addKey(map: Map<string, Set<number>>, key: string): void {
  const parts = key.split(':');
  const bookId = parts[1];
  const uid = Number(parts[2]);
  if (!bookId || !Number.isFinite(uid)) return;
  let set = map.get(bookId);
  if (!set) {
    set = new Set<number>();
    map.set(bookId, set);
  }
  set.add(uid);
}

/**
 * Aggregate download and summary coverage for the shelf from the local cache
 * tables. Uses prefix queries instead of per-book lookups so the home page can
 * render instantly even with a large shelf.
 */
export async function readShelfCoverage(books: Book[]): Promise<ShelfCoverage> {
  const result: ShelfCoverage = {
    total: books.length,
    downloadedBooks: 0,
    partialDownloadBooks: 0,
    summarizedBooks: 0,
    partialSummaryBooks: 0,
  };
  if (!books.length) return result;

  const [chapterKeys, imageKeys, csKeys, csxKeys, bsKeys] = await Promise.all([
    dbKeys('chapter:'),
    dbKeys('imgs:'),
    dbKeys('cs:'),
    dbKeys('csx:'),
    dbKeys('bs:'),
  ]);
  const chapters = new Map<string, Set<number>>();
  chapterKeys.forEach((key) => addKey(chapters, key));
  const images = new Map<string, Set<number>>();
  imageKeys.forEach((key) => addKey(images, key));
  const summaries = new Map<string, Set<number>>();
  csKeys.forEach((key) => addKey(summaries, key));
  csxKeys.forEach((key) => addKey(summaries, key));
  const partials = new Map<string, Set<number>>();
  bsKeys.forEach((key) => addKey(partials, key));

  const active = books.filter((book) => {
    if (book.imported) return true;
    return Boolean(
      chapters.get(book.bookId)?.size ||
        summaries.get(book.bookId)?.size ||
        partials.get(book.bookId)?.size
    );
  });
  const totals = new Map<string, number>();
  await Promise.all(
    active.map(async (book) => {
      if (book.imported && book.importedChapters) {
        totals.set(book.bookId, book.importedChapters);
        return;
      }
      if (book.chapterCount) {
        totals.set(book.bookId, book.chapterCount);
        return;
      }
      const detail = await dbGet<BookDetail>(`book:${book.bookId}`);
      const cachedChapters = detail?.chapters?.length ?? 0;
      if (cachedChapters) totals.set(book.bookId, cachedChapters);
    })
  );

  for (const book of books) {
    const total = totals.get(book.bookId) ?? 0;
    const chapterSet = chapters.get(book.bookId);
    const imageSet = images.get(book.bookId);
    let downloadedCount = 0;
    if (chapterSet && imageSet) {
      for (const uid of chapterSet) {
        if (imageSet.has(uid)) downloadedCount += 1;
      }
    }
    const summarySet = summaries.get(book.bookId);
    const summarizedCount = summarySet?.size ?? 0;
    const partialSet = partials.get(book.bookId);
    let hasPartial = false;
    if (partialSet) {
      for (const uid of partialSet) {
        if (!summarySet?.has(uid)) {
          hasPartial = true;
          break;
        }
      }
    }

    if (book.imported) {
      result.downloadedBooks += 1;
    } else if (downloadedCount > 0 && (total === 0 || downloadedCount >= total)) {
      result.downloadedBooks += 1;
    } else if (downloadedCount > 0) {
      result.partialDownloadBooks += 1;
    }

    if (summarizedCount > 0 && (total === 0 || summarizedCount >= total)) {
      result.summarizedBooks += 1;
    } else if (summarizedCount > 0 || hasPartial) {
      result.partialSummaryBooks += 1;
    }
  }
  return result;
}
