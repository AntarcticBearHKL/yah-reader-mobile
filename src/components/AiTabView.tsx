import { BlurTargetView } from 'expo-blur';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  History,
  Plus,
  Wrench,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator as NativeSpinner,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBlur } from '@/components/TopBlur';
import { SYSTEM_PROMPT } from '@/lib/agent';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import type {
  AgentDebugCall,
  AgentDebugStep,
  AgentMessage,
} from '@/types';
import { useApp } from '@/state/app';
import { Markdown } from './Markdown';

function prettyJson(value?: string): string {
  if (!value) return '（空）';
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function formatDuration(ms?: number): string {
  if (ms === undefined) return '';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatElapsed(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSeconds = Math.round(ms / 1000);
  return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`;
}

function useElapsed(startedAt: number, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [running, startedAt]);
  return running ? Math.max(0, now - startedAt) : 0;
}

function BlinkingCursor() {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 450,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 450,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => {
      loop.stop();
      opacity.setValue(1);
    };
  }, [opacity]);
  return <Animated.View style={[styles.cursor, { opacity }]} />;
}

function TraceCard({
  title,
  right,
  tone = 'neutral',
  defaultOpen = false,
  running = false,
  children,
}: {
  title: string;
  right?: string;
  tone?: 'neutral' | 'system' | 'thinking' | 'tool';
  defaultOpen?: boolean;
  running?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const accent =
    tone === 'tool'
      ? colors.toolCall
      : tone === 'thinking'
        ? colors.accentDeep
        : colors.faint;
  return (
    <View
      style={[
        styles.traceCard,
        tone === 'tool' ? styles.traceCardTool : null,
        tone === 'thinking' ? styles.traceCardThinking : null,
      ]}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [
          styles.traceHead,
          pressed ? styles.pressed : null,
        ]}>
        {running ? (
          <NativeSpinner
            size="small"
            color={colors.toolCall}
            style={styles.traceSpinner}
          />
        ) : (
          <View style={[styles.traceDot, { backgroundColor: accent }]} />
        )}
        <Text style={styles.traceTitle} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.traceHeadRight}>
          {right ? <Text style={styles.traceRight}>{right}</Text> : null}
          {open ? (
            <ChevronUp size={14} color={colors.faint} strokeWidth={1.8} />
          ) : (
            <ChevronDown size={14} color={colors.faint} strokeWidth={1.8} />
          )}
        </View>
      </Pressable>
      {open ? <View style={styles.traceBody}>{children}</View> : null}
    </View>
  );
}

function ToolCallBlock({ call }: { call: AgentDebugCall }) {
  const running = call.status === 'running';
  const status = running
    ? '执行中'
    : call.status === 'error'
      ? '失败'
      : '完成';
  const right = `${status}${
    call.durationMs !== undefined ? ` · ${formatDuration(call.durationMs)}` : ''
  }`;
  return (
    <TraceCard
      title={`工具 · ${call.label}`}
      right={right}
      tone="tool"
      running={running}>
      <Text style={styles.codeLabel}>参数 · {call.name}</Text>
      <Text style={styles.code} selectable>
        {prettyJson(call.arguments)}
      </Text>
      {call.argumentsTruncated ? (
        <Text style={styles.truncated}>参数已截断</Text>
      ) : null}
      <Text style={styles.codeLabel}>结果</Text>
      {running ? (
        <Text style={styles.muted}>正在执行…</Text>
      ) : (
        <>
          <ToolResult call={call} />
          {call.resultTruncated ? (
            <Text style={styles.truncated}>
              结果已截断（原 {call.resultChars} 字符）
            </Text>
          ) : null}
          {call.error ? (
            <Text style={styles.errorText} selectable>
              {call.error}
            </Text>
          ) : null}
        </>
      )}
    </TraceCard>
  );
}

function ToolResult({ call }: { call: AgentDebugCall }) {
  if (!call.result) return <Text style={styles.muted}>（空）</Text>;
  let parsed: any = null;
  try {
    parsed = JSON.parse(call.result);
  } catch {
    return (
      <Text style={styles.code} selectable>
        {prettyJson(call.result)}
      </Text>
    );
  }

  if (call.name === 'read_chapter_segments' && Array.isArray(parsed.segments)) {
    return (
      <View style={styles.segmentWrap}>
        <Text style={styles.segmentSummaryMeta}>
          {parsed.title ?? '章节'}
          {parsed.total !== undefined ? ` · 共 ${parsed.total} 段` : ''}
          {parsed.chapterSummary ? ' · 已有章概要' : ''}
        </Text>
        {parsed.chapterSummary ? (
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>章概要</Text>
            <Text style={styles.summaryText} selectable>
              {parsed.chapterSummary}
            </Text>
          </View>
        ) : null}
        {parsed.segments.map((segment: any, index: number) => {
          const status =
            segment.type === 'img'
              ? '图片'
              : segment.hasSummary
                ? '已总结'
                : segment.summaryTarget
                  ? '未总结'
                  : '短段落/标题';
          return (
            <View key={`${segment.blockId ?? index}`} style={styles.segment}>
              <View style={styles.segmentHead}>
                <Text style={styles.segmentIndex}>
                  #{Number(segment.index ?? index) + 1} ·{' '}
                  {segment.type === 'img' ? '图片' : segment.type}
                </Text>
                <Text style={styles.segmentStatus}>{status}</Text>
              </View>
              {segment.image ? (
                <Image
                  source={{ uri: segment.image }}
                  style={styles.segmentImage}
                  contentFit="contain"
                />
              ) : null}
              {segment.text && segment.type !== 'img' ? (
                <Text style={styles.segmentText} selectable>
                  {segment.text}
                </Text>
              ) : null}
              {segment.summary ? (
                <View style={styles.summaryBox}>
                  <Text style={styles.summaryLabel}>段总结</Text>
                  <Text style={styles.summaryText} selectable>
                    {segment.summary}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
        {parsed.total > parsed.segments.length ? (
          <Text style={styles.muted}>
            还有 {parsed.total - parsed.segments.length} 段，可调整 offset 继续查看。
          </Text>
        ) : null}
      </View>
    );
  }

  if (call.name === 'web_search' && Array.isArray(parsed.results)) {
    return (
      <View style={styles.searchResultWrap}>
        {parsed.results.length ? (
          parsed.results.map((result: any, index: number) => (
            <View key={`${result.url}-${index}`} style={styles.searchResult}>
              <Text style={styles.searchTitle} selectable>
                {result.title}
              </Text>
              <Text style={styles.searchUrl} selectable>
                {result.url}
              </Text>
              {result.snippet ? (
                <Text style={styles.searchSnippet} selectable>
                  {result.snippet}
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={styles.muted}>没有找到结果。</Text>
        )}
      </View>
    );
  }

  if (call.name === 'get_shelf_groups' && Array.isArray(parsed.groups)) {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>{parsed.total} 个分组</Text>
        {parsed.groups.map((group: any) => (
          <View key={group.archiveId} style={styles.tocRow}>
            <Text style={styles.tocTitle}>
              {group.name}
              {group.system ? '（系统归档）' : ''}
            </Text>
            <Text style={styles.tocUid}>
              {group.bookCount} 本 · {group.archiveId}
            </Text>
          </View>
        ))}
        {parsed.message ? (
          <Text style={styles.muted}>{parsed.message}</Text>
        ) : null}
      </View>
    );
  }

  if (call.name === 'check_book_availability' && Array.isArray(parsed.books)) {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          检查 {parsed.checked ?? parsed.books.length} 本 · 可用{' '}
          {parsed.availableCount ?? 0} 本 · 已售罄/下架{' '}
          {parsed.soldoutCount ?? 0} 本
          {parsed.unknownCount ? ` · 无法确认 ${parsed.unknownCount} 本` : ''}
        </Text>
        {parsed.books.map((book: any) => (
          <View key={book.bookId} style={styles.bookResult}>
            <Text style={styles.bookResultTitle} selectable>
              {book.title ?? book.bookId}
            </Text>
            <Text style={styles.bookResultMeta} selectable>
              {book.author ?? '未知作者'}
              {book.rating !== undefined ? ` · ${book.rating}%` : ''} ·{' '}
              {book.status === 'available'
                ? '可用'
                : book.status === 'soldout'
                  ? '已售罄/下架'
                  : '无法确认'}
              {book.onShelf ? ' · 在书架' : ''}
            </Text>
            {book.reason ? (
              <Text style={styles.muted} selectable>
                {book.reason}
              </Text>
            ) : null}
            {Array.isArray(book.alternatives) && book.alternatives.length ? (
              <Text style={styles.muted} selectable>
                可替代版本：
                {book.alternatives
                  .map((alt: any) => alt.title ?? alt.bookId)
                  .join('、')}
              </Text>
            ) : null}
          </View>
        ))}
        {parsed.message ? (
          <Text style={styles.muted} selectable>
            {parsed.message}
          </Text>
        ) : null}
      </View>
    );
  }

  if (Array.isArray(parsed.books)) {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          共 {parsed.total ?? parsed.books.length} 本
          {parsed.offset !== undefined ? `，从第 ${parsed.offset} 本开始` : ''}
        </Text>
        {parsed.books.map((book: any) => (
          <View key={book.bookId} style={styles.bookResult}>
            <Text style={styles.bookResultTitle} selectable>
              {book.title}
            </Text>
            <Text style={styles.bookResultMeta} selectable>
              {book.author}
              {book.progress !== undefined ? ` · ${book.progress}%` : ''}
              {book.rating !== undefined ? ` · ${book.rating}%` : ''}
              {book.soldout ? ' · 已售罄/下架' : ''}
            </Text>
          </View>
        ))}
        {parsed.message ? (
          <Text style={styles.muted} selectable>
            {parsed.message}
          </Text>
        ) : null}
      </View>
    );
  }

  if (Array.isArray(parsed.chapters)) {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          {parsed.title ?? parsed.bookId} · {parsed.count ?? parsed.chapters.length} 章
        </Text>
        {parsed.chapters.map((chapter: any, index: number) => (
          <View
            key={`${chapter.chapterUid ?? index}-${index}`}
            style={styles.tocRow}>
            <Text
              style={[
                styles.tocTitle,
                { paddingLeft: Math.max(0, (chapter.level ?? 1) - 1) * 12 },
              ]}
              selectable>
              {chapter.title}
            </Text>
            <Text style={styles.tocUid}>{chapter.chapterUid}</Text>
          </View>
        ))}
      </View>
    );
  }

  if (call.name === 'search_book_text' && Array.isArray(parsed.results)) {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          搜索 {parsed.searchedChapters}/{parsed.totalChapters} 章 ·{' '}
          {parsed.results.length} 条
        </Text>
        {parsed.results.map((result: any, index: number) => (
          <View
            key={`${result.chapterUid}-${result.blockId ?? index}`}
            style={styles.bookResult}>
            <Text style={styles.bookResultTitle}>
              {result.chapterTitle ?? `第 ${result.chapterUid} 章`}
            </Text>
            <Text style={styles.searchSnippet} selectable>
              {result.snippet}
            </Text>
            {result.blockId ? (
              <Text style={styles.tocUid}>{result.blockId}</Text>
            ) : null}
          </View>
        ))}
        {parsed.message ? (
          <Text style={styles.muted}>{parsed.message}</Text>
        ) : null}
      </View>
    );
  }

  if (call.name === 'find_quote' && Array.isArray(parsed.matches)) {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          {parsed.found ? `找到 ${parsed.matches.length} 处` : parsed.message}
        </Text>
        {parsed.matches.map((match: any, index: number) => (
          <View key={`${match.blockId ?? index}`} style={styles.bookResult}>
            <Text style={styles.bookResultTitle}>
              {match.source === 'highlight' ? '划线 · ' : ''}
              {match.chapterTitle ?? '未知章节'}
            </Text>
            <Text style={styles.segmentText} selectable>
              {match.text}
            </Text>
            {match.blockId ? (
              <Text style={styles.tocUid}>{match.blockId}</Text>
            ) : null}
          </View>
        ))}
      </View>
    );
  }

  if (call.name === 'get_chapter_context' && Array.isArray(parsed.segments)) {
    return (
      <View style={styles.segmentWrap}>
        <Text style={styles.segmentSummaryMeta}>
          {parsed.title ?? '章节'} · 目标 #{Number(parsed.targetIndex ?? 0) + 1}
          {parsed.chapterSummary ? ' · 已有章概要' : ''}
        </Text>
        {parsed.chapterSummary ? (
          <View style={styles.summaryBox}>
            <Text style={styles.summaryLabel}>章概要</Text>
            <Text style={styles.summaryText} selectable>
              {parsed.chapterSummary}
            </Text>
          </View>
        ) : null}
        {parsed.segments.map((segment: any, index: number) => (
          <View key={`${segment.blockId ?? index}`} style={styles.segment}>
            <View style={styles.segmentHead}>
              <Text style={styles.segmentIndex}>
                #{Number(segment.index ?? index) + 1} · {segment.type}
              </Text>
              <Text style={styles.segmentStatus}>
                {segment.hasSummary ? '已总结' : segment.summaryTarget ? '未总结' : '短段落'}
              </Text>
            </View>
            {segment.image ? (
              <Image
                source={{ uri: segment.image }}
                style={styles.segmentImage}
                contentFit="contain"
              />
            ) : (
              <Text style={styles.segmentText} selectable>
                {segment.text}
              </Text>
            )}
            {segment.summary ? (
              <View style={styles.summaryBox}>
                <Text style={styles.summaryLabel}>段总结</Text>
                <Text style={styles.summaryText} selectable>
                  {segment.summary}
                </Text>
              </View>
            ) : null}
          </View>
        ))}
      </View>
    );
  }

  if (call.name === 'get_summary_status') {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          {parsed.title ?? parsed.bookId}
          {parsed.summaryTargets !== undefined
            ? ` · 目标 ${parsed.summaryTargets} 段 · 已总结 ${parsed.summarized} 段`
            : ` · 已总结 ${parsed.summarizedChapters}/${parsed.totalChapters} 章`}
        </Text>
        {Array.isArray(parsed.missing) && parsed.missing.length ? (
          <>
            <Text style={styles.tocTitle}>缺少总结的段落</Text>
            {parsed.missing.map((item: any) => (
              <View key={item.blockId} style={styles.tocRow}>
                <Text style={styles.tocTitle} selectable>
                  {item.text}
                </Text>
                <Text style={styles.tocUid}>{item.blockId}</Text>
              </View>
            ))}
          </>
        ) : null}
        {Array.isArray(parsed.missingChapters) && parsed.missingChapters.length ? (
          <>
            <Text style={styles.tocTitle}>还没有总结的章节</Text>
            {parsed.missingChapters.map((item: any) => (
              <View key={item.chapterUid} style={styles.tocRow}>
                <Text style={styles.tocTitle} selectable>
                  {item.title}
                </Text>
                <Text style={styles.tocUid}>{item.chapterUid}</Text>
              </View>
            ))}
          </>
        ) : null}
        {parsed.message ? (
          <Text style={styles.muted}>{parsed.message}</Text>
        ) : null}
      </View>
    );
  }

  if (call.name === 'get_book_digest') {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          {parsed.book?.title} · {parsed.chapters?.length ?? 0} 章概要 ·{' '}
          {parsed.scope === 'all' ? '全书' : '读到当前章'}
        </Text>
        {(parsed.chapters ?? []).map((chapter: any) => (
          <View key={chapter.chapterUid} style={styles.bookResult}>
            <Text style={styles.bookResultTitle}>{chapter.title}</Text>
            <Text style={styles.searchSnippet} selectable>
              {chapter.overview}
            </Text>
          </View>
        ))}
        {parsed.highlights?.length ? (
          <Text style={styles.muted}>划线 {parsed.highlights.length} 条</Text>
        ) : null}
        {parsed.thoughts?.length ? (
          <Text style={styles.muted}>想法 {parsed.thoughts.length} 条</Text>
        ) : null}
        {parsed.message ? (
          <Text style={styles.muted}>{parsed.message}</Text>
        ) : null}
      </View>
    );
  }

  if (call.name === 'search_all_notes' && Array.isArray(parsed.results)) {
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          搜索 {parsed.searchedBooks} 本缓存书 · {parsed.results.length} 条
        </Text>
        {parsed.results.map((result: any, index: number) => (
          <View
            key={`${result.bookId}-${index}`}
            style={styles.bookResult}>
            <Text style={styles.bookResultTitle}>
              {result.bookTitle}
              {result.chapter ? ` · ${result.chapter}` : ''}
            </Text>
            <Text style={styles.searchSnippet} selectable>
              {result.text}
            </Text>
            {result.quote ? (
              <Text style={styles.muted}>{result.quote}</Text>
            ) : null}
          </View>
        ))}
      </View>
    );
  }

  if (call.name === 'compare_highlights') {
    const lists = [
      ['共同关注', parsed.shared],
      ['只有热门划线', parsed.popularOnly],
      ['只有自己划线', parsed.mineOnly],
    ] as const;
    return (
      <View style={styles.bookResultWrap}>
        <Text style={styles.muted}>
          我的 {parsed.myCount} 条 · 热门 {parsed.popularCount} 条
        </Text>
        {lists.map(([label, items]) =>
          Array.isArray(items) && items.length ? (
            <View key={label} style={styles.bookResult}>
              <Text style={styles.bookResultTitle}>{label}</Text>
              {items.map((item: any, index: number) => (
                <Text key={index} style={styles.searchSnippet} selectable>
                  {item.count !== undefined ? `${item.count} 人 · ` : ''}
                  {item.text}
                </Text>
              ))}
            </View>
          ) : null
        )}
        {parsed.message ? (
          <Text style={styles.muted}>{parsed.message}</Text>
        ) : null}
      </View>
    );
  }

  if (call.name === 'export_notes') {
    return (
      <Text style={styles.code} selectable>
        {parsed.text ?? '没有可导出的笔记。'}
      </Text>
    );
  }

  return (
    <Text style={styles.code} selectable>
      {prettyJson(call.result)}
    </Text>
  );
}

function ThinkingBlock({ step }: { step: AgentDebugStep }) {
  const reasoning = step.reasoning?.trim() ? step.reasoning : '';
  const preToolText =
    step.calls.length > 0 ? (step.response ?? '').trim() : '';
  if (!reasoning && !preToolText && !step.error) return null;
  return (
    <TraceCard
      title="思考"
      tone="thinking"
      right={
        step.durationMs !== undefined
          ? formatDuration(step.durationMs)
          : undefined
      }>
      {reasoning ? (
        <Text style={styles.thinkingText} selectable>
          {reasoning}
        </Text>
      ) : null}
      {reasoning && preToolText ? <View style={styles.thinkingLine} /> : null}
      {preToolText ? (
        <Text style={styles.thinkingText} selectable>
          {preToolText}
        </Text>
      ) : null}
      {step.error ? (
        <Text style={styles.errorText} selectable>
          {step.error}
        </Text>
      ) : null}
    </TraceCard>
  );
}

function ReplyBlock({ message }: { message: AgentMessage }) {
  const streaming = Boolean(message.pending);
  const startedAt = message.debug?.startedAt ?? message.createdAt;
  const elapsed = useElapsed(startedAt, streaming);
  const finishedDuration =
    message.durationMs ??
    (message.debug?.finishedAt !== undefined
      ? message.debug.finishedAt - message.debug.startedAt
      : undefined);
  const duration = streaming ? elapsed : finishedDuration;
  const content = message.content;
  const hasContent = Boolean(content.trim());
  return (
    <View
      style={[styles.replyCard, message.error ? styles.replyCardError : null]}>
      {hasContent ? <Markdown text={content} /> : null}
      {streaming ? (
        <View
          style={[
            styles.cursorRow,
            hasContent ? styles.cursorRowAfterText : null,
          ]}>
          <BlinkingCursor />
        </View>
      ) : null}
      {!streaming && !hasContent ? (
        <Text style={styles.muted}>（空）</Text>
      ) : null}
      {duration !== undefined || message.error ? (
        <View style={styles.replyFoot}>
          {message.error ? (
            <Text style={styles.replyError}>调用失败</Text>
          ) : null}
          {duration !== undefined ? (
            <Text style={styles.replyTime}>
              用时 {formatElapsed(duration)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function UserTurn({ message }: { message: AgentMessage }) {
  return (
    <View style={styles.userRow}>
      <View style={styles.userBubble}>
        <Text style={styles.userText} selectable>
          {message.content}
        </Text>
      </View>
    </View>
  );
}

const SURFACE_LABELS: Record<string, string> = {
  recent: '近读',
  shelf: '书架',
  insights: '分析',
  notes: '笔记',
};

const SURFACE_PROMPTS: Record<string, string[]> = {
  recent: [
    '我最近读了哪些书？',
    '我读到哪了？',
    '帮我继续读最近那本',
    '最近读的书里哪本最值得继续？',
  ],
  shelf: [
    '我读到哪了？',
    '书架里有什么书？',
    '帮我搜一本讲设计史的书',
    '最近有什么值得读的？',
  ],
  insights: [
    '帮我分析这个月的阅读情况',
    '我最近读书有什么变化？',
    '哪本书我读得最久？',
    '接下来该读哪本？',
  ],
  notes: [
    '帮我按主题整理我的笔记',
    '我划得最多的书是哪本？',
    '找找我关于成长的笔记',
    '这个月记了多少条想法？',
  ],
};

export function AiTabView() {
  const { agent, openAgent, ask, newChat, closeAgent } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ surface?: string; draft?: string }>();
  const surface =
    typeof params.surface === 'string' && SURFACE_LABELS[params.surface]
      ? params.surface
      : 'shelf';
  const surfaceLabel = SURFACE_LABELS[surface];
  const [draft, setDraft] = useState(() =>
    typeof params.draft === 'string' ? params.draft : ''
  );
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const scrollRef = useRef<any>(null);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScrolledUserMessageRef = useRef<string | null>(null);
  const blurTarget = useRef<ViewInstance>(null);
  const promptText =
    [...agent.messages]
      .reverse()
      .find((message) => Boolean(message.debug?.systemPrompt))?.debug
      ?.systemPrompt ?? SYSTEM_PROMPT;

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () =>
      setKeyboardOpen(true)
    );
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setKeyboardOpen(false)
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    // Only bring the newest user question into view. Streaming assistant text,
    // tool updates and status changes never move the viewport, so the reader
    // can stay wherever they are while the output arrives.
    const lastUser = [...agent.messages]
      .reverse()
      .find((message) => message.role === 'user');
    if (!lastUser) {
      lastScrolledUserMessageRef.current = null;
      return;
    }
    if (lastScrolledUserMessageRef.current === lastUser.id) return;
    lastScrolledUserMessageRef.current = lastUser.id;
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      scrollTimer.current = null;
      scrollRef.current?.scrollToEnd({ animated: false });
    }, 80);
  }, [agent.messages]);

  useEffect(
    () => () => {
      if (scrollTimer.current) clearTimeout(scrollTimer.current);
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      void openAgent();
      return () => {
        closeAgent();
      };
    }, [closeAgent, openAgent])
  );

  const hasConversation = agent.messages.length > 0 || agent.running;

  const send = () => {
    const question = draft.trim();
    if (!question || agent.running) return;
    setDraft('');
    void ask(question, surface);
  };

  const startNewChat = () => {
    if (agent.running) return;
    setDraft('');
    void newChat();
  };

  const sideActions = (bottom: number) => (
    <View pointerEvents="box-none" style={[styles.sideActions, { bottom }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="工具"
        onPress={() => router.push('/ai-tools')}
        style={({ pressed }) => [
          styles.sideButton,
          pressed ? styles.pressed : null,
        ]}>
        <Wrench size={21} color={colors.accentDeep} strokeWidth={1.8} />
        <Text style={styles.sideLabel}>工具</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="新建对话"
        onPress={startNewChat}
        disabled={agent.running}
        style={({ pressed }) => [
          styles.sideButton,
          pressed ? styles.pressed : null,
          agent.running ? styles.sideDisabled : null,
        ]}>
        <Plus size={23} color={colors.accentDeep} strokeWidth={2} />
        <Text style={styles.sideLabel}>新对话</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="聊天历史"
        onPress={() => router.push('/chat-history')}
        style={({ pressed }) => [
          styles.sideButton,
          pressed ? styles.pressed : null,
        ]}>
        <History size={21} color={colors.accentDeep} strokeWidth={1.9} />
        <Text style={styles.sideLabel}>历史</Text>
      </Pressable>
    </View>
  );

  if (!hasConversation) {
    return (
      <KeyboardAvoidingView
        style={styles.page}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View
          style={[
            styles.home,
            { paddingBottom: Math.max(insets.bottom + 12, 24) },
          ]}>
          <View style={styles.homeCenter}>
            <Text style={styles.homeBrand}>WeRead</Text>
            <Text style={styles.surfaceLine}>
              首页「{surfaceLabel}」 · 已带入当前标签上下文
            </Text>
            <Text style={styles.homeHint}>
              可以聊书架上的任何书，也可以让它搜书、查资料、整理笔记。
            </Text>
            <View style={styles.homeBox}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                style={styles.homeInput}
                multiline
                spellCheck={false}
                returnKeyType="send"
                submitBehavior="submit"
                onSubmitEditing={send}
                placeholder="问点什么…"
                placeholderTextColor={colors.faint}
              />
              <Pressable
                onPress={send}
                disabled={!draft.trim()}
                style={({ pressed }) => [
                  styles.homeSend,
                  pressed ? styles.pressed : null,
                  !draft.trim() ? styles.sendDisabled : null,
                ]}>
                <ArrowUp
                  size={18}
                  color={colors.background}
                  strokeWidth={2.2}
                />
              </Pressable>
            </View>
            <View style={styles.suggestions}>
              {(SURFACE_PROMPTS[surface] ?? SURFACE_PROMPTS.shelf).map(
                (prompt) => (
                <Pressable
                  key={prompt}
                  onPress={() => {
                    if (!agent.running) void ask(prompt, surface);
                  }}
                  style={({ pressed }) => [
                    styles.suggestion,
                    pressed ? styles.pressed : null,
                  ]}>
                  <Text style={styles.suggestionText}>{prompt}</Text>
                </Pressable>
                )
              )}
            </View>
          </View>
        </View>
        {sideActions(Math.max(insets.bottom + 12, 20))}
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={styles.chatBody}>
        <BlurTargetView
          ref={blurTarget}
          collapsable={false}
          style={styles.fill}>
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={[
              styles.messages,
              {
                paddingTop: insets.top + 16,
                paddingBottom: 248,
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text style={styles.surfaceLine}>
              本次对话来自首页「{surfaceLabel}」
            </Text>
            <TraceCard
              title="系统提示词"
              tone="system"
              defaultOpen={false}>
              <Text style={styles.code} selectable>
                {promptText}
              </Text>
            </TraceCard>

            {agent.messages.map((message) =>
              message.role === 'user' ? (
                <UserTurn key={message.id} message={message} />
              ) : (
                <View key={message.id} style={styles.turn}>
                  {message.debug?.steps.map((step) => (
                    <View
                      key={`${message.id}-${step.round}`}
                      style={styles.stepGroup}>
                      <ThinkingBlock step={step} />
                      {step.calls.map((call) => (
                        <ToolCallBlock key={call.id} call={call} />
                      ))}
                    </View>
                  ))}
                  <ReplyBlock message={message} />
                </View>
              )
            )}
          </ScrollView>
        </BlurTargetView>
        <TopBlur target={blurTarget} color={colors.background} />
        {sideActions(12)}
      </View>

      <View
        style={[
          styles.composer,
          {
            paddingBottom: keyboardOpen
              ? 12
              : Math.max(insets.bottom + 10, 16),
          },
        ]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          style={styles.input}
          multiline
          spellCheck={false}
          returnKeyType="send"
          submitBehavior="submit"
          onSubmitEditing={send}
          placeholder="问点什么…"
          placeholderTextColor={colors.faint}
        />
        <Pressable
          onPress={send}
          disabled={agent.running || !draft.trim()}
          style={({ pressed }) => [
            styles.send,
            pressed ? styles.pressed : null,
            agent.running || !draft.trim() ? styles.sendDisabled : null,
          ]}>
          {agent.running ? (
            <NativeSpinner size="small" color={colors.background} />
          ) : (
            <ArrowUp size={18} color={colors.background} strokeWidth={2.2} />
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  home: {
    flex: 1,
    paddingHorizontal: 12,
  },
  homeCenter: {
    flex: 1,
    justifyContent: 'center',
    gap: 14,
  },
  homeBrand: {
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 30,
    letterSpacing: 8,
    textAlign: 'center',
  },
  homeHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 330,
    alignSelf: 'center',
  },
  surfaceLine: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 14,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  homeBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    backgroundColor: colors.panel,
    shadowColor: '#2b211a',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  homeInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingTop: 11,
    paddingBottom: 11,
    paddingHorizontal: 6,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
  },
  homeSend: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatBody: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  sideActions: {
    position: 'absolute',
    right: 12,
    gap: 12,
    zIndex: 30,
  },
  sideButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    shadowColor: '#2b211a',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  sideLabel: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 12,
  },
  sideDisabled: {
    opacity: 0.35,
  },
  scroll: {
    flex: 1,
  },
  messages: {
    padding: spacing.three,
    paddingBottom: 20,
    gap: 10,
  },
  suggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
    maxWidth: 320,
  },
  suggestion: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  suggestionText: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  turn: {
    gap: 6,
    marginTop: 2,
  },
  stepGroup: {
    gap: 6,
  },
  traceCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    overflow: 'hidden',
  },
  traceCardThinking: {
    backgroundColor: colors.backgroundSoft,
  },
  traceCardTool: {
    backgroundColor: colors.panel,
  },
  traceHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  traceSpinner: {
    width: 12,
    height: 12,
    transform: [{ scale: 0.65 }],
  },
  traceDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  traceTitle: {
    flex: 1,
    color: colors.textSoft,
    fontFamily: fonts.bold,
    fontSize: 11.5,
  },
  traceHeadRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  traceRight: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 9,
  },
  traceBody: {
    paddingHorizontal: 11,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  codeLabel: {
    color: colors.faint,
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 0.8,
  },
  code: {
    color: colors.textSoft,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 15,
    padding: 9,
    borderRadius: 8,
    backgroundColor: colors.backgroundSoft,
  },
  truncated: {
    color: colors.toolCall,
    fontFamily: fonts.regular,
    fontSize: 8.5,
  },
  errorText: {
    color: colors.error,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 15,
  },
  muted: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 16,
  },
  thinkingText: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 19,
  },
  thinkingLine: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginVertical: 2,
  },
  replyCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    backgroundColor: colors.panel,
    paddingHorizontal: 12,
    paddingTop: 11,
    paddingBottom: 9,
    gap: 4,
  },
  replyCardError: {
    borderColor: colors.error,
  },
  replyFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 2,
  },
  replyTime: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 9.5,
  },
  replyError: {
    color: colors.error,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  cursorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 20,
  },
  cursorRowAfterText: {
    paddingTop: 1,
  },
  cursor: {
    width: 2.5,
    height: 16,
    borderRadius: 1,
    backgroundColor: colors.accent,
  },
  userRow: {
    alignItems: 'flex-end',
  },
  userBubble: {
    maxWidth: '86%',
    borderRadius: 16,
    borderBottomRightRadius: 5,
    backgroundColor: colors.userBubble,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  userText: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
  },
  segmentWrap: {
    gap: 8,
  },
  segmentSummaryMeta: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  segment: {
    gap: 5,
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.backgroundSoft,
  },
  segmentHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  segmentIndex: {
    color: colors.textSoft,
    fontFamily: fonts.mono,
    fontSize: 9,
  },
  segmentStatus: {
    color: colors.accentDeep,
    fontFamily: fonts.regular,
    fontSize: 8.5,
  },
  segmentText: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 19,
  },
  segmentImage: {
    width: '100%',
    height: 180,
    borderRadius: 6,
    backgroundColor: colors.panel,
  },
  summaryBox: {
    gap: 3,
    padding: 7,
    borderRadius: 6,
    backgroundColor: colors.selected,
  },
  summaryLabel: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 8.5,
  },
  summaryText: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 17,
  },
  searchResultWrap: {
    gap: 8,
  },
  searchResult: {
    gap: 3,
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.backgroundSoft,
  },
  searchTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 17,
  },
  searchUrl: {
    color: colors.accentDeep,
    fontFamily: fonts.mono,
    fontSize: 8.5,
  },
  searchSnippet: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 17,
  },
  bookResultWrap: {
    gap: 6,
  },
  bookResult: {
    gap: 2,
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.backgroundSoft,
  },
  bookResultTitle: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 11.5,
  },
  bookResultMeta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  tocRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  tocTitle: {
    flex: 1,
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 16,
  },
  tocUid: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 8.5,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    backgroundColor: colors.background,
  },
  input: {
    flex: 1,
    minHeight: 54,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 14,
    borderRadius: 12,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.6,
  },
});
