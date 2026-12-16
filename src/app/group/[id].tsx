import { useLocalSearchParams, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookListAction } from '@/components/BookListAction';
import { Cover } from '@/components/Cover';
import { EmptyMark } from '@/components/ui';
import { groupBooksForArchive } from '@/lib/shelfGroups';
import { colors, fonts, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book } from '@/types';

const PAGE_SIZE = 12;

const GroupBookRow = memo(function GroupBookRow({
  book,
  onOpen,
}: {
  book: Book;
  onOpen: (book: Book) => void;
}) {
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onOpen(book)}
        style={({ pressed }) => [
          styles.rowTap,
          pressed ? styles.pressed : null,
        ]}>
        <Cover book={book} size="sm" />
        <View style={styles.rowMain}>
          <Text style={styles.title} numberOfLines={2}>
            {book.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {book.author}
            {book.progress !== undefined ? ` · ${book.progress}%` : ''}
          </Text>
        </View>
      </Pressable>
      <BookListAction book={book} />
    </View>
  );
});

function groupBookKey(item: Book): string {
  return item.bookId;
}

export default function ShelfGroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { shelf, loadBook } = useApp();
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showList, setShowList] = useState(false);
  const archiveId = Number(id);
  const books = useMemo(
    () => groupBooksForArchive(shelf, archiveId),
    [archiveId, shelf]
  );

  // Commit the near-empty screen first so the tap switches pages immediately;
  // rows and cover images mount on the next frame after navigation has begun.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShowList(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [archiveId]);

  const data = useMemo(
    () => books.slice(0, visibleCount),
    [books, visibleCount]
  );
  const hasMore = data.length < books.length;

  const openBook = useCallback(
    (book: Book) => {
      void loadBook(book.bookId);
      router.push({ pathname: '/book/[id]', params: { id: book.bookId } });
    },
    [loadBook, router]
  );

  const renderItem = useCallback(
    ({ item }: { item: Book }) => (
      <GroupBookRow book={item} onOpen={openBook} />
    ),
    [openBook]
  );

  const loadMore = useCallback(() => {
    if (!hasMore) return;
    setVisibleCount((value) => Math.min(books.length, value + PAGE_SIZE));
  }, [books.length, hasMore]);

  return (
    <View style={styles.page}>
      {showList ? (
        <FlatList
        data={data}
        keyExtractor={groupBookKey}
        renderItem={renderItem}
        ListEmptyComponent={<EmptyMark />}
        ListFooterComponent={
          hasMore ? (
            <View style={styles.moreRow}>
              <ActivityIndicator size="small" color={colors.faint} />
              <Text style={styles.moreText}>加载更多…</Text>
            </View>
          ) : books.length ? (
            <Text style={styles.footerText}>共 {books.length} 本</Text>
          ) : undefined
        }
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        contentContainerStyle={[
          styles.list,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom + 28,
            flexGrow: books.length ? 0 : 1,
          },
        ]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        updateCellsBatchingPeriod={40}
        windowSize={5}
        removeClippedSubviews
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    paddingHorizontal: spacing.three,
  },
  row: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minWidth: 0,
  },
  rowMain: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 21,
  },
  meta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  moreRow: {
    minHeight: 48,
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
  footerText: {
    marginTop: 16,
    textAlign: 'center',
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  pressed: {
    opacity: 0.55,
  },
});
