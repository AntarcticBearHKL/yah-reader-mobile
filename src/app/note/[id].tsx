import { BlurTargetView } from 'expo-blur';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Download, Search, Sparkles, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBlur } from '@/components/TopBlur';
import { EmptyMark } from '@/components/ui';
import { shareBookNotesMarkdown } from '@/lib/noteExport';
import { colors, fonts, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Highlight, Thought } from '@/types';

type NoteFilter = 'all' | 'highlights' | 'thoughts';

const EMPTY_HIGHLIGHTS: Highlight[] = [];
const EMPTY_THOUGHTS: Thought[] = [];

interface NoteItem {
  key: string;
  kind: 'highlight' | 'thought';
  chapter?: string;
  time?: number;
  text: string;
  quote?: string;
}

function noteDate(time?: number): string {
  if (!time) return '';
  const date = new Date(time > 1e12 ? time : time * 1000);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

function NoteRow({ item }: { item: NoteItem }) {
  const date = noteDate(item.time);
  return (
    <View style={styles.noteRow}>
      <View style={styles.noteHead}>
        <Text
          style={[
            styles.noteKind,
            item.kind === 'thought' ? styles.noteKindThought : null,
          ]}>
          {item.kind === 'highlight' ? '划线' : '想法'}
        </Text>
        {item.chapter ? (
          <Text style={styles.noteChapter} numberOfLines={1}>
            {item.chapter}
          </Text>
        ) : null}
        {date ? <Text style={styles.noteDate}>{date}</Text> : null}
      </View>
      {item.kind === 'highlight' ? (
        <View style={styles.quoteLine}>
          <Text style={styles.highlightText} selectable>
            {item.text}
          </Text>
        </View>
      ) : (
        <>
          {item.quote ? (
            <View style={styles.quoteLine}>
              <Text style={styles.quoteText} selectable>
                {item.quote}
              </Text>
            </View>
          ) : null}
          <Text style={styles.thoughtText} selectable>
            {item.text}
          </Text>
        </>
      )}
    </View>
  );
}

function NoteSeparator() {
  return <View style={styles.noteSeparator} />;
}

export default function NoteDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { detail, detailLoading, loadBook } = useApp();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<NoteFilter>('all');
  const [exporting, setExporting] = useState(false);
  const blurTarget = useRef<ViewInstance>(null);

  useEffect(() => {
    if (!id) return;
    void loadBook(id, false, true);
  }, [id, loadBook]);

  const bookDetail = detail?.book.bookId === id ? detail : null;
  const highlights = bookDetail?.highlights ?? EMPTY_HIGHLIGHTS;
  const thoughts = bookDetail?.thoughts ?? EMPTY_THOUGHTS;

  const items = useMemo<NoteItem[]>(() => {
    const needle = query.trim().toLowerCase();
    const list: NoteItem[] = [];
    if (filter !== 'thoughts') {
      for (const item of highlights) {
        if (needle && !item.markText.toLowerCase().includes(needle)) continue;
        list.push({
          key: `h-${item.bookmarkId}`,
          kind: 'highlight',
          chapter: item.chapterTitle,
          time: item.createTime,
          text: item.markText,
        });
      }
    }
    if (filter !== 'highlights') {
      for (const item of thoughts) {
        const hay = `${item.abstract ?? ''}\n${item.content}`.toLowerCase();
        if (needle && !hay.includes(needle)) continue;
        list.push({
          key: `t-${item.reviewId}`,
          kind: 'thought',
          chapter: item.chapterName,
          time: item.createTime,
          text: item.content,
          quote: item.abstract,
        });
      }
    }
    return list.sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
  }, [filter, highlights, query, thoughts]);

  const handleExport = useCallback(async () => {
    if (!bookDetail || exporting) return;
    setExporting(true);
    try {
      await shareBookNotesMarkdown(bookDetail);
    } catch (error) {
      Alert.alert(
        '无法导出笔记',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setExporting(false);
    }
  }, [bookDetail, exporting]);

  const handleAskAi = useCallback(() => {
    if (!bookDetail) return;
    router.push({
      pathname: '/ai',
      params: {
        surface: 'notes',
        draft: `请按主题整理《${bookDetail.book.title}》（bookId=${bookDetail.book.bookId}）里我的划线和想法，标出我反复关注的主题，并引用几条原文。`,
      },
    });
  }, [bookDetail, router]);

  const loading = detailLoading && !bookDetail;
  const hasNotes = highlights.length + thoughts.length > 0;

  const header = (
    <View style={styles.header}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          onPress={() => router.back()}
          hitSlop={10}
          style={({ pressed }) => [
            styles.backButton,
            pressed ? styles.pressed : null,
          ]}>
          <ArrowLeft size={20} color={colors.text} strokeWidth={1.8} />
        </Pressable>
        <Text style={styles.kicker}>NOTEBOOK</Text>
      </View>
      {bookDetail ? (
        <>
          <Text style={styles.title}>{bookDetail.book.title}</Text>
          <Text style={styles.author} numberOfLines={1}>
            {bookDetail.book.author}
          </Text>
          <Text style={styles.counts}>
            划线 {highlights.length} 条 · 想法 {thoughts.length} 条
          </Text>
          <View style={styles.actions}>
            <Pressable
              disabled={exporting || !hasNotes}
              onPress={() => void handleExport()}
              hitSlop={6}
              style={({ pressed }) => [
                styles.action,
                !hasNotes ? styles.actionDisabled : null,
                pressed ? styles.pressed : null,
              ]}>
              {exporting ? (
                <ActivityIndicator size="small" color={colors.accentDeep} />
              ) : (
                <Download size={14} color={colors.accentDeep} strokeWidth={1.9} />
              )}
              <Text style={styles.actionText}>
                {exporting ? '正在导出…' : '导出 Markdown'}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleAskAi}
              hitSlop={6}
              style={({ pressed }) => [
                styles.action,
                pressed ? styles.pressed : null,
              ]}>
              <Sparkles size={14} color={colors.accentDeep} strokeWidth={1.8} />
              <Text style={styles.actionText}>让 AI 整理</Text>
            </Pressable>
          </View>
        </>
      ) : null}
      {hasNotes ? (
        <>
          <View style={styles.searchBox}>
            <Search size={14} color={colors.faint} strokeWidth={1.8} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              style={styles.searchInput}
              placeholder="搜索划线或想法"
              placeholderTextColor={colors.faint}
              spellCheck={false}
            />
            {query ? (
              <Pressable hitSlop={8} onPress={() => setQuery('')}>
                <X size={15} color={colors.faint} strokeWidth={1.8} />
              </Pressable>
            ) : null}
          </View>
          <View style={styles.filters}>
            {(
              [
                ['all', `全部 ${highlights.length + thoughts.length}`],
                ['highlights', `划线 ${highlights.length}`],
                ['thoughts', `想法 ${thoughts.length}`],
              ] as [NoteFilter, string][]
            ).map(([key, label]) => {
              const active = filter === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setFilter(key)}
                  hitSlop={6}
                  style={styles.filterItem}>
                  <Text
                    style={[
                      styles.filterText,
                      active ? styles.filterTextActive : null,
                    ]}>
                    {label}
                  </Text>
                  <View
                    style={[
                      styles.filterMark,
                      active ? styles.filterMarkActive : null,
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} collapsable={false} style={styles.fill}>
        <FlatList
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) => <NoteRow item={item} />}
          ItemSeparatorComponent={NoteSeparator}
          ListHeaderComponent={header}
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator
                color={colors.accent}
                size="small"
                style={styles.loadingMark}
              />
            ) : !bookDetail || !hasNotes ? (
              <EmptyMark label="还没有笔记" />
            ) : (
              <Text style={styles.emptyText}>没有匹配的笔记</Text>
            )
          }
          contentContainerStyle={[
            styles.list,
            {
              paddingTop: insets.top + 10,
              paddingBottom: insets.bottom + 48,
              flexGrow: items.length ? 0 : 1,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          initialNumToRender={14}
          maxToRenderPerBatch={14}
          windowSize={9}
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
  list: {
    paddingHorizontal: spacing.three,
  },
  header: {
    paddingBottom: 6,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  backButton: {
    width: 32,
    height: 32,
    marginLeft: -6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kicker: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 8.5,
    letterSpacing: 1.8,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 31,
    letterSpacing: 0.3,
  },
  author: {
    marginTop: 4,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  counts: {
    marginTop: 6,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 16,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    marginTop: 12,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  actionDisabled: {
    opacity: 0.4,
  },
  actionText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: 17,
  },
  searchBox: {
    marginTop: 12,
    minHeight: 38,
    borderRadius: 19,
    paddingHorizontal: 13,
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
    fontSize: 13.5,
    paddingVertical: 0,
  },
  filters: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    paddingTop: 10,
    paddingBottom: 4,
  },
  filterItem: {
    alignItems: 'center',
    gap: 3,
  },
  filterText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  filterTextActive: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
  },
  filterMark: {
    width: 12,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'transparent',
  },
  filterMarkActive: {
    backgroundColor: colors.accentDeep,
  },
  noteRow: {
    paddingVertical: 13,
  },
  noteSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
  },
  noteHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  noteKind: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 1,
  },
  noteKindThought: {
    color: colors.toolResult,
  },
  noteChapter: {
    flex: 1,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  noteDate: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.3,
  },
  quoteLine: {
    borderLeftWidth: 2,
    borderLeftColor: colors.accentLine,
    paddingLeft: 10,
  },
  highlightText: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 24,
  },
  quoteText: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 20,
  },
  thoughtText: {
    marginTop: 7,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 23,
  },
  loadingMark: {
    marginTop: 48,
  },
  emptyText: {
    marginTop: 48,
    textAlign: 'center',
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.55,
  },
});
