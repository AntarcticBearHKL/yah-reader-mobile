import type {
  Book,
  BookDetail,
  BookProgress,
  Chapter,
  ChapterContent,
  Highlight,
  Notebook,
  PopularHighlight,
  PublicReview,
  ReadingStats,
  ShelfGroup,
  ShelfSnapshot,
  Thought,
} from '@/types';
import { sha256 } from 'js-sha256';
import * as SecureStore from 'expo-secure-store';
import type { WebViewHostHandle } from './bridge';
import {
  CHAPTER_PARSE_VERSION,
  encodeReaderId,
  parseChapterBlocks,
  parsePlainTextBlocks,
  decodeChapterParts,
  readerChecksum,
  WereadError,
} from './chapter';
import { GATEWAY, ORIGIN, SKILL_VERSION, TIMEOUT_MS, UA } from './constants';
import { dbDelete, dbDeletePrefix } from './db';

type Json = Record<string, any>;

const DEFAULT_READER_TOKEN = '3c5c8717f3daf09iop3423zafeqoi';
const CLIENT_AUTH_TTL = 90 * 60_000;
const CLIENT_AUTH_STORE = 'pagehound.weread.clientAuth';
const CLIENT_DEVICE_STORE = 'pagehound.weread.clientDevice';
const MOBILE_ORIGIN = 'https://i.weread.qq.com';
const MOBILE_UA =
  'WeRead/2.1.2 WRBrand/Onyx wr_eink Dalvik/2.1.0 (Linux; U; Android 11; BOOX Build/onyx)';
const MOBILE_VERSION_HEADERS: Record<string, string> = {
  baseapi: '30',
  appver: '2.1.2.10245900',
  basever: '2.1.2.10245900',
  osver: '11',
  channelId: '900',
};
const MOBILE_DEVICE_NAME = 'BOOX';
const MOBILE_DEVICE_TYPE = 3;
const WX_APPID = 'wxab9b71ad2b90ff34';
const WX_SCOPE = 'snsapi_userinfo,snsapi_timeline,snsapi_friend';

export type ClientAuth = {
  vid: string;
  accessToken: string;
  refreshToken: string;
  deviceId: string;
  at: number;
};

export interface WereadClientHooks {
  onClientAuthChange?: (enabled: boolean) => void;
  onClientCredentials?: (auth: ClientAuth) => void;
}

function webAppId(userAgent: string): string {
  const parts = userAgent.split(' ').slice(0, 12);
  const prefix = parts.map((part) => String(part.length % 10)).join('');
  let hash = 0;
  for (const char of userAgent) hash = (0x83 * hash + char.charCodeAt(0)) & 0x7fffffff;
  return `wb${prefix}h${hash}`;
}

const WEB_APP_ID = webAppId(UA);

export interface ReadingTimePosition {
  chapterUid?: number;
  chapterIdx?: number;
  chapterOffset?: number;
  progress?: number;
  summary?: string;
}

export interface ReadingTimeResult {
  accepted: boolean;
  seconds: number;
  readingTime?: number;
}

export type ShelfBookCleanupResult = {
  bookmarksDeleted: number;
  reviewsDeleted: number;
  readingRecordsDeleted: number;
  historyDeleted: number;
  localCachesCleared: number;
  errors: string[];
};

export interface BookAvailabilityAlternative {
  bookId: string;
  title: string;
  author: string;
  rating?: number;
  price?: number;
}

export interface BookAvailability {
  bookId: string;
  title?: string;
  author?: string;
  rating?: number;
  price?: number;
  payType?: number;
  format?: string;
  status: 'available' | 'soldout' | 'unknown';
  available: boolean;
  soldout: boolean;
  onShelf: boolean;
  source: 'shelf' | 'search' | 'client-info' | 'web-info' | 'none';
  reason: string;
  alternatives?: BookAvailabilityAlternative[];
}

function rec(value: unknown): Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function arr(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function num(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function boolOne(value: unknown): boolean {
  return value === 1 || value === true || value === '1';
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[（(【\[].*?[）)】\]]/g, '')
    .replace(/[\s:：,，.。·\-—_]/g, '');
}

function normalizeTitleMatch(
  candidateTitle: string | undefined,
  referenceTitle: string | undefined
): boolean {
  const candidate = normalizeTitle(candidateTitle ?? '');
  const reference = normalizeTitle(referenceTitle ?? '');
  return Boolean(
    reference.length >= 2 &&
      candidate &&
      (candidate.includes(reference) || reference.includes(candidate))
  );
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const count = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await worker(items[index], index);
      }
    })
  );
  return results;
}

export function mapBook(raw: unknown): Book {
  const r = rec(raw);
  return {
    bookId: str(r.bookId) ?? str(r.bookid) ?? '',
    title: str(r.title) ?? '未命名',
    author: str(r.author) ?? '未知作者',
    translator: str(r.translator),
    cover: str(r.cover)?.replace(/\\u002F/g, '/'),
    category: str(r.category) ?? str(arr(r.categories)[0]?.title),
    intro: str(r.intro),
    publisher: str(r.publisher),
    publishTime: str(r.publishTime),
    isbn: str(r.isbn),
    wordCount: num(r.wordCount),
    rating: (() => {
      let raw = num(r.newRating) ?? num(r.rating);
      if (raw === undefined) return undefined;
      while (raw > 100) raw /= 10;
      return raw;
    })(),
    ratingCount: num(r.newRatingCount) ?? num(r.ratingCount),
    ratingLabel: str(r.newRatingDetail?.title),
    price: num(r.price),
    payType: num(r.payType),
    format: str(r.format),
    soldout: boolOne(r.soldout),
    finishReading: boolOne(r.finishReading) || boolOne(r.finished) || r.markedStatus === 1,
    isTop: boolOne(r.isTop) || boolOne(r.isTopBook),
    secret: boolOne(r.secret),
    readUpdateTime: num(r.readUpdateTime) ?? num(r.updateTime),
    updateTime: num(r.updateTime),
    progress: num(r.progress) ?? num(r.readingProgress),
    readingTime: num(r.readingTime) ?? num(r.recordReadingTime),
    noteCount: num(r.noteCount),
    bookmarkCount: num(r.bookmarkCount),
    reviewCount: num(r.reviewCount),
    readerLink: str(r.readerLink),
    deepLink: str(r.deepLink),
  };
}

function mapChapter(raw: unknown, index: number): Chapter {
  const r = rec(raw);
  return {
    chapterUid: num(r.chapterUid) ?? index + 1,
    chapterIdx: num(r.chapterIdx) ?? index + 1,
    title: str(r.title) ?? `第 ${index + 1} 章`,
    level: num(r.level) ?? 1,
    wordCount: num(r.wordCount),
    price: num(r.price),
    paid: boolOne(r.paid),
    updateTime: num(r.updateTime),
    anchors: arr(r.anchors).map((item) => str(item?.title) ?? str(item)).filter(Boolean) as string[],
  };
}

function chapterTitleMap(chapters: Chapter[]): Map<number, string> {
  const map = new Map<number, string>();
  for (const chapter of chapters) map.set(chapter.chapterUid, chapter.title);
  return map;
}

function mapHighlight(raw: unknown, bookId: string, titles: Map<number, string>): Highlight | null {
  const r = rec(raw);
  const markText = str(r.markText) ?? str(r.text);
  if (!markText) return null;
  const chapterUid = num(r.chapterUid);
  return {
    bookmarkId: str(r.bookmarkId) ?? `${bookId}-${chapterUid ?? 0}-${str(r.range) ?? markText.slice(0, 8)}`,
    bookId: str(r.bookId) ?? bookId,
    chapterUid,
    chapterTitle: chapterUid ? titles.get(chapterUid) : str(r.chapterName),
    markText,
    createTime: num(r.createTime),
    range: str(r.range),
    colorStyle: num(r.colorStyle),
  };
}

function mapThought(raw: unknown, titles: Map<number, string>): Thought | null {
  const entry = rec(raw);
  const r = rec(entry.review ?? entry);
  const content = str(r.content);
  if (!content) return null;
  const chapterUid = num(r.chapterUid);
  return {
    reviewId: str(r.reviewId) ?? `${chapterUid ?? 0}-${num(r.createTime) ?? 0}`,
    content,
    abstract: str(r.abstract),
    chapterUid,
    chapterIdx: num(r.chapterIdx),
    chapterName: str(r.chapterName) ?? (chapterUid ? titles.get(chapterUid) : undefined),
    createTime: num(r.createTime),
    star: num(r.star),
    range: str(r.range),
    isFinish: boolOne(r.isFinish),
  };
}

function mapPublicReview(raw: unknown, titles: Map<number, string>): PublicReview | null {
  const entry = rec(raw);
  const r = rec(entry.review?.review ?? entry.review ?? entry);
  const content = str(r.content);
  if (!content) return null;
  const chapterUid = num(r.chapterUid);
  return {
    reviewId: str(r.reviewId) ?? `${num(r.createTime) ?? 0}-${content.slice(0, 6)}`,
    content,
    authorName: str(r.author?.name) ?? str(r.author?.nick) ?? '读者',
    authorAvatar: str(r.author?.avatar),
    star: num(r.star),
    createTime: num(r.createTime),
    chapterName: str(r.chapterName) ?? (chapterUid ? titles.get(chapterUid) : undefined),
    isFinish: boolOne(r.isFinish),
  };
}

function mapPopular(raw: unknown, titles: Map<number, string>): PopularHighlight | null {
  const r = rec(raw);
  const markText = str(r.markText) ?? str(r.text);
  if (!markText) return null;
  const chapterUid = num(r.chapterUid);
  return {
    bookmarkId: str(r.bookmarkId),
    markText,
    chapterUid,
    chapterTitle: chapterUid ? titles.get(chapterUid) : str(r.chapterName),
    totalCount: num(r.totalCount) ?? num(r.count),
    range: str(r.range),
  };
}

function mapProgress(raw: unknown, titles: Map<number, string>): BookProgress | undefined {
  const root = rec(raw);
  const r = rec(root.book ?? root);
  const progress = num(r.progress);
  if (progress === undefined && r.chapterUid === undefined) return undefined;
  const chapterUid = num(r.chapterUid);
  return {
    progress: Math.max(0, Math.min(100, progress ?? 0)),
    chapterUid,
    chapterIdx: num(r.chapterIdx),
    chapterTitle: chapterUid ? titles.get(chapterUid) : undefined,
    chapterOffset: num(r.chapterOffset),
    summary: str(r.summary),
    readingTime: num(r.readingTime) ?? num(r.recordReadingTime),
    updateTime: num(r.updateTime),
    finishTime: num(r.finishTime),
    isStarted: boolOne(r.isStartReading),
  };
}

