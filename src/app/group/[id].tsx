import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, Download } from 'lucide-react-native';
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
  const { shelf, loadBook, downloads, downloadBook } = useApp();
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
          const download = downloads.find(
            (entry) => entry.bookId === item.bookId
          );
          const status = download?.status;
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
              {item.imported ? null : (
                <Pressable
                  onPress={() => void downloadBook(item.bookId)}
                  hitSlop={8}
                  disabled={
                    status === 'running' ||
                    status === 'queued' ||
                    status === 'done'
                  }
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
