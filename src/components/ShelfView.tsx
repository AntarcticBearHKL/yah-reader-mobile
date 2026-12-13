import { useMemo, useRef, useState } from 'react';
import {
  Pressable,
  SectionList,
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

type ShelfSection = {
  title?: string;
  data: Book[];
};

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

  const groupedSections = useMemo<ShelfSection[] | null>(() => {
    if (mode !== 'shelf' || searchOpen) return null;
    const groups = shelf?.groups;
    if (!groups?.length) return null;
    const byId = new Map(allBooks.map((book) => [book.bookId, book]));
    const seen = new Set<string>();
    const ordered = groups
      .map((group, index) => ({ group, index }))
      .sort((a, b) => {
        const aSystem = a.group.archiveId === 1 ? 1 : 0;
        const bSystem = b.group.archiveId === 1 ? 1 : 0;
        return aSystem - bSystem || a.index - b.index;
      })
      .map((entry) => entry.group);
    const sections: ShelfSection[] = [];
    for (const group of ordered) {
      const groupBooks = group.bookIds
        .map((bookId) => byId.get(bookId))
        .filter((book): book is Book => Boolean(book))
        .filter((book) => !seen.has(book.bookId))
        .sort((a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0));
      if (!groupBooks.length) continue;
      for (const book of groupBooks) seen.add(book.bookId);
      sections.push({ title: group.name, data: groupBooks });
    }
    const leftovers = allBooks.filter((book) => !seen.has(book.bookId));
    if (leftovers.length) {
      sections.push({ title: '未分组', data: leftovers });
    }
    return sections.length ? sections : null;
  }, [allBooks, mode, searchOpen, shelf?.groups]);

  // With groups, the whole shelf is shown under its WeRead group names. The
  // old ten-book surface remains the fallback when no group data is available.
  const flatData =
    mode === 'shelf' && !searchOpen && !groupedSections
      ? allBooks.slice(0, 10)
      : allBooks;
  const sections: ShelfSection[] = groupedSections ?? [{ data: flatData }];
  const bookCount = sections.reduce(
    (sum, section) => sum + section.data.length,
    0
  );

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
        <SectionList<Book, ShelfSection>
          sections={sections}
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
          renderSectionHeader={({ section }) =>
            section.title ? (
              <View style={styles.groupHeader}>
                <Text style={styles.groupName}>{section.title}</Text>
                <Text style={styles.groupCount}>{section.data.length}</Text>
              </View>
            ) : null
          }
          stickySectionHeadersEnabled={false}
          contentContainerStyle={[
            styles.list,
            {
              paddingTop: searchOpen ? 2 : insets.top + 10,
              paddingBottom: 132 + insets.bottom,
              flexGrow: bookCount ? 0 : 1,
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
            mode === 'shelf' &&
            !searchOpen &&
            (groupedSections || allBooks.length > 10) ? (
              <Text style={styles.shelfHint}>
                {groupedSections
                  ? `共 ${allBooks.length} 本 · 下拉搜索`
                  : `最近 10 本 · 共 ${allBooks.length} 本，搜索查看全部`}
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
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingTop: 18,
    paddingBottom: 4,
  },
  groupName: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 1.2,
  },
  groupCount: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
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