export class WereadClient {
  private readerSessions = new Map<
    string,
    { ps: string; pclts?: string; token?: string; at: number }
  >();
  private readerSessionPromises = new Map<
    string,
    Promise<{ ps: string; pclts?: string; token?: string; at: number }>
  >();
  private chapterCache = new Map<string, { content: ChapterContent; at: number }>();
  private readingEntered = new Set<string>();
  private clientAuthCache: ClientAuth | null = null;
  private clientAuthPromise: Promise<ClientAuth> | null = null;
  private clientAuthSource = '';
  private clientLoginError = '';
  private webRenewPromise: Promise<boolean> | null = null;
  private bookMetaCache = new Map<string, Book>();
  private soldoutMap = new Map<
    string,
    { soldout: boolean; source: BookAvailability['source'] }
  >();
  private shelfBookIds = new Set<string>();
  private readonly hooks: WereadClientHooks;

  constructor(
    private readonly getBridge: () => WebViewHostHandle | null,
    private readonly getKey: () => string | undefined,
    hooks: WereadClientHooks = {}
  ) {
    this.hooks = hooks;
  }

  rememberBooks(books: Book[]): void {
    for (const book of books) {
      if (!book?.bookId) continue;
      const previous = this.bookMetaCache.get(book.bookId);
      const explicitSoldout = this.soldoutMap.get(book.bookId)?.soldout;
      const merged: Book = {
        ...previous,
        ...book,
        soldout:
          explicitSoldout === true ||
          (explicitSoldout === undefined &&
            (book.soldout === true || previous?.soldout === true)),
      };
      if (previous?.title && previous.title !== '未命名' && (!book.title || book.title === '未命名')) {
        merged.title = previous.title;
      }
      if (previous?.author && previous.author !== '未知作者' && (!book.author || book.author === '未知作者')) {
        merged.author = previous.author;
      }
      this.bookMetaCache.set(book.bookId, merged);
    }
  }

  getCachedBook(bookId: string): Book | undefined {
    return this.bookMetaCache.get(bookId);
  }

