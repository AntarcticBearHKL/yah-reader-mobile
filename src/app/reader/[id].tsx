import { Image } from 'expo-image';
import * as Font from 'expo-font';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  List,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
  Type,
  Wand2,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiSummarySheet } from '@/components/AiSummarySheet';
import { OfficialReader } from '@/components/OfficialReader';
import { ReaderSettingsSheet } from '@/components/ReaderSettingsSheet';
import { JustifiedParagraph } from '@/components/JustifiedParagraph';
import { Cover } from '@/components/Cover';
import { IconButton, SheetModal } from '@/components/ui';
import { webReaderUrl } from '@/lib/chapter';
import { dbDelete, dbGet, dbKeys, dbSet } from '@/lib/db';
import { readImportedChapter } from '@/lib/import';
import { isSummaryTarget, segmentChapter } from '@/lib/segment';
import {
  colors,
  fonts,
  readerFontFamily,
  readerFontWeight,
  readerPalettes,
  spacing,
} from '@/lib/theme';
import { useApp } from '@/state/app';
import type {
  AiBookState,
  BlockSummary,
  ChapterBlock,
  ChapterContent,
  ChapterSummary,
} from '@/types';

type SavedPosition = {
  blockIndex: number;
  lineIndex: number;
  lineCount: number;
  charOffset: number;
  updatedAt: number;
};

type RestoreTarget = SavedPosition & { chapterUid: number };

type CapturedPosition = {
  bookId: string;
  chapterUid: number;
  blockIndex: number;
  lineIndex: number;
  lineCount: number;
  charOffset: number;
};

