import { Image } from 'expo-image';
import { BlurTargetView } from 'expo-blur';
import * as Font from 'expo-font';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  List,
  QrCode,
  RefreshCw,
  Search,
  Type,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiSummarySheet } from '@/components/AiSummarySheet';
import { OfficialReader } from '@/components/OfficialReader';
import { ReaderSettingsSheet } from '@/components/ReaderSettingsSheet';
import { TopBlur } from '@/components/TopBlur';
import { Cover } from '@/components/Cover';
import { IconButton, SheetModal } from '@/components/ui';
import { webReaderUrl } from '@/lib/chapter';
import {
  downloadedChapterUids,
  partiallySummarizedChapterUids,
  readChapterSummaries,
  summarizedChapterUids,
} from '@/lib/chapterCache';
import { dbDelete, dbGet, dbSet } from '@/lib/db';
import { readImportedChapter } from '@/lib/import';
import { latestReadingSpot } from '@/lib/readingSpot';
import { notifyReadingSpotChanged } from '@/lib/readingSpotEvents';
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
  Chapter,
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
  const { height } = useWindowDimensions();
  const {
    detail,
    detailLoading,
    loadBook,
    getChapter,
    updateReadingProgress,
    reportReadingTime,
    settings,
    agentOpen,
    relogin,
    showLogin,
    status,
    shelf,
    downloads,
    aiSummary,
    cancelAiSummary,
  } = useApp();

  const bookDetail = detail?.book.bookId === id ? detail : null;
  const book = bookDetail?.book;
  const bookDownload = downloads.find((item) => item.bookId === id);
  const shelfBook = shelf?.books.find((item) => item.bookId === id);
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
  const [dockHidden, setDockHidden] = useState(false);
  const [atTop, setAtTop] = useState(true);
  const [atBottom, setAtBottom] = useState(false);
  const dockHiddenRef = useRef(false);
  const atTopRef = useRef(true);
  const atBottomRef = useRef(false);
  const lastScrollYRef = useRef(0);
  const [aiMode, setAiMode] = useState(false);
  const [aiBootReady, setAiBootReady] = useState(false);
  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const [aiWholeBook, setAiWholeBook] = useState(false);
  const [aiRange, setAiRange] = useState<{ start?: number; end?: number }>({});
  const [blockSummaries, setBlockSummaries] = useState<Record<string, BlockSummary>>({});
  const [chapterSummary, setChapterSummary] = useState<ChapterSummary | null>(null);
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(() => new Set());
  const [downloadedUids, setDownloadedUids] = useState<Set<number>>(() => new Set());
  const [summarizedUids, setSummarizedUids] = useState<Set<number>>(() => new Set());
  const [partialUids, setPartialUids] = useState<Set<number>>(() => new Set());
  const cache = useRef(new Map<number, ChapterContent>());
  const prefetching = useRef(new Set<number>());
  const scrollRef = useRef<any>(null);
  const tocListRef = useRef<FlatList<Chapter>>(null);
  const blurTarget = useRef<ViewInstance>(null);
  const aiModeRef = useRef(false);
  const pendingScroll = useRef<'start' | 'end'>('start');
  const requestedPosition = useRef<'start' | 'end'>('start');
  const restoreSavedRef = useRef(true);
  const switching = useRef(false);
  const metrics = useRef({ y: 0, viewport: 0, content: 0 });
  const wrapperY = useRef(0);
  const blockRects = useRef(new Map<number, { y: number; height: number }>());
  const lineMetrics = useRef(
    new Map<number, { y: number; height: number; text: string }[]>()
  );
  const currentPosition = useRef<CapturedPosition | null>(null);
  const restoreTarget = useRef<RestoreTarget | null>(null);
  const restorePending = useRef<RestoreTarget | null>(null);
  const summaryAnchorRef = useRef<{
    blockIndex: number;
    mode: 'top' | 'bottom';
    screenOffset: number;
    expiresAt: number;
  } | null>(null);
  const summaryAnchorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const positionSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const palette = readerPalettes[settings.reader.theme];
  const selectionColor =
    settings.reader.theme === 'night'
      ? 'rgba(210, 138, 85, 0.5)'
      : 'rgba(185, 111, 61, 0.35)';
  const tapTracker = useRef<{ x: number; y: number; at: number } | null>(null);
  const tapHandlers = (onTap?: () => void) => {
    if (!onTap) return {};
    return {
      onTouchStart: (event: GestureResponderEvent) => {
        tapTracker.current = {
          x: event.nativeEvent.pageX,
          y: event.nativeEvent.pageY,
          at: Date.now(),
        };
      },
      onTouchEnd: (event: GestureResponderEvent) => {
        const start = tapTracker.current;
        tapTracker.current = null;
        if (!start) return;
        const dx = Math.abs(event.nativeEvent.pageX - start.x);
        const dy = Math.abs(event.nativeEvent.pageY - start.y);
        if (Date.now() - start.at <= 300 && dx <= 10 && dy <= 10) onTap();
      },
      onTouchCancel: () => {
        tapTracker.current = null;
      },
    };
  };
  const readingTop = Math.max(insets.top + 10, settings.reader.marginTop);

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
      'PageHoundRounded-Regular': require('../../../assets/fonts/ResourceHanRoundedCN-Regular.ttf'),
      'PageHoundRounded-Bold': require('../../../assets/fonts/ResourceHanRoundedCN-Bold.ttf'),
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
    if (uid !== undefined || !chapters.length || !bookDetail) return;
    const fromParam = Number(chapterParam);
    if (chapters.some((item) => item.chapterUid === fromParam)) {
      setUid(fromParam);
      return;
    }
    let alive = true;
    void latestReadingSpot(bookDetail.book.bookId, chapters).then((spot) => {
      if (!alive) return;
      const local =
        spot && chapters.some((item) => item.chapterUid === spot.chapterUid)
          ? spot.chapterUid
          : undefined;
      const target =
        local ?? bookDetail.progress?.chapterUid ?? chapters[0]?.chapterUid;
      if (target) setUid(target);
    });
    return () => {
      alive = false;
    };
  }, [bookDetail, chapterParam, chapters, uid]);

  useEffect(() => {
    if (!chapterParam || !chapters.length) return;
    const target = Number(chapterParam);
    if (Number.isFinite(target) && chapters.some((item) => item.chapterUid === target)) {
      setUid(target);
    }
  }, [chapterParam, chapters]);

  const index = chapters.findIndex((item) => item.chapterUid === uid);
  const canPrevious = index > 0;
  const canNext = index >= 0 && index < chapters.length - 1;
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

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setAiBootReady(false);
    aiModeRef.current = false;
    setAiMode(false);
    setAiRange({});
    setChapterSummary(null);
    setBlockSummaries({});
    void dbGet<AiBookState>(`ai:${id}`).then((state) => {
      if (!alive) return;
      const enabled = Boolean(state?.enabled);
      aiModeRef.current = enabled;
      setAiMode(enabled);
      if (state && (state.startChapterUid !== undefined || state.endChapterUid !== undefined)) {
        setAiRange({
          start: state.startChapterUid,
          end: state.endChapterUid,
        });
      }
      setAiBootReady(true);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (!tocOpen || !book) return;
    let alive = true;
    const bookId = book.bookId;
    void Promise.all([
      downloadedChapterUids(bookId),
      summarizedChapterUids(bookId),
      partiallySummarizedChapterUids(bookId),
    ]).then(([storedDownloaded, storedSummarized, storedPartial]) => {
      if (!alive) return;
      const downloaded = new Set(storedDownloaded);
      for (const value of cache.current.keys()) downloaded.add(value);
      setDownloadedUids(downloaded);
      setSummarizedUids(storedSummarized);
      setPartialUids(storedPartial);
    });
    return () => {
      alive = false;
    };
  }, [
    book?.bookId,
    bookDownload?.done,
    bookDownload?.status,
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
    const updatedAt = Date.now();
    const writes: Promise<void>[] = [];
    if (position.blockIndex < 0) {
      writes.push(dbDelete(key));
    } else {
      writes.push(
        dbSet(key, {
          blockIndex: position.blockIndex,
          lineIndex: position.lineIndex,
          lineCount: position.lineCount,
          charOffset: position.charOffset,
          updatedAt,
        } satisfies SavedPosition)
      );
    }
    writes.push(
      dbSet(`lastpos:${position.bookId}`, {
        chapterUid: position.chapterUid,
        updatedAt,
      })
    );
    void Promise.all(writes).then(() => notifyReadingSpotChanged());
  }, []);

  const schedulePositionSave = useCallback(() => {
    if (positionSaveTimer.current) return;
    positionSaveTimer.current = setTimeout(() => {
      positionSaveTimer.current = null;
      persistPositionNow();
    }, 250);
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
    const y = Math.max(0, wrapperY.current + rect.y + lineY - readingTop);
    scrollRef.current?.scrollTo({ y, animated: false });
  };

  const selectChapter = (
    target: number,
    position: 'start' | 'end' = 'start',
    restoreSaved = true
  ) => {
    if (switching.current || loading) return;
    if (uid === target) return;
    persistPositionNow();
    requestedPosition.current = position;
    restoreSavedRef.current = restoreSaved;
    switching.current = true;
    setTocOpen(false);
    setUid(target);
  };

  const goPrevious = () => {
    const previous = chapters[index - 1];
    if (previous) selectChapter(previous.chapterUid, 'end', false);
  };

  const setDockVisibility = useCallback((hidden: boolean) => {
    if (dockHiddenRef.current === hidden) return;
    dockHiddenRef.current = hidden;
    setDockHidden(hidden);
  }, []);

  const toggleDock = () => {
    if (atTopRef.current || atBottomRef.current) {
      setDockVisibility(false);
      return;
    }
    setDockVisibility(!dockHiddenRef.current);
  };

  const exitAiMode = () => {
    setAiMode(false);
    aiModeRef.current = false;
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

  const setReaderAiMode = (next: boolean) => {
    if (next === aiModeRef.current) return;
    aiModeRef.current = next;
    setAiMode(next);
    setExpandedBlocks(new Set());
    setChapterSummary(null);
    setBlockSummaries({});
    if (book?.bookId) {
      void dbSet(`ai:${book.bookId}`, {
        enabled: next,
        startChapterUid: aiRange.start,
        endChapterUid: aiRange.end,
        updatedAt: Date.now(),
      } satisfies AiBookState);
    }
  };

  const goNext = () => {
    const next = chapters[index + 1];
    if (next) selectChapter(next.chapterUid, 'start', false);
  };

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

  const saveChapterAnchor = (
    bookId: string,
    chapterUid: number,
    blocks: ChapterBlock[],
    position: 'start' | 'end'
  ) => {
    let index = 0;
    if (position === 'end') {
      for (let cursor = blocks.length - 1; cursor >= 0; cursor -= 1) {
        if (blocks[cursor].type !== 'img' && blocks[cursor].text) {
          index = cursor;
          break;
        }
      }
    } else {
      const first = blocks.findIndex(
        (block) => block.type !== 'img' && block.text
      );
      if (first >= 0) index = first;
    }
    currentPosition.current = {
      bookId,
      chapterUid,
      blockIndex: index,
      lineIndex: 0,
      lineCount: 0,
      charOffset: 0,
    };
    persistPositionNow();
  };

  const load = async (target: number, position: 'start' | 'end' = 'start') => {
    const restoreSaved = restoreSavedRef.current;
    restoreSavedRef.current = true;
    if (!book) return;
    pendingScroll.current = position;
    setTocOpen(false);
    setError(false);
    restoreTarget.current = null;
    if (restoreSaved) {
      const saved = await dbGet<SavedPosition>(
        `position:${book.bookId}:${target}`
      ).catch(() => null);
      if (saved) restoreTarget.current = { ...saved, chapterUid: target };
    }
    const applyChapter = async (data: ChapterContent) => {
      if (aiModeRef.current) {
        const summaries = await readChapterSummaries(
          book.bookId,
          data.chapterUid,
          data.blocks
        );
        setChapterSummary(summaries.chapterSummary);
        setBlockSummaries(summaries.blockSummaries);
      } else {
        setChapterSummary(null);
        setBlockSummaries({});
      }
      setContent(data);
    };

    const cached = cache.current.get(target);
    if (cached) {
      resetReadingMetrics();
      await applyChapter(cached);
      setLoading(false);
      updateReadingProgress(book.bookId, target);
      if (!restoreSaved || !restoreTarget.current) {
        saveChapterAnchor(book.bookId, target, cached.blocks, position);
      }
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
      await applyChapter(data);
      updateReadingProgress(book.bookId, target);
      if (!restoreSaved || !restoreTarget.current) {
        saveChapterAnchor(book.bookId, target, data.blocks, position);
      }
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
        await applyChapter(data);
        updateReadingProgress(book.bookId, target);
        if (!restoreSaved || !restoreTarget.current) {
          saveChapterAnchor(book.bookId, target, data.blocks, position);
        }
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
    if (uid === undefined || !aiBootReady) return;
    const position = requestedPosition.current;
    requestedPosition.current = 'start';
    void load(uid, position);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, aiBootReady]);

  useEffect(() => {
    if (!content) return;
    const position = pendingScroll.current;
    pendingScroll.current = 'start';

    const target = restoreTarget.current;
    restoreTarget.current = null;
    restorePending.current =
      target && target.chapterUid === content.chapterUid ? target : null;

    let initialTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let endTimer: ReturnType<typeof setTimeout> | null = null;
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const fallback = () => {
      if (position === 'end') {
        scrollRef.current?.scrollToEnd({ animated: false });
      } else {
        scrollRef.current?.scrollTo({ y: 0, animated: false });
      }
    };

    const syncPosition = () => {
      capturePosition();
      persistPositionNow();
    };

    if (restorePending.current) {
      initialTimer = setTimeout(() => tryRestorePosition(), 80);
      fallbackTimer = setTimeout(() => {
        if (!restorePending.current) return;
        restorePending.current = null;
        fallback();
      }, 1600);
    } else {
      initialTimer = setTimeout(fallback, 60);
      if (position === 'end') {
        endTimer = setTimeout(() => {
          scrollRef.current?.scrollToEnd({ animated: false });
        }, 500);
      }
    }

    syncTimer = setTimeout(syncPosition, position === 'end' ? 1000 : 500);
    retryTimer = setTimeout(syncPosition, 2000);

    return () => {
      if (initialTimer) clearTimeout(initialTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (endTimer) clearTimeout(endTimer);
      if (syncTimer) clearTimeout(syncTimer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [content]);

  useEffect(() => {
    if (!aiMode || !book || !content) {
      setBlockSummaries({});
      setChapterSummary(null);
      return;
    }
    let alive = true;
    void readChapterSummaries(
      book.bookId,
      content.chapterUid,
      content.blocks
    ).then((summaries) => {
      if (!alive) return;
      setChapterSummary(summaries.chapterSummary);
      setBlockSummaries(summaries.blockSummaries);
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
    const y = contentOffset.y;
    metrics.current = {
      y,
      viewport: layoutMeasurement.height,
      content: contentSize.height,
    };
    const maxY = Math.max(0, contentSize.height - layoutMeasurement.height);
    const top = y <= 4;
    const bottom = maxY <= 4 || y >= maxY - 4;
    if (top !== atTopRef.current) {
      atTopRef.current = top;
      setAtTop(top);
    }
    if (bottom !== atBottomRef.current) {
      atBottomRef.current = bottom;
      setAtBottom(bottom);
    }
    if (top || bottom) {
      setDockVisibility(false);
    } else {
      const delta = y - lastScrollYRef.current;
      if (delta > 6) setDockVisibility(true);
      else if (delta < -6) setDockVisibility(false);
    }
    lastScrollYRef.current = y;
    capturePosition();
  };

  useEffect(() => {
    atTopRef.current = true;
    atBottomRef.current = false;
    lastScrollYRef.current = 0;
    setAtTop(true);
    setAtBottom(false);
    setDockVisibility(false);
  }, [content?.chapterUid, setDockVisibility]);

  const beginSummaryToggle = (blockIndex: number, expanding: boolean) => {
    const rect = blockRects.current.get(blockIndex);
    if (!rect || wrapperY.current <= 0) {
      summaryAnchorRef.current = null;
      return;
    }
    const scrollY = metrics.current.y;
    const contentTop = wrapperY.current + rect.y;
    const topScreen = contentTop - scrollY;
    const mode: 'top' | 'bottom' = !expanding && topScreen < 0 ? 'bottom' : 'top';
    const anchor = {
      blockIndex,
      mode,
      screenOffset:
        mode === 'top' ? topScreen : contentTop + rect.height - scrollY,
      expiresAt: Date.now() + 900,
    };
    summaryAnchorRef.current = anchor;
    if (summaryAnchorTimer.current) clearTimeout(summaryAnchorTimer.current);
    summaryAnchorTimer.current = setTimeout(() => {
      if (summaryAnchorRef.current === anchor) summaryAnchorRef.current = null;
    }, 900);
  };

  const applySummaryAnchor = (blockIndex: number, y: number, height: number) => {
    const anchor = summaryAnchorRef.current;
    if (!anchor || anchor.blockIndex !== blockIndex) return;
    if (Date.now() > anchor.expiresAt || wrapperY.current <= 0) {
      summaryAnchorRef.current = null;
      return;
    }
    const contentTop = wrapperY.current + y;
    const targetY =
      anchor.mode === 'top'
        ? contentTop - anchor.screenOffset
        : contentTop + height - anchor.screenOffset;
    const nextY = Math.max(0, targetY);
    if (Math.abs(nextY - metrics.current.y) > 0.5) {
      metrics.current.y = nextY;
      scrollRef.current?.scrollTo({ y: nextY, animated: false });
    }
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

  useEffect(() => {
    if (!tocOpen || tocQuery.trim()) return;
    const currentIndex = filteredChapters.findIndex(
      (item) => item.chapterUid === uid
    );
    if (currentIndex < 0) return;
    const timer = setTimeout(() => {
      tocListRef.current?.scrollToIndex({
        index: currentIndex,
        viewPosition: 0.5,
        animated: false,
      });
    }, 160);
    return () => clearTimeout(timer);
  }, [tocOpen, uid, filteredChapters, tocQuery]);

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
      <BlurTargetView ref={blurTarget} collapsable={false} style={styles.fill}>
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
        onScrollEndDrag={persistPositionNow}
        onMomentumScrollEnd={persistPositionNow}
        onContentSizeChange={(_width, height) => {
          metrics.current.content = height;
        }}
        onLayout={(event) => {
          metrics.current.viewport = event.nativeEvent.layout.height;
        }}>
        {chapter ? (
          <View {...tapHandlers(toggleDock)}>
            <Text
              selectable
              selectionColor={selectionColor}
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
          </View>
        ) : null}

        {aiMode && !loading && !error && chapterInRange && chapterSummary ? (
          <View style={[styles.paragraph, styles.summaryRow]}>
            <View style={[styles.summaryRule, { backgroundColor: palette.faint }]} />
            <View style={styles.summaryBody}>
              <Text
                selectable
                selectionColor={selectionColor}
                style={[
                  paragraphTextStyle,
                  { textAlign: settings.reader.textAlign },
                ]}>
                {chapterSummary.overview}
              </Text>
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
          <View
            onLayout={(event) => {
              wrapperY.current = event.nativeEvent.layout.y;
              tryRestorePosition();
            }}>
            {blocks.map((block, blockIndex) => {
              if (blockIndex === skipHeadingIndex || block.hidden) return null;
              if (block.type === 'img') {
                return block.src ? (
                  <Pressable
                    key={`${blockIndex}-${block.src}`}
                    onPress={aiMode ? undefined : toggleDock}>
                    <Image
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
                  </Pressable>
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
                  <View
                    key={blockIndex}
                    onLayout={(event) => {
                      blockRects.current.set(blockIndex, {
                        y: event.nativeEvent.layout.y,
                        height: event.nativeEvent.layout.height,
                      });
                      tryRestorePosition();
                    }}
                    style={styles.heading}
                    {...tapHandlers(aiMode ? undefined : toggleDock)}>
                    <Text
                      selectable
                      selectionColor={selectionColor}
                      onTextLayout={(event) => {
                        lineMetrics.current.set(blockIndex, event.nativeEvent.lines);
                        tryRestorePosition();
                      }}
                      style={{
                        color: palette.text,
                        fontFamily: boldFont,
                        fontWeight: boldWeight,
                        fontSize: size,
                        lineHeight: size * 1.5,
                      }}>
                      {text}
                    </Text>
                  </View>
                );
              }
              const paragraphLayout = (event: any) => {
                const { y, height } = event.nativeEvent.layout;
                blockRects.current.set(blockIndex, { y, height });
                applySummaryAnchor(blockIndex, y, height);
                tryRestorePosition();
              };
              const blockKey = block.blockId ?? String(blockIndex);
              if (aiMode && chapterInRange && isSummaryTarget(block)) {
                const summary = blockSummaries[blockKey];
                if (summary?.gist) {
                  const expanded = expandedBlocks.has(blockKey);
                  const toggleExpanded = () => {
                    beginSummaryToggle(blockIndex, !expanded);
                    setExpandedBlocks((previous) => {
                      const next = new Set(previous);
                      if (next.has(blockKey)) next.delete(blockKey);
                      else next.add(blockKey);
                      return next;
                    });
                  };
                  const renderParagraph = (value: string) => (
                    <View {...tapHandlers(toggleExpanded)}>
                      <Text
                        selectable
                        selectionColor={selectionColor}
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
                    </View>
                  );
                  return (
                    <View
                      key={blockIndex}
                      onLayout={paragraphLayout}
                      style={styles.paragraph}>
                      {expanded ? (
                        renderParagraph(text)
                      ) : (
                        <View style={styles.summaryRow}>
                          <View
                            style={[
                              styles.summaryRule,
                              { backgroundColor: palette.faint },
                            ]}
                          />
                          <View style={styles.summaryBody}>
                            {renderParagraph(summary.gist)}
                          </View>
                        </View>
                      )}
                    </View>
                  );
                }
              }
              return (
                <View
                  key={blockIndex}
                  onLayout={paragraphLayout}
                  style={styles.paragraph}
                  {...tapHandlers(aiMode ? undefined : toggleDock)}>
                  <Text
                    selectable
                    selectionColor={selectionColor}
                    onTextLayout={(event) => {
                      lineMetrics.current.set(blockIndex, event.nativeEvent.lines);
                      tryRestorePosition();
                    }}
                    style={[
                      paragraphTextStyle,
                      { textAlign: settings.reader.textAlign },
                    ]}>
                    {text}
                  </Text>
                </View>
              );
            })}
            {!blocks.length ? (
              <Text style={[styles.empty, { color: palette.faint }]}>—</Text>
            ) : null}
          </View>
        )}
      </ScrollView>
      </BlurTargetView>
      <TopBlur
        target={blurTarget}
        color={palette.paper}
        dark={settings.reader.theme === 'night'}
      />
      {aiSummary.running && aiSummary.bookId === book.bookId ? (
        <View style={[styles.summaryProgress, { top: insets.top }]}>
          <View
            style={[
              styles.summaryProgressFill,
              {
                backgroundColor: colors.accent,
                width: `${
                  aiSummary.totalChapters
                    ? Math.min(
                        100,
                        (aiSummary.doneChapters /
                          Math.max(1, aiSummary.totalChapters)) *
                          100
                      )
                    : aiSummary.totalBlocks
                      ? Math.min(
                          100,
                          (aiSummary.doneBlocks / aiSummary.totalBlocks) * 100
                        )
                      : 0
                }%`,
              },
            ]}
          />
        </View>
      ) : null}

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

      {bookDownload &&
      (bookDownload.status === 'running' || bookDownload.status === 'queued') ? (
        <View
          pointerEvents="none"
          style={[
            styles.preloadLayer,
            { bottom: Math.max(insets.bottom + 12, 24) },
          ]}>
          <View
            style={[
              styles.preloadPill,
              { backgroundColor: palette.paper, borderColor: palette.line },
            ]}>
            <Text style={[styles.preloadText, { color: palette.soft }]}>
              {bookDownload.status === 'queued'
                ? '等待下载 · 已排队'
                : `正在下载 ${
                    bookDownload.total
                      ? Math.round(
                          (bookDownload.done / bookDownload.total) * 100
                        )
                      : 0
                  }% · ${bookDownload.done}/${bookDownload.total} 章`}
            </Text>
          </View>
        </View>
      ) : null}

      {dockHidden ? null : (
        <View
          pointerEvents="box-none"
          style={[
            styles.sideActions,
            { bottom: Math.max(insets.bottom + 16, 24) },
          ]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="上一章"
            onPress={canPrevious ? goPrevious : undefined}
            disabled={!canPrevious}
            style={({ pressed }) => [
              styles.sideButton,
              { backgroundColor: palette.paper, borderColor: palette.line },
              pressed ? styles.pressed : null,
            ]}>
            <ChevronLeft
              size={21}
              color={canPrevious ? palette.text : palette.faint}
              strokeWidth={1.9}
            />
            <Text
              style={[
                styles.sideLabel,
                { color: canPrevious ? palette.soft : palette.faint },
              ]}>
              上一章
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="目录"
            onPress={() => setTocOpen(true)}
            style={({ pressed }) => [
              styles.sideButton,
              { backgroundColor: palette.paper, borderColor: palette.line },
              pressed ? styles.pressed : null,
            ]}>
            <List size={20} color={palette.text} strokeWidth={1.8} />
            <Text style={[styles.sideLabel, { color: palette.soft }]}>目录</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="排版设置"
            onPress={() => setSettingsOpen(true)}
            style={({ pressed }) => [
              styles.sideButton,
              { backgroundColor: palette.paper, borderColor: palette.line },
              pressed ? styles.pressed : null,
            ]}>
            <Type size={20} color={palette.text} strokeWidth={1.8} />
            <Text style={[styles.sideLabel, { color: palette.soft }]}>排版</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="下一章"
            onPress={canNext ? goNext : undefined}
            disabled={!canNext}
            style={({ pressed }) => [
              styles.sideButton,
              { backgroundColor: palette.paper, borderColor: palette.line },
              pressed ? styles.pressed : null,
            ]}>
            <ChevronRight
              size={21}
              color={canNext ? palette.text : palette.faint}
              strokeWidth={1.9}
            />
            <Text
              style={[
                styles.sideLabel,
                { color: canNext ? palette.soft : palette.faint },
              ]}>
              下一章
            </Text>
          </Pressable>
        </View>
      )}

      <SheetModal
        visible={tocOpen}
        onClose={() => setTocOpen(false)}
        height={height * 0.84}
        padded={false}
        showGrabber={false}>
        <View style={styles.toc}>
          <View style={styles.tocModes}>
            <Text style={styles.tocModesLabel}>阅读模式</Text>
            {[
              { value: false, label: '原文' },
              { value: true, label: 'AI 摘要' },
            ].map((item) => {
              const active = aiMode === item.value;
              return (
                <Pressable
                  key={item.label}
                  onPress={() => setReaderAiMode(item.value)}
                  hitSlop={6}
                  style={styles.tocModeItem}>
                  <Text
                    style={[
                      styles.tocModeText,
                      active ? styles.tocModeTextActive : null,
                    ]}>
                    {item.label}
                  </Text>
                  <View
                    style={[
                      styles.tocModeMark,
                      active ? styles.tocModeMarkActive : null,
                    ]}
                  />
                </Pressable>
              );
            })}
            <Text style={styles.tocModeHint}>
              {aiMode ? '段落显示摘要，点击展开原文' : '完整正文'}
            </Text>
          </View>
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
            ref={tocListRef}
            data={filteredChapters}
            keyExtractor={(item) => String(item.chapterUid)}
            style={styles.tocList}
            contentContainerStyle={{ paddingBottom: 28 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            onScrollToIndexFailed={(info) => {
              tocListRef.current?.scrollToOffset({
                offset: info.averageItemLength * info.index,
                animated: false,
              });
              setTimeout(() => {
                tocListRef.current?.scrollToIndex({
                  index: info.index,
                  viewPosition: 0.5,
                  animated: false,
                });
              }, 120);
            }}
            renderItem={({ item }) => {
              const active = item.chapterUid === uid;
              const downloaded = book.imported || downloadedUids.has(item.chapterUid);
              const summarized = summarizedUids.has(item.chapterUid);
              const partial = !summarized && partialUids.has(item.chapterUid);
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
                            : level === 1
                              ? colors.text
                              : colors.textSoft,
                        },
                      ]}>
                      {item.title}
                    </Text>
                    <View style={styles.tocMeta}>
                      {active ? (
                        <>
                          <Text
                            style={[styles.tocMetaText, styles.tocMetaActive]}>
                            读到
                          </Text>
                          <View style={styles.tocMetaDot} />
                        </>
                      ) : null}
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
                          summarized
                            ? styles.tocMetaSummarized
                            : partial
                              ? styles.tocMetaPartial
                              : null,
                        ]}>
                        {summarized
                          ? '已摘要'
                          : partial
                            ? '部分摘要'
                            : '未摘要'}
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
          aiModeRef.current = true;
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
  fill: {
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
  sideActions: {
    position: 'absolute',
    right: 12,
    gap: 12,
    zIndex: 20,
  },
  sideButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#2b211a',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  sideLabel: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 12,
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
    paddingTop: 12,
  },
  tocModes: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 2,
    paddingBottom: 11,
    marginBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  tocModesLabel: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    letterSpacing: 0.6,
  },
  tocModeItem: {
    alignItems: 'center',
    gap: 3,
  },
  tocModeText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12.5,
  },
  tocModeTextActive: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
  },
  tocModeMark: {
    width: 12,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'transparent',
  },
  tocModeMarkActive: {
    backgroundColor: colors.accentDeep,
  },
  tocModeHint: {
    flex: 1,
    textAlign: 'right',
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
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
  tocMetaPartial: {
    color: colors.toolCall,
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
