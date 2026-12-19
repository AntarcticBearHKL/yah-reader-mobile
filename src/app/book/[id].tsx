import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  BookmarkMinus,
  BookOpen,
  FileText,
  RefreshCw,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import { EmptyMark, IconButton, SectionLabel } from '@/components/ui';
import {
  downloadedChapterUids,
  readSummaryChapterSets,
} from '@/lib/chapterCache';
import { dbSet } from '@/lib/db';
import { formatCount, formatRating, truncate } from '@/lib/format';
import { latestReadingSpot, type ReadingSpot } from '@/lib/readingSpot';
import { subscribeReadingSpotChanged } from '@/lib/readingSpotEvents';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import {
  EMPTY_USAGE,
  formatCostCny,
  usageTokens,
  type BookUsage,
} from '@/lib/usage';
import { useApp } from '@/state/app';

function DataCell({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <View style={styles.dataCell}>
      <Text style={styles.dataValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.dataLabel}>{label}</Text>
      {hint ? <Text style={styles.dataHint}>{hint}</Text> : null}
    </View>
  );
}

export default function BookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    detail,
    detailLoading,
    loadBook,
    downloads,
    downloadBook,
    aiSummary,
    startAiSummary,
    cancelAiSummary,
    settings,
    getBookUsage,
    usageVersion,
    shelf,
    removeFromShelf,
    clientWriteEnabled,
  } = useApp();
  const [downloadedUids, setDownloadedUids] = useState<Set<number>>(() => new Set());
  const [summarizedUids, setSummarizedUids] = useState<Set<number>>(() => new Set());
  const [skippedUids, setSkippedUids] = useState<Set<number>>(() => new Set());
  const [partialUids, setPartialUids] = useState<Set<number>>(() => new Set());
  const [readingSpot, setReadingSpot] = useState<ReadingSpot | null>(null);
  const [bookUsage, setBookUsage] = useState<BookUsage>({
    summary: EMPTY_USAGE,
    chat: EMPTY_USAGE,
  });
  const [summaryStarting, setSummaryStarting] = useState(false);
  const [removingFromShelf, setRemovingFromShelf] = useState(false);
  const chapterRetryRef = useRef<string | null>(null);

  useEffect(() => {
    if (!id) return;
    if (detail?.book.bookId !== id) {
      void loadBook(id, false, true);
      return;
    }
    if (detail.chapters.length === 0 && chapterRetryRef.current !== id) {
      chapterRetryRef.current = id;
      void loadBook(id, true, true);
    }
  }, [detail, id, loadBook]);

  const book = detail?.book.bookId === id ? detail.book : null;
  const chapters = useMemo(
    () => (detail?.book.bookId === id ? detail.chapters : []),
    [detail, id]
  );
  const bookDownload = downloads.find((item) => item.bookId === id);
  const progress = detail?.book.bookId === id ? detail.progress : undefined;
  const displaySpot: ReadingSpot | null =
    readingSpot ??
    (progress?.chapterTitle
      ? {
          chapterUid: progress.chapterUid ?? 0,
          chapterTitle: progress.chapterTitle,
          sentence: progress.summary ?? '',
        }
      : null);
  const spotChapterIndex =
    displaySpot && chapters.length
      ? chapters.findIndex(
          (chapter) => chapter.chapterUid === displaySpot.chapterUid
        )
      : -1;
  const spotProgress =
    spotChapterIndex >= 0 && chapters.length
      ? Math.round(((spotChapterIndex + 1) / chapters.length) * 100)
      : 0;
  const value = Math.max(
    0,
    Math.min(
      100,
      Math.max(progress?.progress ?? 0, book?.progress ?? 0, spotProgress)
    )
  );
  const chapterCount = chapters.length || book?.chapterCount || 0;

  useFocusEffect(
    useCallback(() => {
      if (!book || !chapters.length) {
        setReadingSpot(null);
        return;
      }
      let alive = true;
      const load = () => {
        void latestReadingSpot(book.bookId, chapters).then((spot) => {
          if (alive) setReadingSpot(spot);
        });
      };
      load();
      const unsubscribe = subscribeReadingSpotChanged(load);
      return () => {
        alive = false;
        unsubscribe();
      };
    }, [book?.bookId, chapters])
  );

  const chapterWordCounts = chapters
    .map((chapter) => chapter.wordCount ?? 0)
    .filter((count) => count > 0);
  const wordCount =
    book?.wordCount ??
    chapterWordCounts.reduce((sum, count) => sum + count, 0) ??
    0;
  const contentChapterCount = chapterWordCounts.length || chapters.length;
  const averageWords = contentChapterCount
    ? Math.round(wordCount / contentChapterCount)
    : undefined;
  const medianWords = (() => {
    if (!chapterWordCounts.length) return undefined;
    const sorted = [...chapterWordCounts].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[middle]
      : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
  })();
  const publishDate = book?.publishTime ? book.publishTime.replace(/[T ].*$/, '') : '—';

  useEffect(() => {
    if (!book) return;
    let alive = true;
    void Promise.all([
      downloadedChapterUids(book.bookId),
      readSummaryChapterSets(book.bookId),
    ]).then(([downloaded, summarySets]) => {
      if (!alive) return;
      setDownloadedUids(downloaded);
      setSummarizedUids(summarySets.summarized);
      setSkippedUids(summarySets.skipped);
      setPartialUids(summarySets.partial);
    });
    return () => {
      alive = false;
    };
  }, [
    book?.bookId,
    bookDownload?.done,
    bookDownload?.status,
    aiSummary.doneChapters,
    aiSummary.running,
  ]);

  useEffect(() => {
    if (!book) return;
    let alive = true;
    void getBookUsage(book.bookId).then((usage) => {
      if (alive) setBookUsage(usage);
    });
    return () => {
      alive = false;
    };
  }, [book?.bookId, usageVersion, getBookUsage]);

  const read = () => {
    if (!book) return;
    router.push({
      pathname: '/reader/[id]',
      params: { id: book.bookId },
    });
  };

  if (detailLoading && !book) {
    return (
      <View style={[styles.loading, { paddingTop: insets.top }]}>
        <Text style={styles.loadingMark}>YAH</Text>
      </View>
    );
  }

  if (!book) {
    return (
      <View style={[styles.loading, { paddingTop: insets.top }]}>
        <IconButton icon={ArrowLeft} onPress={() => router.back()} color={colors.dim} />
        <EmptyMark />
        <IconButton icon={RefreshCw} onPress={() => id && void loadBook(id, true, true)} color={colors.dim} />
      </View>
    );
  }

  const preloading = bookDownload?.status === 'running';
  const queued = bookDownload?.status === 'queued';
  const downloadedChapters = book.imported
    ? chapters.length
    : chapters.filter((chapter) => downloadedUids.has(chapter.chapterUid)).length;
  const downloadTotal = Math.max(chapters.length, bookDownload?.total ?? 0);
  const downloadDone = Math.max(downloadedChapters, bookDownload?.done ?? 0);
  const downloadComplete = downloadTotal > 0 && downloadDone >= downloadTotal;
  const summaryRunning = aiSummary.running && aiSummary.bookId === book.bookId;
  // Chapters with no summary-target paragraphs never take part in progress.
  const summaryNeededChapters = Math.max(0, chapters.length - skippedUids.size);
  const summarySavedProgress = Math.min(
    summaryNeededChapters,
    summarizedUids.size + partialUids.size * 0.5
  );
  const summaryComplete =
    !summaryRunning &&
    chapters.length > 0 &&
    (summaryNeededChapters === 0 ||
      summarizedUids.size >= summaryNeededChapters);
  const downloadPercent = downloadTotal
    ? Math.min(100, Math.round((downloadDone / downloadTotal) * 100))
    : 0;
  const summaryPercent = summaryRunning
    ? aiSummary.totalChapters > 0
      ? Math.min(
          100,
          Math.round(
            (aiSummary.doneChapters / aiSummary.totalChapters) * 100
          )
        )
      : 0
    : summaryComplete
      ? 100
      : summaryNeededChapters > 0
        ? Math.min(
            100,
            Math.round(
              (summarySavedProgress / summaryNeededChapters) * 100
            )
          )
        : 0;
  const toggleDownload = () => {
    if (downloadComplete || preloading || queued) return;
    void downloadBook(book.bookId);
  };
  const showSummaryProgress = () => {
    Alert.alert(
      '正在总结',
      `需摘要 ${aiSummary.doneChapters}/${aiSummary.totalChapters} 章 · ${summaryPercent}%\n摘要段落 ${aiSummary.doneBlocks}/${aiSummary.totalBlocks || '—'}`,
      [
        { text: '取消总结', style: 'destructive', onPress: cancelAiSummary },
        { text: '关闭', style: 'cancel' },
      ]
    );
  };
  const startWholeSummary = async () => {
    if (aiSummary.running) {
      Alert.alert('正在总结另一本书', '等这一本完成后再开始。');
      return;
    }
    setSummaryStarting(true);
    try {
      let available = chapters;
      if (!available.length) {
        const fresh = await loadBook(book.bookId, true, true);
        available = fresh?.chapters ?? [];
      }
      if (!available.length) {
        Alert.alert('无法总结', '这本书的目录还没有加载出来，请返回重进后再试。');
        return;
      }
      if (!settings.llm.hasApiKey) {
        Alert.alert('还没有配置模型', '先在「我的 → 模型」填写 API Key。');
        return;
      }
      if (!book.imported) {
        const missing = available.filter(
          (chapter) => !downloadedUids.has(chapter.chapterUid)
        ).length;
        if (missing > 0) {
          Alert.alert(
            '还没有下载完',
            `还有 ${missing} 章未下载。请先点「下载」，下载完成后再开始摘要。`
          );
          return;
        }
      }
      const first = available[0];
      const last = available[available.length - 1];
      await dbSet(`ai:${book.bookId}`, {
        enabled: true,
        startChapterUid: first.chapterUid,
        endChapterUid: last.chapterUid,
        updatedAt: Date.now(),
      });
      void startAiSummary(
        book.bookId,
        first.chapterUid,
        available.length,
        0,
        false
      );
    } catch (error) {
      Alert.alert(
        '无法开始摘要',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setSummaryStarting(false);
    }
  };

  const onShelf = Boolean(
    shelf?.books.some((item) => item.bookId === book.bookId)
  );
  const handleRemoveFromShelf = () => {
    if (removingFromShelf) return;
    if (!clientWriteEnabled) {
      Alert.alert(
        '需要书架写权限',
        '取消收藏需要先在「我的 → 书架写权限」扫码启用客户端登录。',
        [
          { text: '取消', style: 'cancel' },
          {
            text: '去启用',
            onPress: () => router.push('/client-login'),
          },
        ]
      );
      return;
    }
    Alert.alert(
      '取消收藏',
      `把《${book.title}》从书架移出？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '移出书架',
          style: 'destructive',
          onPress: () => {
            setRemovingFromShelf(true);
            void removeFromShelf(book.bookId)
              .then(() => {
                router.back();
              })
              .catch((error) => {
                Alert.alert(
                  '取消收藏失败',
                  error instanceof Error ? error.message : String(error)
                );
              })
              .finally(() => {
                setRemovingFromShelf(false);
              });
          },
        },
      ]
    );
  };

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: insets.top + 14,
            paddingBottom: 120 + insets.bottom,
          },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <Cover book={book} size="lg" />
          <View style={styles.heroMain}>
            <Text style={styles.kicker}>{book.category ?? '书'}</Text>
            <Text style={styles.title}>{book.title}</Text>
            <Text style={styles.author} numberOfLines={2}>
              {book.author}
              {book.translator ? ` · ${book.translator}` : ''}
            </Text>
            <View style={styles.facts}>
              {book.rating ? <Text style={styles.fact}>{formatRating(book.rating)}</Text> : null}
              {wordCount ? <Text style={styles.fact}>{formatCount(wordCount)} 字</Text> : null}
              <Text style={styles.fact}>{chapterCount} 章</Text>
              {book.imported ? <FileText size={12} color={colors.accent} strokeWidth={1.8} /> : null}
            </View>
          </View>
        </View>

        <View style={styles.progressLine}>
          <Text style={styles.progressValue}>{value}%</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${value}%` }]} />
          </View>
        </View>

        {displaySpot ? (
          <View style={styles.readingSpot}>
            <Text style={styles.readingSpotKicker}>读到</Text>
            <View style={styles.readingSpotBody}>
              {displaySpot.chapterTitle ? (
                <Text style={styles.readingSpotChapter} numberOfLines={1}>
                  {displaySpot.chapterTitle}
                </Text>
              ) : null}
              {displaySpot.sentence ? (
                <Text style={styles.readingSpotSentence} numberOfLines={2}>
                  {`“${displaySpot.sentence}”`}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={styles.dataGrid}>
          <DataCell label="章节" value={`${chapterCount}`} hint={contentChapterCount !== chapters.length ? `正文 ${contentChapterCount}` : undefined} />
          <DataCell label="总字数" value={wordCount ? formatCount(wordCount) : '—'} />
          <DataCell label="平均 / 章" value={averageWords ? formatCount(averageWords) : '—'} />
          <DataCell label="中位 / 章" value={medianWords ? formatCount(medianWords) : '—'} />
        </View>

        <View style={styles.bookActions}>
          {!book.imported ? (
            <Pressable
              disabled={downloadComplete || preloading || queued}
              onPress={toggleDownload}
              style={({ pressed }) => [
                styles.bookAction,
                downloadComplete ? styles.bookActionDone : null,
                pressed ? styles.pressed : null,
              ]}>
              <View style={styles.bookActionTrack} />
              <View
                style={[styles.bookActionFill, { width: `${downloadPercent}%` }]}
              />
              <Text style={[styles.bookActionText, styles.bookActionLabel]}>
                {downloadComplete
                  ? '下载完'
                  : queued
                    ? '排队中'
                    : preloading
                      ? `下载中 ${downloadPercent}%`
                      : bookDownload?.status === 'failed'
                        ? `继续下载 ${downloadPercent}%`
                        : '下载'}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            disabled={summaryComplete || summaryStarting}
            onPress={() => {
              if (summaryRunning) {
                showSummaryProgress();
                return;
              }
              void startWholeSummary();
            }}
            style={({ pressed }) => [
              styles.bookAction,
              summaryComplete ? styles.bookActionDone : null,
              pressed ? styles.pressed : null,
            ]}>
            <View style={styles.bookActionTrack} />
            <View
              style={[styles.bookActionFill, { width: `${summaryPercent}%` }]}
            />
            <Text style={[styles.bookActionText, styles.bookActionLabel]}>
              {summaryComplete
                ? '摘要完'
                : summaryStarting
                  ? '准备中…'
                  : summaryRunning
                    ? `摘要中 ${summaryPercent}%`
                    : summaryPercent > 0
                      ? `继续摘要 ${summaryPercent}%`
                      : '摘要'}
            </Text>
          </Pressable>
        </View>

        {aiSummary.bookId === book.bookId && aiSummary.error ? (
          <Text style={styles.summaryError}>{aiSummary.error}</Text>
        ) : null}

        <View style={styles.costBlock}>
          <SectionLabel>AI 成本</SectionLabel>
          <View style={styles.dataGrid}>
            <DataCell
              label="摘要"
              value={formatCostCny(bookUsage.summary.costCny)}
              hint={`${bookUsage.summary.calls} 次 · ${formatCount(usageTokens(bookUsage.summary))} tokens`}
            />
            <DataCell
              label="聊天"
              value={formatCostCny(bookUsage.chat.costCny)}
              hint={`${bookUsage.chat.calls} 次 · ${formatCount(usageTokens(bookUsage.chat))} tokens`}
            />
          </View>
        </View>

        {book.intro ? <Text style={styles.intro}>{truncate(book.intro, 420)}</Text> : null}

        <View style={styles.versionBlock}>
          <SectionLabel>版本</SectionLabel>
          {[
            ['出版社', book.publisher ?? '—'],
            ['出版时间', publishDate],
            ['ISBN', book.isbn ?? '—'],
            ['字数', wordCount ? `${formatCount(wordCount)} 字` : '—'],
            ['评分', formatRating(book.rating)],
            ['定价', book.price ? `¥${(book.price / 100).toFixed(2)}` : '—'],
            ['格式', book.format ? book.format.toUpperCase() : '电子书'],
          ].map(([label, valueText]) => (
            <View key={label} style={styles.versionRow}>
              <Text style={styles.versionLabel}>{label}</Text>
              <Text style={styles.versionValue} numberOfLines={2}>
                {valueText}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        {onShelf ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="取消收藏"
            disabled={removingFromShelf}
            onPress={handleRemoveFromShelf}
            style={({ pressed }) => [
              styles.unfavoriteButton,
              pressed ? styles.pressed : null,
              removingFromShelf ? styles.unfavoriteDisabled : null,
            ]}>
            {removingFromShelf ? (
              <ActivityIndicator size="small" color={colors.dim} />
            ) : (
              <BookmarkMinus size={16} color={colors.dim} strokeWidth={1.8} />
            )}
            <Text style={styles.unfavoriteText}>
              {removingFromShelf ? '处理中…' : '取消收藏'}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => read()}
          style={({ pressed }) => [styles.readButton, pressed ? styles.pressed : null]}>
          <BookOpen size={17} color={colors.background} strokeWidth={1.9} />
          <Text style={styles.readText}>阅读</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    paddingHorizontal: spacing.three,
    gap: 18,
  },
  hero: {
    flexDirection: 'row',
    gap: 18,
    alignItems: 'flex-start',
  },
  heroMain: {
    flex: 1,
    minWidth: 0,
    paddingTop: 2,
  },
  kicker: {
    color: colors.faint,
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.6,
    marginBottom: 6,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 29,
  },
  author: {
    marginTop: 6,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  facts: {
    marginTop: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  fact: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  progressLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressValue: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  readingSpot: {
    marginTop: -6,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: radius.card,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  readingSpotKicker: {
    marginTop: 2,
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.6,
  },
  readingSpotBody: {
    flex: 1,
    gap: 4,
  },
  readingSpotChapter: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 19,
  },
  readingSpotSentence: {
    color: colors.dim,
    fontFamily: fonts.serif,
    fontSize: 13,
    lineHeight: 21,
  },
  dataGrid: {
    flexDirection: 'row',
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    paddingVertical: 12,
    paddingHorizontal: 6,
  },
  dataCell: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  dataValue: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
  },
  dataLabel: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  dataHint: {
    color: colors.accentDeep,
    fontFamily: fonts.regular,
    fontSize: 8.5,
  },
  bookActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: -6,
  },
  bookAction: {
    flex: 1,
    minHeight: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bookActionTrack: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(185, 111, 61, 0.10)',
  },
  bookActionFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(185, 111, 61, 0.22)',
  },
  bookActionLabel: {
    zIndex: 1,
  },
  bookActionText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  bookActionDone: {
    opacity: 0.72,
  },
  summaryError: {
    color: colors.error,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 17,
    marginTop: -8,
  },
  costBlock: {
    gap: 8,
    marginTop: -6,
  },
  intro: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 21,
  },
  versionBlock: {
    marginTop: 10,
    gap: 0,
  },
  versionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  versionLabel: {
    width: 68,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  versionValue: {
    flex: 1,
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.three,
    paddingTop: 12,
    backgroundColor: 'rgba(251, 246, 239, 0.96)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  readButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  unfavoriteButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  unfavoriteDisabled: {
    opacity: 0.5,
  },
  unfavoriteText: {
    color: colors.dim,
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  readText: {
    color: colors.background,
    fontFamily: fonts.bold,
    fontSize: 14,
    letterSpacing: 0.5,
  },
  pressed: {
    opacity: 0.6,
  },
  loading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingMark: {
    color: colors.accentLine,
    fontFamily: fonts.bold,
    fontSize: 20,
    letterSpacing: 6,
  },
});
