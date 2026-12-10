import { useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewInstance,
} from 'react-native';
import { Search, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import { TopBlur } from '@/components/TopBlur';
import { EmptyMark } from '@/components/ui';
import { isReading } from '@/lib/format';
import { colors, fonts, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book } from '@/types';

export function ShelfView({ mode }: { mode: 'shelf' | 'reading' }) {
  const { shelf, loadingShelf, loadBook, searchOpen, setSearchOpen } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const atTop = useRef(true);
  const dragStartAtTop = useRef(false);
  const blurTarget = useRef<ViewInstance>(null);

  const books = shelf?.books ?? [];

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

  // The shelf is a ten-book surface. The complete library is only exposed by
  // the search state, so the first screen stays calm even for large shelves.
  const data =
    mode === 'shelf' && !searchOpen ? allBooks.slice(0, 10) : allBooks;

  const openBook = (book: Book) => {
    // Start fetching immediately; the detail page shows the cover immediately.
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
        <View style={[styles.skeletonList, { paddingTop: searchOpen ? 2 : insets.top + 10 }]}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
            <View key={item} style={styles.skeletonRow}>
              <View style={styles.skeletonCover} />
              <View style={styles.skeletonTitle} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} collapsable={false} style={styles.fill}>
        {searchHeader}
        <FlatList
          data={data}
          keyExtractor={(item) => item.bookId}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => openBook(item)}
              style={({ pressed }) => [styles.bookRow, pressed ? styles.pressed : null]}>
              <Cover book={item} size="sm" />
              <Text style={styles.bookTitle} numberOfLines={1}>
                {item.title}
              </Text>
            </Pressable>
          )}
          contentContainerStyle={[
            styles.list,
            {
              paddingTop: searchOpen ? 2 : insets.top + 10,
              paddingBottom: 132 + insets.bottom,
              flexGrow: data.length ? 0 : 1,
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
          ListFooterComponent={
            mode === 'shelf' && !searchOpen && allBooks.length > 10 ? (
              <Text style={styles.shelfHint}>
                最近 10 本 · 共 {allBooks.length} 本，搜索查看全部
              </Text>
            ) : undefined
          }
        />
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
  shelfHint: {
    paddingTop: 18,
    paddingBottom: 4,
    textAlign: 'center',
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    letterSpacing: 0.3,
  },
  skeletonList: {
    paddingHorizontal: spacing.three,
    paddingTop: 2,
  },
  skeletonRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  skeletonCover: {
    width: 44,
    height: 60,
    borderRadius: 6,
    backgroundColor: colors.backgroundSoft,
  },
  skeletonTitle: {
    width: '58%',
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.backgroundSoft,
  },
});