export default function ReaderScreen() {
  useKeepAwake();
  const { id, chapter: chapterParam } = useLocalSearchParams<{ id: string; chapter?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const {
    detail,
    detailLoading,
    loadBook,
    getChapter,
    updateReadingProgress,
    reportReadingTime,
    settings,
    agentOpen,
    openAgent,
    relogin,
    showLogin,
    status,
    shelf,
    preloadState,
    preloadBook,
    cancelPreload,
    aiSummary,
    cancelAiSummary,
  } = useApp();

  const bookDetail = detail?.book.bookId === id ? detail : null;
  const book = bookDetail?.book;
  const shelfBook = shelf?.books.find((item) => item.bookId === id);
  const bookPreload =
    book && preloadState?.bookId === book.bookId ? preloadState : null;
  const preloading = Boolean(bookPreload?.running);
  const chapters = useMemo(() => bookDetail?.chapters ?? [], [bookDetail]);
  const [uid, setUid] = useState<number | undefined>(undefined);
  const [content, setContent] = useState<ChapterContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [openingTried, setOpeningTried] = useState(false);
  const [, setRoundedFontsReady] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [officialOpen, setOfficialOpen] = useState(false);
  const [tocQuery, setTocQuery] = useState('');
  const [waitingLogin, setWaitingLogin] = useState(false);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [dockHidden, setDockHidden] = useState(false);
  const [aiMode, setAiMode] = useState(false);
  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const [aiWholeBook, setAiWholeBook] = useState(false);
  const [aiRange, setAiRange] = useState<{ start?: number; end?: number }>({});
  const [blockSummaries, setBlockSummaries] = useState<Record<string, BlockSummary>>({});
  const [chapterSummary, setChapterSummary] = useState<ChapterSummary | null>(null);
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(() => new Set());
  const [readUids, setReadUids] = useState<Set<number>>(() => new Set());
  const [downloadedUids, setDownloadedUids] = useState<Set<number>>(() => new Set());
  const [summarizedUids, setSummarizedUids] = useState<Set<number>>(() => new Set());
  const downloadedCount = book
    ? book.imported
      ? chapters.length
      : chapters.filter((chapter) => downloadedUids.has(chapter.chapterUid)).length
    : 0;
  const downloadTotal = bookPreload?.total ?? chapters.length;
  const downloadDone = preloading
    ? bookPreload?.done ?? downloadedCount
    : downloadedCount;
  const downloadPercent = downloadTotal
    ? Math.min(100, Math.round((downloadDone / downloadTotal) * 100))
    : 0;
  const downloadComplete = downloadTotal > 0 && downloadDone >= downloadTotal;
  const cache = useRef(new Map<number, ChapterContent>());
  const prefetching = useRef(new Set<number>());
  const scrollRef = useRef<any>(null);
  const pendingScroll = useRef<'start' | 'end'>('start');
  const requestedPosition = useRef<'start' | 'end'>('start');
  const switching = useRef(false);
  const touchStart = useRef({ x: 0, y: 0, at: 0 });
  const metrics = useRef({ y: 0, viewport: 0, content: 0 });
  const wrapperY = useRef(0);
  const footerY = useRef(0);
  const dragStart = useRef({ y: 0, atTop: false, atEnd: false });
  const suppressScrollTrigger = useRef(false);
  const blockRects = useRef(new Map<number, { y: number; height: number }>());
  const lineMetrics = useRef(
    new Map<number, { y: number; height: number; text: string }[]>()
  );
  const currentPosition = useRef<CapturedPosition | null>(null);
  const restoreTarget = useRef<RestoreTarget | null>(null);
  const restorePending = useRef<RestoreTarget | null>(null);
  const positionSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoreReleaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const palette = readerPalettes[settings.reader.theme];
  const readingTop = Math.max(insets.top + 10, settings.reader.marginTop);
  const textWidth = Math.max(
    0,
    width - settings.reader.marginLeft - settings.reader.marginRight
  );
  const summaryTextWidth = Math.max(0, textWidth - 10);
  const bodyFont = readerFontFamily(settings.reader.font, false, settings.reader.customFont);
  const boldFont = readerFontFamily(settings.reader.font, true, settings.reader.customFont);
  const bodyWeight = readerFontWeight(settings.reader.font);
  const boldWeight = readerFontWeight(settings.reader.font, true);
  const paragraphTextStyle = {
    color: palette.soft,
    fontFamily: bodyFont,
    fontWeight: bodyWeight,
    fontSize: settings.reader.fontSize,
    lineHeight: settings.reader.fontSize * settings.reader.lineHeight,
  };

  useEffect(() => {
    if (settings.reader.font !== 'rounded') return;
    let alive = true;
    void Font.loadAsync({
      'YAHRounded-Regular': require('../../../assets/fonts/ResourceHanRoundedCN-Regular.ttf'),
      'YAHRounded-Bold': require('../../../assets/fonts/ResourceHanRoundedCN-Bold.ttf'),
    })
      .then(() => {
        if (alive) setRoundedFontsReady((value) => value + 1);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [settings.reader.font]);

  useEffect(() => {
    if (!id) return;
    if (detail?.book.bookId === id) {
      setOpeningTried(true);
      return;
    }
    let alive = true;
    setOpeningTried(false);
    void loadBook(id).finally(() => {
      if (alive) setOpeningTried(true);
    });
    return () => {
      alive = false;
    };
  }, [detail?.book.bookId, id, loadBook]);

  useEffect(() => {
    if (uid !== undefined || !chapters.length) return;
    const fromParam = Number(chapterParam);
    const target =
      chapters.some((item) => item.chapterUid === fromParam)
        ? fromParam
        : (bookDetail?.progress?.chapterUid ?? chapters[0]?.chapterUid);
    if (target) setUid(target);
  }, [bookDetail?.progress?.chapterUid, chapterParam, chapters, uid]);

  useEffect(() => {
    if (!chapterParam || !chapters.length) return;
    const target = Number(chapterParam);
    if (Number.isFinite(target) && chapters.some((item) => item.chapterUid === target)) {
      setUid(target);
    }
  }, [chapterParam, chapters]);

  const index = chapters.findIndex((item) => item.chapterUid === uid);
  const chapter = index >= 0 ? chapters[index] : undefined;
  const rangeStartIndex = aiRange.start
    ? chapters.findIndex((item) => item.chapterUid === aiRange.start)
    : -1;
  const rangeEndIndex = aiRange.end
    ? chapters.findIndex((item) => item.chapterUid === aiRange.end)
    : -1;
  const chapterInRange =
    !aiRange.start ||
    rangeStartIndex < 0 ||
    rangeEndIndex < 0 ||
    (index >= rangeStartIndex && index <= rangeEndIndex);

  const readBefore = useMemo(() => {
    const set = new Set<number>();
    const currentIndex = chapters.findIndex((item) => item.chapterUid === uid);
    for (let i = 0; i < currentIndex; i += 1) set.add(chapters[i].chapterUid);
    return set;
  }, [chapters, uid]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    void dbGet<AiBookState>(`ai:${id}`).then((state) => {
      if (!alive || !state?.enabled) return;
      setAiMode(true);
      setAiRange({ start: state.startChapterUid, end: state.endChapterUid });
    });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (!tocOpen || !book) return;
    let alive = true;
    const bookId = book.bookId;
    const prefix = `chapter:${bookId}:`;
    const summaryPrefix = `cs:${bookId}:`;
    void Promise.all([
      dbGet<number[]>(`read:${bookId}`),
      dbKeys(prefix),
      dbKeys(summaryPrefix),
    ]).then(([read, keys, summaryKeys]) => {
      if (!alive) return;
      setReadUids(new Set(read ?? []));
      const downloaded = new Set<number>();
      for (const key of keys) {
        const value = Number(key.slice(prefix.length));
        if (Number.isFinite(value)) downloaded.add(value);
      }
      for (const value of cache.current.keys()) downloaded.add(value);
      setDownloadedUids(downloaded);
      const summarized = new Set<number>();
      for (const key of summaryKeys) {
        const value = Number(key.slice(summaryPrefix.length));
        if (Number.isFinite(value)) summarized.add(value);
      }
      setSummarizedUids(summarized);
    });
    return () => {
      alive = false;
    };
  }, [
    book?.bookId,
    preloadState?.done,
    tocOpen,
    aiSummary.doneChapters,
    aiSummary.running,
  ]);

  const persistPositionNow = useCallback(() => {
    if (positionSaveTimer.current) {
      clearTimeout(positionSaveTimer.current);
      positionSaveTimer.current = null;
    }
    const position = currentPosition.current;
    if (!position) return;
    const key = `position:${position.bookId}:${position.chapterUid}`;
    if (position.blockIndex < 0) {
      void dbDelete(key);
      return;
    }
    void dbSet(key, {
      blockIndex: position.blockIndex,
      lineIndex: position.lineIndex,
      lineCount: position.lineCount,
      charOffset: position.charOffset,
      updatedAt: Date.now(),
    } satisfies SavedPosition);
  }, []);

  const schedulePositionSave = useCallback(() => {
    if (positionSaveTimer.current) return;
    positionSaveTimer.current = setTimeout(() => {
      positionSaveTimer.current = null;
      persistPositionNow();
    }, 900);
  }, [persistPositionNow]);

  const resetReadingMetrics = () => {
    blockRects.current.clear();
    lineMetrics.current.clear();
    currentPosition.current = null;
  };

  const capturePosition = () => {
    if (restorePending.current) return;
    const bookId = book?.bookId;
    const chapterUid = content?.chapterUid;
    if (!bookId || chapterUid === undefined) return;
    if (wrapperY.current <= 0) return;
    const viewportTop = metrics.current.y + readingTop - wrapperY.current;
    if (viewportTop <= 0) {
      currentPosition.current = {
        bookId,
        chapterUid,
        blockIndex: -1,
        lineIndex: 0,
        lineCount: 0,
        charOffset: 0,
      };
      schedulePositionSave();
      return;
    }
    let topBlock = -1;
    let topRect: { y: number; height: number } | null = null;
    let bestY = Number.POSITIVE_INFINITY;
    for (const [blockIndex, rect] of blockRects.current) {
      if (rect.y + rect.height > viewportTop && rect.y < bestY) {
        bestY = rect.y;
        topBlock = blockIndex;
        topRect = rect;
      }
    }
    if (!topRect) {
      currentPosition.current = {
        bookId,
        chapterUid,
        blockIndex: -1,
        lineIndex: 0,
        lineCount: 0,
        charOffset: 0,
      };
      schedulePositionSave();
      return;
    }
    const localTop = viewportTop - topRect.y;
    const lines = lineMetrics.current.get(topBlock);
    if (lines?.length) {
      let lineIndex = 0;
      for (let i = 0; i < lines.length; i += 1) {
        if (localTop < lines[i].y + lines[i].height) {
          lineIndex = i;
          break;
        }
        lineIndex = i;
      }
      let charOffset = 0;
      for (let i = 0; i < lineIndex; i += 1) charOffset += lines[i].text.length;
      currentPosition.current = {
        bookId,
        chapterUid,
        blockIndex: topBlock,
        lineIndex,
        lineCount: lines.length,
        charOffset,
      };
    } else {
      currentPosition.current = {
        bookId,
        chapterUid,
        blockIndex: topBlock,
        lineIndex: 0,
        lineCount: 0,
        charOffset: 0,
      };
    }
    schedulePositionSave();
  };

  const tryRestorePosition = () => {
    const target = restorePending.current;
    if (!target) return;
    if (wrapperY.current <= 0) return;
    const rect = blockRects.current.get(target.blockIndex);
    if (!rect) return;
    let lineY = 0;
    const lines = lineMetrics.current.get(target.blockIndex);
    if (lines?.length) {
      if (target.lineCount === lines.length && target.lineIndex < lines.length) {
        lineY = lines[target.lineIndex].y;
      } else {
        let offset = 0;
        let index = 0;
        for (let i = 0; i < lines.length; i += 1) {
          const next = offset + lines[i].text.length;
          if (next > target.charOffset) {
            index = i;
            break;
          }
          offset = next;
          index = i;
        }
        lineY = lines[index].y;
      }
    } else if (target.lineCount > 0) {
      return;
    }
    restorePending.current = null;
    if (restoreReleaseTimer.current) clearTimeout(restoreReleaseTimer.current);
    suppressScrollTrigger.current = true;
    const y = Math.max(0, wrapperY.current + rect.y + lineY - readingTop);
    scrollRef.current?.scrollTo({ y, animated: false });
    restoreReleaseTimer.current = setTimeout(() => {
      suppressScrollTrigger.current = false;
    }, 500);
  };

  const selectChapter = (target: number, position: 'start' | 'end' = 'start') => {
    if (switching.current || loading) return;
    if (uid === target) return;
    persistPositionNow();
    requestedPosition.current = position;
    switching.current = true;
    setTocOpen(false);
    setUid(target);
  };

  const goPrevious = () => {
    const previous = chapters[index - 1];
    if (previous) selectChapter(previous.chapterUid, 'end');
  };

  const toggleDock = () => setDockHidden((value) => !value);

  const exitAiMode = () => {
    setAiMode(false);
    setExpandedBlocks(new Set());
    if (aiSummary.running && aiSummary.bookId === book?.bookId) cancelAiSummary();
    if (book?.bookId) {
      void dbSet(`ai:${book.bookId}`, {
        enabled: false,
        startChapterUid: aiRange.start,
        endChapterUid: aiRange.end,
        updatedAt: Date.now(),
      } satisfies AiBookState);
    }
  };

  const endVisible = () => {
    const m = metrics.current;
    if (!m.content || !m.viewport) return false;
    const footerTop = wrapperY.current + footerY.current;
    const threshold = footerTop > 0 ? footerTop - 16 : m.content - 240;
    return m.y + m.viewport >= threshold;
  };

  const goNext = () => {
    if (suppressScrollTrigger.current) return;
    if (!endVisible()) return;
    const next = chapters[index + 1];
    if (next) selectChapter(next.chapterUid, 'start');
  };

  const onScrollBeginDrag = () => {
    const m = metrics.current;
    dragStart.current = { y: m.y, atTop: m.y <= 1, atEnd: endVisible() };
  };

  const onScrollEndDrag = (event: any) => {
    persistPositionNow();
    const m = metrics.current;
    const start = dragStart.current;
    const velocityY = event?.nativeEvent?.velocity?.y ?? 0;
    if (start.atTop && m.y <= 1) {
      if (start.atEnd && velocityY < -80) {
        goNext();
        return;
      }
      goPrevious();
      return;
    }
    if (start.atEnd && m.y >= start.y - 16) goNext();
  };

  const onPullRefresh = () => {
    const previous = chapters[index - 1];
    if (!previous || loading || switching.current) return;
    setPullRefreshing(true);
    selectChapter(previous.chapterUid, 'end');
  };

  useEffect(() => {
    if (!pullRefreshing) return;
    const timer = setTimeout(() => setPullRefreshing(false), 6000);
    return () => clearTimeout(timer);
  }, [pullRefreshing]);

  useEffect(() => {
    setPullRefreshing(false);
  }, [content]);

  const topPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy < -8) return;
          const previous = chapters[index - 1];
          if (previous) selectChapter(previous.chapterUid, 'end');
        },
      }),
    [chapters, index, loading, uid]
  );

  const footerPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 8) return;
          const next = chapters[index + 1];
          if (next) selectChapter(next.chapterUid, 'start');
        },
      }),
    [chapters, index, loading, uid]
  );

  const [appState, setAppState] = useState(AppState.currentState);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      setAppState(next);
      if (next !== 'active') persistPositionNow();
    });
    return () => subscription.remove();
  }, [persistPositionNow]);

  useEffect(
    () => () => {
      persistPositionNow();
    },
    [persistPositionNow]
  );

  const readingActive =
    settings.reading.syncReadingTime &&
    appState === 'active' &&
    !book?.imported &&
    !loading &&
    !error &&
    Boolean(content?.blocks.length) &&
    !tocOpen &&
    !settingsOpen &&
    !officialOpen &&
    !agentOpen;

  const pendingSeconds = useRef(0);
  const reportingSeconds = useRef(false);
  const flushReadingTime = useCallback(async () => {
    const seconds = Math.floor(pendingSeconds.current);
    if (!seconds || reportingSeconds.current || !book?.bookId) return;
    reportingSeconds.current = true;
    pendingSeconds.current -= seconds;
    let accepted = false;
    try {
      accepted = await reportReadingTime(book.bookId, seconds, {
        chapterUid: uid,
        chapterIdx: chapter?.chapterIdx ?? (index >= 0 ? index + 1 : undefined),
        summary: chapter?.title,
      });
    } finally {
      if (!accepted) pendingSeconds.current += seconds;
      reportingSeconds.current = false;
    }
  }, [book?.bookId, chapter?.chapterIdx, chapter?.title, index, reportReadingTime, uid]);

  useEffect(() => {
    if (!readingActive) return;
    const timer = setInterval(() => {
      pendingSeconds.current += 1;
      if (pendingSeconds.current >= 30) void flushReadingTime();
    }, 1000);
    return () => clearInterval(timer);
  }, [flushReadingTime, readingActive]);

  const wasReading = useRef(false);
  useEffect(() => {
    if (wasReading.current && !readingActive) void flushReadingTime();
    wasReading.current = readingActive;
  }, [flushReadingTime, readingActive]);

  const flushReadingTimeRef = useRef(flushReadingTime);
  flushReadingTimeRef.current = flushReadingTime;
  useEffect(
    () => () => {
      void flushReadingTimeRef.current();
    },
    []
  );

  const load = async (target: number, position: 'start' | 'end' = 'start') => {
    if (!book) return;
    pendingScroll.current = position;
    setTocOpen(false);
    setError(false);
    restoreTarget.current = null;
    const saved = await dbGet<SavedPosition>(
      `position:${book.bookId}:${target}`
    ).catch(() => null);
    if (saved) restoreTarget.current = { ...saved, chapterUid: target };
    const cached = cache.current.get(target);
    if (cached) {
      resetReadingMetrics();
      setContent(cached);
      setLoading(false);
      updateReadingProgress(book.bookId, target);
      switching.current = false;
      return;
    }
    resetReadingMetrics();
    setContent(null);
    setLoading(true);
    try {
      const data = await getChapter(book.bookId, target, book.readerLink);
      if (!data.blocks.length) throw new Error('empty chapter');
      cache.current.set(target, data);
      setContent(data);
      updateReadingProgress(book.bookId, target);
    } catch {
      const chapterIndex = chapters.findIndex((item) => item.chapterUid === target);
      const imported =
        chapterIndex >= 0
          ? await readImportedChapter(book.bookId, chapterIndex, 40_000).catch(() => null)
          : null;
      if (imported?.text) {
        const blocks: ChapterBlock[] = segmentChapter(
          imported.text
            .split(/\n{2,}/)
            .map((text) => text.trim())
            .filter(Boolean)
            .map((text) => ({ type: 'p' as const, text }))
        );
        const data: ChapterContent = { bookId: book.bookId, chapterUid: target, blocks };
        cache.current.set(target, data);
        setContent(data);
        updateReadingProgress(book.bookId, target);
      } else {
        setError(true);
      }
    } finally {
      setLoading(false);
      switching.current = false;
      const targetIndex = chapters.findIndex((item) => item.chapterUid === target);
      if (book && targetIndex >= 0) {
        const nearby = [
          targetIndex + 1,
          targetIndex + 2,
          targetIndex + 3,
          targetIndex - 1,
        ];
        let order = 0;
        for (const index of nearby) {
          const item = chapters[index];
          if (!item) continue;
          if (
            cache.current.has(item.chapterUid) ||
            prefetching.current.has(item.chapterUid)
          ) {
            continue;
          }
          prefetching.current.add(item.chapterUid);
          const delayMs = 650 + order * 400;
          order += 1;
          setTimeout(() => {
            void getChapter(book.bookId, item.chapterUid, book.readerLink)
              .then((data) => {
                if (data.blocks.length) cache.current.set(item.chapterUid, data);
              })
              .catch(() => undefined)
              .finally(() => prefetching.current.delete(item.chapterUid));
          }, delayMs);
        }
      }
    }
  };

  useEffect(() => {
    if (uid === undefined) return;
    const position = requestedPosition.current;
    requestedPosition.current = 'start';
    void load(uid, position);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  useEffect(() => {
    if (!content) return;
    const position = pendingScroll.current;
    pendingScroll.current = 'start';
    if (restoreReleaseTimer.current) {
      clearTimeout(restoreReleaseTimer.current);
      restoreReleaseTimer.current = null;
    }
    suppressScrollTrigger.current = true;

    const target = restoreTarget.current;
    restoreTarget.current = null;
    restorePending.current =
      target && target.chapterUid === content.chapterUid ? target : null;

    let initialTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let releaseTimer: ReturnType<typeof setTimeout> | null = null;

    const fallback = () => {
      if (position === 'end') {
        scrollRef.current?.scrollToEnd({ animated: false });
      } else {
        scrollRef.current?.scrollTo({ y: 0, animated: false });
      }
    };

    if (restorePending.current) {
      initialTimer = setTimeout(() => tryRestorePosition(), 80);
      fallbackTimer = setTimeout(() => {
        if (!restorePending.current) return;
        restorePending.current = null;
        fallback();
        releaseTimer = setTimeout(() => {
          suppressScrollTrigger.current = false;
        }, 450);
      }, 1600);
    } else {
      initialTimer = setTimeout(fallback, 60);
      releaseTimer = setTimeout(() => {
        suppressScrollTrigger.current = false;
      }, 450);
    }

    return () => {
      if (initialTimer) clearTimeout(initialTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (releaseTimer) clearTimeout(releaseTimer);
    };
  }, [content]);

  useEffect(() => {
    if (!aiMode || !book || !content) {
      setBlockSummaries({});
      setChapterSummary(null);
      return;
    }
    let alive = true;
    const chapterUid = content.chapterUid;
    const targets = content.blocks.filter(
      (block) => isSummaryTarget(block) && block.blockId
    );
    void Promise.all([
      dbGet<ChapterSummary>(`cs:${book.bookId}:${chapterUid}`),
      Promise.all(
        targets.map(async (block) => {
          const summary = await dbGet<BlockSummary>(
            `bs:${book.bookId}:${chapterUid}:${block.blockId}`
          );
          return summary && summary.blockHash === block.blockHash
            ? ([block.blockId as string, summary] as const)
            : null;
        })
      ),
    ]).then(([chapter, entries]) => {
      if (!alive) return;
      const map: Record<string, BlockSummary> = {};
      for (const entry of entries) {
        if (entry) map[entry[0]] = entry[1];
      }
      setChapterSummary(chapter);
      setBlockSummaries(map);
    });
    return () => {
      alive = false;
    };
  }, [aiMode, book?.bookId, content, aiSummary.doneBlocks, aiSummary.doneChapters]);

  useEffect(() => {
    setExpandedBlocks(new Set());
  }, [content?.chapterUid, aiMode]);

  const onScroll = (event: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    metrics.current = {
      y: contentOffset.y,
      viewport: layoutMeasurement.height,
      content: contentSize.height,
    };
    capturePosition();
  };

  const onTouchStart = (event: any) => {
    touchStart.current = {
      x: event.nativeEvent.pageX,
      y: event.nativeEvent.pageY,
      at: Date.now(),
    };
  };

  const onTouchEnd = (event: any) => {
    const start = touchStart.current;
    if (!start.at || Date.now() - start.at > 1500) return;
    const dy = event.nativeEvent.pageY - start.y;
    const dx = event.nativeEvent.pageX - start.x;
    if (Math.abs(dy) < 48 || Math.abs(dx) > Math.abs(dy) * 1.4) return;
    if (dy < 0) {
      goNext();
      return;
    }
    if (metrics.current.y <= 24) goPrevious();
  };

  useEffect(() => {
    if (waitingLogin && !showLogin && status.loggedIn && uid !== undefined) {
      setWaitingLogin(false);
      void load(uid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLogin, status.loggedIn, waitingLogin]);

  const blocks = content?.blocks ?? [];
  const chapterTitle = chapter ? chapter.title.replace(/\s+/g, '') : '';
  const skipHeadingIndex = blocks.findIndex((block, blockIndex) => {
    if (blockIndex > 2) return false;
    if (!chapterTitle) return false;
    if (block.type !== 'h1' && block.type !== 'h2' && block.type !== 'h3') return false;
    return (block.text ?? '').replace(/\s+/g, '') === chapterTitle;
  });

  const filteredChapters = useMemo(() => {
    const needle = tocQuery.trim().toLowerCase();
    if (!needle) return chapters;
    return chapters.filter((item) => item.title.toLowerCase().includes(needle));
  }, [chapters, tocQuery]);

  if (!bookDetail) {
    const failed = openingTried && !detailLoading;
    return (
      <View style={[styles.loading, { paddingTop: insets.top }]}>
        <View style={[styles.openingTop, { top: insets.top + 8 }]}>
          <IconButton icon={ArrowLeft} onPress={() => router.back()} color={colors.dim} />
        </View>
        {shelfBook ? <Cover book={shelfBook} size="md" /> : null}
        <Text style={styles.openingTitle}>{shelfBook?.title ?? '正在打开…'}</Text>
        {failed ? (
          <>
            <Text style={styles.openingHint}>加载失败，点重试</Text>
            <IconButton
              icon={RefreshCw}
              onPress={() => id && void loadBook(id, true)}
              color={colors.accentDeep}
            />
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.openingHint}>正在加载书籍…</Text>
          </>
        )}
      </View>
    );
  }

  if (!book || !chapters.length) {
    return (
      <View style={[styles.loading, { paddingTop: insets.top }]}>
        <View style={[styles.openingTop, { top: insets.top + 8 }]}>
          <IconButton icon={ArrowLeft} onPress={() => router.back()} color={colors.dim} />
        </View>
        {shelfBook ? <Cover book={shelfBook} size="md" /> : null}
        <Text style={styles.openingTitle}>{book?.title ?? shelfBook?.title ?? '没有找到这本书'}</Text>
        <Text style={styles.openingHint}>没有找到章节，点重试</Text>
        <IconButton
          icon={RefreshCw}
          onPress={() => id && void loadBook(id, true)}
          color={colors.accentDeep}
        />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: palette.paper }]}>
      <StatusBar style={settings.reader.theme === 'night' ? 'light' : 'dark'} />
      {aiSummary.running && aiSummary.bookId === book.bookId ? (
        <View style={[styles.summaryProgress, { top: insets.top }]}>
          <View
            style={[
              styles.summaryProgressFill,
              {
                backgroundColor: colors.accent,
                width: `${
                  aiSummary.totalBlocks
                    ? Math.min(100, (aiSummary.doneBlocks / aiSummary.totalBlocks) * 100)
                    : Math.min(
                        100,
                        (aiSummary.doneChapters / Math.max(1, aiSummary.totalChapters)) * 100
                      )
                }%`,
              },
            ]}
          />
        </View>
      ) : null}
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.page,
          {
            paddingTop: Math.max(insets.top + 10, settings.reader.marginTop),
            paddingBottom: Math.max(insets.bottom + 124, settings.reader.marginBottom + 104),
            paddingLeft: settings.reader.marginLeft,
            paddingRight: settings.reader.marginRight,
          },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={onScrollEndDrag}
        onMomentumScrollEnd={persistPositionNow}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={palette.paper}
            progressViewOffset={insets.top + 6}
          />
        }
        onContentSizeChange={(_width, height) => {
          metrics.current.content = height;
        }}
        onLayout={(event) => {
          metrics.current.viewport = event.nativeEvent.layout.height;
        }}>
        {index > 0 ? (
          <View
            style={styles.chapterTop}
            {...topPanResponder.panHandlers}>
            <Text
              style={[styles.chapterTip, { color: palette.faint }]}>
              下拉或点这里回到上一章
            </Text>
          </View>
        ) : null}
        {chapter ? (
          <Pressable onPress={toggleDock}>
            <Text
              style={[
                styles.chapterTitle,
                {
                  color: palette.text,
                  fontFamily: boldFont,
                  fontWeight: boldWeight,
                  fontSize: Math.min(28, settings.reader.fontSize + 8),
                },
              ]}>
              {chapter.title}
            </Text>
          </Pressable>
        ) : null}

        {aiMode && !loading && !error && chapterInRange && chapterSummary ? (
          <View style={[styles.paragraph, styles.summaryRow]}>
            <View style={[styles.summaryRule, { backgroundColor: palette.faint }]} />
            <View style={styles.summaryBody}>
              {settings.reader.textAlign === 'justify' ? (
                <JustifiedParagraph
                  text={chapterSummary.overview}
                  width={summaryTextWidth}
                  textStyle={paragraphTextStyle}
                />
              ) : (
                <Text
                  style={[
                    paragraphTextStyle,
                    { textAlign: settings.reader.textAlign },
                  ]}>
                  {chapterSummary.overview}
                </Text>
              )}
            </View>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.center}>
            <Text style={[styles.loadingText, { color: palette.faint }]}>
              正在加载正文…
            </Text>
          </View>
        ) : error ? (
          <View style={styles.centerColumn}>
            <Text style={[styles.loadingText, { color: palette.soft }]}>
              这一章加载失败
            </Text>
            <View style={styles.centerIcons}>
              <IconButton
                icon={RefreshCw}
                onPress={() => uid !== undefined && void load(uid)}
                color={colors.accentDeep}
                size={20}
              />
              <IconButton
                icon={QrCode}
                onPress={() => {
                  setWaitingLogin(true);
                  relogin();
                }}
                color={colors.accentDeep}
                size={20}
              />
              <IconButton
                icon={ExternalLink}
                onPress={() => setOfficialOpen(true)}
                color={colors.accentDeep}
                size={20}
              />
            </View>
          </View>
        ) : (
          <Pressable
            onPress={aiMode ? undefined : toggleDock}
            onLayout={(event) => {
              wrapperY.current = event.nativeEvent.layout.y;
              tryRestorePosition();
            }}>
            {blocks.map((block, blockIndex) => {
              if (blockIndex === skipHeadingIndex) return null;
              if (block.type === 'img') {
                return block.src ? (
                  <Image
                    key={`${blockIndex}-${block.src}`}
                    source={{ uri: block.src }}
                    style={styles.image}
                    contentFit="contain"
                    transition={100}
                    onLayout={(event) => {
                      blockRects.current.set(blockIndex, {
                        y: event.nativeEvent.layout.y,
                        height: event.nativeEvent.layout.height,
                      });
                      tryRestorePosition();
                    }}
                  />
                ) : null;
              }
              const text = block.text ?? '';
              if (!text) return null;
              if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
                const size =
                  block.type === 'h1'
                    ? settings.reader.fontSize + 4
                    : block.type === 'h2'
                      ? settings.reader.fontSize + 2
                      : settings.reader.fontSize + 0.5;
                return (
                  <Text
                    key={blockIndex}
                    onLayout={(event) => {
                      blockRects.current.set(blockIndex, {
                        y: event.nativeEvent.layout.y,
                        height: event.nativeEvent.layout.height,
                      });
                      tryRestorePosition();
                    }}
                    onTextLayout={(event) => {
                      lineMetrics.current.set(blockIndex, event.nativeEvent.lines);
                      tryRestorePosition();
                    }}
                    style={[
                      styles.heading,
                      {
                        color: palette.text,
                        fontFamily: boldFont,
                        fontWeight: boldWeight,
                        fontSize: size,
                        lineHeight: size * 1.5,
                      },
                    ]}>
                    {text}
                  </Text>
                );
              }
              const paragraphLayout = (event: any) => {
                blockRects.current.set(blockIndex, {
                  y: event.nativeEvent.layout.y,
                  height: event.nativeEvent.layout.height,
                });
                tryRestorePosition();
              };
              const blockKey = block.blockId ?? String(blockIndex);
              if (aiMode && chapterInRange && isSummaryTarget(block)) {
                const summary = blockSummaries[blockKey];
                if (summary?.gist) {
                  const expanded = expandedBlocks.has(blockKey);
                  const toggleExpanded = () => {
                    setExpandedBlocks((previous) => {
                      const next = new Set(previous);
                      if (next.has(blockKey)) next.delete(blockKey);
                      else next.add(blockKey);
                      return next;
                    });
                  };
                  const renderParagraph = (value: string, availableWidth: number) =>
                    settings.reader.textAlign === 'justify' ? (
                      <JustifiedParagraph
                        text={value}
                        width={availableWidth}
                        textStyle={paragraphTextStyle}
                        onLines={(lines) => {
                          lineMetrics.current.set(blockIndex, lines);
                          tryRestorePosition();
                        }}
                      />
                    ) : (
                      <Text
                        onTextLayout={(event) => {
                          lineMetrics.current.set(blockIndex, event.nativeEvent.lines);
                          tryRestorePosition();
                        }}
                        style={[
                          paragraphTextStyle,
                          { textAlign: settings.reader.textAlign },
                        ]}>
                        {value}
                      </Text>
                    );
                  return (
                    <Pressable
                      key={blockIndex}
                      onPress={toggleExpanded}
                      onLayout={paragraphLayout}
                      style={styles.paragraph}>
                      {expanded ? (
                        renderParagraph(text, textWidth)
                      ) : (
                        <View style={styles.summaryRow}>
                          <View
                            style={[
                              styles.summaryRule,
                              { backgroundColor: palette.faint },
                            ]}
                          />
                          <View style={styles.summaryBody}>
                            {renderParagraph(summary.gist, summaryTextWidth)}
                          </View>
                        </View>
                      )}
                    </Pressable>
                  );
                }
              }
              if (settings.reader.textAlign === 'justify') {
                return (
                  <JustifiedParagraph
                    key={blockIndex}
                    text={text}
                    width={textWidth}
                    textStyle={paragraphTextStyle}
                    containerStyle={styles.paragraph}
                    onLayout={paragraphLayout}
                    onLines={(lines) => {
                      lineMetrics.current.set(blockIndex, lines);
                      tryRestorePosition();
                    }}
                  />
                );
              }
              return (
                <Text
                  key={blockIndex}
                  onLayout={paragraphLayout}
                  onTextLayout={(event) => {
                    lineMetrics.current.set(blockIndex, event.nativeEvent.lines);
                    tryRestorePosition();
                  }}
                  style={[
                    styles.paragraph,
                    paragraphTextStyle,
                    { textAlign: settings.reader.textAlign },
                  ]}>
                  {text}
                </Text>
              );
            })}
            {!blocks.length ? (
              <Text style={[styles.empty, { color: palette.faint }]}>—</Text>
            ) : null}
            <View
              style={styles.chapterEnd}
              onLayout={(event) => {
                footerY.current = event.nativeEvent.layout.y;
              }}
              {...(index >= 0 && index < chapters.length - 1
                ? footerPanResponder.panHandlers
                : {})}>
              <Text style={[styles.chapterTip, { color: palette.faint }]}>
                {index >= 0 && index < chapters.length - 1
                  ? '点这里或上滑进入下一章'
                  : '已是最后一章'}
              </Text>
            </View>
          </Pressable>
        )}
      </ScrollView>

      {loading ? (
        <View
          pointerEvents="none"
          style={[styles.loadPillLayer, { top: insets.top + 10 }]}>
          <View
            style={[
              styles.loadPill,
              { backgroundColor: palette.paper, borderColor: palette.line },
            ]}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text
              numberOfLines={1}
              style={[styles.loadPillText, { color: palette.soft }]}>
              {chapter
                ? `正在加载 ${index + 1}/${chapters.length} · ${chapter.title}`
                : '正在加载章节…'}
            </Text>
          </View>
        </View>
      ) : null}

      {preloadState?.bookId === book.bookId && preloadState.running ? (
        <View
          pointerEvents="none"
          style={[
            styles.preloadLayer,
            { bottom: Math.max(insets.bottom + 8, 28) + 78 },
          ]}>
          <View
            style={[
              styles.preloadPill,
              { backgroundColor: palette.paper, borderColor: palette.line },
            ]}>
            <Text style={[styles.preloadText, { color: palette.soft }]}>
              正在预加载{' '}
              {preloadState.total
                ? Math.round((preloadState.done / preloadState.total) * 100)
                : 0}
              % · {preloadState.done}/{preloadState.total} 章
            </Text>
          </View>
        </View>
      ) : null}

      {dockHidden ? null : (
        <View
          pointerEvents="box-none"
          style={[styles.dockLayer, { paddingBottom: Math.max(insets.bottom + 8, 28) }]}>
          <View
            style={[
              styles.dock,
              { backgroundColor: palette.paper, borderColor: palette.line },
            ]}>
            <IconButton
              icon={ArrowLeft}
              onPress={() => router.back()}
              color={palette.text}
              size={21}
              style={styles.dockButton}
            />
            <IconButton
              icon={Sparkles}
              onPress={() => {
                void openAgent(book.bookId).then(() => router.push('/agent'));
              }}
              color={palette.text}
              size={21}
              style={styles.dockButton}
            />
            <IconButton
              icon={Wand2}
              onPress={() => {
                setAiWholeBook(false);
                setAiSheetOpen(true);
              }}
              color={aiMode ? colors.accentDeep : palette.text}
              size={20}
              style={styles.dockButton}
            />
            <IconButton
              icon={List}
              onPress={() => setTocOpen(true)}
              color={palette.text}
              size={21}
              style={styles.dockButton}
            />
            <IconButton
              icon={Type}
              onPress={() => setSettingsOpen(true)}
              color={palette.text}
              size={21}
              style={styles.dockButton}
            />
            <IconButton
              icon={ExternalLink}
              onPress={() => setOfficialOpen(true)}
              color={palette.text}
              size={19}
              style={styles.dockButton}
            />
            {!book.imported ? (
              <IconButton
                icon={preloading ? X : Download}
                onPress={() => {
                  if (preloading) {
                    cancelPreload();
                  } else {
                    void preloadBook(book.bookId);
                  }
                }}
                color={preloading ? colors.accentDeep : palette.text}
                size={20}
                style={styles.dockButton}
              />
            ) : null}
          </View>
        </View>
      )}

      <SheetModal
        visible={tocOpen}
        onClose={() => setTocOpen(false)}
        height={height * 0.84}
        padded={false}
        showGrabber={false}>
        <View style={styles.toc}>
          <View style={styles.tocActions}>
            {!book.imported ? (
              <Pressable
                disabled={downloadComplete}
                onPress={() => {
                  if (downloadComplete) return;
                  if (preloading) {
                    cancelPreload();
                  } else {
                    void preloadBook(book.bookId);
                  }
                }}
                style={({ pressed }) => [
                  styles.tocAction,
                  downloadComplete ? styles.tocActionDone : null,
                  pressed ? styles.pressed : null,
                ]}>
                {preloading ? (
                  <ActivityIndicator size="small" color={colors.accentDeep} />
                ) : downloadComplete ? (
                  <Check size={13} color={colors.accentDeep} strokeWidth={2} />
                ) : (
                  <Download size={13} color={colors.accentDeep} strokeWidth={1.9} />
                )}
                <Text style={styles.tocActionText}>
                  {preloading
                    ? `取消下载 ${downloadPercent}%`
                    : downloadComplete
                      ? '下载完 100%'
                      : `下载全书 ${downloadPercent}%`}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => {
                setTocOpen(false);
                setAiWholeBook(true);
                setAiSheetOpen(true);
              }}
              style={({ pressed }) => [
                styles.tocAction,
                pressed ? styles.pressed : null,
              ]}>
              <Sparkles size={13} color={colors.accentDeep} strokeWidth={1.9} />
              <Text style={styles.tocActionText}>
                {aiSummary.running && aiSummary.bookId === book.bookId
                  ? `摘要中 ${aiSummary.doneChapters}/${aiSummary.totalChapters}`
                  : '摘要全书'}
              </Text>
            </Pressable>
          </View>
          {!book.imported ? (
            <View style={styles.downloadStatus}>
              <View style={styles.downloadTrack}>
                <View
                  style={[
                    styles.downloadFill,
                    { width: `${downloadPercent}%` },
                  ]}
                />
              </View>
              <Text style={styles.downloadStatusText}>
                {downloadComplete
                  ? '下载完'
                  : preloading
                    ? `下载中 ${downloadPercent}%`
                    : `已下载 ${downloadPercent}%`}
                {' · '}
                {downloadDone}/{downloadTotal} 章
              </Text>
            </View>
          ) : null}
          <View style={styles.tocSearch}>
            <Search size={14} color={colors.faint} strokeWidth={1.8} />
            <TextInput
              value={tocQuery}
              onChangeText={setTocQuery}
              style={styles.tocInput}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              placeholder="搜索章节"
              placeholderTextColor={colors.faint}
            />
          </View>
          <FlatList
            data={filteredChapters}
            keyExtractor={(item) => String(item.chapterUid)}
            style={styles.tocList}
            contentContainerStyle={{ paddingBottom: 28 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            renderItem={({ item }) => {
              const active = item.chapterUid === uid;
              const read =
                active || readBefore.has(item.chapterUid) || readUids.has(item.chapterUid);
              const downloaded = book.imported || downloadedUids.has(item.chapterUid);
              const summarized = summarizedUids.has(item.chapterUid);
              const level = Math.max(1, Math.min(4, item.level || 1));
              const titleSize =
                level === 1 ? 14.5 : Math.max(12.5, 13.5 - (level - 2) * 0.6);
              return (
                <Pressable
                  onPress={() => {
                    setTocOpen(false);
                    selectChapter(item.chapterUid);
                  }}
                  style={({ pressed }) => [
                    styles.tocRow,
                    pressed ? styles.pressed : null,
                  ]}>
                  {Array.from({ length: level }, (_, guideIndex) => (
                    <View
                      key={`guide-${guideIndex}`}
                      style={[styles.tocGuide, { left: 8 + guideIndex * 18 }]}
                    />
                  ))}
                  <View
                    style={[
                      styles.tocDot,
                      {
                        left: 8 + (level - 1) * 18 - (active ? 4.5 : 3.5),
                        top: active ? 17 : 18,
                      },
                      read ? styles.tocDotRead : null,
                      active ? styles.tocDotActive : null,
                    ]}
                  />
                  <View style={[styles.tocText, { paddingLeft: 20 + (level - 1) * 18 }]}>
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.tocTitle,
                        {
                          fontSize: titleSize,
                          lineHeight: titleSize * 1.55,
                          fontFamily:
                            level === 1 || active ? fonts.bold : fonts.regular,
                          color: active
                            ? colors.accentDeep
                            : read
                              ? colors.dim
                              : level === 1
                                ? colors.text
                                : colors.textSoft,
                        },
                      ]}>
                      {item.title}
                    </Text>
                    <View style={styles.tocMeta}>
                      <Text
                        style={[
                          styles.tocMetaText,
                          active
                            ? styles.tocMetaActive
                            : read
                              ? styles.tocMetaRead
                              : null,
                        ]}>
                        {active ? '在读' : read ? '读过' : '未读'}
                      </Text>
                      <View style={styles.tocMetaDot} />
                      <Text
                        style={[
                          styles.tocMetaText,
                          downloaded ? styles.tocMetaDownloaded : null,
                        ]}>
                        {downloaded ? '已下载' : '未下载'}
                      </Text>
                      <View style={styles.tocMetaDot} />
                      <Text
                        style={[
                          styles.tocMetaText,
                          summarized ? styles.tocMetaSummarized : null,
                        ]}>
                        {summarized ? '已摘要' : '未摘要'}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            }}
          />
        </View>
      </SheetModal>

      <AiSummarySheet
        visible={aiSheetOpen}
        onClose={() => setAiSheetOpen(false)}
        bookId={book.bookId}
        chapters={chapters}
        currentChapterUid={uid}
        modeEnabled={aiMode}
        wholeBook={aiWholeBook}
        imported={book.imported}
        onStarted={(range) => {
          setAiMode(true);
          setAiRange(range);
        }}
        onExitMode={() => {
          setAiSheetOpen(false);
          exitAiMode();
        }}
      />
      <ReaderSettingsSheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <OfficialReader
        visible={officialOpen}
        url={webReaderUrl(book.bookId, book.readerLink)}
        onClose={() => setOfficialOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  summaryProgress: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
    zIndex: 30,
  },
  summaryProgressFill: {
    height: 2,
    borderRadius: 1,
  },
  dockLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 16,
    zIndex: 20,
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#2b211a',
    shadowOpacity: 0.18,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  dockButton: {
    width: 52,
    height: 52,
  },
  preloadLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 21,
  },
  preloadPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#2b211a',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  preloadText: {
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  scroll: {
    flex: 1,
  },
  page: {},
  chapterTitle: {
    lineHeight: 38,
    marginBottom: 26,
  },
  chapterTip: {
    fontFamily: fonts.regular,
    fontSize: 11,
    letterSpacing: 0.2,
    textAlign: 'center',
    alignSelf: 'center',
  },
  chapterTop: {
    paddingTop: 6,
    paddingBottom: 20,
    alignItems: 'center',
  },
  chapterEnd: {
    marginTop: 28,
    marginBottom: 10,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  loadPillLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 16,
    zIndex: 25,
  },
  loadPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#2b211a',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  loadPillText: {
    flexShrink: 1,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  heading: {
    marginTop: 20,
    marginBottom: 12,
  },
  paragraph: {
    marginBottom: 18,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  summaryRule: {
    width: 2,
    borderRadius: 1,
    alignSelf: 'stretch',
  },
  summaryBody: {
    flex: 1,
  },
  image: {
    width: '100%',
    height: 240,
    marginVertical: 12,
  },
  center: {
    minHeight: 320,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  empty: {
    textAlign: 'center',
    marginTop: 80,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  loading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  openingTop: {
    position: 'absolute',
    left: 16,
  },
  openingTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 17,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  openingHint: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12,
    textAlign: 'center',
  },
  loadingText: {
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  centerColumn: {
    minHeight: 320,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  centerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toc: {
    flex: 1,
    paddingHorizontal: spacing.three,
    paddingTop: 18,
  },
  tocActions: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  tocAction: {
    flex: 1,
    minHeight: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    backgroundColor: colors.panel,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tocActionText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 10,
  },
  tocActionDone: {
    opacity: 0.72,
  },
  downloadStatus: {
    gap: 4,
    marginTop: -4,
    marginBottom: 10,
  },
  downloadTrack: {
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  downloadFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  downloadStatusText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
  },
  tocSearch: {
    minHeight: 40,
    borderRadius: 20,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    marginBottom: 14,
  },
  tocInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  tocList: {
    flex: 1,
  },
  tocRow: {
    flexDirection: 'row',
    minHeight: 54,
    paddingVertical: 11,
    paddingRight: 4,
  },
  tocGuide: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
  },
  tocDot: {
    position: 'absolute',
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.background,
  },
  tocDotRead: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  tocDotActive: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.accentDeep,
    borderColor: colors.accentDeep,
  },
  tocText: {
    flex: 1,
    paddingTop: 1,
  },
  tocTitle: {
    letterSpacing: 0.1,
  },
  tocMeta: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tocMetaText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 0.4,
  },
  tocMetaRead: {
    color: colors.accent,
  },
  tocMetaActive: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
  },
  tocMetaDownloaded: {
    color: colors.toolResult,
  },
  tocMetaSummarized: {
    color: colors.accentDeep,
  },
  tocMetaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    marginHorizontal: 8,
    backgroundColor: colors.lineStrong,
  },
  pressed: {
    opacity: 0.55,
  },
});
