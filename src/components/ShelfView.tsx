import { BlurTargetView } from 'expo-blur';
import { useRouter } from 'expo-router';
import { RefreshCw, Search, X } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import { TopBlur } from '@/components/TopBlur';
import { EmptyMark } from '@/components/ui';
import { isReading } from '@/lib/format';
import { buildShelfGroupCards, type ShelfGroupCard } from '@/lib/shelfGroups';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book } from '@/types';

const PAGE_SIZE = 15;

type ShelfRow =
  | { kind: 'book'; book: Book }
  | { kind: 'more'; archiveId: number };

type ShelfSection = {
  archiveId: number;
  title: string;
  count: number;
  data: ShelfRow[];
};

function BookRow({ book, onPress }: { book: Book; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.bookRow, pressed ? styles.pressed : null]}>
      <Cover book={book} size="sm" />
      <View style={styles.bookRowMain}>
        <Text style={styles.bookTitle} numberOfLines={2}>
          {book.title}
        </Text>
        <Text style={styles.bookMeta} numberOfLines={1}>
          {book.author}
          {book.progress !== undefined ? ` · ${book.progress}%` : ''}
        </Text>
      </View>
    </Pressable>
  );
}

export function ShelfView({ mode }: { mode: 'shelf' | 'reading' }) {
  const {
    shelf,
    loadingShelf,
    loadBook,
    searchOpen,
    setSearchOpen,
    refreshShelf,
  } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [visibleCounts, setVisibleCounts] = useState<Record<number, number>>(
    {}
  );
  const atTop = useRef(true);
  const dragStartAtTop = useRef(false);
  const blurTarget = useRef<ViewInstance>(null);

  const books = shelf?.books ?? [];
  const groupCards = useMemo(() => buildShelfGroupCards(shelf), [shelf]);
  const cards = useMemo<ShelfGroupCard[]>(() => {
    if (groupCards.length) return groupCards;
    if (!books.length) return [];
    return [
      {
        archiveId: -1,
        name: '全部书籍',
        books: [...books].sort(
          (a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0)
        ),
        count: books.length,
      },
    ];
  }, [books, groupCards]);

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

  const sections = useMemo<ShelfSection[]>(() => {
    if (mode !== 'shelf') return [];
    return cards.map((card) => {
      const visible = Math.min(
        card.books.length,
        visibleCounts[card.archiveId] ?? PAGE_SIZE
      );
      const data: ShelfRow[] = card.books
        .slice(0, visible)
        .map((book) => ({ kind: 'book', book }));
      if (visible < card.books.length) {
        data.push({ kind: 'more', archiveId: card.archiveId });
      }
      return {
        archiveId: card.archiveId,
        title: card.name,
        count: card.books.length,
        data,
      };
    });
  }, [cards, mode, visibleCounts]);

  const loadMoreRef = useRef<(archiveId: number) => void>(() => undefined);
  const loadMore = useCallback(
    (archiveId: number) => {
      const card = cards.find((item) => item.archiveId === archiveId);
      if (!card) return;
      setVisibleCounts((previous) => {
        const current = previous[archiveId] ?? PAGE_SIZE;
        if (current >= card.books.length) return previous;
        return {
          ...previous,
          [archiveId]: Math.min(
            card.books.length,
            current + PAGE_SIZE
          ),
        };
      });
    },
    [cards]
  );
  loadMoreRef.current = loadMore;

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: ShelfRow }> }) => {
      for (const entry of viewableItems) {
        if (entry.item?.kind === 'more') {
          loadMoreRef.current(entry.item.archiveId);
        }
      }
    }
  ).current;

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 10,
  }).current;

  const openBook = (book: Book) => {
    void loadBook(book.bookId);
    router.push({ pathname: '/book/[id]', params: { id: book.bookId } });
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
            styles.skeletonList,
            { paddingTop: searchOpen ? 2 : insets.top + 24 },
          ]}>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <View key={index} style={styles.skeletonRow} />
          ))}
        </View>
      </View>
    );
  }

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
                  paddingTop: searchOpen ? 2 : insets.top + 56,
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
          <SectionList<ShelfRow, ShelfSection>
            sections={sections}
            keyExtractor={(item) =>
              item.kind === 'book'
                ? item.book.bookId
                : `more-${item.archiveId}`
            }
            renderItem={({ item }) =>
              item.kind === 'book' ? (
                <BookRow
                  book={item.book}
                  onPress={() => openBook(item.book)}
                />
              ) : (
                <View style={styles.moreRow}>
                  <ActivityIndicator size="small" color={colors.faint} />
                  <Text style={styles.moreText}>加载更多…</Text>
                </View>
              )
            }
            renderSectionHeader={({ section }) => (
              <View style={styles.groupHeader}>
                <Text style={styles.groupName}>{section.title}</Text>
                <Text style={styles.groupCount}>{section.count}</Text>
              </View>
            )}
            stickySectionHeadersEnabled={false}
            contentContainerStyle={[
              styles.list,
              {
                paddingTop: insets.top + 56,
                paddingBottom: 132 + insets.bottom,
                flexGrow: sections.length ? 0 : 1,
              },
            ]}
            showsVerticalScrollIndicator={false}
            initialNumToRender={20}
            maxToRenderPerBatch={15}
            windowSize={9}
            scrollEventThrottle={16}
            onScroll={onScroll}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            ListEmptyComponent={<EmptyMark />}
            ListFooterComponent={
              <View style={styles.footer}>
                <Text style={styles.shelfFooter}>
                  共 {books.length} 本 · 下拉搜索全部书籍
                </Text>
                <Pressable
                  onPress={() => void refreshShelf()}
                  disabled={loadingShelf}
                  style={({ pressed }) => [
                    styles.refreshButton,
                    pressed ? styles.pressed : null,
                    loadingShelf ? styles.refreshButtonBusy : null,
                  ]}>
                  {loadingShelf ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.accentDeep}
                    />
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
              </View>
            }
          />
        )}
      </BlurTargetView>
      <TopBlur
        target={blurTarget}
        color={colors.background}
        blurExtra={searchOpen ? 0 : 48}
        fade={0}
      />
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
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingTop: 18,
    paddingBottom: 4,
  },
  groupName: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 1.2,
  },
  groupCount: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
  },
  bookRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  bookRowMain: {
    flex: 1,
    gap: 3,
  },
  bookTitle: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
  },
  bookMeta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  moreRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  moreText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  footer: {
    marginTop: 18,
    alignItems: 'center',
    gap: 12,
  },
  shelfFooter: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    letterSpacing: 0.3,
  },
  refreshButton: {
    alignSelf: 'center',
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
  pressed: {
    opacity: 0.55,
  },
  skeletonList: {
    paddingHorizontal: spacing.three,
    gap: 12,
  },
  skeletonRow: {
    height: 76,
    borderRadius: radius.card,
    backgroundColor: colors.backgroundSoft,
  },
});
