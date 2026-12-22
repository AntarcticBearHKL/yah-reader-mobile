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
import {
  HomeNotes,
  NotebookRow,
  sortNotebooks,
  type NoteSort,
} from '@/components/HomeNotes';
import { TopBlur } from '@/components/TopBlur';
import { EmptyMark } from '@/components/ui';
import { isReading } from '@/lib/format';
import { buildShelfGroupCards, type ShelfGroupCard } from '@/lib/shelfGroups';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book, Notebook } from '@/types';

type HomeTab = 'recent' | 'shelf' | 'insights' | 'notes';

const HOME_TABS: { key: HomeTab; label: string; kicker: string }[] = [
  { key: 'recent', label: '近读', kicker: 'RECENT' },
  { key: 'shelf', label: '书架', kicker: 'COLLECTION' },
  { key: 'insights', label: '分析', kicker: 'INSIGHTS' },
  { key: 'notes', label: '笔记', kicker: 'NOTEBOOKS' },
];

const NOTES_AI_PROMPT =
  '请根据我的笔记总览，按主题整理我最近的划线和想法，并告诉我最关注的几个主题。';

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

const HomeSearchRow = memo(function HomeSearchRow({
  book,
  index,
  onPress,
}: {
  book: Book;
  index: number;
  onPress: () => void;
}) {
  const progress = Math.max(
    0,
    Math.min(100, Math.round(book.progress ?? 0))
  );
  return (
    <View style={styles.bookRow}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.homeSearchTap,
          pressed ? styles.pressed : null,
        ]}>
        <View style={styles.homeSearchIndexRail}>
          <Text style={styles.homeSearchIndex}>
            {String(index + 1).padStart(2, '0')}
          </Text>
        </View>
        <View style={styles.homeSearchMain}>
          <Text style={styles.homeSearchTitle} numberOfLines={1}>
            {book.title}
          </Text>
          <Text style={styles.bookMeta} numberOfLines={1}>
            {book.author}
            {book.progress !== undefined ? ` · ${progress}%` : ''}
          </Text>
          {book.progress !== undefined ? (
            <View style={styles.homeSearchTrack}>
              <View
                style={[styles.homeSearchFill, { width: `${progress}%` }]}
              />
            </View>
          ) : null}
        </View>
      </Pressable>
      <BookListAction book={book} />
    </View>
  );
});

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

