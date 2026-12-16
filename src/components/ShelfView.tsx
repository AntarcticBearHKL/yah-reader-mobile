import { BlurTargetView } from 'expo-blur';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  BrainCircuit,
  ChevronRight,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react-native';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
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
  index,
  onPress,
}: {
  card: ShelfGroupCard;
  index: number;
  onPress: (archiveId: number) => void;
}) {
  const previewText = card.books
    .slice(0, 3)
    .map((book) => book.title.trim())
    .filter(Boolean)
    .join('  ·  ');
  return (
    <Pressable
      onPress={() => onPress(card.archiveId)}
      style={({ pressed }) => [
        styles.folder,
        pressed ? styles.pressed : null,
      ]}>
      <View style={styles.folderHead}>
        <View style={styles.folderIndexRail}>
          <Text style={styles.folderIndex}>
            {String(index + 1).padStart(2, '0')}
          </Text>
        </View>
        <Text style={styles.folderName} numberOfLines={1}>
          {card.name}
        </Text>
        <View style={styles.folderMeta}>
          <Text style={styles.folderCount}>
            {card.count}
            <Text style={styles.folderUnit}> 本</Text>
          </Text>
          <ChevronRight size={15} color={colors.faint} strokeWidth={1.7} />
        </View>
      </View>
      <Text
        style={[
          styles.folderPreview,
          previewText ? null : styles.folderEmptyText,
        ]}
        numberOfLines={1}>
        {previewText || '空分组'}
      </Text>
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
  const [query, setQuery] = useState('');
  const blurTarget = useRef<ViewInstance>(null);

  // The home screen is the app root: swallow Android back/gesture-back so it
  // never drops the user out to the system launcher. Sub-pages keep normal
  // back navigation because this listener is removed when home loses focus.
  useFocusEffect(
    useCallback(() => {
      if (mode !== 'shelf') return undefined;
      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          if (searchOpen) {
            setSearchOpen(false);
            setQuery('');
          }
          return true;
        }
      );
      return () => subscription.remove();
    }, [mode, searchOpen, setSearchOpen])
  );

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
    ({ item, index }: { item: ShelfGroupCard; index: number }) => (
      <FolderCard card={item} index={index} onPress={openGroup} />
    ),
    [openGroup]
  );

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
                paddingBottom: Math.max(insets.bottom + 28, 40),
                flexGrow: cards.length ? 0 : 1,
              },
            ]}
            showsVerticalScrollIndicator={false}
            initialNumToRender={4}
            maxToRenderPerBatch={4}
            updateCellsBatchingPeriod={40}
            windowSize={5}
            removeClippedSubviews
            ListEmptyComponent={<EmptyMark />}
            ListHeaderComponent={
              cards.length ? (
                <View style={styles.homeHeader}>
                  <View style={styles.homeTitleBlock}>
                    <Text style={styles.homeKicker}>COLLECTION</Text>
                    <Text style={styles.homeTitle}>书架</Text>
                    <View style={styles.homeRule} />
                  </View>
                  <View style={styles.homeStats}>
                    <View style={styles.homeStat}>
                      <Text style={styles.homeStatValue}>{cards.length}</Text>
                      <Text style={styles.homeStatLabel}>分组</Text>
                    </View>
                    <View style={styles.homeStatDivider} />
                    <View style={styles.homeStat}>
                      <Text style={styles.homeStatValue}>{books.length}</Text>
                      <Text style={styles.homeStatLabel}>藏书</Text>
                    </View>
                  </View>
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
            <BrainCircuit
              size={22}
              color={colors.accentDeep}
              strokeWidth={1.7}
            />
            <Text style={styles.sideLabel}>AI</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="搜索书籍"
            onPress={() => {
              setQuery('');
              setSearchOpen(true);
            }}
            style={({ pressed }) => [
              styles.sideButton,
              pressed ? styles.pressed : null,
            ]}>
            <Search size={21} color={colors.accentDeep} strokeWidth={1.9} />
            <Text style={styles.sideLabel}>搜索</Text>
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
  homeHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingBottom: 14,
    marginBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  homeTitleBlock: {
    flexShrink: 1,
  },
  homeKicker: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 8.5,
    letterSpacing: 1.8,
    marginBottom: 2,
  },
  homeTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: 1.2,
  },
  homeRule: {
    width: 26,
    height: 3,
    borderRadius: 1.5,
    marginTop: 4,
    backgroundColor: colors.accentDeep,
  },
  homeStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 4,
  },
  homeStat: {
    alignItems: 'flex-end',
    gap: 1,
  },
  homeStatValue: {
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 17,
    lineHeight: 20,
    letterSpacing: -0.4,
  },
  homeStatLabel: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.8,
  },
  homeStatDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
    backgroundColor: colors.lineStrong,
  },
  folderSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginVertical: 17,
  },
  folder: {
    width: '100%',
  },
  folderHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  folderIndexRail: {
    width: 38,
    height: 32,
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.lineStrong,
  },
  folderIndex: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 14,
    letterSpacing: 1,
  },
  folderName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 30,
    letterSpacing: 0.2,
  },
  folderMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  folderCount: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  folderUnit: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    letterSpacing: 0,
  },
  folderPreview: {
    marginTop: 4,
    marginLeft: 48,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    letterSpacing: 0.15,
  },
  folderEmptyText: {
    color: colors.faint,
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
    shadowColor: '#2b211a',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  sideLabel: {
    color: colors.textSoft,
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
