import { Minus, Plus, Sparkles } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { dbSet } from '@/lib/db';
import { colors, fonts, radius, spacing } from '@/lib/theme';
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
}: {
  visible: boolean;
  onClose: () => void;
  bookId: string;
  chapters: Chapter[];
  currentChapterUid?: number;
  onStarted?: (range: { start: number; end: number }) => void;
  onExitMode?: () => void;
  modeEnabled?: boolean;
}) {
  const { aiSummary, startAiSummary, cancelAiSummary, settings } = useApp();
  const { height } = useWindowDimensions();
  const [chapterCount, setChapterCount] = useState(1);
  const [maxBlocks, setMaxBlocks] = useState(200);
  const [regenerate, setRegenerate] = useState(false);

  const startIndex = useMemo(() => {
    const index = chapters.findIndex((chapter) => chapter.chapterUid === currentChapterUid);
    return index >= 0 ? index : 0;
  }, [chapters, currentChapterUid]);
  const maxCount = Math.max(1, Math.min(10, chapters.length - startIndex));
  const count = Math.min(chapterCount, maxCount);
  const selected = chapters.slice(startIndex, startIndex + count);
  const first = selected[0];
  const last = selected[selected.length - 1];
  const estimate = useMemo(() => {
    const words = selected.reduce((sum, chapter) => sum + (chapter.wordCount ?? 0), 0);
    const estimated = words > 0 ? Math.ceil(words / 450) : 0;
    return maxBlocks > 0 ? Math.min(estimated, maxBlocks) : estimated;
  }, [maxBlocks, selected]);
  const running = aiSummary.running && aiSummary.bookId === bookId;
  const hasKey = settings.llm.hasApiKey;

  const start = async () => {
    if (running || !first || !last) return;
    await dbSet(`ai:${bookId}`, {
      enabled: true,
      startChapterUid: first.chapterUid,
      endChapterUid: last.chapterUid,
      updatedAt: Date.now(),
    });
    void startAiSummary(bookId, first.chapterUid, count, maxBlocks, regenerate);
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
          <Text style={styles.kicker}>AI 总结阅读</Text>
        </View>
        <Text style={styles.description}>
          只总结你选定的范围。开始前不会调用模型；生成后正文默认收起，只显示每段摘要，点摘要再看原文。
        </Text>

        <SectionLabel>总结范围</SectionLabel>
        <View style={styles.rangeCard}>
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
        </View>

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
        <Text style={styles.estimate}>
          约 {estimate || '—'} 段 · {count} 章 · 开始后可在阅读器里取消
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
                      aiSummary.totalBlocks
                        ? Math.min(100, (aiSummary.doneBlocks / aiSummary.totalBlocks) * 100)
                        : Math.min(
                            100,
                            (aiSummary.doneChapters / Math.max(1, aiSummary.totalChapters)) * 100
                          )
                    }%`,
                  },
                ]}
              />
            </View>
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

        {modeEnabled ? (
          <Pressable
            onPress={onExitMode}
            style={({ pressed }) => [styles.exitMode, pressed ? styles.pressed : null]}>
            <Text style={styles.exitModeText}>退出总结模式，回到原文</Text>
          </Pressable>
        ) : null}

        <Pressable
          disabled={running || !first || !hasKey}
          onPress={start}
          style={({ pressed }) => [
            styles.start,
            running || !first || !hasKey ? styles.startDisabled : null,
            pressed ? styles.pressed : null,
          ]}>
          <Sparkles size={15} color={colors.background} strokeWidth={2} />
          <Text style={styles.startText}>{running ? '正在总结…' : '开始总结'}</Text>
        </Pressable>
        <Text style={styles.footnote}>
          一个自然段只保留一条总结；重新生成会覆盖旧结果。总结只覆盖你确认的章节和段数。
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
