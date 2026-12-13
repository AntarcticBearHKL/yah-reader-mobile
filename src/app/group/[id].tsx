import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import { EmptyMark, IconButton } from '@/components/ui';
import { groupBooksForArchive } from '@/lib/shelfGroups';
import { colors, fonts, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book } from '@/types';

export default function ShelfGroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { shelf, loadBook } = useApp();
  const archiveId = Number(id);
  const books = groupBooksForArchive(shelf, archiveId);
  const name =
    archiveId === 0
      ? '未分组'
      : shelf?.groups?.find((group) => group.archiveId === archiveId)?.name ??
        '分组';

  const openBook = (book: Book) => {
    void loadBook(book.bookId);
    router.push({ pathname: '/book/[id]', params: { id: book.bookId } });
  };

  return (
    <View style={styles.page}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <IconButton
          icon={ArrowLeft}
          onPress={() => router.back()}
          color={colors.textSoft}
          size={20}
        />
        <View style={styles.headerText}>
          <Text style={styles.headerKicker}>书架分组</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {name}
          </Text>
        </View>
        <Text style={styles.headerCount}>{books.length} 本</Text>
      </View>

      <FlatList
        data={books}
        keyExtractor={(item) => item.bookId}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => openBook(item)}
            style={({ pressed }) => [
              styles.row,
              pressed ? styles.pressed : null,
            ]}>
            <Cover book={item} size="sm" />
            <View style={styles.rowMain}>
              <Text style={styles.title} numberOfLines={2}>
                {item.title}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {item.author} · {item.progress ?? 0}%
              </Text>
            </View>
          </Pressable>
        )}
        contentContainerStyle={[
          styles.list,
          {
            paddingBottom: insets.bottom + 24,
            flexGrow: books.length ? 0 : 1,
          },
        ]}
        ListEmptyComponent={<EmptyMark />}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: spacing.three,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    backgroundColor: colors.background,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  headerKicker: {
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 2.4,
  },
  headerTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  headerCount: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  list: {
    paddingHorizontal: spacing.three,
  },
  row: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowMain: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  meta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  pressed: {
    opacity: 0.55,
  },
});
