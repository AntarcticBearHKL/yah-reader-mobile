import { BlurTargetView } from 'expo-blur';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, RefreshCw, Search, X } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import { TopBlur } from '@/components/TopBlur';
import { EmptyMark, SectionLabel } from '@/components/ui';
import { dbGet } from '@/lib/db';
import { isReading } from '@/lib/format';
import { latestReadingSpot, type ReadingSpot } from '@/lib/readingSpot';
import { buildShelfGroupCards, type ShelfGroupCard } from '@/lib/shelfGroups';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book, BookDetail } from '@/types';

function BookRow({ book, onPress }: { book: Book; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.bookRow, pressed ? styles.pressed : null]}>
      <Cover book={book} size="sm" />
      <Text style={styles.bookTitle} numberOfLines={1}>
        {book.title}
      </Text>
    </Pressable>
  );
}

function GroupCard({
  card,
  width,
  onPress,
}: {
  card: ShelfGroupCard;
  width: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.groupCard,
        { width },
        pressed ? styles.pressed : null,
      ]}>
      <View style={styles.groupCovers}>
        {card.books.slice(0, 3).map((book, index) => (
          <View
            key={book.bookId}
            style={index > 0 ? styles.groupCoverOverlap : undefined}>
            <Cover book={book} size="sm" />
          </View>
        ))}
      </View>
      <Text style={styles.groupCardName} numberOfLines={1}>
        {card.name}
      </Text>
      <View style={styles.groupCardBottom}>
        <Text style={styles.groupCardCount}>{card.count} 本</Text>
        <ChevronRight size={12} color={colors.faint} strokeWidth={1.8} />
      </View>
    </Pressable>
  );
}

