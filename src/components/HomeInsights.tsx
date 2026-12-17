import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyMark } from '@/components/ui';
import { readShelfCoverage, type ShelfCoverage } from '@/lib/homeCoverage';
import { isFinished, isReading } from '@/lib/format';
import { colors, fonts, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book } from '@/types';

type StatsRange = 'monthly' | 'annually';
type LineBook = { bookId?: string; title?: string; author?: string };

const DAY_MS = 24 * 60 * 60 * 1000;

function durationText(seconds?: number): string {
  const value = Math.max(0, Math.round(seconds ?? 0));
  if (!value) return '0 分钟';
  const hours = Math.floor(value / 3600);
  const minutes = Math.round((value % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  return `${minutes} 分钟`;
}

function bucketDate(at: number): Date {
  return new Date(at > 1e12 ? at : at * 1000);
}

function dayLabel(at: number): string {
  const date = bucketDate(at);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function normalizeStaleBooks(
  books: Book[],
  now: number
): { book: Book; days: number }[] {
  return books
    .filter((book) => !isFinished(book))
    .map((book) => {
      const at =
        (book.readUpdateTime ?? 0) > 0
          ? (book.readUpdateTime as number) * 1000
          : 0;
      const days = at > 0 ? Math.floor((now - at) / DAY_MS) : 0;
      const stale = !at || days >= 30 || (book.progress ?? 0) <= 0;
      return { book, stale, days };
    })
    .filter((item) => item.stale)
    .sort((a, b) => (a.book.readUpdateTime ?? 0) - (b.book.readUpdateTime ?? 0))
    .slice(0, 5)
    .map(({ book, days }) => ({ book, days }));
}

function Section({
  kicker,
  title,
  right,
  first,
  children,
}: {
  kicker: string;
  title: string;
  right?: ReactNode;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <View style={[styles.section, first ? null : styles.sectionDivider]}>
      <View style={styles.sectionHead}>
        <View style={styles.sectionHeadMain}>
          <Text style={styles.sectionKicker}>{kicker}</Text>
          <Text style={styles.sectionTitle}>{title}</Text>
        </View>
        {right ? <View style={styles.sectionRight}>{right}</View> : null}
      </View>
      {children}
    </View>
  );
}

function ValueRow({
  label,
  value,
  unit,
}: {
  label: string;
  value: number;
  unit?: string;
}) {
  return (
    <View style={styles.valueRow}>
      <Text style={styles.valueLabel}>{label}</Text>
      <View style={styles.valueRight}>
        <Text style={styles.valueNumber}>{value}</Text>
        {unit ? <Text style={styles.valueUnit}>{unit}</Text> : null}
      </View>
    </View>
  );
}

function BookLine({
  book,
  right,
  note,
  progress,
  onPress,
}: {
  book: LineBook;
  right: string;
  note?: string;
  progress?: number;
  onPress?: () => void;
}) {
  const body = (
    <>
      <View style={styles.bookMain}>
        <Text style={styles.bookTitle} numberOfLines={1}>
          {book.title || '未知书籍'}
        </Text>
        <Text style={styles.bookMeta} numberOfLines={1}>
          {note ?? book.author ?? ''}
        </Text>
      </View>
      <View style={styles.bookRight}>
        <Text style={styles.bookValue} numberOfLines={1}>
          {right}
        </Text>
        {progress !== undefined ? (
          <View style={styles.bookTrack}>
            <View
              style={[
                styles.bookFill,
                {
                  width: `${Math.max(0, Math.min(100, Math.round(progress)))}%`,
                },
              ]}
            />
          </View>
        ) : null}
      </View>
    </>
  );
  if (!onPress) return <View style={styles.bookLine}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.bookLine, pressed ? styles.pressed : null]}>
      {body}
    </Pressable>
  );
}

function CoverageLine({
  label,
  done,
  total,
  partial,
  partialLabel,
}: {
  label: string;
  done: number;
  total: number;
  partial: number;
  partialLabel: string;
}) {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <View style={styles.coverage}>
      <View style={styles.coverageHead}>
        <Text style={styles.coverageLabel}>{label}</Text>
        <Text style={styles.coverageValue}>
          {done} / {total} 本 · {percent}%
        </Text>
      </View>
      <View style={styles.coverageTrack}>
        <View style={[styles.coverageFill, { width: `${percent}%` }]} />
      </View>
      {partial > 0 ? (
        <Text style={styles.coverageSub}>
          另有 {partial} 本{partialLabel}
        </Text>
      ) : null}
    </View>
  );
}

