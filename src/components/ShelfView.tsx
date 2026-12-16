import { BlurTargetView } from 'expo-blur';
import { useRouter } from 'expo-router';
import {
  ChevronRight,
  Folder,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react-native';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookListAction } from '@/components/BookListAction';
import { Cover } from '@/components/Cover';
import { TopBlur } from '@/components/TopBlur';
import { EmptyMark } from '@/components/ui';
import { isReading } from '@/lib/format';
import { buildShelfGroupCards, type ShelfGroupCard } from '@/lib/shelfGroups';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book } from '@/types';

function BookRow({ book, onPress }: { book: Book; onPress: () => void }) {
  return (
    <View style={styles.bookRow}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.bookRowTap,
          pressed ? styles.pressed : null,
        ]}>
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
      <BookListAction book={book} />
    </View>
  );
}

const FolderCard = memo(function FolderCard({
  card,
  previewCount,
  onPress,
}: {
  card: ShelfGroupCard;
  previewCount: number;
  onPress: (archiveId: number) => void;
}) {
  const previewBooks = card.books.slice(0, previewCount);
  return (
    <Pressable
      onPress={() => onPress(card.archiveId)}
      style={({ pressed }) => [
        styles.folder,
        pressed ? styles.pressed : null,
      ]}>
      <View style={styles.folderTab}>
        <Folder size={12} color={colors.accentDeep} strokeWidth={1.9} />
        <Text style={styles.folderTabText}>分组</Text>
      </View>
      <View style={styles.folderBody}>
        <Text style={styles.folderName} numberOfLines={1}>
          {card.name}
        </Text>
        <View style={styles.folderCovers}>
          {previewBooks.length ? (
            previewBooks.map((book) => (
              <Cover key={book.bookId} book={book} size="sm" />
            ))
          ) : (
            <Text style={styles.folderEmptyText}>空分组</Text>
          )}
        </View>
        <View style={styles.folderBottom}>
          <Text style={styles.folderCount}>{card.count} 本</Text>
          <ChevronRight size={13} color={colors.faint} strokeWidth={1.8} />
        </View>
      </View>
    </Pressable>
  );
});

function FolderSeparator() {
  return <View style={styles.folderSeparator} />;
}

function folderKey(item: ShelfGroupCard): string {
  return String(item.archiveId);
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
  const { width: windowWidth } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const atTop = useRef(true);
  const dragStartAtTop = useRef(false);
  const blurTarget = useRef<ViewInstance>(null);

  const previewCount = useMemo(() => {
    const coverWidth = 44;
    const coverGap = 8;
    const innerWidth = Math.max(
      coverWidth,
      windowWidth - spacing.three * 2 - 20
    );
    return Math.max(
      1,
      Math.floor((innerWidth + coverGap) / (coverWidth + coverGap))
    );
  }, [windowWidth]);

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

  const openBook = (book: Book) => {
    void loadBook(book.bookId);
    router.push({ pathname: '/book/[id]', params: { id: book.bookId } });
  };

  const openGroup = useCallback(
    (archiveId: number) => {
      router.push({
        pathname: '/group/[id]',
        params: { id: String(archiveId) },
      });
    },
    [router]
  );

  const renderFolder = useCallback(
    ({ item }: { item: ShelfGroupCard }) => (
      <FolderCard card={item} previewCount={previewCount} onPress={openGroup} />
    ),
    [openGroup, previewCount]
  );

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
            styles.skeletonGrid,
            { paddingTop: searchOpen ? 2 : insets.top + 12 },
          ]}>
          {[0, 1, 2, 3].map((index) => (
            <View key={index} style={styles.skeletonFolder} />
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
                <BookRow
                  book={item}
                  onPress={() => openBook(item)}
                />
              )}
              contentContainerStyle={[
                styles.list,
                {
                  paddingTop: searchOpen ? 2 : insets.top + 12,
                  paddingBottom: insets.bottom + 28,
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
          <FlatList
            data={cards}
            keyExtractor={folderKey}
            renderItem={renderFolder}
            ItemSeparatorComponent={FolderSeparator}
            contentContainerStyle={[
              styles.home,
              {
                paddingTop: insets.top + 12,
                paddingBottom: insets.bottom + 252,
                flexGrow: cards.length ? 0 : 1,
              },
            ]}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={onScroll}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}
            initialNumToRender={4}
            maxToRenderPerBatch={4}
            updateCellsBatchingPeriod={40}
            windowSize={5}
            removeClippedSubviews
            ListEmptyComponent={<EmptyMark />}
            ListFooterComponent={
              cards.length ? (
                <View style={styles.footer}>
                  <Text style={styles.shelfFooter}>
                    共 {books.length} 本 · 下拉搜索全部书籍
                  </Text>
                </View>
              ) : undefined
            }
          />
        )}
      </BlurTargetView>
      <TopBlur target={blurTarget} color={colors.background} />
      {mode === 'shelf' && !searchOpen ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.sideActions,
            { bottom: Math.max(insets.bottom + 16, 24) },
          ]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="AI"
            onPress={() => {
              setSearchOpen(false);
              router.push('/ai');
            }}
            style={({ pressed }) => [
              styles.sideButton,
              pressed ? styles.pressed : null,
            ]}>
            <Sparkles size={22} color={colors.accentDeep} strokeWidth={1.9} />
            <Text style={styles.sideLabel}>AI</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="刷新书架"
            onPress={() => void refreshShelf()}
            style={({ pressed }) => [
              styles.sideButton,
              pressed ? styles.pressed : null,
            ]}>
            {loadingShelf ? (
              <ActivityIndicator size="small" color={colors.accentDeep} />
            ) : (
              <RefreshCw
                size={21}
                color={colors.accentDeep}
                strokeWidth={1.9}
              />
            )}
            <Text style={styles.sideLabel}>刷新</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="设置"
            onPress={() => {
              setSearchOpen(false);
              router.push('/settings');
            }}
            style={({ pressed }) => [
              styles.sideButton,
              pressed ? styles.pressed : null,
            ]}>
            <Settings size={21} color={colors.accentDeep} strokeWidth={1.9} />
            <Text style={styles.sideLabel}>设置</Text>
          </Pressable>
        </View>
      ) : null}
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
  home: {
    paddingHorizontal: spacing.three,
  },
  folderSeparator: {
    height: 12,
  },
  folder: {
    width: '100%',
    alignItems: 'flex-start',
  },
  folderTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 10,
    height: 24,
    paddingHorizontal: 9,
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    borderColor: colors.accentLine,
    backgroundColor: colors.selected,
  },
  folderTabText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 0.8,
  },
  folderBody: {
    width: '100%',
    padding: 10,
    borderRadius: radius.card,
    borderTopLeftRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  folderName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 13.5,
    lineHeight: 19,
  },
  folderCovers: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  folderEmptyText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  folderBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  folderCount: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  bookRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  bookRowTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    minWidth: 0,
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
  footer: {
    marginTop: 24,
    alignItems: 'center',
    gap: 12,
  },
  shelfFooter: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    letterSpacing: 0.3,
  },
  sideActions: {
    position: 'absolute',
    right: 12,
    gap: 12,
    zIndex: 30,
  },
  sideButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
  },
  sideLabel: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 12,
  },
  pressed: {
    opacity: 0.55,
  },
  skeletonGrid: {
    paddingHorizontal: spacing.three,
    gap: 12,
  },
  skeletonFolder: {
    height: 140,
    borderRadius: radius.card,
    backgroundColor: colors.backgroundSoft,
  },
});
