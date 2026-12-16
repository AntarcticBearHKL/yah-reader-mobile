import type { Book, BookDetail } from '@/types';
import { downloadedChapterUids, summarizedChapterUids } from './chapterCache';
import { dbGet } from './db';

export interface BookListStatus {
  downloaded: boolean;
  summarized: boolean;
}

export async function readBookListStatus(book: Book): Promise<BookListStatus> {
  const detail = await dbGet<BookDetail>(`book:${book.bookId}`);
  const total =
    detail?.chapters.length ||
    detail?.book.chapterCount ||
    book.chapterCount ||
    book.importedChapters ||
    0;

  if (book.imported) {
    if (!total) return { downloaded: true, summarized: false };
    const summarized = await summarizedChapterUids(book.bookId);
    return { downloaded: true, summarized: summarized.size >= total };
  }

  const downloaded = await downloadedChapterUids(book.bookId);
  if (!total || downloaded.size < total) {
    return { downloaded: false, summarized: false };
  }
  const summarized = await summarizedChapterUids(book.bookId);
  return { downloaded: true, summarized: summarized.size >= total };
}
