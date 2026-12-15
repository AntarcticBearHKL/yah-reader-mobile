import { BlurTargetView } from 'expo-blur';
import { useRouter } from 'expo-router';
import {
  Check,
  ChevronRight,
  Download,
  Folder,
  RefreshCw,
  Search,
  X,
} from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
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
import { EmptyMark } from '@/components/ui';
import { isReading } from '@/lib/format';
import { buildShelfGroupCards, type ShelfGroupCard } from '@/lib/shelfGroups';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book, BookDownloadState } from '@/types';

function BookRow({
  book,
  onPress,
  download,
  onDownload,
}: {
  book: Book;
  onPress: () => void;
  download?: BookDownloadState;
  onDownload: () => void;
}) {
  const status = download?.status;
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
      {book.imported ? null : (
        <Pressable
          onPress={onDownload}
          hitSlop={8}
          disabled={status === 'running' || status === 'queued' || status === 'done'}
          style={({ pressed }) => [
            styles.downloadButton,
            pressed ? styles.pressed : null,
          ]}>
          {status === 'running' ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : status === 'queued' ? (
            <Text style={styles.downloadQueued}>排队</Text>
          ) : status === 'done' ? (
            <Check size={16} color={colors.toolResult} strokeWidth={2} />
          ) : (
            <Download size={16} color={colors.dim} strokeWidth={1.8} />
          )}
        </Pressable>
      )}
    </View>
  );
}

function FolderCard({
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
        styles.folder,
        { width },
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
          {card.books.slice(0, 3).map((book, index) => (
            <View
              key={book.bookId}
              style={index > 0 ? styles.folderCoverOverlap : undefined}>
              <Cover book={book} size="sm" />
            </View>
          ))}
        </View>
        <View style={styles.folderBottom}>
          <Text style={styles.folderCount}>{card.count} 本</Text>
          <ChevronRight size={13} color={colors.faint} strokeWidth={1.8} />
        </View>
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
    downloads,
    downloadBook,
  } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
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
  const cardWidth = Math.max(140, (width - spacing.three * 2 - 10) / 2);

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
            styles.skeletonGrid,
            { paddingTop: searchOpen ? 2 : insets.top + 56 },
          ]}>
          {[0, 1, 2, 3].map((index) => (
            <View
              key={index}
              style={[styles.skeletonFolder, { width: cardWidth }]}
            />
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
                  download={downloads.find(
                    (download) => download.bookId === item.bookId
                  )}
                  onDownload={() => void downloadBook(item.bookId)}
                />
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
          <ScrollView
            contentContainerStyle={[
              styles.home,
              {
                paddingTop: insets.top + 56,
                paddingBottom: 132 + insets.bottom,
              },
            ]}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={onScroll}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}>
            {cards.length ? (
              <View style={styles.folderGrid}>
                {cards.map((card) => (
                  <FolderCard
                    key={card.archiveId}
                    card={card}
                    width={cardWidth}
                    onPress={() => openGroup(card.archiveId)}
                  />
                ))}
              </View>
            ) : (
              <EmptyMark />
            )}

            {cards.length ? (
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
              </View>
            ) : null}
          </ScrollView>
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
  home: {
    paddingHorizontal: spacing.three,
    gap: 14,
  },
  folderGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  folder: {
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
    marginTop: 8,
  },
  folderCoverOverlap: {
    marginLeft: -10,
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
  downloadButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadQueued: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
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
    marginTop: 10,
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
  skeletonGrid: {
    paddingHorizontal: spacing.three,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  skeletonFolder: {
    height: 150,
    borderRadius: radius.card,
    backgroundColor: colors.backgroundSoft,
  },
});
