import type { Book, ShelfSnapshot } from '@/types';

export type ShelfGroupCard = {
  archiveId: number;
  name: string;
  books: Book[];
  count: number;
};

function sortByRecent(books: Book[]): Book[] {
  return [...books].sort(
    (a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0)
  );
}

const groupCardsCache = new WeakMap<ShelfSnapshot, ShelfGroupCard[]>();
const sortedBooksCache = new WeakMap<ShelfSnapshot, Book[]>();

function sortedAllBooks(shelf: ShelfSnapshot | null): Book[] {
  if (!shelf) return [];
  const cached = sortedBooksCache.get(shelf);
  if (cached) return cached;
  const sorted = sortByRecent(shelf.books);
  sortedBooksCache.set(shelf, sorted);
  return sorted;
}

/**
 * WeRead returns archive[] groups with authoritative bookIds. The system
 * archive (id 1) is kept last; books not covered by any group become a
 * synthetic "未分组" card.
 */
export function buildShelfGroupCards(
  shelf: ShelfSnapshot | null
): ShelfGroupCard[] {
  if (!shelf?.groups?.length) return [];
  const cached = groupCardsCache.get(shelf);
  if (cached) return cached;
  const byId = new Map(shelf.books.map((book) => [book.bookId, book]));
  const seen = new Set<string>();
  const ordered = shelf.groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => {
      const aSystem = a.group.archiveId === 1 ? 1 : 0;
      const bSystem = b.group.archiveId === 1 ? 1 : 0;
      return aSystem - bSystem || a.index - b.index;
    })
    .map((entry) => entry.group);

  const cards: ShelfGroupCard[] = [];
  for (const group of ordered) {
    const books = sortByRecent(
      group.bookIds
        .map((bookId) => byId.get(bookId))
        .filter((book): book is Book => Boolean(book))
        .filter((book) => !seen.has(book.bookId))
    );
    if (!books.length && group.archiveId === 1) continue;
    for (const book of books) seen.add(book.bookId);
    cards.push({
      archiveId: group.archiveId,
      name: group.name,
      books,
      count: books.length,
    });
  }

  const leftovers = sortByRecent(
    shelf.books.filter((book) => !seen.has(book.bookId))
  );
  if (leftovers.length) {
    cards.push({
      archiveId: 0,
      name: '未分组',
      books: leftovers,
      count: leftovers.length,
    });
  }
  groupCardsCache.set(shelf, cards);
  return cards;
}

export function groupBooksForArchive(
  shelf: ShelfSnapshot | null,
  archiveId: number
): Book[] {
  if (!shelf) return [];
  const cards = buildShelfGroupCards(shelf);
  if (archiveId === -1) {
    if (cards.length) {
      return cards.find((card) => card.archiveId === -1)?.books ?? [];
    }
    return sortedAllBooks(shelf);
  }
  return cards.find((card) => card.archiveId === archiveId)?.books ?? [];
}