function HomeHeader({
  tab,
  onChange,
  top,
}: {
  tab: HomeTab;
  onChange: (tab: HomeTab) => void;
  top: number;
}) {
  const active = HOME_TABS.find((item) => item.key === tab) ?? HOME_TABS[0];
  return (
    <View style={[styles.homeHeader, { paddingTop: top }]}>
      <Text style={styles.homeKicker}>{active.kicker}</Text>
      <View style={styles.homeTitles}>
        {HOME_TABS.map((item) => {
          const selected = item.key === tab;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => onChange(item.key)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.homeTitleTab,
                pressed ? styles.pressed : null,
              ]}>
              <Text
                style={[
                  styles.homeTitle,
                  selected ? styles.homeTitleActive : null,
                ]}>
                {item.label}
              </Text>
              <View
                style={[
                  styles.homeRule,
                  selected ? styles.homeRuleActive : null,
                ]}
              />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ShelfView({ mode }: { mode: 'shelf' | 'reading' }) {
  const {
    shelf,
    loadingShelf,
    loadBook,
    notebooks,
    loadingNotebooks,
    searchOpen,
    setSearchOpen,
    refreshShelf,
    refreshNotebooks,
  } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [homeTab, setHomeTab] = useState<HomeTab>('recent');
  const [noteSort, setNoteSort] = useState<NoteSort>('recent');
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

  const books = useMemo(() => shelf?.books ?? [], [shelf]);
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
  const recentBooks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return books
      .filter(
        (book) =>
          (book.readUpdateTime ?? 0) > 0 ||
          (book.progress ?? 0) > 0 ||
          Boolean(book.finishReading)
      )
      .filter(
        (book) =>
          !needle ||
          book.title.toLowerCase().includes(needle) ||
          book.author.toLowerCase().includes(needle)
      )
      .sort((a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0))
      .slice(0, 15);
  }, [books, query]);
  const noteBooks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? notebooks.filter(
          (item) =>
            item.book.title.toLowerCase().includes(needle) ||
            item.book.author.toLowerCase().includes(needle)
        )
      : notebooks;
    return sortNotebooks(filtered, noteSort);
  }, [noteSort, notebooks, query]);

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

  const openNotebook = useCallback(
    (item: Notebook) => {
      router.push({ pathname: '/note/[id]', params: { id: item.bookId } });
    },
    [router]
  );

  const askNotesAi = useCallback(() => {
    setSearchOpen(false);
    router.push({
      pathname: '/ai',
      params: { surface: 'notes', draft: NOTES_AI_PROMPT },
    });
  }, [router, setSearchOpen]);

  const changeTab = useCallback(
    (next: HomeTab) => {
      setHomeTab(next);
      setSearchOpen(false);
      setQuery('');
    },
    [setSearchOpen]
  );

  const renderFolder = useCallback(
    ({ item, index }: { item: ShelfGroupCard; index: number }) => (
      <FolderCard card={item} index={index} onPress={openGroup} />
    ),
    [openGroup]
  );

  const refreshActive = () => {
    if (homeTab === 'notes') void refreshNotebooks();
    else void refreshShelf();
  };
  const refreshing =
    homeTab === 'notes' ? loadingNotebooks : loadingShelf;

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
          placeholder={
            homeTab === 'notes'
              ? '搜索笔记书名或作者'
              : homeTab === 'recent'
                ? '搜索最近阅读的书名或作者'
                : ''
          }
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

  if (
    mode === 'shelf' &&
    homeTab === 'shelf' &&
    loadingShelf &&
    !shelf &&
    !searchOpen
  ) {
    return (
      <View style={styles.root}>
        <HomeHeader tab={homeTab} onChange={changeTab} top={insets.top + 10} />
        <View style={styles.skeletonGrid}>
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
        {mode === 'reading' ? (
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
        ) : searchOpen ? (
          <>
            {searchHeader}
            {homeTab === 'notes' ? (
              <FlatList
                data={noteBooks}
                keyExtractor={(item) => item.bookId}
                renderItem={({ item, index }) => (
                  <NotebookRow
                    item={item}
                    index={index}
                    onPress={openNotebook}
                  />
                )}
                contentContainerStyle={[
                  styles.list,
                  {
                    paddingTop: 2,
                    paddingBottom: insets.bottom + 28,
                    flexGrow: noteBooks.length ? 0 : 1,
                  },
                ]}
                showsVerticalScrollIndicator={false}
                initialNumToRender={16}
                maxToRenderPerBatch={16}
                windowSize={9}
                ListEmptyComponent={<EmptyMark />}
              />
            ) : (
              <FlatList
                data={homeTab === 'recent' ? recentBooks : allBooks}
                keyExtractor={(item) => item.bookId}
                renderItem={({ item, index }) => (
                  <HomeSearchRow
                    book={item}
                    index={index}
                    onPress={() => openBook(item)}
                  />
                )}
                contentContainerStyle={[
                  styles.list,
                  {
                    paddingTop: 2,
                    paddingBottom: insets.bottom + 28,
                    flexGrow: (homeTab === 'recent' ? recentBooks : allBooks)
                      .length
                      ? 0
                      : 1,
                  },
                ]}
                showsVerticalScrollIndicator={false}
                initialNumToRender={16}
                maxToRenderPerBatch={16}
                windowSize={9}
                ListEmptyComponent={
                  <EmptyMark
                    label={
                      homeTab === 'recent' ? '还没有最近阅读' : 'WeRead'
                    }
                  />
                }
              />
            )}
          </>
        ) : (
          <>
            <HomeHeader
              tab={homeTab}
              onChange={changeTab}
              top={insets.top + 10}
            />
            {homeTab === 'recent' ? (
              <FlatList
                data={recentBooks}
                keyExtractor={(item) => item.bookId}
                renderItem={({ item, index }) => (
                  <HomeSearchRow
                    book={item}
                    index={index}
                    onPress={() => openBook(item)}
                  />
                )}
                contentContainerStyle={[
                  styles.home,
                  {
                    paddingTop: 4,
                    paddingBottom: Math.max(insets.bottom + 28, 40),
                    flexGrow: recentBooks.length ? 0 : 1,
                  },
                ]}
                showsVerticalScrollIndicator={false}
                initialNumToRender={15}
                maxToRenderPerBatch={15}
                windowSize={7}
                ListEmptyComponent={<EmptyMark label="还没有最近阅读" />}
              />
            ) : homeTab === 'shelf' ? (
              <FlatList
                data={cards}
                keyExtractor={folderKey}
                renderItem={renderFolder}
                ItemSeparatorComponent={FolderSeparator}
                contentContainerStyle={[
                  styles.home,
                  {
                    paddingTop: 4,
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
              />
            ) : homeTab === 'insights' ? (
              <View style={styles.blank} />
            ) : (
              <HomeNotes
                sort={noteSort}
                onSortChange={setNoteSort}
                onOpenNotebook={openNotebook}
                onAskAi={askNotesAi}
              />
            )}
          </>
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
              router.push({ pathname: '/ai', params: { surface: homeTab } });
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
            accessibilityLabel="搜索"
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
            accessibilityLabel="刷新"
            onPress={refreshActive}
            style={({ pressed }) => [
              styles.sideButton,
              pressed ? styles.pressed : null,
            ]}>
            {refreshing ? (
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
  blank: {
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
    paddingHorizontal: spacing.three,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  homeTitles: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
  },
  homeTitleTab: {
    alignItems: 'flex-start',
  },
  homeKicker: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 8.5,
    letterSpacing: 1.8,
    marginBottom: 2,
  },
  homeTitle: {
    color: colors.faint,
    fontFamily: fonts.bold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: 1.2,
  },
  homeTitleActive: {
    color: colors.text,
  },
  homeRule: {
    width: 26,
    height: 3,
    borderRadius: 1.5,
    marginTop: 4,
    backgroundColor: 'transparent',
  },
  homeRuleActive: {
    backgroundColor: colors.accentDeep,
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
  homeSearchTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    paddingVertical: 10,
  },
  homeSearchIndexRail: {
    width: 36,
    marginRight: 10,
    alignSelf: 'stretch',
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.lineStrong,
  },
  homeSearchIndex: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 14,
    letterSpacing: 1,
  },
  homeSearchMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  homeSearchTitle: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 20,
  },
  homeSearchTrack: {
    marginTop: 3,
    height: 2,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  homeSearchFill: {
    height: '100%',
    backgroundColor: colors.accent,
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
    paddingTop: 12,
    gap: 12,
  },
  skeletonFolder: {
    height: 140,
    borderRadius: radius.card,
    backgroundColor: colors.backgroundSoft,
  },
});
