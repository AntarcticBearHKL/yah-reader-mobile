import { ChevronRight, Sparkles } from 'lucide-react-native';
import { memo, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyMark } from '@/components/ui';
import { formatCount } from '@/lib/format';
import { colors, fonts, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Notebook } from '@/types';

export type NoteSort = 'recent' | 'highlights' | 'thoughts';

const SORT_OPTIONS: { key: NoteSort; label: string }[] = [
  { key: 'recent', label: '最近' },
  { key: 'highlights', label: '划线多' },
  { key: 'thoughts', label: '想法多' },
];

export function sortNotebooks(list: Notebook[], sort: NoteSort): Notebook[] {
  const score = (item: Notebook) => {
    if (sort === 'highlights') return item.noteCount || 0;
    if (sort === 'thoughts') return item.reviewCount || 0;
    return item.sort ?? 0;
  };
  return [...list].sort((a, b) => {
    const primary = score(b) - score(a);
    if (primary !== 0) return primary;
    const recent = (b.sort ?? 0) - (a.sort ?? 0);
    if (recent !== 0) return recent;
    return a.bookId.localeCompare(b.bookId);
  });
}

export const NotebookRow = memo(function NotebookRow({
  item,
  index,
  onPress,
}: {
  item: Notebook;
  index: number;
  onPress: (item: Notebook) => void;
}) {
  const highlights = item.noteCount || 0;
  const thoughts = item.reviewCount || 0;
  const progress =
    item.markedStatus === 1
      ? '已读完'
      : item.readingProgress
        ? `${Math.round(item.readingProgress)}%`
        : '';
  return (
    <Pressable
      onPress={() => onPress(item)}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
      <View style={styles.indexRail}>
        <Text style={styles.indexText}>
          {String(index + 1).padStart(2, '0')}
        </Text>
      </View>
      <View style={styles.rowMain}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {item.book.title}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {item.book.author}
          {progress ? ` · ${progress}` : ''}
        </Text>
      </View>
      <View style={styles.rowCounts}>
        <View style={styles.countLine}>
          <Text style={styles.countValue}>{formatCount(highlights)}</Text>
          <Text style={styles.countLabel}>划线</Text>
        </View>
        {thoughts > 0 ? (
          <View style={styles.countLine}>
            <Text style={styles.countValueSoft}>{formatCount(thoughts)}</Text>
            <Text style={styles.countLabel}>想法</Text>
          </View>
        ) : null}
      </View>
      <ChevronRight size={15} color={colors.faint} strokeWidth={1.7} />
    </Pressable>
  );
});

export function HomeNotes({
  sort,
  onSortChange,
  onOpenNotebook,
  onAskAi,
}: {
  sort: NoteSort;
  onSortChange: (sort: NoteSort) => void;
  onOpenNotebook: (item: Notebook) => void;
  onAskAi: () => void;
}) {
  const { notebooks, loadingNotebooks } = useApp();
  const insets = useSafeAreaInsets();
  const data = useMemo(() => sortNotebooks(notebooks, sort), [notebooks, sort]);
  const totals = useMemo(() => {
    let highlights = 0;
    let thoughts = 0;
    let bookmarks = 0;
    for (const item of notebooks) {
      highlights += item.noteCount || 0;
      thoughts += item.reviewCount || 0;
      bookmarks += item.bookmarkCount || 0;
    }
    return { highlights, thoughts, bookmarks };
  }, [notebooks]);

  return (
    <FlatList
      data={data}
      keyExtractor={(item) => item.bookId}
      renderItem={({ item, index }) => (
        <NotebookRow item={item} index={index} onPress={onOpenNotebook} />
      )}
      contentContainerStyle={[
        styles.list,
        {
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom + 28, 40),
          flexGrow: data.length ? 0 : 1,
        },
      ]}
      showsVerticalScrollIndicator={false}
      initialNumToRender={12}
      maxToRenderPerBatch={12}
      windowSize={7}
      ListHeaderComponent={
        <View>
          <View style={styles.summary}>
            <View style={styles.summaryMainRow}>
              <Text style={styles.summaryCount}>{notebooks.length}</Text>
              <Text style={styles.summaryUnit}> 本书有笔记</Text>
            </View>
            <Text style={styles.summaryMeta}>
              划线 {formatCount(totals.highlights)} · 想法{' '}
              {formatCount(totals.thoughts)} · 书签{' '}
              {formatCount(totals.bookmarks)}
            </Text>
            <Pressable
              onPress={onAskAi}
              hitSlop={6}
              style={({ pressed }) => [
                styles.aiLink,
                pressed ? styles.pressed : null,
              ]}>
              <Sparkles size={13} color={colors.accentDeep} strokeWidth={1.8} />
              <Text style={styles.aiLinkText}>让 AI 按主题整理笔记</Text>
              <ChevronRight
                size={13}
                color={colors.accentDeep}
                strokeWidth={1.8}
              />
            </Pressable>
          </View>
          <View style={styles.sortRow}>
            <Text style={styles.sortLabel}>排序</Text>
            {SORT_OPTIONS.map((option) => {
              const active = option.key === sort;
              return (
                <Pressable
                  key={option.key}
                  onPress={() => onSortChange(option.key)}
                  hitSlop={6}
                  style={styles.sortItem}>
                  <Text
                    style={[
                      styles.sortText,
                      active ? styles.sortTextActive : null,
                    ]}>
                    {option.label}
                  </Text>
                  <View
                    style={[
                      styles.sortMark,
                      active ? styles.sortMarkActive : null,
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>
      }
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
  );
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: spacing.three,
  },
  loadingMark: {
    marginTop: 48,
  },
  summary: {
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  summaryMainRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  summaryCount: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  summaryUnit: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  summaryMeta: {
    marginTop: 3,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
  },
  aiLink: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
  },
  aiLinkText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: 17,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    paddingTop: 9,
    paddingBottom: 10,
  },
  sortLabel: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    letterSpacing: 1,
  },
  sortItem: {
    alignItems: 'center',
    gap: 3,
  },
  sortText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  sortTextActive: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
  },
  sortMark: {
    width: 12,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'transparent',
  },
  sortMarkActive: {
    backgroundColor: colors.accentDeep,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  indexRail: {
    width: 36,
    height: 28,
    marginRight: 10,
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.lineStrong,
  },
  indexText: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 14,
    letterSpacing: 1,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  rowTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: 0.1,
  },
  rowMeta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
  },
  rowCounts: {
    alignItems: 'flex-end',
    gap: 2,
    marginLeft: 10,
    marginRight: 6,
  },
  countLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  countValue: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  countValueSoft: {
    color: colors.textSoft,
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  countLabel: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
  },
  pressed: {
    opacity: 0.55,
  },
});