export function HomeInsights() {
  const {
    shelf,
    loadingShelf,
    stats,
    loadingStats,
    loadStats,
    downloads,
    aiSummary,
    notebooks,
    status,
    loadBook,
  } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [range, setRange] = useState<StatsRange>('monthly');
  const [coverage, setCoverage] = useState<ShelfCoverage | null>(null);
  const [staleBooks, setStaleBooks] = useState<{ book: Book; days: number }[]>(
    []
  );
  const fetchedAtRef = useRef(0);

  const books = useMemo(() => shelf?.books ?? [], [shelf]);
  const currentStats = stats && stats.mode === range ? stats : null;

  useFocusEffect(
    useCallback(() => {
      if (!status.loggedIn) return;
      const now = Date.now();
      if (currentStats && now - fetchedAtRef.current < 3 * 60_000) return;
      fetchedAtRef.current = now;
      void loadStats(range);
    }, [currentStats, loadStats, range, status.loggedIn])
  );

  const downloadKey = downloads
    .map((item) => `${item.bookId}:${item.status}:${item.done}:${item.total}`)
    .join('|');
  const summaryKey = `${aiSummary.running ? 1 : 0}:${aiSummary.bookId ?? ''}:${aiSummary.doneChapters}:${aiSummary.totalChapters}`;
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void readShelfCoverage(books).then((result) => {
        if (alive) setCoverage(result);
      });
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [books, downloadKey, summaryKey]);

  const finishedBooks = useMemo(
    () =>
      books
        .filter(isFinished)
        .sort((a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0)),
    [books]
  );
  const readingBooks = useMemo(
    () =>
      books
        .filter(isReading)
        .sort((a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0)),
    [books]
  );
  const unreadCount = Math.max(
    0,
    books.length - finishedBooks.length - readingBooks.length
  );
  const categoryRows = useMemo(() => {
    const map = new Map<string, number>();
    for (const book of books) {
      const key = book.category?.trim() || '未分类';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [books]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      const now = Date.now();
      if (alive) setStaleBooks(normalizeStaleBooks(books, now));
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [books]);

  const daily = useMemo(
    () => (currentStats?.readTimes ?? []).slice(-14),
    [currentStats]
  );
  const maxDaily = useMemo(
    () => Math.max(1, ...daily.map((item) => item.seconds)),
    [daily]
  );

  const activeDownloads = downloads.filter(
    (item) => item.status === 'running' || item.status === 'queued'
  );
  const summaryBookTitle = aiSummary.bookId
    ? books.find((book) => book.bookId === aiSummary.bookId)?.title ??
      notebooks.find((item) => item.bookId === aiSummary.bookId)?.book.title
    : undefined;

  const openBook = useCallback(
    (bookId?: string) => {
      if (!bookId) return;
      void loadBook(bookId);
      router.push({ pathname: '/book/[id]', params: { id: bookId } });
    },
    [loadBook, router]
  );

  const loading = loadingShelf && !shelf;
  const empty = !books.length && !currentStats && !loading && !loadingStats;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        {
          paddingBottom: Math.max(insets.bottom + 32, 44),
          flexGrow: empty ? 1 : 0,
        },
      ]}
      showsVerticalScrollIndicator={false}>
      {empty ? (
        <EmptyMark />
      ) : (
        <>
          <Section
            first
            kicker="READING"
            title={range === 'monthly' ? '本月阅读' : '本年阅读'}
            right={
              <View style={styles.rangeRow}>
                {(['monthly', 'annually'] as const).map((item) => {
                  const active = range === item;
                  return (
                    <Pressable
                      key={item}
                      onPress={() => setRange(item)}
                      hitSlop={6}
                      style={({ pressed }) => [
                        styles.rangeItem,
                        pressed ? styles.pressed : null,
                      ]}>
                      <Text
                        style={[
                          styles.rangeText,
                          active ? styles.rangeTextActive : null,
                        ]}>
                        {item === 'monthly' ? '本月' : '本年'}
                      </Text>
                      <View
                        style={[
                          styles.rangeMark,
                          active ? styles.rangeMarkActive : null,
                        ]}
                      />
                    </Pressable>
                  );
                })}
              </View>
            }>
            {currentStats ? (
              <>
                <Text style={styles.heroTime}>
                  {durationText(currentStats.totalReadTime)}
                </Text>
                <Text style={styles.heroSub}>
                  阅读 {currentStats.readDays} 天 · 日均{' '}
                  {durationText(currentStats.dayAverageReadTime)}
                </Text>
                {daily.length ? (
                  <View style={styles.chartWrap}>
                    <View style={styles.chart}>
                      {daily.map((bucket) => (
                        <View key={bucket.at} style={styles.chartCol}>
                          <View
                            style={[
                              styles.chartBar,
                              bucket.seconds > 0
                                ? styles.chartBarActive
                                : null,
                              {
                                height: Math.max(
                                  3,
                                  Math.round((bucket.seconds / maxDaily) * 36)
                                ),
                              },
                            ]}
                          />
                        </View>
                      ))}
                    </View>
                    <View style={styles.chartAxis}>
                      <Text style={styles.chartAxisText}>
                        {dayLabel(daily[0].at)}
                      </Text>
                      <Text style={styles.chartAxisText}>
                        近 {daily.length} 天
                      </Text>
                      <Text style={styles.chartAxisText}>
                        {dayLabel(daily[daily.length - 1].at)}
                      </Text>
                    </View>
                  </View>
                ) : null}
              </>
            ) : (
              <View style={styles.loadingRow}>
                {loadingStats ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : null}
                <Text style={styles.loadingText}>
                  {loadingStats
                    ? '正在同步阅读时长…'
                    : '阅读时长暂未同步，点右侧刷新重试'}
                </Text>
              </View>
            )}
            {currentStats?.readLongest?.length ? (
              <View style={styles.subBlock}>
                <Text style={styles.subTitle}>读得最久的书</Text>
                {currentStats.readLongest.slice(0, 4).map((item, index) => (
                  <BookLine
                    key={`${item.bookId ?? item.title ?? index}`}
                    book={{
                      bookId: item.bookId,
                      title: item.title,
                      author: item.author,
                    }}
                    right={durationText(item.readTime)}
                    onPress={
                      item.bookId ? () => openBook(item.bookId) : undefined
                    }
                  />
                ))}
              </View>
            ) : null}
            {currentStats?.preferCategory?.length ? (
              <View style={styles.subBlock}>
                <Text style={styles.subTitle}>偏好分类</Text>
                {currentStats.preferCategory.slice(0, 5).map((item) => (
                  <View key={item.title} style={styles.prefRow}>
                    <Text style={styles.prefName} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.prefValue}>
                      {durationText(item.readingTime)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
            {currentStats?.preferAuthor?.length ? (
              <View style={styles.subBlock}>
                <Text style={styles.subTitle}>偏好作者</Text>
                {currentStats.preferAuthor.slice(0, 5).map((item) => (
                  <View key={item.name} style={styles.prefRow}>
                    <Text style={styles.prefName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.prefValue}>
                      {item.readTime || `${item.count} 本`}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Section>

          <Section kicker="SHELF" title="书架构成">
            <ValueRow label="藏书" value={books.length} unit="本" />
            <ValueRow label="在读" value={readingBooks.length} unit="本" />
            <ValueRow label="已读完" value={finishedBooks.length} unit="本" />
            <ValueRow label="未读" value={unreadCount} unit="本" />
            {categoryRows.length ? (
              <View style={styles.subBlock}>
                <Text style={styles.subTitle}>分类分布</Text>
                {categoryRows.map(([name, count]) => (
                  <View key={name} style={styles.categoryRow}>
                    <View style={styles.categoryHead}>
                      <Text style={styles.prefName} numberOfLines={1}>
                        {name}
                      </Text>
                      <Text style={styles.categoryValue}>{count} 本</Text>
                    </View>
                    <View style={styles.categoryTrack}>
                      <View
                        style={[
                          styles.categoryFill,
                          {
                            width: `${Math.round(
                              (count / Math.max(1, categoryRows[0][1])) * 100
                            )}%`,
                          },
                        ]}
                      />
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
          </Section>

          <Section kicker="COVERAGE" title="摘要与下载">
            {coverage ? (
              <>
                <CoverageLine
                  label="摘要覆盖率"
                  done={coverage.summarizedBooks}
                  total={coverage.total}
                  partial={coverage.partialSummaryBooks}
                  partialLabel="部分摘要"
                />
                <CoverageLine
                  label="下载覆盖率"
                  done={coverage.downloadedBooks}
                  total={coverage.total}
                  partial={coverage.partialDownloadBooks}
                  partialLabel="部分下载"
                />
              </>
            ) : (
              <Text style={styles.loadingText}>正在统计本机缓存…</Text>
            )}
            {aiSummary.running ? (
              <Text style={styles.liveLine}>
                正在生成摘要
                {summaryBookTitle ? `《${summaryBookTitle}》` : ''} ·{' '}
                {aiSummary.doneChapters}/{aiSummary.totalChapters} 章
              </Text>
            ) : null}
            {activeDownloads.slice(0, 2).map((item) => (
              <Text key={item.bookId} style={styles.liveLine}>
                {item.status === 'running'
                  ? `正在下载《${item.title}》 · ${item.done}/${item.total} 章`
                  : `排队下载《${item.title}》 · ${item.done}/${item.total} 章`}
              </Text>
            ))}
            {activeDownloads.length > 2 ? (
              <Text style={styles.liveLine}>
                另有 {activeDownloads.length - 2} 本在下载队列
              </Text>
            ) : null}
          </Section>

          <Section kicker="IN PROGRESS" title="正在读">
            {readingBooks.length ? (
              readingBooks.slice(0, 6).map((book: Book) => (
                <BookLine
                  key={book.bookId}
                  book={book}
                  right={`${Math.round(book.progress ?? 0)}%`}
                  progress={book.progress ?? 0}
                  note={book.author}
                  onPress={() => openBook(book.bookId)}
                />
              ))
            ) : (
              <Text style={styles.emptyLine}>目前没有在读的书</Text>
            )}
          </Section>

          <Section kicker="FINISHED" title="最近读完">
            {finishedBooks.length ? (
              finishedBooks
                .slice(0, 5)
                .map((book: Book) => (
                  <BookLine
                    key={book.bookId}
                    book={book}
                    right="读完"
                    note={book.author}
                    onPress={() => openBook(book.bookId)}
                  />
                ))
            ) : (
              <Text style={styles.emptyLine}>还没有读完的书</Text>
            )}
          </Section>

          {staleBooks.length ? (
            <Section kicker="LONG AGO" title="久未读">
              {staleBooks.map(({ book, days }) => (
                <BookLine
                  key={book.bookId}
                  book={book}
                  right={days > 0 ? `${days} 天` : '未开始'}
                  note={`${book.author} · 久未读`}
                  onPress={() => openBook(book.bookId)}
                />
              ))}
            </Section>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.three,
    paddingTop: 10,
  },
  section: {
    paddingBottom: 4,
  },
  sectionDivider: {
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionHeadMain: {
    gap: 1,
  },
  sectionKicker: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 8.5,
    letterSpacing: 1.8,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 24,
    letterSpacing: 0.2,
  },
  sectionRight: {
    paddingBottom: 2,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  rangeItem: {
    alignItems: 'center',
    gap: 3,
  },
  rangeText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  rangeTextActive: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
  },
  rangeMark: {
    width: 12,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'transparent',
  },
  rangeMarkActive: {
    backgroundColor: colors.accentDeep,
  },
  heroTime: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 26,
    lineHeight: 34,
    letterSpacing: -0.3,
  },
  heroSub: {
    marginTop: 2,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  loadingText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
  },
  chartWrap: {
    marginTop: 14,
  },
  chart: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  chartCol: {
    flex: 1,
    alignItems: 'stretch',
    justifyContent: 'flex-end',
  },
  chartBar: {
    borderRadius: 2,
    backgroundColor: colors.lineStrong,
  },
  chartBarActive: {
    backgroundColor: colors.accent,
  },
  chartAxis: {
    marginTop: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  chartAxisText: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 8.5,
    letterSpacing: 0.4,
  },
  subBlock: {
    marginTop: 14,
  },
  subTitle: {
    color: colors.dim,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  prefName: {
    flex: 1,
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  prefValue: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11.5,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  valueLabel: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12.5,
  },
  valueRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  valueNumber: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 18,
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  valueUnit: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  categoryRow: {
    paddingVertical: 7,
    gap: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  categoryHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  categoryValue: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  categoryTrack: {
    height: 2,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  categoryFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  coverage: {
    paddingVertical: 8,
  },
  coverageHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  coverageLabel: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12.5,
  },
  coverageValue: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  coverageTrack: {
    marginTop: 7,
    height: 2,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  coverageFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  coverageSub: {
    marginTop: 5,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  liveLine: {
    marginTop: 5,
    color: colors.accentDeep,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
  },
  bookLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  bookMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  bookTitle: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
  },
  bookMeta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
  },
  bookRight: {
    width: 74,
    alignItems: 'flex-end',
    gap: 6,
  },
  bookValue: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11.5,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  bookTrack: {
    width: '100%',
    height: 2,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  bookFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  emptyLine: {
    paddingVertical: 12,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11.5,
  },
  pressed: {
    opacity: 0.55,
  },
});