  private noteSoldoutFromRaw(
    bookId: string,
    raw: unknown,
    source: BookAvailability['source']
  ): boolean | undefined {
    const root = rec(raw);
    const candidates = [
      root,
      rec(root.bookInfo),
      rec(root.book),
      rec(root.info),
    ];
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== 'object') continue;
      const key = ['soldout', 'soldOut', 'isSoldout', 'isSoldOut'].find(
        (name) => Object.prototype.hasOwnProperty.call(candidate, name)
      );
      if (key) {
        const soldout = boolOne(candidate[key]);
        this.soldoutMap.set(bookId, { soldout, source });
        return soldout;
      }
    }
    return undefined;
  }

  private searchQueriesForTitle(title?: string): string[] {
    const clean = title?.trim();
    if (!clean || clean === '未命名') return [];
    const stripped = clean.replace(/[（(【\[].*?[）)】\]]/g, '').trim();
    const head = clean.split(/[：:]/)[0].trim();
    return [...new Set([clean, stripped, head, normalizeTitle(clean)])]
      .filter((query) => query.length >= 2)
      .slice(0, 4);
  }

  private async findAvailableEditions(
    bookId: string,
    title?: string
  ): Promise<BookAvailabilityAlternative[]> {
    for (const query of this.searchQueriesForTitle(title)) {
      const results = (await this.safe(() => this.searchBooks(query, 20))) ?? [];
      const alternatives = results
        .filter(
          (book) =>
            book.bookId !== bookId &&
            book.soldout !== true &&
            normalizeTitleMatch(book.title, title)
        )
        .slice(0, 3)
        .map((book) => ({
          bookId: book.bookId,
          title: book.title,
          author: book.author,
          rating: book.rating,
          price: book.price,
        }));
      if (alternatives.length) return alternatives;
    }
    return [];
  }

  async checkBookAvailability(
    bookId: string,
    options: { title?: string } = {}
  ): Promise<BookAvailability> {
    const id = bookId.trim();
    if (!id) {
      return {
        bookId: '',
        status: 'unknown',
        available: false,
        soldout: false,
        onShelf: false,
        source: 'none',
        reason: 'bookId 不能为空',
      };
    }
    const onShelf = this.shelfBookIds.has(id);
    let meta = this.bookMetaCache.get(id);
    const base = (
      patch: Partial<BookAvailability> & {
        status: BookAvailability['status'];
        source: BookAvailability['source'];
        reason: string;
      }
    ): BookAvailability => ({
      bookId: id,
      title:
        (meta?.title && meta.title !== '未命名' ? meta.title : undefined) ??
        (options.title?.trim() || undefined),
      author:
        meta?.author && meta.author !== '未知作者'
          ? meta.author
          : undefined,
      rating: meta?.rating,
      price: meta?.price,
      payType: meta?.payType,
      format: meta?.format,
      available: false,
      soldout: false,
      onShelf,
      ...patch,
    });

    if (onShelf) {
      return base({
        status: 'available',
        available: true,
        soldout: false,
        source: 'shelf',
        reason: '已在书架中，可以直接阅读、下载或生成摘要',
      });
    }

    let known = this.soldoutMap.get(id);
    if (known) {
      const alternatives =
        known.soldout === true
          ? await this.findAvailableEditions(id, meta?.title ?? options.title)
          : [];
      return base({
        status: known.soldout ? 'soldout' : 'available',
        available: !known.soldout,
        soldout: known.soldout,
        source: known.source,
        reason: known.soldout
          ? '微信读书显示已售罄/下架，无法加入书架、下载或摘要'
          : '微信读书显示该书可售，可以加入书架、下载或摘要',
        ...(alternatives.length ? { alternatives } : {}),
      });
    }

    // 1) Mobile client book info (it usually contains soldout and works even
    //    when the web reader session is unavailable).
    const clientBook = await this.safe(() => this.fetchClientBookInfo(id));
    if (clientBook) {
      meta = this.bookMetaCache.get(id) ?? clientBook;
    }
    known = this.soldoutMap.get(id);
    if (known) {
      const alternatives =
        known.soldout === true
          ? await this.findAvailableEditions(id, meta?.title ?? options.title)
          : [];
      return base({
        status: known.soldout ? 'soldout' : 'available',
        available: !known.soldout,
        soldout: known.soldout,
        source: known.source,
        reason: known.soldout
          ? '微信读书显示已售罄/下架，无法加入书架、下载或摘要'
          : '微信读书显示该书可售，可以加入书架、下载或摘要',
        ...(alternatives.length ? { alternatives } : {}),
      });
    }

    // 2) Web book info.
    const webInfo = await this.safe(() =>
      this.webGet('/web/book/info', { bookId: id })
    );
    if (webInfo) {
      this.noteSoldoutFromRaw(id, webInfo, 'web-info');
      if (webInfo.title) {
        this.rememberBooks([
          mapBook({
            ...rec(webInfo.bookInfo ?? webInfo.book ?? webInfo),
            bookId: id,
          }),
        ]);
        meta = this.bookMetaCache.get(id) ?? meta;
      }
      known = this.soldoutMap.get(id);
      if (known) {
        return base({
          status: known.soldout ? 'soldout' : 'available',
          available: !known.soldout,
          soldout: known.soldout,
          source: known.source,
          reason: known.soldout
            ? '微信读书显示已售罄/下架，无法加入书架、下载或摘要'
            : '微信读书显示该书可售，可以加入书架、下载或摘要',
        });
      }
    }

    // 3) Search by title/author: the search index carries soldout for books
    //    that are still listed in the store.
    const queries = [
      ...new Set(
        [options.title?.trim(), meta?.title]
          .filter((value): value is string => Boolean(value))
          .flatMap((value) => this.searchQueriesForTitle(value))
      ),
    ].slice(0, 5);
    for (const query of queries) {
      const results = (await this.safe(() => this.searchBooks(query, 20))) ?? [];
      const match = results.find((book) => book.bookId === id);
      if (!match) continue;
      meta = this.bookMetaCache.get(id) ?? match;
      const matched = this.soldoutMap.get(id);
      if (!matched) continue;
      const alternatives =
        matched.soldout === true
          ? results
              .filter(
                (book) =>
                  book.bookId !== id &&
                  book.soldout !== true &&
                  normalizeTitleMatch(book.title, meta?.title ?? query)
              )
              .slice(0, 3)
              .map((book) => ({
                bookId: book.bookId,
                title: book.title,
                author: book.author,
                rating: book.rating,
                price: book.price,
              }))
          : [];
      return base({
        status: matched.soldout ? 'soldout' : 'available',
        available: !matched.soldout,
        soldout: matched.soldout,
        source: matched.source,
        reason: matched.soldout
          ? '微信读书搜索结果显示已售罄/下架，无法加入书架、下载或摘要'
          : '微信读书搜索结果显示该书可售，可以加入书架、下载或摘要',
        ...(alternatives.length ? { alternatives } : {}),
      });
    }

    return base({
      status: 'unknown',
      source: meta ? 'client-info' : 'none',
      reason: meta
        ? '能读取到书籍信息，但微信读书没有返回 soldout 标记，暂时无法确认是否下架；可以直接尝试加入书架或打开阅读验证'
        : '查询不到书籍详情，可能 bookId 无效，或微信读书客户端/网页接口暂时不可用',
    });
  }

  async lookupBookMeta(bookId: string): Promise<Book | undefined> {
    const cached = this.bookMetaCache.get(bookId);
    if (cached) return cached;
    const client = await this.safe(() => this.fetchClientBookInfo(bookId));
    if (client) {
      this.rememberBooks([client]);
      return this.bookMetaCache.get(bookId);
    }
    return undefined;
  }

  private async fetchClientBookInfo(bookId: string): Promise<Book | null> {
    if (!(await this.hasClientAuth())) return null;
    const payload = await this.clientRequestMobile(
      'GET',
      `/book/info?bookId=${encodeURIComponent(bookId)}`
    );
    const rawRoot = rec(payload?.data ?? payload);
    this.noteSoldoutFromRaw(bookId, rawRoot, 'client-info');
    const raw = rec(rawRoot.bookInfo ?? rawRoot.book ?? rawRoot);
    if (
      !raw ||
      (!str(raw.title) &&
        !str(raw.author) &&
        str(raw.bookId) === undefined &&
        str(raw.bookid) === undefined)
    ) {
      return null;
    }
    const book = mapBook({ ...raw, bookId: str(raw.bookId) ?? str(raw.bookid) ?? bookId });
    return book.bookId ? book : null;
  }

  private async fetchClientProgress(bookId: string): Promise<any | null> {
    if (!(await this.hasClientAuth())) return null;
    const payload = await this.clientRequestMobile(
      'GET',
      `/book/getProgress?bookId=${encodeURIComponent(bookId)}`
    );
    const data = payload?.data ?? payload;
    return data && typeof data === 'object' ? data : null;
  }

  private handle(): WebViewHostHandle {
    const bridge = this.getBridge();
    if (!bridge) throw new WereadError('微信读书网页还没准备好');
    return bridge;
  }

  private async webText(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}) {
    const bridge = this.handle();
    const response = await bridge.request(path, init);
    if (response.status < 200 || response.status >= 400) {
      throw new WereadError(`微信读书网页返回 HTTP ${response.status}`, {
        status: response.status,
      });
    }
    return response.text;
  }

  private isWebAuthCode(code?: number, status?: number): boolean {
    return (
      status === 401 ||
      code === -2010 ||
      code === -2012 ||
      code === -2013 ||
      code === -2041
    );
  }

  private async renewWebSession(): Promise<boolean> {
    if (this.webRenewPromise) return this.webRenewPromise;
    this.webRenewPromise = (async () => {
      const bridge = this.getBridge();
      if (!bridge) return false;
      const payloads: Array<Record<string, unknown>> = [
        { rq: '%2Fweb%2Fbook%2Fread', ql: false },
        { rq: '%2Fweb%2Fbook%2Fread', ql: true },
        { rq: '%2Fweb%2Fbook%2Fread' },
      ];
      for (const body of payloads) {
        try {
          const response = await bridge.request('/web/login/renewal', {
            method: 'POST',
            body,
            headers: {
              Accept: 'application/json, text/plain, */*',
            },
            referrer: `${ORIGIN}/web/shelf`,
          });
          if (response.status < 200 || response.status >= 400) continue;
          let data: any = null;
          try {
            data = JSON.parse(response.text);
          } catch {
            data = null;
          }
          if (
            data?.succ === 1 ||
            data?.succ === true ||
            data?.errcode === 0 ||
            data?.errCode === 0
          ) {
            return true;
          }
        } catch {
          // Try the next payload shape.
        }
      }
      return false;
    })().finally(() => {
      this.webRenewPromise = null;
    });
    return this.webRenewPromise;
  }

  private async webFetch(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const text = await this.webText(path, init);
        let payload: any;
        try {
          payload = JSON.parse(text);
        } catch {
          throw new WereadError('微信读书网页返回的不是 JSON');
        }
        const code = num(payload?.errCode) ?? num(payload?.errcode);
        if (code !== undefined && code !== 0) {
          if (
            attempt === 0 &&
            this.isWebAuthCode(code) &&
            (await this.renewWebSession())
          ) {
            continue;
          }
          throw new WereadError(
            `微信读书网页错误 ${code}${payload?.errMsg ? `：${payload.errMsg}` : ''}`
          );
        }
        return payload;
      } catch (error) {
        if (
          attempt === 0 &&
          error instanceof WereadError &&
          this.isWebAuthCode(undefined, error.status) &&
          (await this.renewWebSession())
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new WereadError('微信读书网页请求失败');
  }

  private async webPostRaw(path: string, body: unknown): Promise<string> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const text = await this.webText(path, { method: 'POST', body: body ?? {} });
        if (text.startsWith('{')) {
          try {
            const payload = JSON.parse(text);
            const code = num(payload?.errCode) ?? num(payload?.errcode);
            if (code !== undefined && code !== 0) {
              if (
                attempt === 0 &&
                this.isWebAuthCode(code) &&
                (await this.renewWebSession())
              ) {
                continue;
              }
              throw new WereadError(
                `微信读书章节错误 ${code}${payload?.errMsg ? `：${payload.errMsg}` : ''}`
              );
            }
          } catch (error) {
            if (error instanceof WereadError) throw error;
          }
        }
        return text;
      } catch (error) {
        if (
          attempt === 0 &&
          error instanceof WereadError &&
          this.isWebAuthCode(undefined, error.status) &&
          (await this.renewWebSession())
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new WereadError('微信读书章节请求失败');
  }

  private async webGet(path: string, params?: Record<string, unknown>): Promise<any> {
    const query: string[] = [];
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          query.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
        }
      }
    }
    return this.webFetch(`${path}${query.length ? `?${query.join('&')}` : ''}`);
  }

  private async webPost(path: string, body: unknown): Promise<any> {
    return this.webFetch(path, { method: 'POST', body: body ?? {} });
  }

  private readerBookId(bookId: string, readerLink?: string): string {
    const link = readerLink?.trim();
    if (link) {
      const path = link.match(/\/web\/reader\/([^/?#]+)/)?.[1];
      if (path) return path.split('k')[0];
      const bId = link.match(/[?&](?:bId|bookId)=([^&]+)/)?.[1];
      if (bId) return bId.split('k')[0];
    }
    return encodeReaderId(bookId);
  }

  private async readerContext(b: string): Promise<{
    ps: string;
    pclts?: string;
    token?: string;
    at: number;
  }> {
    const cached = this.readerSessions.get(b);
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached;
    const pending = this.readerSessionPromises.get(b);
    if (pending) return pending;
    const promise = (async () => {
      const html = await this.webText(`/web/reader/${encodeURIComponent(b)}`);
      const match = html.match(/"psvts"\s*:\s*"([^"]+)"/) ?? html.match(/"psvts"\s*:\s*(\d+)/);
      const ps = match?.[1];
      if (!ps) throw new WereadError('reader timestamp missing');
      const pclts = html.match(/"pclts"\s*:\s*"?([^",}]+)"?/)?.[1];
      const token = html.match(/"token"\s*:\s*"([^"]*)"/)?.[1];
      const context = { ps, pclts, token, at: Date.now() };
      this.readerSessions.set(b, context);
      return context;
    })();
    this.readerSessionPromises.set(b, promise);
    try {
      return await promise;
    } finally {
      this.readerSessionPromises.delete(b);
    }
  }

  private async readerSession(b: string): Promise<string> {
    return (await this.readerContext(b)).ps;
  }

  async getChapter(bookId: string, chapterUid: number, readerLink?: string): Promise<ChapterContent> {
    const key = `${bookId}:${chapterUid}`;
    const cached = this.chapterCache.get(key);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.content;

    const b = this.readerBookId(bookId, readerLink);
    const c = encodeReaderId(chapterUid);
    let lastError: unknown;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const ps = await this.readerSession(b);
        const ct = Math.floor(Date.now() / 1000);
        const pc = encodeReaderId(ct - 2);
        // The three chapter parts are independent; fetch them together.
        const parts = await Promise.all(
          [0, 1, 3].map(async (index) => {
            const payload: Record<string, string | number> = {
              b,
              c,
              r: Math.floor(Math.random() * 10_000) ** 2,
              st: 0,
              ct,
              ps,
              pc,
              sc: 0,
            };
            payload.s = readerChecksum(payload);
            const part = await this.webPostRaw(`/web/book/chapter/e_${index}`, payload);
            return part.startsWith('"') ? (JSON.parse(part) as string) : part;
          })
        );

        // TXT-format books (legacy catalog entries) return a plain JSON
        // chapter envelope with a `content` string instead of the encrypted
        // HTML parts used by EPUB books.
        const jsonPart = parts.find((part) => part.trimStart().startsWith('{'));
        let blocks: ChapterContent['blocks'];
        if (jsonPart) {
          let payload: any;
          try {
            payload = JSON.parse(jsonPart);
          } catch {
            payload = null;
          }
          if (payload && typeof payload.content === 'string') {
            const text = payload.content;
            blocks = /<\/?[a-z][^>]*>/i.test(text)
              ? parseChapterBlocks(text)
              : parsePlainTextBlocks(text);
          } else {
            throw new WereadError(
              `chapter unavailable: ${jsonPart.slice(0, 200)}`
            );
          }
        } else {
          const decoded = decodeChapterParts(parts);
          blocks = /<\/?[a-z][^>]*>/i.test(decoded)
            ? parseChapterBlocks(decoded)
            : parsePlainTextBlocks(decoded);
        }
        const content: ChapterContent = {
          bookId,
          chapterUid,
          blocks,
          parseVersion: CHAPTER_PARSE_VERSION,
        };
        this.chapterCache.set(key, { content, at: Date.now() });
        return content;
      } catch (error) {
        lastError = error;
        this.readerSessions.delete(b);
        this.readerSessionPromises.delete(b);
        if (attempt === 0) {
          await this.handle().refreshSession().catch(() => undefined);
        }
      }
    }

    throw lastError instanceof Error ? lastError : new WereadError('这一章暂时读不到');
  }

  /** Warm the reader HTML/session while the book detail is still loading. */
  async warmReader(bookId: string, readerLink?: string): Promise<void> {
    try {
      const b = this.readerBookId(bookId, readerLink);
      await this.readerContext(b);
    } catch {
      // The chapter load will retry with a fresh session.
    }
  }

  async fetchProgress(bookId: string): Promise<BookProgress | undefined> {
    const raw = await this.safe(() =>
      this.api<any>('/book/getprogress', { bookId }, () => this.webGet('/web/book/getProgress', { bookId }))
    );
    return raw ? mapProgress(raw, new Map()) : undefined;
  }

  /**
   * Reports a reading-time delta through the same signed web-reader heartbeat
   * used by weread.qq.com. The position fields are required by the endpoint, so
   * the freshest server position is echoed back unchanged: only `rt` moves.
   */
  async reportReadingTime(
    bookId: string,
    seconds: number,
    fallback: ReadingTimePosition = {}
  ): Promise<ReadingTimeResult> {
    const rt = Math.max(0, Math.floor(seconds));
    if (!rt) return { accepted: false, seconds: 0 };

    const progress = await this.fetchProgress(bookId);
    if (!progress) {
      throw new WereadError('暂时拿不到微信读书的当前阅读位置');
    }

    const b = this.readerBookId(bookId);
    try {
      const context = await this.readerContext(b);
      const chapterUid = progress.chapterUid || fallback.chapterUid || 0;
      const chapterIdx = progress.chapterIdx || fallback.chapterIdx || 0;
      const chapterOffset = progress.chapterOffset || fallback.chapterOffset || 0;
      const percent = progress.progress ?? fallback.progress ?? 0;
      const summary = progress.summary || fallback.summary || '';
      const now = Math.floor(Date.now() / 1000);
      const base: Record<string, string | number> = {
        appId: WEB_APP_ID,
        b: encodeReaderId(bookId),
        c: encodeReaderId(chapterUid),
        ci: Math.max(0, Math.floor(chapterIdx)),
        co: Math.max(0, Math.floor(chapterOffset)),
        sm: Array.from(summary).slice(0, 20).join(''),
        pr: Math.max(0, Math.min(100, Math.floor(percent))),
        ct: now,
        ps: context.ps,
        pc:
          context.pclts && context.pclts !== '0'
            ? context.pclts
            : encodeReaderId(now),
      };

      const enteredKey = `${bookId}:${context.ps}`;
      if (!this.readingEntered.has(enteredKey)) {
        await this.webPost('/web/book/read', {
          ...base,
          s: readerChecksum(base),
        });
        this.readingEntered.add(enteredKey);
      }

      const ts = Date.now();
      const rn = Math.floor(Math.random() * 1000);
      const token = context.token || DEFAULT_READER_TOKEN;
      const payload: Record<string, string | number> = {
        ...base,
        ct: Math.floor(Date.now() / 1000),
        rt,
        ts,
        rn,
        sg: sha256(`${ts}${rn}${token}`),
      };
      payload.s = readerChecksum(payload);
      const raw = await this.webPost('/web/book/read', payload);
      const response = rec(raw);
      const accepted =
        response.succ === 1 ||
        response.succ === true ||
        response.synckey !== undefined ||
        Object.keys(response).length === 0;
      if (!accepted) {
        throw new WereadError(
          str(response.errMsg) ?? str(response.errmsg) ?? '阅读时长上报被拒绝'
        );
      }
      console.log('[reading-time] reported', rt, 'seconds');
      return {
        accepted: true,
        seconds: rt,
        readingTime: num(rec(response.book).readingTime) ?? num(response.readingTime),
      };
    } catch (error) {
      console.log(
        '[reading-time] failed',
        error instanceof Error ? error.message : String(error)
      );
      this.readerSessions.delete(b);
      const bridge = this.getBridge();
      if (bridge) await bridge.refreshSession().catch(() => undefined);
      throw error;
    }
  }

  async gateway(apiName: string, params: Record<string, unknown> = {}): Promise<any> {
    const key = this.getKey();
    if (!key) throw new WereadError('还没有拿到微信读书 API Key', { apiName });
    let response: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      response = await fetch(GATEWAY, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'PageHound-Reader/0.1 (Android)',
        },
        body: JSON.stringify({
          ...params,
          api_name: apiName,
          skill_version: SKILL_VERSION,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      throw new WereadError(`微信读书网关请求失败：${error instanceof Error ? error.message : String(error)}`, {
        apiName,
      });
    } finally {
      clearTimeout(timer);
    }
    const text = await response.text();
    if (!response.ok) {
      throw new WereadError(`微信读书网关返回 HTTP ${response.status}`, {
        status: response.status,
        apiName,
      });
    }
    let payload: any;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new WereadError('微信读书网关返回的不是 JSON', { apiName });
    }
    const code = num(payload?.errcode) ?? num(payload?.errCode);
    if (code !== undefined && code !== 0) {
      throw new WereadError(
        `微信读书网关错误 ${code}${payload?.errmsg ? `：${payload.errmsg}` : ''}`,
        { status: response.status, apiName }
      );
    }
    return payload;
  }

  private async safe<T>(work: () => Promise<T>): Promise<T | null> {
    try {
      return await work();
    } catch {
      return null;
    }
  }

  private async api<T>(
    apiName: string,
    params: Record<string, unknown>,
    fallback?: () => Promise<T>
  ): Promise<T> {
    if (this.getKey()) {
      try {
        return (await this.gateway(apiName, params)) as T;
      } catch {
        if (!fallback) throw new WereadError(`微信读书接口 ${apiName} 调用失败`, { apiName });
      }
    }
    if (fallback) return fallback();
    throw new WereadError(`微信读书接口 ${apiName} 不可用`, { apiName });
  }

  async getApiKey(): Promise<string | undefined> {
    const payload: any = await this.webGet('/api/skills/apikeyGet');
    return str(payload?.apikey);
  }

  async cookieHeader(): Promise<string | undefined> {
    try {
      const cookies = await this.handle().cookies();
      const entries = Object.entries(cookies)
        .filter(([key, value]) => key && value)
        .map(([key, value]) => `${key}=${value}`);
      return entries.length ? entries.join('; ') : undefined;
    } catch {
      return undefined;
    }
  }

  private async readStoredDeviceId(): Promise<string | undefined> {
    try {
      return str(await SecureStore.getItemAsync(CLIENT_DEVICE_STORE));
    } catch {
      return undefined;
    }
  }

  private async loadStoredClientAuth(): Promise<ClientAuth | null> {
    try {
      const raw = await SecureStore.getItemAsync(CLIENT_AUTH_STORE);
      if (!raw) return null;
      const data = JSON.parse(raw);
      const vid = str(data.vid);
      const accessToken = str(data.accessToken) ?? str(data.skey);
      if (!vid || !accessToken) return null;
      return {
        vid,
        accessToken,
        refreshToken: str(data.refreshToken) ?? '',
        deviceId: str(data.deviceId) ?? (await this.readStoredDeviceId()) ?? '',
        at: num(data.at) ?? 0,
      };
    } catch {
      return null;
    }
  }

  private async saveClientAuth(auth: ClientAuth): Promise<void> {
    this.clientAuthCache = auth;
    try {
      await SecureStore.setItemAsync(
        CLIENT_AUTH_STORE,
        JSON.stringify({ ...auth, skey: auth.accessToken })
      );
    } catch {
      // The in-memory cache still works for this run.
    }
    this.hooks.onClientCredentials?.(auth);
  }

  async hasClientAuth(): Promise<boolean> {
    const stored = await this.loadStoredClientAuth();
    if (!stored) return false;
    if (stored.refreshToken && stored.deviceId) return true;
    return Date.now() - stored.at < CLIENT_AUTH_TTL;
  }

  private async clientLogin(): Promise<ClientAuth> {
    this.clientLoginError = '';
    const bridge = this.getBridge();
    if (bridge) {
      const cookies = await bridge.cookies();
      const clean = (value?: string) => (value ?? '').replace(/^"|"$/g, '').trim();
      const vid = clean(cookies.wr_vid ?? cookies.vid);
      const rawRefresh = clean(cookies.wr_rt);
      let refreshToken = rawRefresh;
      if (rawRefresh) {
        try {
          refreshToken = decodeURIComponent(rawRefresh);
        } catch {
          refreshToken = rawRefresh;
        }
      }
      if (vid && refreshToken) {
        try {
          const deviceId =
            (await this.readStoredDeviceId()) ?? (await this.clientDeviceId());
          const auth = await this.loginWithRefreshToken(
            vid,
            refreshToken,
            deviceId
          );
          await this.saveClientAuth(auth);
          this.clientAuthSource = 'refresh-token';
          this.clientLoginError = '';
          this.hooks.onClientAuthChange?.(true);
          return auth;
        } catch (error) {
          this.clientLoginError =
            error instanceof Error ? error.message : String(error);
        }
      }
    }
    throw new WereadError(
      this.clientLoginError
        ? `没有可用的客户端写权限凭据：${this.clientLoginError}`
        : '没有可用的客户端写权限凭据，请到「我的 → 书架写权限」扫码启用'
    );
  }

  private async mobileRaw(
    path: string,
    method: 'GET' | 'POST',
    body?: unknown,
    auth?: ClientAuth
  ): Promise<{ status: number; text: string; payload: any }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    const headers: Record<string, string> = {
      ...MOBILE_VERSION_HEADERS,
      'User-Agent': MOBILE_UA,
    };
    if (auth) {
      headers.vid = auth.vid;
      headers.accessToken = auth.accessToken;
    }
    const init: RequestInit = {
      method,
      headers,
      signal: controller.signal,
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=UTF-8';
      init.body = JSON.stringify(body);
    }
    try {
      const response = await fetch(`${MOBILE_ORIGIN}${path}`, init);
      const text = await response.text();
      let payload: any = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = null;
      }
      return { status: response.status, text, payload };
    } catch (error) {
      throw new WereadError(
        `微信读书客户端请求失败：${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async mobileLogin(body: Record<string, unknown>): Promise<any> {
    const result = await this.mobileRaw('/login', 'POST', body);
    const code = num(result.payload?.errCode) ?? num(result.payload?.errcode);
    const message = str(result.payload?.errMsg) ?? str(result.payload?.errmsg);
    if (result.status < 200 || result.status >= 400) {
      throw new WereadError(
        `微信读书客户端登录失败：HTTP ${result.status}${
          message ? ` ${message}` : ''
        }${code !== undefined && code !== 0 ? `（${code}）` : ''}`
      );
    }
    if (!result.payload) {
      throw new WereadError('微信读书客户端登录返回的不是 JSON');
    }
    if (code !== undefined && code !== 0) {
      throw new WereadError(
        `微信读书客户端登录失败 ${code}${message ? `：${message}` : ''}`
      );
    }
    return result.payload;
  }

  private async loginWithRefreshToken(
    fallbackVid: string,
    refreshToken: string,
    existingDeviceId?: string
  ): Promise<ClientAuth> {
    const deviceId =
      existingDeviceId ||
      (await this.readStoredDeviceId()) ||
      (await this.clientDeviceId());
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 1000) + 1;
    const payload = await this.mobileLogin({
      deviceId,
      deviceName: MOBILE_DEVICE_NAME,
      deviceType: MOBILE_DEVICE_TYPE,
      inBackground: 0,
      kickType: 1,
      random,
      refCgi: '',
      refreshToken,
      signature: sha256(`${timestamp}${deviceId}${random}`),
      timestamp,
      trackId: '',
    });
    const data = rec(payload?.data ?? payload);
    const vid = str(data.vid) ?? fallbackVid;
    const accessToken = str(data.accessToken) ?? str(data.skey);
    const nextRefresh = str(data.refreshToken) ?? refreshToken;
    if (!vid || !accessToken) {
      throw new WereadError('微信读书客户端登录没有返回 accessToken');
    }
    if (fallbackVid && vid !== fallbackVid) {
      throw new WereadError('微信读书客户端刷新返回了另一个账号的凭据');
    }
    return {
      vid,
      accessToken,
      refreshToken: nextRefresh,
      deviceId,
      at: Date.now(),
    };
  }

  private async clientAuth(force = false): Promise<ClientAuth> {
    if (!force && this.clientAuthCache) {
      return this.clientAuthCache;
    }
    if (!this.clientAuthPromise) {
      this.clientAuthPromise = (async () => {
        const stored = await this.loadStoredClientAuth();
        if (stored && !force) {
          this.clientAuthSource = 'stored';
          return stored;
        }
        if (stored?.refreshToken && stored.deviceId) {
          try {
            const refreshed = await this.loginWithRefreshToken(
              stored.vid,
              stored.refreshToken,
              stored.deviceId
            );
            await this.saveClientAuth(refreshed);
            this.clientAuthSource = 'client-refresh';
            this.clientLoginError = '';
            this.hooks.onClientAuthChange?.(true);
            return refreshed;
          } catch (error) {
            this.clientLoginError =
              error instanceof Error ? error.message : String(error);
            if (force) {
              if (
                /HTTP 401|HTTP 403|鉴权失败|登录失效|登录失败/.test(
                  this.clientLoginError
                )
              ) {
                this.clientAuthCache = null;
                try {
                  await SecureStore.deleteItemAsync(CLIENT_AUTH_STORE);
                } catch {
                  // Ignore storage cleanup errors.
                }
                this.hooks.onClientAuthChange?.(false);
              }
              throw new WereadError(
                `书架写权限已失效，请到「我的 → 书架写权限」重新扫码：${this.clientLoginError}`
              );
            }
          }
        }
        if (stored) {
          this.clientAuthSource = 'stored';
          if (!force) return stored;
          this.hooks.onClientAuthChange?.(false);
          throw new WereadError(
            '书架写权限已失效，请到「我的 → 书架写权限」重新扫码启用'
          );
        }
        try {
          const auth = await this.clientLogin();
          this.hooks.onClientAuthChange?.(true);
          return auth;
        } catch (error) {
          if (force) this.hooks.onClientAuthChange?.(false);
          throw error;
        }
      })()
        .then((auth) => {
          this.clientAuthCache = auth;
          return auth;
        })
        .finally(() => {
          this.clientAuthPromise = null;
        });
    }
    return this.clientAuthPromise;
  }

  async ensureFreshClientAuth(
    maxAgeMs = 45 * 60_000
  ): Promise<ClientAuth | null> {
    const stored = await this.getClientAuth();
    if (!stored) return null;
    if (Date.now() - stored.at <= maxAgeMs) return stored;
    try {
      return await this.clientAuth(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        /HTTP 401|HTTP 403|鉴权失败|登录失效|登录失败|没有可用的客户端/.test(message)
      ) {
        this.hooks.onClientAuthChange?.(false);
        return null;
      }
      return stored;
    }
  }

  private async clientDeviceId(): Promise<string> {
    const existing = await this.readStoredDeviceId();
    if (existing) return existing;
    const digits = Array.from({ length: 19 }, () =>
      Math.floor(Math.random() * 10)
    ).join('');
    const id = `eink334691225${digits}`;
    try {
      await SecureStore.setItemAsync(CLIENT_DEVICE_STORE, id);
    } catch {
      // A non-persisted id still works for this login.
    }
    return id;
  }

  async requestClientQr(): Promise<{ uuid: string; qrDataUrl: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const ticketResponse = await fetch(
        `${MOBILE_ORIGIN}/wxticket?nonceStr=weread`,
        {
          headers: {
            ...MOBILE_VERSION_HEADERS,
            'User-Agent': MOBILE_UA,
          },
          signal: controller.signal,
        }
      );
      const ticketText = await ticketResponse.text();
      if (!ticketResponse.ok) {
        throw new WereadError(
          `获取微信读书客户端二维码失败：HTTP ${ticketResponse.status}`
        );
      }
      let ticket: any = null;
      try {
        ticket = JSON.parse(ticketText);
      } catch {
        ticket = null;
      }
      const signature = str(ticket?.signature);
      const timestamp = str(ticket?.timeStamp);
      if (!signature || !timestamp) {
        throw new WereadError('微信读书客户端二维码票据不完整');
      }
      const url = `https://open.weixin.qq.com/connect/sdk/qrconnect?appid=${WX_APPID}&noncestr=weread&timestamp=${encodeURIComponent(
        timestamp
      )}&scope=${encodeURIComponent(
        WX_SCOPE
      )}&signature=${encodeURIComponent(signature)}`;
      const response = await fetch(url, {
        headers: { 'User-Agent': MOBILE_UA },
        signal: controller.signal,
      });
      const data = await response.json();
      if (data?.errcode !== 0 || !str(data?.uuid)) {
        throw new WereadError(
          `微信读书客户端二维码获取失败：${String(
            data?.errcode ?? response.status
          )}`
        );
      }
      const qr = rec(data.qrcode);
      const base64 = str(qr.qrcodebase64);
      return {
        uuid: String(data.uuid),
        qrDataUrl: base64 ? `data:image/jpeg;base64,${base64}` : '',
      };
    } catch (error) {
      if (error instanceof WereadError) throw error;
      throw new WereadError(
        `获取微信读书客户端二维码失败：${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async pollClientQr(
    uuid: string,
    last?: number
  ): Promise<{ status: 'waiting' | 'scanned' | 'confirmed'; code?: string }> {
    const query = `f=json&uuid=${encodeURIComponent(uuid)}${
      last !== undefined ? `&last=${last}` : ''
    }`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000);
    try {
      const response = await fetch(
        `https://long.open.weixin.qq.com/connect/l/qrconnect?${query}`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: controller.signal,
        }
      );
      if (!response.ok) {
        throw new WereadError(
          `微信读书客户端二维码状态查询失败：HTTP ${response.status}`
        );
      }
      const data = await response.json();
      const code = Number(data?.wx_errcode ?? data?.errcode);
      if (code === 405) {
        return { status: 'confirmed', code: str(data?.wx_code) };
      }
      if (code === 404) return { status: 'scanned' };
      if (code === 402) throw new WereadError('二维码已过期，请重新获取');
      if (code === 403) throw new WereadError('已在微信中取消登录');
      return { status: 'waiting' };
    } catch (error) {
      if (error instanceof WereadError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        return { status: 'waiting' };
      }
      throw new WereadError(
        `微信读书客户端二维码状态查询失败：${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async exchangeClientLogin(code: string): Promise<ClientAuth> {
    const deviceId = await this.clientDeviceId();
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 1000);
    const installId = `eink31${Array.from({ length: 26 }, () =>
      Math.floor(Math.random() * 10)
    ).join('')}`;
    const payload = await this.mobileLogin({
      appFirstInstall: 1,
      code,
      deviceId,
      deviceName: MOBILE_DEVICE_NAME,
      deviceType: MOBILE_DEVICE_TYPE,
      installId,
      isAutoLogout: 0,
      isFromQrcode: 1,
      random,
      signature: sha256(`${timestamp}${deviceId}${random}`),
      timestamp,
      trackId: '',
    });
    const data = rec(payload?.data ?? payload);
    const vid = str(data.vid);
    const accessToken = str(data.accessToken) ?? str(data.skey);
    const refreshToken = str(data.refreshToken) ?? '';
    if (!vid || !accessToken || !refreshToken) {
      throw new WereadError('微信读书客户端登录返回的凭据不完整');
    }
    const auth: ClientAuth = {
      vid,
      accessToken,
      refreshToken,
      deviceId,
      at: Date.now(),
    };
    await this.saveClientAuth(auth);
    this.clientAuthSource = 'client-qr';
    this.clientLoginError = '';
    this.hooks.onClientAuthChange?.(true);
    return auth;
  }

  async getClientAuth(): Promise<ClientAuth | null> {
    if (this.clientAuthCache) return this.clientAuthCache;
    const stored = await this.loadStoredClientAuth();
    if (stored) this.clientAuthCache = stored;
    return stored;
  }

  async clearClientAuth(): Promise<void> {
    this.clientAuthCache = null;
    this.clientAuthPromise = null;
    this.clientAuthSource = '';
    this.clientLoginError = '';
    try {
      await SecureStore.deleteItemAsync(CLIENT_AUTH_STORE);
    } catch {
      // Ignore.
    }
  }

  private async clientPost(path: string, body: unknown): Promise<any> {
    return this.clientRequestMobile('POST', path, body);
  }

  private async clientRequestMobile(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown
  ): Promise<any> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const auth = await this.clientAuth(attempt > 0);
      const result = await this.mobileRaw(path, method, body, auth);
      const payload = result.payload;
      const code = num(payload?.errCode) ?? num(payload?.errcode);
      const message = str(payload?.errMsg) ?? str(payload?.errmsg);
      const authRejected =
        result.status === 401 ||
        code === -2012 ||
        code === -2013 ||
        code === -2005;
      if (authRejected) {
        if (attempt === 0) continue;
        this.clientAuthCache = null;
        try {
          await SecureStore.deleteItemAsync(CLIENT_AUTH_STORE);
        } catch {
          // Ignore storage cleanup errors.
        }
        this.hooks.onClientAuthChange?.(false);
        throw new WereadError(
          `书架写权限已失效，请到「我的 → 书架写权限」重新扫码。${
            message ?? ''
          }`.trim()
        );
      }
      if (!payload) {
        if (result.status < 200 || result.status >= 400) {
          throw new WereadError(`微信读书客户端接口 HTTP ${result.status}`);
        }
        throw new WereadError('微信读书客户端返回的不是 JSON');
      }
      if (
        result.status < 200 ||
        result.status >= 400 ||
        (code !== undefined && code !== 0)
      ) {
        throw new WereadError(
          `微信读书客户端接口 HTTP ${result.status}${
            code !== undefined
              ? `（${code}${message ? `：${message}` : ''}）`
              : ''
          }`
        );
      }
      return payload;
    }
    throw new WereadError('微信读书客户端请求失败');
  }

  async fetchProfile(): Promise<{ vid?: string; nickname?: string; avatar?: string }> {
    const bridge = this.handle();
    const vid = (await bridge.cookie('wr_vid'))?.replace(/^"|"$/g, '');
    if (!vid) return {};
    const user = await this.safe(() => this.webGet('/web/user', { userVid: vid }));
    const u = rec(user?.user ?? user);
    return {
      vid,
      nickname: str(u.name) ?? str(u.nickname) ?? str(u.nick),
      avatar: str(u.avatar),
    };
  }

  async fetchShelf(): Promise<ShelfSnapshot> {
    // The web shelf endpoint is the one the official page uses; it answers
    // immediately with cookies. The agent gateway could take 45s to time out.
    const raw = await this.webGet('/web/shelf/sync');
    return this.mapShelf(raw);
  }

  private mapShelf(raw: any): ShelfSnapshot {
    const books = arr(raw.books).map(mapBook).filter((book) => book.bookId);
    const albums = arr(raw.albums);
    const mpCount = raw.mp && Object.keys(rec(raw.mp)).length > 0 ? 1 : 0;
    // WeRead has used several container names for shelf groups over time, and
    // more than one can be present in the same payload. Merge them instead of
    // stopping at the first non-empty field.
    const groupEntries = [
      ...arr(raw.archive),
      ...arr(raw.archives),
      ...arr(raw.bookLists),
      ...arr(raw.groups),
    ];
    const groupIds = new Set<number>();
    const groups: ShelfGroup[] = [];
    for (const item of groupEntries) {
      const entry = rec(item);
      const archiveId =
        num(entry.archiveId) ??
        num(entry.bookListId) ??
        num(entry.groupId) ??
        num(entry.id);
      const name = str(entry.name) ?? str(entry.title);
      if (archiveId === undefined || !name || groupIds.has(archiveId)) continue;
      groupIds.add(archiveId);
      groups.push({
        archiveId,
        name,
        bookIds: arr(entry.bookIds ?? entry.books)
          .map((book) =>
            typeof book === 'object' ? str(rec(book).bookId) : str(book)
          )
          .filter((bookId): bookId is string => Boolean(bookId)),
      });
    }
    // Notebook counts are not needed for the home shelf (cover + title only).
    // Fetching them here blocked the first shelf paint for a long time.
    this.shelfBookIds = new Set(books.map((book) => book.bookId));
    this.rememberBooks(books);
    return {
      books,
      groups,
      total: books.length + albums.length + mpCount,
      syncedAt: Date.now(),
    };
  }

  async fetchClientChapters(bookId: string): Promise<Chapter[]> {
    const payload = await this.clientPost('/book/chapterInfos', {
      bookIds: [bookId],
      synckeys: [0],
    });
    const root = payload?.data ?? payload;
    const rootRecord = rec(root);
    const candidates = [
      rec(rootRecord[bookId]).chapters,
      Array.isArray(root) ? root[0]?.chapters : undefined,
      Array.isArray(root) ? root[0]?.updated : undefined,
      rootRecord.chapters,
      rootRecord.updated,
      rec(payload).chapters,
      rec(payload).updated,
    ];
    for (const candidate of candidates) {
      const list = arr(candidate);
      if (list.length) return list.map(mapChapter);
    }
    return [];
  }

  async fetchClientShelf(): Promise<ShelfSnapshot> {
    const payload = await this.clientRequestMobile(
      'GET',
      '/shelf/sync?userFlag=0&synckey=&teenmode=0&album=1'
    );
    return this.mapShelf(rec(payload?.data ?? payload));
  }

  async fetchShelfBest(): Promise<ShelfSnapshot> {
    if (await this.hasClientAuth()) {
      try {
        return await this.fetchClientShelf();
      } catch {
        // Fall back to the web shelf when the client token cannot read.
      }
    }
    return this.fetchShelf();
  }

  async createShelfGroup(
    name: string
  ): Promise<{ name: string; archiveId: number }> {
    const clean = name.trim();
    if (!clean) throw new WereadError('分组名不能为空');
    if (clean === '归档') {
      throw new WereadError('「归档」是系统分组，不能新建同名分组');
    }

    const before = await this.fetchClientShelf();
    const existing = before.groups?.find((item) => item.name === clean);
    if (existing) {
      return { name: clean, archiveId: existing.archiveId };
    }

    const groupedIds = new Set(
      (before.groups ?? []).flatMap((group) => group.bookIds)
    );
    const anchor = before.books.find((book) => !groupedIds.has(book.bookId));
    if (!anchor) {
      throw new WereadError(
        `无法创建分组「${clean}」：书架里没有可用来建立分组的未分组书籍。`
      );
    }

    const usedIds = new Set((before.groups ?? []).map((group) => group.archiveId));
    let archiveId = Math.floor(Date.now() / 1000);
    while (usedIds.has(archiveId)) archiveId += 1;

    // WeRead generates archive ids on the client (unix seconds) and only
    // persists a new group when at least one book is attached to the request.
    await this.clientPost('/shelf/archive', {
      bookIds: [anchor.bookId],
      albumIds: [],
      archiveId,
      name: clean,
    });

    let created: ShelfGroup | undefined;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const shelf = await this.fetchClientShelf();
        created =
          shelf.groups?.find((item) => item.archiveId === archiveId) ??
          shelf.groups?.find((item) => item.name === clean);
        if (created) {
          archiveId = created.archiveId;
          break;
        }
      } catch {
        // Retry below.
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    if (!created) {
      throw new WereadError(
        `微信读书没有保存分组「${clean}」：接口返回了成功，但书架同步里没有出现这个分组。`
      );
    }

    // Detach the anchor book again so the new group starts empty. archiveId 0
    // is WeRead's ungrouped bucket; the empty group stays in shelf sync.
    let detached = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        await this.clientPost('/shelf/archive', {
          bookIds: [anchor.bookId],
          albumIds: [],
          archiveId: 0,
          name: '',
        });
      } catch {
        // Retry verification below.
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        const shelf = await this.fetchClientShelf();
        const group = shelf.groups?.find(
          (item) => item.archiveId === created!.archiveId
        );
        if (group && !group.bookIds.includes(anchor.bookId)) {
          detached = true;
          break;
        }
      } catch {
        // Retry below.
      }
    }
    if (!detached) {
      throw new WereadError(
        `分组「${clean}」已创建，但没能把临时归组的《${anchor.title}》移回未分组，请检查书架。`
      );
    }
    return { name: clean, archiveId: created.archiveId };
  }

  async addBooksToShelf(
    bookIds: string[]
  ): Promise<{
    shelfResult: any;
    added: string[];
    alreadyOnShelf: string[];
    unavailable: Array<{ bookId: string; title?: string; reason: string }>;
    missing: string[];
  }> {
    const clean = [...new Set(bookIds.map((id) => id.trim()).filter(Boolean))];
    if (!clean.length) throw new WereadError('没有要添加的书');
    if (clean.length > 40) throw new WereadError('一次最多添加 40 本');

    let before: ShelfSnapshot | null = null;
    try {
      before = await this.fetchClientShelf();
    } catch {
      // Still try the add endpoint and verify the resulting shelf.
    }
    const onShelf = new Set((before?.books ?? []).map((book) => book.bookId));
    const alreadyOnShelf = clean.filter((id) => onShelf.has(id));
    const targets = clean.filter((id) => !onShelf.has(id));
    if (!targets.length) {
      return {
        shelfResult: null,
        added: [],
        alreadyOnShelf,
        unavailable: [],
        missing: [],
      };
    }

    // Books that are sold out / unpublished still return a success response
    // from /shelf/add but never show up in the shelf. Detect them from the
    // search metadata first and avoid a pointless request plus long polling.
    const unavailable: Array<{
      bookId: string;
      title?: string;
      reason: string;
    }> = [];
    const toAdd: string[] = [];
    for (const bookId of targets) {
      const meta = this.bookMetaCache.get(bookId);
      if (meta?.soldout) {
        unavailable.push({
          bookId,
          title: meta.title && meta.title !== '未命名' ? meta.title : undefined,
          reason: '微信读书显示已售罄/下架，暂无法加入书架',
        });
      } else {
        toAdd.push(bookId);
      }
    }

    let shelfResult: any = null;
    const present = new Set<string>();
    if (toAdd.length) {
      shelfResult = await this.clientPost('/shelf/add', {
        bookIds: toAdd,
        albumIds: [],
        follow: 0,
        promoteId: '',
      });
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (attempt > 0) {
          await new Promise((resolve) =>
            setTimeout(resolve, 400 + attempt * 150)
          );
        }
        try {
          const shelf = await this.fetchClientShelf();
          present.clear();
          for (const book of shelf.books) present.add(book.bookId);
          if (toAdd.every((id) => present.has(id))) break;
        } catch {
          // Retry briefly; the write may already have succeeded.
        }
      }
    }

    const missing: string[] = [];
    for (const bookId of toAdd) {
      if (present.has(bookId)) continue;
      let meta = this.bookMetaCache.get(bookId);
      if (!meta) {
        meta = (await this.safe(() => this.fetchClientBookInfo(bookId))) ?? undefined;
        if (meta) this.rememberBooks([meta]);
      }
      meta = this.bookMetaCache.get(bookId) ?? meta;
      if (meta?.soldout) {
        unavailable.push({
          bookId,
          title: meta.title && meta.title !== '未命名' ? meta.title : undefined,
          reason: '微信读书显示已售罄/下架，暂无法加入书架',
        });
      } else {
        missing.push(bookId);
      }
    }
    const added = toAdd.filter((id) => present.has(id));
    return { shelfResult, added, alreadyOnShelf, unavailable, missing };
  }

  async moveBooksToGroup(
    archiveId: number,
    name: string,
    bookIds: string[]
  ): Promise<{
    result: any;
    moved: string[];
    alreadyInGroup: string[];
    notOnShelf: string[];
    missing: string[];
  }> {
    const clean = [...new Set(bookIds.map((id) => id.trim()).filter(Boolean))];
    if (!clean.length) throw new WereadError('没有要移动的书');
    if (clean.length > 40) throw new WereadError('一次最多移动 40 本');

    // Check membership before writing: a book that was never added to the
    // shelf (for example a sold-out title) is silently ignored by WeRead's
    // archive endpoint, so the caller would otherwise poll for a long time.
    const before = await this.fetchClientShelf();
    const onShelf = new Set(before.books.map((book) => book.bookId));
    const notOnShelf = clean.filter((id) => !onShelf.has(id));
    const shelfIds = clean.filter((id) => onShelf.has(id));
    const existingGroup = before.groups?.find(
      (item) => item.archiveId === archiveId
    );
    if (!existingGroup) {
      throw new WereadError(`没有找到分组「${name}」`);
    }
    const alreadyInGroup = shelfIds.filter((id) =>
      existingGroup.bookIds.includes(id)
    );
    const toMove = shelfIds.filter(
      (id) => !existingGroup.bookIds.includes(id)
    );
    if (!toMove.length) {
      return {
        result: null,
        moved: [],
        alreadyInGroup,
        notOnShelf,
        missing: [],
      };
    }

    const result = await this.clientPost('/shelf/archive', {
      bookIds: toMove,
      lectureBookIds: [],
      albumIds: [],
      archiveId,
      name,
    });
    let present = new Set(existingGroup.bookIds);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, 400 + attempt * 150)
        );
      }
      try {
        const shelf = await this.fetchClientShelf();
        const group = shelf.groups?.find((item) => item.archiveId === archiveId);
        present = new Set(group?.bookIds ?? []);
        if (group && toMove.every((id) => present.has(id))) break;
      } catch {
        // Retry briefly below.
      }
    }
    const moved = toMove.filter((id) => present.has(id));
    const missing = toMove.filter((id) => !present.has(id));
    return { result, moved, alreadyInGroup, notOnShelf, missing };
  }

  async deleteShelfGroup(archiveId: number): Promise<any> {
    const result = await this.clientPost('/shelf/deleteArchive', {
      archiveId,
      removeBooks: 0,
    });
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const shelf = await this.fetchClientShelf();
        if (!shelf.groups?.some((item) => item.archiveId === archiveId)) {
          return result;
        }
      } catch {
        // Retry below.
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    throw new WereadError(
      '微信读书没有删除该分组：接口返回了成功，但书架同步里分组仍在。'
    );
  }

  private async collectBookmarkIds(bookId: string): Promise<string[]> {
    const raw = await this.clientRequestMobile(
      'GET',
      `/book/bookmarklist?bookId=${encodeURIComponent(bookId)}&synckey=0`
    );
    const root = rec(raw);
    const items = [
      ...arr(root.updated),
      ...arr(root.bookmarks),
      ...arr(root.items),
    ];
    const ids = new Set<string>();
    for (const item of items) {
      const id = str(rec(item).bookmarkId);
      if (id) ids.add(id);
    }
    return [...ids];
  }

  private async collectReviewIds(bookId: string): Promise<string[]> {
    const ids = new Set<string>();
    let maxIdx = 0;
    for (let page = 0; page < 5; page += 1) {
      const query =
        page === 0
          ? `/review/list?bookId=${encodeURIComponent(bookId)}&listType=11&mine=1&synckey=0&listMode=0`
          : `/review/list?bookId=${encodeURIComponent(bookId)}&listType=11&mine=1&synckey=0&listMode=0&maxIdx=${maxIdx}&count=200`;
      let raw: any;
      try {
        raw = await this.clientRequestMobile('GET', query);
      } catch (error) {
        if (page === 0) throw error;
        break;
      }
      const root = rec(raw);
      const reviews = arr(root.reviews);
      let added = 0;
      for (const item of reviews) {
        const entry = rec(item);
        const review = rec(entry.review ?? item);
        const id = str(review.reviewId) ?? str(entry.reviewId);
        if (id && !ids.has(id)) {
          ids.add(id);
          added += 1;
        }
      }
      if (!boolOne(root.hasMore) || !added) break;
      maxIdx += reviews.length || 1;
    }
    return [...ids];
  }

  private async cleanupBooksData(
    bookIds: string[]
  ): Promise<ShelfBookCleanupResult> {
    const cleanup: ShelfBookCleanupResult = {
      bookmarksDeleted: 0,
      reviewsDeleted: 0,
      readingRecordsDeleted: 0,
      historyDeleted: 0,
      localCachesCleared: 0,
      errors: [],
    };
    const messageOf = (error: unknown) =>
      error instanceof Error ? error.message : String(error);
    const addError = (message: string) => {
      if (cleanup.errors.length < 12) cleanup.errors.push(message);
    };
    const target = new Set(bookIds);

    // 1. 划线 / 笔记 / 书签
    const bookmarkLists = await mapWithConcurrency(bookIds, 4, async (bookId) => {
      try {
        return await this.collectBookmarkIds(bookId);
      } catch (error) {
        addError(`读取「${bookId}」的划线/笔记/书签失败：${messageOf(error)}`);
        return [];
      }
    });
    const bookmarkIds = [...new Set(bookmarkLists.flat())];
    for (let index = 0; index < bookmarkIds.length; index += 100) {
      const chunk = bookmarkIds.slice(index, index + 100);
      try {
        await this.clientPost('/book/removeBookmark', { bookmarkIds: chunk });
        cleanup.bookmarksDeleted += chunk.length;
      } catch (batchError) {
        let failed = 0;
        for (const bookmarkId of chunk) {
          try {
            await this.clientPost('/book/removeBookmark', {
              bookmarkIds: [bookmarkId],
            });
            cleanup.bookmarksDeleted += 1;
          } catch (error) {
            failed += 1;
            addError(
              `删除划线/笔记/书签 ${bookmarkId} 失败：${messageOf(error)}`
            );
          }
        }
        if (chunk.length > 1 && failed === chunk.length) {
          addError(`批量删除划线/笔记/书签失败：${messageOf(batchError)}`);
        }
      }
    }

    // 2. 想法 / 书评
    const reviewLists = await mapWithConcurrency(bookIds, 4, async (bookId) => {
      try {
        return await this.collectReviewIds(bookId);
      } catch (error) {
        addError(`读取「${bookId}」的想法/书评失败：${messageOf(error)}`);
        return [];
      }
    });
    const reviewIds = [...new Set(reviewLists.flat())];
    const reviewResults = await mapWithConcurrency(
      reviewIds,
      3,
      async (reviewId) => {
        try {
          await this.clientPost('/review/delete', { reviewId });
          return true;
        } catch (error) {
          addError(`删除想法/书评 ${reviewId} 失败：${messageOf(error)}`);
          return false;
        }
      }
    );
    cleanup.reviewsDeleted = reviewResults.filter(Boolean).length;

    // 3. 阅读记录 / 在读、读完状态
    const auth = await this.getClientAuth();
    const vid = auth?.vid ?? '';
    for (const listType of [1, 2]) {
      const matches = new Map<string, number>();
      let offset = 0;
      try {
        for (let page = 0; page < 20; page += 1) {
          const raw = await this.clientRequestMobile(
            'GET',
            `/mine/readbook?count=200&star=0&rating=0&yearRange=&listType=${listType}&vid=${encodeURIComponent(vid)}&maxIdx=${offset}`
          );
          const root = rec(raw);
          const books = arr(root.books ?? root.readBooks);
          for (const entry of books) {
            const book = rec(entry);
            const id = str(book.bookId);
            if (id && target.has(id)) {
              const status = num(book.markStatus) ?? (listType === 1 ? 2 : 4);
              matches.set(id, status);
            }
          }
          const total = num(root.totalCount);
          offset += books.length;
          if (!books.length) break;
          if (total !== undefined && offset >= total) break;
          if (total === undefined && root.hasMore !== undefined && !boolOne(root.hasMore)) {
            break;
          }
        }
      } catch (error) {
        addError(`读取阅读记录失败：${messageOf(error)}`);
      }
      if (!matches.size) continue;
      const ids = [...matches.keys()];
      const statusList = ids.map((id) => matches.get(id) ?? 2);
      try {
        const result = await this.clientPost('/book/markstatus', {
          bookIds: ids,
          isCancel: 1,
          statusList,
          status: listType === 1 ? 2 : 4,
        });
        const cancelled = arr(rec(result).statusList).filter(
          (item) => num(rec(item).status) === 1
        ).length;
        cleanup.readingRecordsDeleted += cancelled || ids.length;
      } catch (error) {
        addError(`取消阅读记录/阅读状态失败：${messageOf(error)}`);
      }
    }

    // 4. 浏览记录
    const historyItemIds = new Set<string>();
    let historyMaxIdx: number | undefined;
    try {
      for (let page = 0; page < 20; page += 1) {
        const raw = await this.clientRequestMobile(
          'GET',
          `/mine/history?count=200&listType=1&likeType=0&vid=${encodeURIComponent(vid)}${
            historyMaxIdx !== undefined ? `&maxIdx=${historyMaxIdx}` : ''
          }`
        );
        const root = rec(raw);
        const items = arr(root.items);
        for (const item of items) {
          const entry = rec(item);
          const bookId = str(entry.bookId);
          const itemId = str(entry.itemId);
          const matched =
            (bookId !== undefined && target.has(bookId)) ||
            (itemId !== undefined &&
              [...target].some(
                (id) =>
                  itemId === `data:${id}` ||
                  itemId === id ||
                  itemId.endsWith(`:${id}`)
              ));
          if (matched && itemId) historyItemIds.add(itemId);
        }
        if (!items.length) break;
        if (root.hasMore !== undefined && !boolOne(root.hasMore)) break;
        const lastId = num(rec(items[items.length - 1]).id);
        if (lastId === undefined || lastId === historyMaxIdx) break;
        historyMaxIdx = lastId;
      }
    } catch (error) {
      addError(`读取浏览记录失败：${messageOf(error)}`);
    }
    const historyIds = [...historyItemIds];
    for (let index = 0; index < historyIds.length; index += 100) {
      const chunk = historyIds.slice(index, index + 100);
      try {
        await this.clientPost('/mine/deletehistory', {
          ids: chunk,
          listType: 1,
          clearAll: 0,
          isReviewHistory: 0,
          revertIds: [],
        });
        cleanup.historyDeleted += chunk.length;
      } catch (error) {
        addError(`删除浏览记录失败：${messageOf(error)}`);
      }
    }

    // 5. 本机缓存（详情、章节、摘要、阅读位置、导入信息）
    for (const bookId of bookIds) {
      try {
        await Promise.all([
          dbDelete(`book:${bookId}`),
          dbDelete(`sumscan:${bookId}`),
          dbDelete(`lastpos:${bookId}`),
          dbDelete(`read:${bookId}`),
          dbDelete(`ai:${bookId}`),
          dbDelete(`import:${bookId}`),
          dbDelete(`importMeta:${bookId}`),
          dbDeletePrefix(`chapter:${bookId}:`),
          dbDeletePrefix(`imgs:${bookId}:`),
          dbDeletePrefix(`cs:${bookId}:`),
          dbDeletePrefix(`csx:${bookId}:`),
          dbDeletePrefix(`bs:${bookId}:`),
          dbDeletePrefix(`position:${bookId}:`),
        ]);
        cleanup.localCachesCleared += 1;
      } catch {
        // Local cache cleanup must never block account cleanup.
      }
    }

    return cleanup;
  }

  async removeBooksFromShelf(
    bookIds: string[],
    options: { cleanup?: boolean } = {}
  ): Promise<{ shelfResult: any; cleanup: ShelfBookCleanupResult }> {
    const clean = [...new Set(bookIds.map((id) => id.trim()).filter(Boolean))];
    if (!clean.length) throw new WereadError('没有要移除的书');
    if (clean.length > 40) throw new WereadError('一次最多移除 40 本');
    const result = await this.clientPost('/shelf/delete', {
      albumIds: [],
      archiveIds: [],
      bookIds: clean,
    });
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const shelf = await this.fetchClientShelf();
        const remaining = clean.filter((id) =>
          shelf.books.some((book) => book.bookId === id)
        );
        if (!remaining.length) {
          const cleanup =
            options.cleanup === false
              ? {
                  bookmarksDeleted: 0,
                  reviewsDeleted: 0,
                  readingRecordsDeleted: 0,
                  historyDeleted: 0,
                  localCachesCleared: 0,
                  errors: [],
                }
              : await this.cleanupBooksData(clean);
          return { shelfResult: result, cleanup };
        }
      } catch {
        // Retry below.
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    throw new WereadError(
      '微信读书没有把书移出书架：接口返回了成功，但书架同步里书还在。'
    );
  }

  async fetchNotebooks(onPage?: (items: Notebook[]) => void): Promise<Notebook[]> {
    const all: Notebook[] = [];
    let lastSort: number | undefined;
    for (let page = 0; page < 8; page += 1) {
      const raw = await this.webGet(
        '/api/user/notebook',
        lastSort !== undefined ? { synckey: lastSort } : undefined
      );
      const entries = arr(raw.books);
      for (const entry of entries) {
        const e = rec(entry);
        const book = mapBook({ ...rec(e.book), bookId: e.bookId ?? e.book?.bookId });
        all.push({
          bookId: book.bookId || str(e.bookId) || '',
          book,
          reviewCount: num(e.reviewCount) ?? 0,
          noteCount: num(e.noteCount) ?? 0,
          bookmarkCount: num(e.bookmarkCount) ?? 0,
          readingProgress: num(e.readingProgress),
          markedStatus: num(e.markedStatus),
          sort: num(e.sort),
        });
      }
      if (all.length) onPage?.([...all]);
      if (!boolOne(raw.hasMore) || entries.length === 0) break;
      lastSort = num(rec(entries[entries.length - 1]).sort);
      if (lastSort === undefined) break;
    }
    return all.filter((item) => item.bookId);
  }

  async searchBooks(keyword: string, limit = 10): Promise<Book[]> {
    const count = Math.max(1, Math.min(20, Math.floor(limit)));
    const raw = await this.webGet('/web/search/global', {
      keyword,
      maxIdx: 0,
      count,
    });
    const books = arr(raw?.books)
      .map((item) => mapBook(rec(item).bookInfo ?? item))
      .filter((book) => book.bookId);
    for (const book of books) {
      this.soldoutMap.set(book.bookId, {
        soldout: book.soldout === true,
        source: 'search',
      });
    }
    this.rememberBooks(books);
    return books;
  }

  async fetchBook(bookId: string, cachedBook?: Book, full = false): Promise<BookDetail> {
    // The reader only needs book + chapters + progress. Bookmarks, thoughts
    // and reviews are for the book detail page; waiting for them made opening
    // a book feel stuck for several seconds.
    const [webInfo, chaptersRaw, webProgress] = await Promise.all([
      this.safe(() => this.webGet('/web/book/info', { bookId })),
      this.safe(() =>
        this.api<any>(
          '/book/chapterinfo',
          { bookId },
          () => this.webPost('/web/book/chapterInfos', { bookIds: [bookId] })
        )
      ),
      this.safe(() => this.webGet('/web/book/getProgress', { bookId })),
    ]);
    const cachedMeta = cachedBook ?? this.bookMetaCache.get(bookId);
    if (webInfo) {
      this.noteSoldoutFromRaw(bookId, webInfo, 'web-info');
    }
    let info: any = webInfo;
    if (!info?.title) {
      // The web session can expire while the mobile client token still works.
      // Fall back to the mobile client so newly added or searched books keep
      // their title/author instead of becoming "未命名".
      const fallback = await this.safe(() => this.fetchClientBookInfo(bookId));
      if (fallback) {
        info = { ...fallback, ...(info ?? {}) };
      }
    }
    let progressRaw: any = webProgress;
    if (!progressRaw) {
      const fallback = await this.safe(() => this.fetchClientProgress(bookId));
      if (fallback) progressRaw = fallback;
    }
    let chapterList = arr(
      chaptersRaw?.chapters ?? chaptersRaw?.data?.[0]?.updated ?? chaptersRaw?.updated ?? []
    ).map(mapChapter);
    if (!chapterList.length) {
      chapterList =
        (await this.safe(() => this.fetchClientChapters(bookId))) ?? [];
    }
    const titles = chapterTitleMap(chapterList);

    const mapped = mapBook(info ?? cachedMeta ?? { bookId, title: '未命名' });
    const explicitSoldout = this.soldoutMap.get(bookId)?.soldout;
    const rawBook: Book = {
      ...cachedMeta,
      ...mapped,
      bookId,
      title:
        mapped.title && mapped.title !== '未命名'
          ? mapped.title
          : cachedMeta?.title ?? mapped.title,
      author:
        mapped.author && mapped.author !== '未知作者'
          ? mapped.author
          : cachedMeta?.author ?? mapped.author,
      soldout:
        explicitSoldout === true ||
        (explicitSoldout === undefined &&
          (mapped.soldout === true || cachedMeta?.soldout === true)),
    };
    const progress = mapProgress(progressRaw, titles);
    const book: Book = {
      ...rawBook,
      bookId,
      progress: progress?.progress ?? rawBook.progress,
      readingTime: progress?.readingTime ?? rawBook.readingTime,
      readUpdateTime: progress?.updateTime ?? rawBook.readUpdateTime,
      chapterCount: chapterList.length || rawBook.chapterCount,
    };
    this.rememberBooks([book]);

    let highlights: Highlight[] = [];
    let thoughts: Thought[] = [];
    let popular: PopularHighlight[] = [];
    let reviews: PublicReview[] = [];

    if (full) {
      const [bookmarksRaw, thoughtsRaw, popularRaw, reviewsRaw] = await Promise.all([
        this.safe(() => this.webGet('/web/book/bookmarklist', { bookId })),
        this.safe(() =>
          this.webGet('/web/review/list', { bookId, listType: 11, mine: 1, synckey: 0 })
        ),
        this.safe(() => this.webGet('/web/book/bestbookmarks', { bookId })),
        this.safe(() =>
          this.webGet('/web/review/list', {
            bookId,
            listType: 0,
            maxIdx: 0,
            count: 12,
            synckey: 0,
          })
        ),
      ]);
      highlights = arr(bookmarksRaw?.updated)
        .map((item) => mapHighlight(item, bookId, titles))
        .filter(Boolean) as Highlight[];
      thoughts = arr(thoughtsRaw?.reviews)
        .map((item) => mapThought(item, titles))
        .filter(Boolean) as Thought[];
      popular = arr(popularRaw?.items ?? popularRaw?.updated)
        .map((item) => mapPopular(item, titles))
        .filter(Boolean) as PopularHighlight[];
      reviews = arr(reviewsRaw?.reviews)
        .map((item) => mapPublicReview(item, titles))
        .filter(Boolean) as PublicReview[];
    }

    return {
      book,
      chapters: chapterList,
      highlights,
      thoughts,
      popular,
      reviews,
      progress,
      syncedAt: Date.now(),
    };
  }

  async fetchReadingStats(mode = 'monthly'): Promise<ReadingStats | null> {
    const raw = await this.safe(() => this.gateway('/readdata/detail', { mode, baseTime: 0 }));
    if (!raw) return null;
    const readTimesRaw = rec(raw.readTimes);
    const readTimes = Object.entries(readTimesRaw)
      .map(([at, seconds]) => ({ at: Number(at), seconds: num(seconds) ?? 0 }))
      .filter((item) => Number.isFinite(item.at))
      .sort((a, b) => a.at - b.at);
    return {
      mode: str(raw.mode) ?? mode,
      totalReadTime: num(raw.totalReadTime) ?? 0,
      readDays: num(raw.readDays) ?? 0,
      dayAverageReadTime: num(raw.dayAverageReadTime) ?? 0,
      compare: num(raw.compare),
      updatedAt: Date.now(),
      readTimes,
      readLongest: arr(raw.readLongest).map((item) => {
        const r = rec(item);
        const book = rec(r.book);
        const album = rec(r.albumInfo);
        return {
          bookId: str(book.bookId) ?? str(album.albumId),
          title: str(book.title) ?? str(album.name),
          author: str(book.author) ?? str(album.authorName),
          cover: str(book.cover) ?? str(album.cover),
          readTime: num(r.readTime) ?? 0,
          tags: arr(r.tags).map((tag) => String(tag)),
        };
      }),
      readStat: arr(raw.readStat).map((item) => ({
        stat: str(rec(item).stat) ?? '',
        counts: str(rec(item).counts) ?? '',
      })),
      preferCategory: arr(raw.preferCategory).map((item) => ({
        title: str(rec(item).categoryTitle) ?? '未分类',
        readingTime: num(rec(item).readingTime) ?? 0,
        readingCount: num(rec(item).readingCount) ?? 0,
      })),
      preferAuthor: arr(raw.preferAuthor).map((item) => ({
        name: str(rec(item).name) ?? '未知作者',
        readTime: str(rec(item).readTime) ?? '',
        count: num(rec(item).count) ?? 0,
      })),
      preferTimeWord: str(raw.preferTimeWord),
      preferCategoryWord: str(raw.preferCategoryWord),
      rankText: str(raw.rank?.text),
    };
  }
}
