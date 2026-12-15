import { BlurTargetView } from 'expo-blur';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Check, Download } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import { TopBlur } from '@/components/TopBlur';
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
  const blurTarget = useRef<ViewInstance>(null);
  const archiveId = Number(id);
  const books = useMemo(
    () => groupBooksForArchive(shelf, archiveId),
    [archiveId, shelf]
  );
  const name =
    archiveId === -1
      ? '全部书籍'
      : archiveId === 0
        ? '未分组'
        : shelf?.groups?.find((group) => group.archiveId === archiveId)?.name ??
          '分组';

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
      <BlurTargetView ref={blurTarget} collapsable={false} style={styles.fill}>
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
          ListHeaderComponent={
            <View style={[styles.header, { paddingTop: insets.top + 56 }]}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.backLink,
                  pressed ? styles.pressed : null,
                ]}>
                <ArrowLeft size={14} color={colors.accentDeep} strokeWidth={1.9} />
                <Text style={styles.backText}>书架</Text>
              </Pressable>
              <Text style={styles.groupName} numberOfLines={2}>
                {name}
              </Text>
              <Text style={styles.groupCount}>{books.length} 本</Text>
            </View>
          }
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
              paddingBottom: insets.bottom + 28,
              flexGrow: books.length ? 0 : 1,
            },
          ]}
          showsVerticalScrollIndicator={false}
          initialNumToRender={16}
          maxToRenderPerBatch={15}
          windowSize={9}
        />
      </BlurTargetView>
      <TopBlur
        target={blurTarget}
        color={colors.background}
        blurExtra={48}
        fade={0}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  fill: {
    flex: 1,
  },
  list: {
    paddingHorizontal: spacing.three,
  },
  header: {
    paddingBottom: 14,
    gap: 4,
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingVertical: 4,
    marginBottom: 6,
  },
  backText: {
    color: colors.accentDeep,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  groupName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 31,
  },
  groupCount: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    marginTop: 2,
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
