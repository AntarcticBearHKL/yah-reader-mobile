import { BlurTargetView } from 'expo-blur';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Wrench,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator as NativeSpinner,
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
import { Markdown, markdownExcerpt } from './Markdown';

function clip(text: string, length = 90): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length)}…` : clean;
}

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

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function CollapsibleBlock({
  title,
  meta,
  preview,
  tone = 'neutral',
  defaultOpen = false,
  children,
}: {
  title: string;
  meta?: string;
  preview?: string;
  tone?: 'neutral' | 'system' | 'thinking' | 'tool' | 'reply' | 'user';
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const accent =
    tone === 'tool'
      ? colors.toolCall
      : tone === 'reply'
        ? colors.accentDeep
        : tone === 'user'
          ? colors.userBubble
          : colors.faint;
  return (
    <View style={[styles.block, tone === 'reply' ? styles.blockReply : null]}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.blockHead, pressed ? styles.pressed : null]}>
        <View style={[styles.blockDot, { backgroundColor: accent }]} />
        <View style={styles.blockHeadText}>
          <Text style={styles.blockTitle}>{title}</Text>
          {meta ? (
            <Text style={styles.blockMeta} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
        {open ? (
          <ChevronUp size={14} color={colors.faint} strokeWidth={1.8} />
        ) : (
          <ChevronDown size={14} color={colors.faint} strokeWidth={1.8} />
        )}
      </Pressable>
      {!open && preview ? (
        <Text style={styles.blockPreview} numberOfLines={2}>
          {preview}
        </Text>
      ) : null}
      {open ? <View style={styles.blockBody}>{children}</View> : null}
    </View>
  );
}

function ToolCallBlock({ call }: { call: AgentDebugCall }) {
  return (
    <CollapsibleBlock
      title={`工具 · ${call.label}`}
      meta={`${call.name} · ${call.status === 'error' ? '失败' : '完成'}${
        call.durationMs !== undefined ? ` · ${formatDuration(call.durationMs)}` : ''
      }`}
      preview={clip(call.result ?? call.error ?? '（等待结果）', 110)}
      tone="tool">
      <Text style={styles.codeLabel}>参数</Text>
      <Text style={styles.code} selectable>
        {prettyJson(call.arguments)}
      </Text>
      {call.argumentsTruncated ? (
        <Text style={styles.truncated}>参数已截断</Text>
      ) : null}
      <Text style={styles.codeLabel}>结果</Text>
      <ToolResult call={call} />
      {call.resultTruncated ? (
        <Text style={styles.truncated}>结果已截断（原 {call.resultChars} 字符）</Text>
      ) : null}
      {call.error ? (
        <Text style={styles.errorText} selectable>
          {call.error}
        </Text>
      ) : null}
    </CollapsibleBlock>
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
            </Text>
          </View>
        ))}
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
  return (
    <CollapsibleBlock
      title={`思考 · 第 ${step.round} 轮`}
      meta={`${formatDuration(step.durationMs)}${
        step.calls.length ? ` · ${step.calls.length} 次工具调用` : ''
      }`}
      preview={step.response ? clip(step.response, 110) : '这一轮直接发起工具调用'}
      tone="thinking">
      {step.response ? (
        <Text style={styles.thinkingText} selectable>
          {step.response}
        </Text>
      ) : (
        <Text style={styles.muted}>这一轮没有文字思考，直接调用了工具。</Text>
      )}
      {step.error ? (
        <Text style={styles.errorText} selectable>
          {step.error}
        </Text>
      ) : null}
    </CollapsibleBlock>
  );
}

function ReplyBlock({ message }: { message: AgentMessage }) {
  const debug = message.debug;
  const callCount = debug?.steps.reduce((sum, step) => sum + step.calls.length, 0) ?? 0;
  return (
    <CollapsibleBlock
      title="回复"
      meta={`${debug ? `${debug.steps.length} 轮 · ${callCount} 次工具 · ` : ''}${timeLabel(
        message.createdAt
      )}`}
      preview={markdownExcerpt(message.content || '（正在生成…）', 110)}
      tone="reply">
      <Markdown text={message.content || '（空）'} />
      {message.pending ? (
        <View style={styles.pendingRow}>
          <NativeSpinner size="small" color={colors.accent} />
          <Text style={styles.muted}>仍在生成…</Text>
        </View>
      ) : null}
      <Text style={styles.replySource}>
        {message.source === 'llm' ? '模型回答' : message.error ? '调用失败' : '本机'}
        {debug?.usage ? ' · 有 token 用量记录' : ''}
      </Text>
    </CollapsibleBlock>
  );
}

function UserBlock({ message }: { message: AgentMessage }) {
  return (
    <CollapsibleBlock
      title="你"
      meta={timeLabel(message.createdAt)}
      preview={message.content}
      tone="user">
      <Text style={styles.userText} selectable>
        {message.content}
      </Text>
    </CollapsibleBlock>
  );
}

export function AiTabView() {
  const { agent, openAgent, ask, clearChat, closeAgent } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState('');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const scrollRef = useRef<any>(null);
  const blurTarget = useRef<ViewInstance>(null);
  const promptText =
    [...agent.messages]
      .reverse()
      .find((message) => message.debug?.systemPrompt)?.debug?.systemPrompt ??
    SYSTEM_PROMPT;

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
    const timer = setTimeout(
      () => scrollRef.current?.scrollToEnd({ animated: true }),
      80
    );
    return () => clearTimeout(timer);
  }, [agent.messages.length, agent.messages[agent.messages.length - 1]?.content, agent.running]);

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
    void ask(question);
  };

  const startNewChat = () => {
    if (agent.running) return;
    setDraft('');
    void clearChat();
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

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
            <Text style={styles.homeHint}>
              可以聊书架上的任何书，也可以让它搜书、查资料、整理笔记。
            </Text>
            <View style={styles.homeBox}>
              <Pressable
                onPress={() => router.push('/ai-tools')}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.homeTool,
                  pressed ? styles.pressed : null,
                ]}>
                <Wrench size={18} color={colors.accentDeep} strokeWidth={1.8} />
              </Pressable>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                style={styles.homeInput}
                multiline
                spellCheck={false}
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
              {[
                '我读到哪了？',
                '书架里有什么书？',
                '帮我搜一本讲设计史的书',
                '最近有什么值得读的？',
              ].map((prompt) => (
                <Pressable
                  key={prompt}
                  onPress={() => {
                    if (!agent.running) void ask(prompt);
                  }}
                  style={({ pressed }) => [
                    styles.suggestion,
                    pressed ? styles.pressed : null,
                  ]}>
                  <Text style={styles.suggestionText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
        <Pressable
          onPress={goBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="返回"
          style={({ pressed }) => [
            styles.backButton,
            { top: insets.top + 4 },
            pressed ? styles.pressed : null,
          ]}>
          <ArrowLeft size={18} color={colors.dim} strokeWidth={1.9} />
        </Pressable>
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
                paddingTop: insets.top + 48,
                paddingBottom: 72,
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <CollapsibleBlock
              title="系统提示词"
              meta="角色、规则与工具使用方式"
              preview={clip(promptText, 120)}
              tone="system">
              <Text style={styles.code} selectable>
                {promptText}
              </Text>
            </CollapsibleBlock>

            {agent.messages.map((message) =>
              message.role === 'user' ? (
                <UserBlock key={message.id} message={message} />
              ) : (
                <View key={message.id} style={styles.turn}>
                  {message.debug?.steps.length ? (
                    <Text style={styles.turnLabel}>
                      回答 · {message.debug.steps.length} 轮
                      {` · ${message.debug.steps.reduce(
                        (sum, step) => sum + step.calls.length,
                        0
                      )} 次工具`}
                    </Text>
                  ) : null}
                  {message.debug?.steps.map((step) => (
                    <View
                      key={`${message.id}-${step.round}`}
                      style={styles.stepGroup}>
                      {step.calls.length ? <ThinkingBlock step={step} /> : null}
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
        <Pressable
          onPress={goBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="返回"
          style={({ pressed }) => [
            styles.backButton,
            { top: insets.top + 4 },
            pressed ? styles.pressed : null,
          ]}>
          <ArrowLeft size={18} color={colors.dim} strokeWidth={1.9} />
        </Pressable>

        <Pressable
          onPress={startNewChat}
          disabled={agent.running}
          hitSlop={6}
          style={({ pressed }) => [
            styles.plusFab,
            pressed ? styles.pressed : null,
            agent.running ? styles.plusFabDisabled : null,
          ]}>
          <Plus size={21} color={colors.accentDeep} strokeWidth={2} />
        </Pressable>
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
        <Pressable
          onPress={() => router.push('/ai-tools')}
          hitSlop={6}
          style={({ pressed }) => [
            styles.composerButton,
            pressed ? styles.pressed : null,
          ]}>
          <Wrench size={17} color={colors.accentDeep} strokeWidth={1.8} />
        </Pressable>
        <Pressable
          onPress={() => {
            setDraft('');
            void clearChat();
          }}
          disabled={agent.running}
          accessibilityLabel="清空对话"
          hitSlop={6}
          style={({ pressed }) => [
            styles.composerButton,
            pressed ? styles.pressed : null,
            agent.running ? styles.plusFabDisabled : null,
          ]}>
          <Trash2 size={16} color={colors.faint} strokeWidth={1.8} />
        </Pressable>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          style={styles.input}
          multiline
          spellCheck={false}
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
    paddingHorizontal: spacing.three,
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
  homeBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 8,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    backgroundColor: colors.panel,
    shadowColor: '#2b211a',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  homeTool: {
    width: 34,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingTop: 11,
    paddingBottom: 11,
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
  backButton: {
    position: 'absolute',
    left: 12,
    width: 40,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    zIndex: 30,
    elevation: 5,
  },
  fill: {
    flex: 1,
  },
  plusFab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    shadowColor: '#2b211a',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  plusFabDisabled: {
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
    gap: 8,
    marginTop: 4,
  },
  stepGroup: {
    gap: 8,
  },
  turnLabel: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 8.5,
    letterSpacing: 0.4,
    marginLeft: 2,
  },
  block: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    overflow: 'hidden',
  },
  blockReply: {
    borderColor: colors.accentLine,
  },
  blockHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  blockDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  blockHeadText: {
    flex: 1,
    gap: 1,
  },
  blockTitle: {
    color: colors.textSoft,
    fontFamily: fonts.bold,
    fontSize: 11.5,
  },
  blockMeta: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 8.5,
  },
  blockPreview: {
    paddingHorizontal: 11,
    paddingBottom: 9,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 17,
  },
  blockBody: {
    paddingHorizontal: 11,
    paddingBottom: 11,
    gap: 7,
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
    fontSize: 11.5,
    lineHeight: 19,
  },
  replySource: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 8.5,
  },
  userText: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 20,
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    paddingHorizontal: spacing.three,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    backgroundColor: colors.background,
  },
  composerButton: {
    width: 26,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 11,
    borderRadius: 21,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  send: {
    width: 42,
    height: 42,
    borderRadius: 21,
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
