import { useRouter } from 'expo-router';
import { ArrowLeft, ArrowUp, Bug, Sparkles, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, spacing } from '@/lib/theme';
import { formatCostCny } from '@/lib/usage';
import { useApp } from '@/state/app';
import { AgentDebugView } from './AgentDebugView';
import { Cover } from './Cover';
import { IconButton } from './ui';

export function AgentView() {
  const {
    closeAgent,
    agent,
    agentBook,
    shelf,
    selectAgentBook,
    ask,
    startCoReading,
    clearChat,
    settings,
    getBookUsage,
    usageVersion,
  } = useApp();
  const router = useRouter();
  const [draft, setDraft] = useState('');
  const [debugId, setDebugId] = useState<string | null>(null);
  const [chatSpent, setChatSpent] = useState(0);
  const scrollRef = useRef<any>(null);
  const lastScrolledUserRef = useRef<string | null>(null);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const lastUser = [...agent.messages]
      .reverse()
      .find((message) => message.role === 'user');
    if (!lastUser) {
      lastScrolledUserRef.current = null;
      return;
    }
    if (lastScrolledUserRef.current === lastUser.id) return;
    lastScrolledUserRef.current = lastUser.id;
    const timer = setTimeout(
      () => scrollRef.current?.scrollToEnd({ animated: false }),
      80
    );
    return () => clearTimeout(timer);
  }, [agent.messages]);

  useEffect(
    () => () => {
      closeAgent();
    },
    [closeAgent]
  );

  useEffect(() => {
    if (!debugId) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setDebugId(null);
      return true;
    });
    return () => subscription.remove();
  }, [debugId]);

  useEffect(() => {
    if (!agentBook) {
      setChatSpent(0);
      return;
    }
    let alive = true;
    void getBookUsage(agentBook.bookId).then((usage) => {
      if (alive) setChatSpent(usage.chat.costCny);
    });
    return () => {
      alive = false;
    };
  }, [agentBook?.bookId, usageVersion, getBookUsage]);

  const debugMessage = debugId
    ? agent.messages.find((message) => message.id === debugId) ?? null
    : null;
  const lastAssistant = [...agent.messages]
    .reverse()
    .find((message) => message.role === 'assistant' && !message.pending);
  const fallback = lastAssistant?.debug?.fallback;
  const noKey = !settings.llm.hasApiKey;
  const latestDebug = [...agent.messages]
    .reverse()
    .find((message) => message.role === 'assistant' && message.debug);
  const errorSnippet = lastAssistant?.debug?.error
    ? lastAssistant.debug.error.replace(/\s+/g, ' ').slice(0, 120)
    : '';

  if (debugMessage) {
    return <AgentDebugView message={debugMessage} onClose={() => setDebugId(null)} />;
  }

  const send = () => {
    const question = draft.trim();
    if (!question || agent.running) return;
    setDraft('');
    void ask(question);
  };

  const goBack = () => {
    closeAgent();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const books = shelf?.books ?? [];

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <IconButton icon={ArrowLeft} onPress={goBack} color={colors.textSoft} size={20} />
        <View style={styles.headerText}>
          <Text style={styles.headerKicker}>
            共读 · 聊天 {formatCostCny(chatSpent)}
          </Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {agentBook?.title ?? '选择一本书'}
          </Text>
        </View>
        <View style={styles.headerActions}>
          {latestDebug ? (
            <IconButton
              icon={Bug}
              size={17}
              onPress={() => setDebugId(latestDebug.id)}
              color={colors.dim}
            />
          ) : null}
          {agentBook ? (
            <IconButton
              icon={Sparkles}
              size={18}
              onPress={() => void startCoReading()}
              disabled={agent.running}
              color={colors.accentDeep}
            />
          ) : null}
          {agentBook ? (
            <IconButton
              icon={Trash2}
              size={17}
              onPress={() => void clearChat()}
              color={colors.dim}
            />
          ) : null}
        </View>
      </View>

      {!agentBook ? (
        <ScrollView
          contentContainerStyle={styles.picker}
          showsVerticalScrollIndicator={false}>
          <Text style={styles.pickerKicker}>选择书目</Text>
          <Text style={styles.pickerHint}>挑一本书，和它一起读。</Text>
          {books.slice(0, 30).map((book) => (
            <Pressable
              key={book.bookId}
              onPress={() => void selectAgentBook(book.bookId)}
              style={({ pressed }) => [styles.pickRow, pressed ? styles.pressed : null]}>
              <Cover book={book} size="sm" />
              <View style={styles.pickText}>
                <Text style={styles.pickTitle} numberOfLines={1}>
                  {book.title}
                </Text>
                <Text style={styles.pickAuthor} numberOfLines={1}>
                  {book.author}
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <>
          {noKey || fallback === 'llm-error' ? (
            <Pressable
              onPress={() => {
                if (noKey) {
                  router.push('/settings');
                } else if (lastAssistant) {
                  setDebugId(lastAssistant.id);
                }
              }}
              style={({ pressed }) => [
                styles.fallback,
                fallback === 'llm-error' ? styles.fallbackError : null,
                pressed ? styles.pressed : null,
              ]}>
              <Text
                style={[
                  styles.fallbackText,
                  fallback === 'llm-error' ? styles.fallbackTextError : null,
                ]}
                numberOfLines={2}>
                {noKey
                  ? '还没有配置模型 API Key，Agent 无法调用模型。'
                  : `模型调用失败${errorSnippet ? `：${errorSnippet}` : ''}`}
              </Text>
              <Text style={styles.fallbackAction}>{noKey ? '去配置' : '详情'}</Text>
            </Pressable>
          ) : null}
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.messages}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {!agent.messages.length ? (
              <View style={styles.markWrap}>
                <Text style={styles.mark}>WeRead</Text>
                <Text style={styles.markHint}>问它关于这本书的任何问题</Text>
                <View style={styles.suggestions}>
                  {['我读到哪了？', '这一章讲了什么？', '整理我的划线', '这本书的核心是什么？'].map(
                    (prompt) => (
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
                    )
                  )}
                </View>
              </View>
            ) : null}
            {agent.messages.map((message) => (
              <View
                key={message.id}
                style={[
                  styles.message,
                  message.role === 'user' ? styles.userMessage : styles.assistantMessage,
                ]}>
                {message.tools?.length ? (
                  <View style={styles.trace}>
                    <Text style={styles.traceKicker}>工具调用 · {message.tools.length}</Text>
                    {message.tools.map((tool, index) => (
                      <View key={`${tool.name}-${index}`} style={styles.traceRow}>
                        <View style={styles.traceRail}>
                          <View style={styles.traceLine} />
                          {tool.status === 'running' ? (
                            <ActivityIndicator size={7} color={colors.toolCall} />
                          ) : (
                            <View
                              style={[
                                styles.traceDot,
                                {
                                  backgroundColor:
                                    tool.status === 'error'
                                      ? colors.error
                                      : colors.toolResult,
                                },
                              ]}
                            />
                          )}
                        </View>
                        <Text style={styles.traceLabel} numberOfLines={1}>
                          {tool.label}
                        </Text>
                        <Text
                          style={[
                            styles.traceState,
                            tool.status === 'error' ? styles.traceError : null,
                          ]}>
                          {tool.status === 'running'
                            ? '进行中'
                            : tool.status === 'error'
                              ? '失败'
                              : '完成'}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {message.content ? (
                  <Text
                    style={[
                      styles.text,
                      message.role === 'user' ? styles.userText : styles.assistantText,
                      message.error ? { color: colors.error } : null,
                    ]}
                    selectable>
                    {message.content}
                  </Text>
                ) : message.pending ? (
                  <View style={styles.typing}>
                    <View style={styles.typingDot} />
                    <View style={styles.typingDot} />
                    <View style={styles.typingDot} />
                  </View>
                ) : null}
                {message.role === 'assistant' &&
                !message.pending &&
                !message.error &&
                (message.source || message.debug) ? (
                  <View style={styles.messageMeta}>
                    <Text
                      style={[
                        styles.sourceBadge,
                        message.source === 'local' ? styles.sourceLocal : null,
                      ]}>
                      {message.source === 'llm'
                        ? '模型回答'
                        : message.debug?.fallback === 'no-key'
                          ? '本机预设 · 未配置模型'
                          : message.debug?.fallback === 'llm-error'
                            ? '本机预设 · 模型失败'
                            : '本机预设'}
                    </Text>
                    {message.debug ? (
                      <Pressable
                        onPress={() => setDebugId(message.id)}
                        hitSlop={8}
                        style={({ pressed }) => (pressed ? styles.pressed : null)}>
                        <Text style={styles.detailLink}>运行详情</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ))}
          </ScrollView>

          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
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
                <ActivityIndicator size="small" color={colors.background} />
              ) : (
                <ArrowUp size={18} color={colors.background} strokeWidth={2.2} />
              )}
            </Pressable>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: -8,
  },
  picker: {
    padding: spacing.three,
    paddingBottom: spacing.five,
    gap: 8,
  },
  pickerKicker: {
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 2.4,
    marginTop: 10,
  },
  pickerHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
    marginBottom: 12,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  pickText: {
    flex: 1,
    gap: 3,
  },
  pickTitle: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  pickAuthor: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
  },
  scroll: {
    flex: 1,
  },
  messages: {
    padding: spacing.three,
    paddingBottom: spacing.four,
    gap: 14,
  },
  markWrap: {
    paddingVertical: 72,
    alignItems: 'center',
    gap: 10,
  },
  mark: {
    color: colors.accentLine,
    fontFamily: fonts.bold,
    fontSize: 20,
    letterSpacing: 6,
  },
  markHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  message: {
    gap: 8,
  },
  userMessage: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    alignItems: 'flex-end',
  },
  assistantMessage: {
    alignSelf: 'stretch',
  },
  text: {
    fontFamily: fonts.regular,
    fontSize: 14.5,
    lineHeight: 23,
  },
  userText: {
    color: colors.textSoft,
    backgroundColor: colors.userBubble,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    overflow: 'hidden',
  },
  assistantText: {
    color: colors.textSoft,
  },
  trace: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  traceKicker: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    letterSpacing: 1.1,
    marginBottom: 4,
  },
  traceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 22,
  },
  traceRail: {
    width: 10,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  traceLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: colors.line,
  },
  traceDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  traceLabel: {
    flex: 1,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  traceState: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    letterSpacing: 0.4,
  },
  traceError: {
    color: colors.error,
  },
  fallback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.three,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    backgroundColor: colors.selected,
  },
  fallbackError: {
    borderColor: 'rgba(178, 58, 47, 0.35)',
    backgroundColor: 'rgba(178, 58, 47, 0.06)',
  },
  fallbackText: {
    flex: 1,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 16,
  },
  fallbackTextError: {
    color: colors.error,
  },
  fallbackAction: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 10,
  },
  messageMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 1,
  },
  sourceBadge: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
    letterSpacing: 0.4,
  },
  sourceLocal: {
    color: colors.toolCall,
  },
  detailLink: {
    color: colors.accentDeep,
    fontFamily: fonts.regular,
    fontSize: 9,
    letterSpacing: 0.4,
  },
  suggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
    maxWidth: 300,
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
  typing: {
    flexDirection: 'row',
    gap: 4,
    paddingVertical: 6,
  },
  typingDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.faint,
    opacity: 0.7,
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