export function ShelfView({ mode }: { mode: 'shelf' | 'reading' }) {
  const { shelf, loadingShelf, loadBook, searchOpen, setSearchOpen, refreshShelf } =
    useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [heroSpot, setHeroSpot] = useState<ReadingSpot | null>(null);
  const atTop = useRef(true);
  const dragStartAtTop = useRef(false);
  const blurTarget = useRef<ViewInstance>(null);

  const books = shelf?.books ?? [];
  const groupCards = useMemo(() => buildShelfGroupCards(shelf), [shelf]);
  const cardWidth = Math.max(
    132,
    (width - spacing.three * 2 - 10) / 2
  );

  const allBooks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return books
      .filter((book) => (mode === 'reading' ? isReading(book) : true))
      .filter(
        (book) =>
          !needle ||
          book.title.toLowerCase().includes(needle) ||
          book.author.toLowerCase().includes(needle)
      )
      .sort((a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0));
  }, [books, mode, query]);

  const currentBook = useMemo(() => {
    const ordered = [...books].sort(
      (a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0)
    );
    return (
      ordered.find(
        (book) => (book.progress ?? 0) > 0 && (book.progress ?? 0) < 100
      ) ??
      ordered.find(isReading) ??
      ordered[0]
    );
  }, [books]);

  useFocusEffect(
    useCallback(() => {
      if (mode !== 'shelf' || !currentBook) {
        setHeroSpot(null);
        return;
      }
      let alive = true;
      setHeroSpot(null);
      void (async () => {
        const cached = await dbGet<BookDetail>(
          `book:${currentBook.bookId}`
        );
        const spot = await latestReadingSpot(
          currentBook.bookId,
          cached?.chapters ?? []
        );
        if (alive) setHeroSpot(spot);
      })();
      return () => {
        alive = false;
      };
    }, [currentBook?.bookId, mode])
  );

  const openBook = (book: Book) => {
    void loadBook(book.bookId);
    router.push({ pathname: '/book/[id]', params: { id: book.bookId } });
  };

  const openReader = (book: Book) => {
    void loadBook(book.bookId);
    router.push({ pathname: '/reader/[id]', params: { id: book.bookId } });
  };

  const openGroup = (archiveId: number) => {
    router.push({
      pathname: '/group/[id]',
      params: { id: String(archiveId) },
    });
  };

  const onScroll = (event: any) => {
    atTop.current = event.nativeEvent.contentOffset.y <= 0;
  };

  const onScrollBeginDrag = () => {
    dragStartAtTop.current = atTop.current;
  };

  const onScrollEndDrag = (event: any) => {
    if (!dragStartAtTop.current) return;
    dragStartAtTop.current = false;
    if (event.nativeEvent.contentOffset.y <= 0) setSearchOpen(true);
  };

  const searchHeader = searchOpen ? (
    <View style={[styles.searchHeader, { paddingTop: insets.top + 10 }]}>
      <View style={styles.searchBox}>
        <Search size={15} color={colors.faint} strokeWidth={1.8} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          style={styles.searchInput}
          autoFocus
          spellCheck={false}
          placeholder=""
          placeholderTextColor={colors.faint}
        />
        <Pressable
          hitSlop={8}
          onPress={() => {
            setSearchOpen(false);
            setQuery('');
          }}>
          <X size={16} color={colors.faint} strokeWidth={1.8} />
        </Pressable>
      </View>
    </View>
  ) : null;

  if (loadingShelf && !shelf) {
    return (
      <View style={styles.root}>
        {searchHeader}
        <View
          style={[
            styles.skeletonHome,
            { paddingTop: searchOpen ? 2 : insets.top + 10 },
          ]}>
          <View style={styles.skeletonHero} />
          <View style={styles.skeletonGroupRow}>
            <View style={styles.skeletonGroupCard} />
            <View style={styles.skeletonGroupCard} />
          </View>
        </View>
      </View>
    );
  }

  const progress = Math.max(
    0,
    Math.min(100, currentBook?.progress ?? 0)
  );
  const fallbackBooks = allBooks.slice(0, 10);

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} collapsable={false} style={styles.fill}>
        {searchOpen || mode === 'reading' ? (
          <>
            {searchHeader}
            <FlatList
              data={allBooks}
              keyExtractor={(item) => item.bookId}
              renderItem={({ item }) => (
                <BookRow book={item} onPress={() => openBook(item)} />
              )}
              contentContainerStyle={[
                styles.list,
                {
                  paddingTop: searchOpen ? 2 : insets.top + 10,
                  paddingBottom: 132 + insets.bottom,
                  flexGrow: allBooks.length ? 0 : 1,
                },
              ]}
              showsVerticalScrollIndicator={false}
              initialNumToRender={16}
              maxToRenderPerBatch={16}
              windowSize={9}
              scrollEventThrottle={16}
              onScroll={onScroll}
              onScrollBeginDrag={onScrollBeginDrag}
              onScrollEndDrag={onScrollEndDrag}
              ListEmptyComponent={<EmptyMark />}
            />
          </>
        ) : (
          <ScrollView
            contentContainerStyle={[
              styles.home,
              {
                paddingTop: insets.top + 10,
                paddingBottom: 132 + insets.bottom,
              },
            ]}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={onScroll}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}>
            {currentBook ? (
              <Pressable
                onPress={() => openReader(currentBook)}
                style={({ pressed }) => [
                  styles.hero,
                  pressed ? styles.pressed : null,
                ]}>
                <Cover book={currentBook} size="md" />
                <View style={styles.heroMain}>
                  <Text style={styles.heroKicker}>继续阅读</Text>
                  <Text style={styles.heroTitle} numberOfLines={2}>
                    {currentBook.title}
                  </Text>
                  {currentBook.author && currentBook.author !== '未知作者' ? (
                    <Text style={styles.heroAuthor} numberOfLines={1}>
                      {currentBook.author}
                    </Text>
                  ) : null}
                  <View style={styles.heroProgressRow}>
                    <Text style={styles.heroProgressValue}>
                      {progress > 0 ? `${progress}%` : '未开始'}
                    </Text>
                    <View style={styles.heroTrack}>
                      <View
                        style={[styles.heroFill, { width: `${progress}%` }]}
                      />
                    </View>
                  </View>
                  {heroSpot?.chapterTitle ? (
                    <Text style={styles.heroChapter} numberOfLines={1}>
                      {heroSpot.chapterTitle}
                    </Text>
                  ) : null}
                  {heroSpot?.sentence ? (
                    <Text style={styles.heroSentence} numberOfLines={2}>
                      {`“${heroSpot.sentence}”`}
                    </Text>
                  ) : null}
                  <Text style={styles.heroAction}>继续阅读 →</Text>
                </View>
              </Pressable>
            ) : (
              <View style={styles.emptyHero}>
                <Text style={styles.emptyHeroText}>书架还没有书</Text>
              </View>
            )}

            <View style={styles.groupLabel}>
              <SectionLabel>我的分组</SectionLabel>
            </View>

            {groupCards.length ? (
              <>
                <View style={styles.groupGrid}>
                  {groupCards.map((card) => (
                    <GroupCard
                      key={card.archiveId}
                      card={card}
                      width={cardWidth}
                      onPress={() => openGroup(card.archiveId)}
                    />
                  ))}
                </View>
                <Text style={styles.shelfFooter}>
                  共 {books.length} 本 · 下拉搜索全部书籍
                </Text>
              </>
            ) : (
              <View style={styles.fallback}>
                <Text style={styles.groupHint}>
                  微信读书还没有返回分组数据。下面是最近阅读的 10 本；下拉搜索全部书籍。
                </Text>
                {fallbackBooks.map((book) => (
                  <BookRow
                    key={book.bookId}
                    book={book}
                    onPress={() => openBook(book)}
                  />
                ))}
              </View>
            )}

            <Pressable
              onPress={() => void refreshShelf()}
              disabled={loadingShelf}
              style={({ pressed }) => [
                styles.refreshButton,
                pressed ? styles.pressed : null,
                loadingShelf ? styles.refreshButtonBusy : null,
              ]}>
              {loadingShelf ? (
                <ActivityIndicator size="small" color={colors.accentDeep} />
              ) : (
                <RefreshCw
                  size={14}
                  color={colors.accentDeep}
                  strokeWidth={1.8}
                />
              )}
              <Text style={styles.refreshText}>
                {loadingShelf ? '正在刷新…' : '刷新书架'}
              </Text>
            </Pressable>
          </ScrollView>
        )}
      </BlurTargetView>
      <TopBlur target={blurTarget} color={colors.background} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  fill: {
    flex: 1,
  },
  searchHeader: {
    paddingHorizontal: spacing.three,
    paddingBottom: 8,
  },
  searchBox: {
    minHeight: 40,
    borderRadius: 20,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    paddingVertical: 0,
  },
  list: {
    paddingHorizontal: spacing.three,
    paddingTop: 2,
  },
  home: {
    paddingHorizontal: spacing.three,
    gap: 12,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    padding: 14,
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    backgroundColor: colors.panel,
  },
  heroMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  heroKicker: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 1.8,
  },
  heroTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 23,
  },
  heroAuthor: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  heroProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  heroProgressValue: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  heroTrack: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  heroFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  heroChapter: {
    marginTop: 2,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  heroSentence: {
    color: colors.textSoft,
    fontFamily: fonts.serif,
    fontSize: 12.5,
    lineHeight: 19,
  },
  heroAction: {
    alignSelf: 'flex-end',
    marginTop: 2,
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 10.5,
    letterSpacing: 0.4,
  },
  emptyHero: {
    minHeight: 120,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  emptyHeroText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  groupLabel: {
    marginTop: 6,
  },
  groupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  groupCard: {
    gap: 6,
    padding: 10,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  groupCovers: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
  },
  groupCoverOverlap: {
    marginLeft: -10,
  },
  groupCardName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12.5,
    lineHeight: 18,
  },
  groupCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  groupCardCount: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
  },
  groupHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 18,
    marginBottom: 4,
  },
  shelfFooter: {
    marginTop: 4,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    letterSpacing: 0.3,
  },
  refreshButton: {
    alignSelf: 'center',
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  refreshButtonBusy: {
    opacity: 0.7,
  },
  refreshText: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    letterSpacing: 0.2,
  },
  fallback: {
    gap: 0,
  },
  bookRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  bookTitle: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
  },
  pressed: {
    opacity: 0.55,
  },
  skeletonHome: {
    paddingHorizontal: spacing.three,
    gap: 12,
  },
  skeletonHero: {
    height: 160,
    borderRadius: radius.panel,
    backgroundColor: colors.backgroundSoft,
  },
  skeletonGroupRow: {
    flexDirection: 'row',
    gap: 10,
  },
  skeletonGroupCard: {
    flex: 1,
    height: 120,
    borderRadius: radius.card,
    backgroundColor: colors.backgroundSoft,
  },
});
