import { Minus, Plus, Sparkles } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { dbSet } from '@/lib/db';
import { downloadedChapterUids } from '@/lib/chapterCache';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { formatCostCny } from '@/lib/usage';
import { useApp } from '@/state/app';
import type { Chapter } from '@/types';
import { Chip, IconButton, SectionLabel, SheetModal } from './ui';

const MAX_OPTIONS = [
  { value: 100, label: '100 段' },
  { value: 200, label: '200 段' },
  { value: 500, label: '500 段' },
  { value: 0, label: '不限' },
];

export function AiSummarySheet({
  visible,
  onClose,
  bookId,
  chapters,
  currentChapterUid,
  onStarted,
  onExitMode,
  modeEnabled,
  wholeBook,
  imported,
}: {
  visible: boolean;
  onClose: () => void;
  bookId: string;
  chapters: Chapter[];
  currentChapterUid?: number;
  onStarted?: (range: { start: number; end: number }) => void;
  onExitMode?: () => void;
  modeEnabled?: boolean;
  wholeBook?: boolean;
  imported?: boolean;
}) {
  const {
    aiSummary,
    startAiSummary,
    cancelAiSummary,
    settings,
    getBookUsage,
    usageVersion,
    downloads,
  } = useApp();
  const { height } = useWindowDimensions();
  const [chapterCount, setChapterCount] = useState(1);
  const [maxBlocks, setMaxBlocks] = useState(200);
  const [regenerate, setRegenerate] = useState(false);
  const [summarySpent, setSummarySpent] = useState(0);
  const [downloadReady, setDownloadReady] = useState(false);
  const [downloadChecked, setDownloadChecked] = useState(false);
  const [missingDownloads, setMissingDownloads] = useState(0);

  const startIndex = useMemo(() => {
    if (wholeBook) return 0;
    const index = chapters.findIndex((chapter) => chapter.chapterUid === currentChapterUid);
    return index >= 0 ? index : 0;
  }, [chapters, currentChapterUid, wholeBook]);
  const maxCount = wholeBook
    ? chapters.length
    : Math.max(1, Math.min(10, chapters.length - startIndex));
  const count = wholeBook ? chapters.length : Math.min(chapterCount, maxCount);
  const selected = wholeBook
    ? chapters
    : chapters.slice(startIndex, startIndex + count);
  const first = selected[0];
  const last = selected[selected.length - 1];
  const running = aiSummary.running && aiSummary.bookId === bookId;
  const busy = aiSummary.running;
  const hasKey = settings.llm.hasApiKey;
  const bookDownload = downloads.find((item) => item.bookId === bookId);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    void getBookUsage(bookId).then((usage) => {
      if (alive) setSummarySpent(usage.summary.costCny);
    });
    return () => {
      alive = false;
    };
  }, [visible, bookId, usageVersion, getBookUsage]);

  useEffect(() => {
    if (!visible) return;
    if (imported) {
      setDownloadReady(chapters.length > 0);
      setDownloadChecked(true);
      setMissingDownloads(0);
      return;
    }
    let alive = true;
    setDownloadChecked(false);
    void downloadedChapterUids(bookId).then((downloaded) => {
      if (!alive) return;
      const missing = chapters.filter(
        (chapter) => !downloaded.has(chapter.chapterUid)
      ).length;
      setMissingDownloads(missing);
      setDownloadReady(chapters.length > 0 && missing === 0);
      setDownloadChecked(true);
    });
    return () => {
      alive = false;
    };
  }, [
    visible,
    bookId,
    imported,
    chapters,
    bookDownload?.done,
    bookDownload?.status,
  ]);

  const start = async () => {
    if (busy || !downloadReady || !first || !last) return;
    await dbSet(`ai:${bookId}`, {
      enabled: true,
      startChapterUid: first.chapterUid,
      endChapterUid: last.chapterUid,
      updatedAt: Date.now(),
    });
    void startAiSummary(
      bookId,
      first.chapterUid,
      count,
      wholeBook ? 0 : maxBlocks,
      regenerate
    );
    onStarted?.({ start: first.chapterUid, end: last.chapterUid });
    onClose();
  };

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      height={Math.min(height * 0.86, 760)}
      padded={false}
      showGrabber={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.kickerRow}>
          <Sparkles size={14} color={colors.accentDeep} strokeWidth={1.9} />
          <Text style={styles.kicker}>{wholeBook ? 'AI 总结全书' : 'AI 总结阅读'}</Text>
        </View>
        <Text style={styles.description}>
          {wholeBook
            ? '从第 1 章到最后一章，最多 6 路并发总结。开始前不会调用模型；已经总结过的段落会跳过，章概要会重新生成。摘要直接排进正文，左侧有一条细线标记。'
            : '只总结你选定的范围。开始前不会调用模型；生成后摘要直接排进正文，和原文同一版式，左侧有一条细线标记。点摘要段落可换成原文，再点回摘要。少于 60 字的短段落保留原文，不生成总结。'}
        </Text>

        <SectionLabel>总结范围</SectionLabel>
        <View style={styles.rangeCard}>
          {wholeBook ? (
            <>
              <View style={styles.rangeRow}>
                <Text style={styles.rangeLabel}>全书</Text>
                <Text style={styles.rangeTitle} numberOfLines={1}>
                  {chapters.length} 章 · {first?.title ?? '第一章'} → {last?.title ?? '最后一章'}
                </Text>
              </View>
              <Text style={styles.rangeHint}>
                已总结的段落会跳过；重新生成开关可覆盖旧摘要。
              </Text>
            </>
          ) : (
            <>
              <View style={styles.rangeRow}>
                <Text style={styles.rangeLabel}>从</Text>
                <Text style={styles.rangeTitle} numberOfLines={1}>
                  {first?.title ?? '当前章节'}
                </Text>
              </View>
              <View style={styles.rangeRow}>
                <Text style={styles.rangeLabel}>到</Text>
                <Text style={styles.rangeTitle} numberOfLines={1}>
                  {last?.title ?? '当前章节'}
                </Text>
              </View>
              <View style={styles.stepperRow}>
                <Text style={styles.stepperLabel}>连续章节</Text>
                <IconButton
                  icon={Minus}
                  size={15}
                  color={colors.dim}
                  disabled={count <= 1}
                  onPress={() => setChapterCount((value) => Math.max(1, value - 1))}
                />
                <Text style={styles.stepperValue}>{count}</Text>
                <IconButton
                  icon={Plus}
                  size={15}
                  color={colors.dim}
                  disabled={count >= maxCount}
                  onPress={() => setChapterCount((value) => Math.min(maxCount, value + 1))}
                />
                <Text style={styles.stepperHint}>最多 10 章</Text>
              </View>
            </>
          )}
        </View>

        {!wholeBook ? (
          <>
            <SectionLabel>最多总结多少段</SectionLabel>
            <View style={styles.chips}>
              {MAX_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  active={maxBlocks === option.value}
                  onPress={() => setMaxBlocks(option.value)}
                />
              ))}
            </View>
          </>
        ) : null}
        <Text style={styles.estimate}>
          {wholeBook
            ? `全书 ${chapters.length} 章 · 只统计 60 字以上的段落 · 开始后可在阅读器里取消`
            : `只统计 60 字以上的段落 · ${count} 章 · 开始后可在阅读器里取消`}
        </Text>
        <Text style={styles.cost}>
          本书摘要已花费 {formatCostCny(summarySpent)} · 按 DeepSeek 官方价估算 · 从本版起统计
        </Text>

        <Pressable
          onPress={() => setRegenerate((value) => !value)}
          style={({ pressed }) => [
            styles.regenerateRow,
            pressed ? styles.pressed : null,
          ]}>
          <View style={styles.regenerateCopy}>
            <Text style={styles.regenerateLabel}>重新生成已有总结</Text>
            <Text style={styles.regenerateHint}>
              关闭时跳过已总结的段落；开启会覆盖这些段落
            </Text>
          </View>
          <View style={[styles.toggle, regenerate ? styles.toggleOn : null]}>
            <View style={[styles.toggleThumb, regenerate ? styles.toggleThumbOn : null]} />
          </View>
        </Pressable>

        {running ? (
          <View style={styles.progressCard}>
            <View style={styles.progressHead}>
              <Text style={styles.progressTitle}>正在总结</Text>
              <Text style={styles.progressCount}>
                {aiSummary.doneChapters}/{aiSummary.totalChapters} 章 ·{' '}
                {aiSummary.doneBlocks}/{aiSummary.totalBlocks || '—'} 段
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${
                      aiSummary.totalChapters
                        ? Math.min(
                            100,
                            (aiSummary.doneChapters /
                              Math.max(1, aiSummary.totalChapters)) *
                              100
                          )
                        : aiSummary.totalBlocks
                          ? Math.min(
                              100,
                              (aiSummary.doneBlocks / aiSummary.totalBlocks) * 100
                            )
                          : 0
                    }%`,
                  },
                ]}
              />
            </View>
            <Text style={styles.progressCount}>
              已花费 {formatCostCny(summarySpent)} · 完成 {aiSummary.doneBlocks} 段
            </Text>
            <Pressable
              onPress={cancelAiSummary}
              style={({ pressed }) => [styles.cancel, pressed ? styles.pressed : null]}>
              <Text style={styles.cancelText}>取消总结</Text>
            </Pressable>
          </View>
        ) : null}

        {aiSummary.bookId === bookId && aiSummary.error ? (
          <Text style={styles.error}>{aiSummary.error}</Text>
        ) : null}
        {!hasKey ? (
          <Text style={styles.error}>还没有配置模型 API Key，先在「我的 → 模型」填写。</Text>
        ) : null}
        {downloadChecked && !downloadReady ? (
          <Text style={styles.error}>
            还有 {missingDownloads} 章未下载。请先回到目录点「下载全书」，下载完成后才能开始总结。
          </Text>
        ) : null}

        {modeEnabled ? (
          <Pressable
            onPress={onExitMode}
            style={({ pressed }) => [styles.exitMode, pressed ? styles.pressed : null]}>
            <Text style={styles.exitModeText}>退出总结模式，回到原文</Text>
          </Pressable>
        ) : null}

        <Pressable
          disabled={busy || !downloadReady || !first || !hasKey}
          onPress={start}
          style={({ pressed }) => [
            styles.start,
            busy || !downloadReady || !first || !hasKey ? styles.startDisabled : null,
            pressed ? styles.pressed : null,
          ]}>
          <Sparkles size={15} color={colors.background} strokeWidth={2} />
          <Text style={styles.startText}>
            {!downloadChecked
              ? '检查下载…'
              : !downloadReady
                ? '请先下载全书'
                : busy
                  ? '正在总结…'
                  : '开始总结'}
          </Text>
        </Pressable>
        <Text style={styles.footnote}>
          {wholeBook
            ? '全书摘要会从第一章跑到最后一章；已完成段落会跳过，重新生成会覆盖旧摘要。'
            : '一个自然段只保留一条总结；少于 60 字的短段落不生成。重新生成会覆盖旧结果，总结只覆盖你确认的章节和段数。'}
        </Text>
      </ScrollView>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.three,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 8,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kicker: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 2,
  },
  description: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 19,
    marginBottom: 8,
  },
  rangeCard: {
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    padding: 12,
    gap: 7,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rangeLabel: {
    width: 18,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  rangeTitle: {
    flex: 1,
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 12.5,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  stepperLabel: {
    flex: 1,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  stepperValue: {
    minWidth: 26,
    textAlign: 'center',
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  stepperHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
  },
  rangeHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 15,
  },
  chips: {
    flexDirection: 'row',
    gap: 4,
  },
  estimate: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    marginBottom: 4,
  },
  cost: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    marginBottom: 4,
  },
  regenerateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  regenerateCopy: {
    flex: 1,
    gap: 2,
  },
  regenerateLabel: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  regenerateHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
  },
  toggle: {
    width: 38,
    height: 22,
    borderRadius: 11,
    padding: 2,
    backgroundColor: colors.line,
    justifyContent: 'center',
  },
  toggleOn: {
    backgroundColor: colors.accent,
  },
  toggleThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.background,
  },
  toggleThumbOn: {
    alignSelf: 'flex-end',
  },
  progressCard: {
    gap: 8,
    padding: 12,
    borderRadius: radius.panel,
    backgroundColor: colors.selected,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
  },
  progressHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressTitle: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  progressCount: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  cancel: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
  },
  cancelText: {
    color: colors.accentDeep,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  error: {
    color: colors.error,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 17,
  },
  exitMode: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  exitModeText: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  start: {
    minHeight: 46,
    marginTop: 8,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.accent,
  },
  startDisabled: {
    opacity: 0.4,
  },
  startText: {
    color: colors.background,
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  footnote: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 15,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
