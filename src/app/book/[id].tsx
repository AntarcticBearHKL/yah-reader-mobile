import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  ExternalLink,
  FileText,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiSummarySheet } from '@/components/AiSummarySheet';
import { Cover } from '@/components/Cover';
import { OfficialReader } from '@/components/OfficialReader';
import { Chip, EmptyMark, IconButton, SectionLabel, SheetModal } from '@/components/ui';
import { webReaderUrl } from '@/lib/chapter';
import { downloadedChapterUids, summarizedChapterUids } from '@/lib/chapterCache';
import { formatCount, formatRating, truncate } from '@/lib/format';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import {
  EMPTY_USAGE,
  formatCostCny,
  usageTokens,
  type BookUsage,
} from '@/lib/usage';
import { useApp } from '@/state/app';
import type { DetailTab } from '@/types';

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
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    detail,
    detailLoading,
    loadBook,
    openAgent,
    importBook,
    removeImport,
    preloadState,
    preloadBook,
    cancelPreload,
    aiSummary,
    getBookUsage,
    usageVersion,
  } = useApp();
  const [tab, setTab] = useState<DetailTab>(initialTab === 'highlights' ? 'highlights' : 'chapters');
  const [menuOpen, setMenuOpen] = useState(false);
  const [officialOpen, setOfficialOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [wholeAi, setWholeAi] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadedUids, setDownloadedUids] = useState<Set<number>>(() => new Set());
  const [summarizedUids, setSummarizedUids] = useState<Set<number>>(() => new Set());
  const [bookUsage, setBookUsage] = useState<BookUsage>({
    summary: EMPTY_USAGE,
    chat: EMPTY_USAGE,
  });

  useEffect(() => {
    if (!id) return;
    if (detail?.book.bookId !== id) void loadBook(id, false, true);
  }, [detail?.book.bookId, id, loadBook]);

  useEffect(() => {
    if (initialTab === 'highlights' || initialTab === 'thoughts' || initialTab === 'chapters') {
      setTab(initialTab);
    }
  }, [initialTab]);

  const book = detail?.book.bookId === id ? detail.book : null;
  const chapters = useMemo(
    () => (detail?.book.bookId === id ? detail.chapters : []),
    [detail, id]
  );
  const highlights = detail?.book.bookId === id ? detail.highlights : [];
  const thoughts = detail?.book.bookId === id ? detail.thoughts : [];
  const progress = detail?.book.bookId === id ? detail.progress : undefined;
  const value = Math.max(0, Math.min(100, progress?.progress ?? book?.progress ?? 0));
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
      summarizedChapterUids(book.bookId),
    ]).then(([downloaded, summarized]) => {
      if (!alive) return;
      setDownloadedUids(downloaded);
      setSummarizedUids(summarized);
    });
    return () => {
      alive = false;
    };
  }, [
    book?.bookId,
    preloadState?.done,
    preloadState?.running,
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

  const read = (chapterUid?: number) => {
    if (!book) return;
    router.push({
      pathname: '/reader/[id]',
      params: { id: book.bookId, ...(chapterUid ? { chapter: String(chapterUid) } : {}) },
    });
  };

  const doImport = async () => {
    if (!book || importing) return;
    setImporting(true);
    try {
      await importBook(book.bookId, book.title);
    } catch {
      // The picker can be cancelled or the file can be unreadable.
    } finally {
      setImporting(false);
      setMenuOpen(false);
    }
  };

  const doRemove = async () => {
    if (!book) return;
    await removeImport(book.bookId);
    setMenuOpen(false);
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

  const bookPreload = preloadState?.bookId === book.bookId ? preloadState : null;
  const preloading = Boolean(bookPreload?.running);
  const summaryRunning = aiSummary.running && aiSummary.bookId === book.bookId;
  const downloadedChapters = book.imported
    ? chapters.length
    : chapters.filter((chapter) => downloadedUids.has(chapter.chapterUid)).length;
  const downloadTotal = bookPreload?.total ?? chapters.length;
  const downloadDone = preloading
    ? bookPreload?.done ?? downloadedChapters
    : Math.max(downloadedChapters, bookPreload?.done ?? 0);
  const downloadPercent = downloadTotal
    ? Math.min(100, Math.round((downloadDone / downloadTotal) * 100))
    : 0;
  const downloadComplete = downloadTotal > 0 && downloadDone >= downloadTotal;
  const summaryCoverage = chapters.length
    ? Math.round((summarizedUids.size / chapters.length) * 100)
    : 0;
  const toggleDownload = () => {
    if (downloadComplete) return;
    if (preloading) {
      cancelPreload();
      return;
    }
    void preloadBook(book.bookId);
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <IconButton icon={ArrowLeft} onPress={() => router.back()} color={colors.textSoft} size={19} />
        <View style={styles.headerRight}>
          <IconButton
            icon={Sparkles}
            onPress={() => {
              void openAgent(book.bookId).then(() => router.push('/agent'));
            }}
            color={colors.accent}
            size={19}
          />
          <IconButton
            icon={MoreHorizontal}
            onPress={() => setMenuOpen(true)}
            color={colors.dim}
            size={20}
          />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: 120 + insets.bottom }]}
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
              <Text style={styles.fact}>{chapters.length} 章</Text>
              {book.imported ? <FileText size={12} color={colors.accent} strokeWidth={1.8} /> : null}
            </View>
          </View>
        </View>

        <View style={styles.progressLine}>
          <Text style={styles.progressValue}>{value}%</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${value}%` }]} />
          </View>
          <Text style={styles.progressChapter} numberOfLines={1}>
            {progress?.chapterTitle ?? ''}
          </Text>
        </View>

        <View style={styles.dataGrid}>
          <DataCell label="章节" value={`${chapters.length}`} hint={contentChapterCount !== chapters.length ? `正文 ${contentChapterCount}` : undefined} />
          <DataCell label="总字数" value={wordCount ? formatCount(wordCount) : '—'} />
          <DataCell label="平均 / 章" value={averageWords ? formatCount(averageWords) : '—'} />
          <DataCell label="中位 / 章" value={medianWords ? formatCount(medianWords) : '—'} />
        </View>

        <View style={styles.bookActions}>
          {!book.imported ? (
            <Pressable
              disabled={downloadComplete}
              onPress={toggleDownload}
              style={({ pressed }) => [
                styles.bookAction,
                downloadComplete ? styles.bookActionDone : null,
                pressed ? styles.pressed : null,
              ]}>
              {preloading ? (
                <ActivityIndicator size="small" color={colors.accentDeep} />
              ) : downloadComplete ? (
                <Check size={15} color={colors.accentDeep} strokeWidth={2} />
              ) : (
                <Download size={15} color={colors.accentDeep} strokeWidth={1.9} />
              )}
              <Text style={styles.bookActionText}>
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
              setWholeAi(true);
              setAiOpen(true);
            }}
            style={({ pressed }) => [styles.bookAction, pressed ? styles.pressed : null]}>
            <Sparkles size={15} color={colors.accentDeep} strokeWidth={1.9} />
            <Text style={styles.bookActionText}>
              {summaryRunning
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
          <Text style={styles.coverageText}>
            摘要覆盖 {summarizedUids.size}/{chapters.length} 章 · {summaryCoverage}%
            （短章节计入已摘要）
          </Text>
          <Text style={styles.costHint}>按 DeepSeek 官方 deepseek-flash 峰谷价估算 · 从本版起统计</Text>
        </View>

        {book.intro ? <Text style={styles.intro}>{truncate(book.intro, 420)}</Text> : null}

        <View style={styles.tabs}>
          <Chip label="目录" active={tab === 'chapters'} onPress={() => setTab('chapters')} />
          <Chip label="划线" active={tab === 'highlights'} onPress={() => setTab('highlights')} />
          <Chip label="想法" active={tab === 'thoughts'} onPress={() => setTab('thoughts')} />
        </View>

        {tab === 'chapters' ? (
          chapters.length ? (
            <View style={styles.chapters}>
              {chapters.map((chapter, index) => (
                <Pressable
                  key={chapter.chapterUid}
                  onPress={() => read(chapter.chapterUid)}
                  style={({ pressed }) => [styles.chapterRow, pressed ? styles.pressed : null]}>
                  <View style={styles.chapterMain}>
                    <Text
                      style={[styles.chapterTitle, { paddingLeft: Math.max(0, chapter.level - 1) * 12 }]}
                      numberOfLines={2}>
                      {chapter.title}
                    </Text>
                    <View
                      style={[
                        styles.chapterStatusRow,
                        { paddingLeft: Math.max(0, chapter.level - 1) * 12 },
                      ]}>
                      <Text
                        style={[
                          styles.chapterStatus,
                          (book.imported || downloadedUids.has(chapter.chapterUid))
                            ? styles.chapterStatusOn
                            : null,
                        ]}>
                        {book.imported || downloadedUids.has(chapter.chapterUid)
                          ? '已下载'
                          : '未下载'}
                      </Text>
                      <View style={styles.chapterStatusDot} />
                      <Text
                        style={[
                          styles.chapterStatus,
                          summarizedUids.has(chapter.chapterUid)
                            ? styles.chapterStatusOn
                            : null,
                        ]}>
                        {summarizedUids.has(chapter.chapterUid) ? '已摘要' : '未摘要'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.chapterMeta}>
                    {chapter.wordCount ? formatCount(chapter.wordCount) : String(index + 1).padStart(2, '0')}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <EmptyMark />
          )
        ) : null}

        {tab === 'highlights' ? (
          highlights.length ? (
            <View style={styles.notes}>
              {highlights.map((item) => (
                <View key={item.bookmarkId} style={styles.note}>
                  <Text style={styles.quote} selectable>
                    {item.markText}
                  </Text>
                  <Text style={styles.noteMeta}>{item.chapterTitle ?? ''}</Text>
                </View>
              ))}
            </View>
          ) : (
            <EmptyMark />
          )
        ) : null}

        {tab === 'thoughts' ? (
          thoughts.length ? (
            <View style={styles.notes}>
              {thoughts.map((item) => (
                <View key={item.reviewId} style={styles.note}>
                  {item.abstract ? (
                    <Text style={styles.quote} selectable>
                      {item.abstract}
                    </Text>
                  ) : null}
                  <Text style={styles.thought} selectable>
                    {item.content}
                  </Text>
                  <Text style={styles.noteMeta}>{item.chapterName ?? ''}</Text>
                </View>
              ))}
            </View>
          ) : (
            <EmptyMark />
          )
        ) : null}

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
        <Pressable
          onPress={() => {
            setWholeAi(false);
            setAiOpen(true);
          }}
          style={({ pressed }) => [styles.aiButton, pressed ? styles.pressed : null]}>
          <Sparkles size={16} color={colors.accentDeep} strokeWidth={1.9} />
          <Text style={styles.aiText}>AI 总结</Text>
        </Pressable>
        <Pressable
          onPress={() => read()}
          style={({ pressed }) => [styles.readButton, pressed ? styles.pressed : null]}>
          <BookOpen size={17} color={colors.background} strokeWidth={1.9} />
          <Text style={styles.readText}>阅读</Text>
        </Pressable>
      </View>

      <AiSummarySheet
        visible={aiOpen}
        onClose={() => setAiOpen(false)}
        bookId={book.bookId}
        chapters={chapters}
        currentChapterUid={progress?.chapterUid ?? chapters[0]?.chapterUid}
        wholeBook={wholeAi}
        imported={book.imported}
        onStarted={() => {
          setAiOpen(false);
          router.push({ pathname: '/reader/[id]', params: { id: book.bookId } });
        }}
      />

      <SheetModal visible={menuOpen} onClose={() => setMenuOpen(false)}>
        <View style={styles.menu}>
          <Pressable
            onPress={() => {
              setMenuOpen(false);
              setOfficialOpen(true);
            }}
            style={({ pressed }) => [styles.menuRow, pressed ? styles.pressed : null]}>
            <ExternalLink size={17} color={colors.dim} strokeWidth={1.8} />
            <Text style={styles.menuLabel}>官方阅读</Text>
          </Pressable>
          <Pressable
            onPress={() => void doImport()}
            style={({ pressed }) => [styles.menuRow, pressed ? styles.pressed : null]}>
            {importing ? (
              <ActivityIndicator size="small" color={colors.faint} />
            ) : (
              <Upload size={17} color={colors.dim} strokeWidth={1.8} />
            )}
            <Text style={styles.menuLabel}>导入正文</Text>
          </Pressable>
          {book.imported ? (
            <Pressable
              onPress={() => void doRemove()}
              style={({ pressed }) => [styles.menuRow, pressed ? styles.pressed : null]}>
              <Trash2 size={17} color={colors.dim} strokeWidth={1.8} />
              <Text style={styles.menuLabel}>移除正文</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              setMenuOpen(false);
              if (id) void loadBook(id, true, true);
            }}
            style={({ pressed }) => [styles.menuRow, pressed ? styles.pressed : null]}>
            <RefreshCw size={17} color={colors.dim} strokeWidth={1.8} />
            <Text style={styles.menuLabel}>同步</Text>
          </Pressable>
        </View>
      </SheetModal>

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
    backgroundColor: colors.background,
  },
  header: {
    minHeight: 44,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerRight: {
    flexDirection: 'row',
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
  progressChapter: {
    maxWidth: '38%',
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  bookActionText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11.5,
  },
  bookActionDone: {
    opacity: 0.72,
  },
  downloadStatus: {
    gap: 4,
    marginTop: -4,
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
  costBlock: {
    gap: 8,
    marginTop: -6,
  },
  costHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
  },
  coverageText: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
  },
  intro: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 21,
  },
  tabs: {
    flexDirection: 'row',
    gap: 2,
    marginTop: 2,
  },
  chapters: {
    marginTop: -6,
  },
  chapterRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  chapterMain: {
    flex: 1,
    paddingVertical: 8,
    gap: 3,
  },
  chapterTitle: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  chapterStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chapterStatus: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
  },
  chapterStatusOn: {
    color: colors.accentDeep,
  },
  chapterStatusDot: {
    width: 2,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.line,
  },
  chapterMeta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
  },
  notes: {
    gap: 10,
    marginTop: -6,
  },
  note: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.card,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    gap: 7,
  },
  quote: {
    color: colors.textSoft,
    fontFamily: fonts.serif,
    fontSize: 14,
    lineHeight: 23,
  },
  thought: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 21,
  },
  noteMeta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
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
    flex: 1.35,
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  aiButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  aiText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 12,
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
  menu: {
    paddingBottom: 12,
  },
  menuRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  menuLabel: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 14,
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
