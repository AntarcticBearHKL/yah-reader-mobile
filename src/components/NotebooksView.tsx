import { useRouter } from 'expo-router';
import { Highlighter, MessageSquareQuote, Search, X } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewInstance,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import { TopBlur } from '@/components/TopBlur';
import { EmptyMark } from '@/components/ui';
import { formatCount } from '@/lib/format';
import { colors, fonts, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';

export function NotebooksView() {
  const { notebooks, loadingNotebooks, refreshNotebooks, searchOpen, setSearchOpen } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const blurTarget = useRef<ViewInstance>(null);

  const data = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return notebooks
      .filter(
        (item) =>
          !needle ||
          item.book.title.toLowerCase().includes(needle) ||
          item.book.author.toLowerCase().includes(needle)
      )
      .sort((a, b) => (b.sort ?? 0) - (a.sort ?? 0));
  }, [notebooks, query]);

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} collapsable={false} style={styles.fill}>
        {searchOpen ? (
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
        ) : null}

        <FlatList
          data={data}
          keyExtractor={(item) => item.bookId}
          contentContainerStyle={[
            styles.list,
            {
              paddingTop: searchOpen ? 2 : insets.top + 10,
              paddingBottom: 132 + insets.bottom,
              flexGrow: data.length ? 0 : 1,
            },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={loadingNotebooks}
              onRefresh={() => void refreshNotebooks()}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressBackgroundColor={colors.background}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/book/[id]',
                  params: { id: item.bookId, tab: 'highlights' },
                })
              }
              style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
              <Cover book={item.book} size="sm" />
              <View style={styles.main}>
                <Text style={styles.title} numberOfLines={1}>
                  {item.book.title}
                </Text>
                <Text style={styles.author} numberOfLines={1}>
                  {item.book.author}
                </Text>
                <View style={styles.meta}>
                  <Highlighter size={11} color={colors.faint} strokeWidth={1.8} />
                  <Text style={styles.metaText}>{formatCount(item.noteCount)}</Text>
                  <MessageSquareQuote size={11} color={colors.faint} strokeWidth={1.8} />
                  <Text style={styles.metaText}>{formatCount(item.reviewCount)}</Text>
                </View>
              </View>
            </Pressable>
          )}
          ListEmptyComponent={
            loadingNotebooks ? (
              <ActivityIndicator
                color={colors.accent}
                size="small"
                style={styles.loadingMark}
              />
            ) : (
              <EmptyMark />
            )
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
  loadingMark: {
    marginTop: 48,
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
    paddingTop: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pressed: {
    opacity: 0.6,
  },
  main: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14.5,
  },
  author: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  metaText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    marginRight: 6,
  },
});
