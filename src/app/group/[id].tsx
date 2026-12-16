import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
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

const PAGE_SIZE = 15;

export default function ShelfGroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { shelf, loadBook } = useApp();
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const archiveId = Number(id);
  const books = useMemo(
    () => groupBooksForArchive(shelf, archiveId),
    [archiveId, shelf]
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [archiveId]);

  const data = books.slice(0, visibleCount);
  const hasMore = data.length < books.length;

  const openBook = (book: Book) => {
    void loadBook(book.bookId);
    router.push({ pathname: '/book/[id]', params: { id: book.bookId } });
  };

  return (
    <View style={styles.page}>
      <FlatList
        data={data}
        keyExtractor={(item) => item.bookId}
        renderItem={({ item }) => {
          return (
            <View style={styles.row}>
              <Pressable
                onPress={() => openBook(item)}
                style={({ pressed }) => [
                  styles.rowTap,
                  pressed ? styles.pressed : null,
                ]}>
                <Cover book={item} size="sm" />
                <View style={styles.rowMain}>
                  <Text style={styles.title} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {item.author}
                    {item.progress !== undefined ? ` · ${item.progress}%` : ''}
                  </Text>
                </View>
              </Pressable>
              <BookListAction book={item} />
            </View>
          );
        }}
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
        onEndReached={() => {
          if (!hasMore) return;
          setVisibleCount((value) =>
            Math.min(books.length, value + PAGE_SIZE)
          );
        }}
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
        initialNumToRender={16}
        maxToRenderPerBatch={15}
        windowSize={9}
      />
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
