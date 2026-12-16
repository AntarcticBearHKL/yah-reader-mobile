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
  index,
  onOpen,
}: {
  book: Book;
  index: number;
  onOpen: (book: Book) => void;
}) {
  const progress =
    typeof book.progress === 'number'
      ? Math.max(0, Math.min(100, book.progress))
      : undefined;
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onOpen(book)}
        style={({ pressed }) => [
          styles.rowTap,
          pressed ? styles.pressed : null,
        ]}>
        <Text style={styles.index}>
          {String(index + 1).padStart(2, '0')}
        </Text>
        <Cover book={book} size="sm" />
        <View style={styles.rowMain}>
          <Text style={styles.title} numberOfLines={2}>
            {book.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {book.author}
            {progress !== undefined ? (
              <Text style={styles.metaProgress}>  ·  {progress}%</Text>
            ) : null}
          </Text>
          {progress !== undefined ? (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${progress}%` as `${number}%` },
                ]}
              />
            </View>
          ) : null}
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
  // covers and rows mount on the next frame after navigation has begun.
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
    ({ item, index }: { item: Book; index: number }) => (
      <GroupBookRow book={item} index={index} onOpen={openBook} />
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
          initialNumToRender={6}
          maxToRenderPerBatch={6}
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
    minHeight: 80,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  index: {
    width: 22,
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 14,
    letterSpacing: 0.6,
  },
  rowMain: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15.5,
    lineHeight: 21,
    letterSpacing: 0.1,
  },
  meta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
  },
  metaProgress: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 9.5,
  },
  progressTrack: {
    marginTop: 4,
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
    backgroundColor: colors.line,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.accent,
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
    fontFamily: fonts.mono,
    fontSize: 9.5,
    letterSpacing: 0.6,
  },
  pressed: {
    opacity: 0.55,
  },
});
