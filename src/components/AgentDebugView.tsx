import { ArrowLeft, Bug, Settings2 } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SYSTEM_PROMPT } from '@/lib/agent';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import type { AgentDebug, AgentMessage } from '@/types';
import { IconButton, SectionLabel } from './ui';

function formatDuration(ms?: number): string {
  if (ms === undefined) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function prettyJson(value?: string): string {
  if (!value) return '（空）';
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function usageText(usage?: unknown): string | undefined {
  if (!usage || typeof usage !== 'object') return undefined;
  const value = usage as Record<string, unknown>;
  const input = Number(value.prompt_tokens ?? value.input_tokens);
  const output = Number(value.completion_tokens ?? value.output_tokens);
  const total = Number(value.total_tokens);
  const parts: string[] = [];
  if (Number.isFinite(input) && input > 0) parts.push(`输入 ${input}`);
  if (Number.isFinite(output) && output > 0) parts.push(`输出 ${output}`);
  if (Number.isFinite(total) && total > 0) parts.push(`合计 ${total}`);
  return parts.length ? parts.join(' · ') : undefined;
}

function sourceText(message: AgentMessage, debug?: AgentDebug): string {
  if (message.source === 'llm') return '模型回答';
  if (debug?.fallback === 'no-key') return '未配置模型 · 未发起请求';
  if (debug?.fallback === 'llm-error') return '模型调用失败';
  return message.source === 'local' ? '本机预设（旧消息）' : '未知';
}

export function AgentDebugView({
  message,
  onClose,
}: {
  message: AgentMessage;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const debug = message.debug;
  const source = sourceText(message, debug);
  const steps = debug?.steps ?? [];
  const callCount = steps.reduce((sum, step) => sum + step.calls.length, 0);
  const duration = debug?.finishedAt
    ? debug.finishedAt - debug.startedAt
    : undefined;
  const usage = debug?.usage ? usageText(debug.usage) : undefined;

  return (
    <View style={styles.page}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <IconButton icon={ArrowLeft} onPress={onClose} color={colors.textSoft} size={20} />
        <View style={styles.headerText}>
          <Text style={styles.headerKicker}>AGENT TRACE</Text>
          <Text style={styles.headerTitle}>运行详情</Text>
        </View>
        <Bug size={18} color={colors.faint} strokeWidth={1.7} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: Math.max(insets.bottom + 28, 40) },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.summary}>
          <SummaryRow label="来源" value={source} />
          <SummaryRow label="模型" value={debug?.model.model ?? '—'} />
          <SummaryRow label="Base URL" value={debug?.model.baseUrl ?? '—'} />
          <SummaryRow
            label="参数"
            value={
              debug
                ? `temperature ${debug.model.temperature} · max_tokens ${debug.model.maxTokens} · 最多 ${debug.model.maxToolCalls} 轮`
                : '—'
            }
          />
          <SummaryRow
            label="运行"
            value={`${steps.length} 轮模型请求 · ${callCount} 次工具调用 · ${formatDuration(duration)}`}
          />
          {usage ? <SummaryRow label="用量" value={usage} /> : null}
        </View>

        {debug?.fallback ? (
          <View style={styles.warning}>
            <Text style={styles.warningTitle}>
              {debug.fallback === 'no-key' ? '没有配置模型 API Key' : '模型调用失败'}
            </Text>
            <Text style={styles.warningText} selectable>
              {debug.fallback === 'no-key'
                ? '这次没有发出模型请求，也没有生成本机模板回答。在「我的 → 模型」填写 Base URL、模型名和 API Key 后，才会走真正的模型和工具调用。'
                : debug.error ?? '模型请求没有返回可用结果。'}
            </Text>
            {debug.fallback === 'no-key' ? (
              <Pressable
                onPress={() => {
                  onClose();
                  router.push('/settings');
                }}
                style={({ pressed }) => [
                  styles.configure,
                  pressed ? styles.pressed : null,
                ]}>
                <Settings2 size={14} color={colors.accentDeep} strokeWidth={1.9} />
                <Text style={styles.configureText}>去配置模型</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <SectionLabel>系统提示词</SectionLabel>
        <Text style={styles.code} selectable>
          {debug?.systemPrompt ?? SYSTEM_PROMPT}
        </Text>

        <SectionLabel>用户消息（书籍资料 + 问题）</SectionLabel>
        {debug ? (
          <>
            <Text style={styles.note}>
              {debug.userMessage.length.toLocaleString()} 字符
              {debug.userMessageTruncated ? ' · 已截断' : ''}
            </Text>
            <Text style={styles.code} selectable>
              {debug.userMessage}
            </Text>
          </>
        ) : (
          <Text style={styles.note}>
            这条消息没有保留运行详情（可能是旧版本或重启前产生的）。系统提示词是当前常量，不代表当时的完整请求。
          </Text>
        )}

        <SectionLabel>工具清单</SectionLabel>
        <View style={styles.toolList}>
          {(debug?.tools ?? []).map((tool) => (
            <View key={tool.name} style={styles.toolRow}>
              <View style={styles.toolHead}>
                <Text style={styles.toolName}>{tool.name}</Text>
                <Text
                  style={[
                    styles.toolState,
                    tool.enabled ? styles.toolOn : styles.toolOff,
                  ]}>
                  {tool.enabled ? '启用' : '关闭'}
                </Text>
              </View>
              <Text style={styles.toolLabel}>{tool.label}</Text>
              <Text style={styles.toolDescription}>{tool.description}</Text>
            </View>
          ))}
          {!debug ? (
            <Text style={styles.note}>没有可展示的工具快照。</Text>
          ) : null}
        </View>

        <SectionLabel>调用步骤</SectionLabel>
        {!debug ? (
          <Text style={styles.note}>没有运行详情。</Text>
        ) : !steps.length ? (
          <Text style={styles.note}>
            {debug.fallback === 'no-key'
              ? '没有发出模型请求。'
              : debug.fallback === 'llm-error'
                ? '模型请求失败，没有完成一轮调用。'
                : '模型直接回答，没有调用工具。'}
          </Text>
        ) : (
          steps.map((step) => (
            <View key={step.round} style={styles.step}>
              <View style={styles.stepHead}>
                <Text style={styles.stepTitle}>第 {step.round} 轮</Text>
                <Text style={styles.stepMeta}>
                  {formatDuration(step.durationMs)}
                  {usageText(step.usage) ? ` · ${usageText(step.usage)}` : ''}
                </Text>
              </View>

              {step.round === 1 ? (
                <Text style={styles.stepNote}>
                  本轮请求 = 上面的系统提示词 + 用户消息。
                </Text>
              ) : step.messages.length ? (
                <>
                  <Text style={styles.stepNote}>本轮追加的消息：</Text>
                  {step.messages.map((entry, index) => (
                    <View key={`${step.round}-${index}`} style={styles.message}>
                      <Text style={styles.messageRole}>{entry.role}</Text>
                      {entry.toolCalls?.map((call) => (
                        <Text key={call.id} style={styles.messageLine} selectable>
                          tool_call {call.name} {call.arguments}
                        </Text>
                      ))}
                      {entry.content ? (
                        <Text style={styles.messageContent} selectable>
                          {entry.content}
                        </Text>
                      ) : null}
                      {entry.toolCallId ? (
                        <Text style={styles.messageMeta}>
                          tool_call_id {entry.toolCallId}
                        </Text>
                      ) : null}
                      {entry.truncated ? (
                        <Text style={styles.truncated}>已截断</Text>
                      ) : null}
                    </View>
                  ))}
                </>
              ) : null}

              <Text style={styles.stepNote}>模型返回：</Text>
              {step.response ? (
                <Text style={styles.code} selectable>
                  {step.response}
                </Text>
              ) : (
                <Text style={styles.stepNote}>（这一轮只发起了工具调用）</Text>
              )}
              {step.responseTruncated ? (
                <Text style={styles.truncated}>模型返回已截断</Text>
              ) : null}
              {step.error ? (
                <Text style={styles.stepError} selectable>
                  {step.error}
                </Text>
              ) : null}

              <Text style={styles.stepNote}>
                工具调用{step.calls.length ? ` · ${step.calls.length}` : '：无'}
              </Text>
              {step.calls.map((call) => (
                <View key={call.id} style={styles.call}>
                  <View style={styles.callHead}>
                    <Text style={styles.callName}>
                      {call.name} · {call.label}
                    </Text>
                    <Text
                      style={[
                        styles.callState,
                        call.status === 'error' ? styles.callError : null,
                      ]}>
                      {call.status === 'error' ? '失败' : '完成'} ·{' '}
                      {formatDuration(call.durationMs)}
                    </Text>
                  </View>
                  <Text style={styles.callLabel}>参数</Text>
                  <Text style={styles.codeSmall} selectable>
                    {prettyJson(call.arguments)}
                  </Text>
                  {call.argumentsTruncated ? (
                    <Text style={styles.truncated}>参数已截断</Text>
                  ) : null}
                  <Text style={styles.callLabel}>
                    结果
                    {call.resultChars !== undefined
                      ? ` · 原 ${call.resultChars.toLocaleString()} 字符`
                      : ''}
                  </Text>
                  <Text style={styles.codeSmall} selectable>
                    {prettyJson(call.result)}
                  </Text>
                  {call.resultTruncated ? (
                    <Text style={styles.truncated}>结果已截断</Text>
                  ) : null}
                  {call.error ? (
                    <Text style={styles.callError} selectable>
                      {call.error}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          ))
        )}

        <SectionLabel>最终回答</SectionLabel>
        <Text style={styles.answer} selectable>
          {message.content || '（空）'}
        </Text>

        <Text style={styles.footerNote}>
          运行详情只保留在本次启动的内存里；重启后旧消息只保留回答，不再保留完整 prompt 和工具结果。
        </Text>
      </ScrollView>
    </View>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue} selectable>
        {value}
      </Text>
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
  scroll: {
    padding: spacing.three,
    gap: 8,
  },
  summary: {
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 5,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  summaryLabel: {
    width: 64,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 17,
  },
  summaryValue: {
    flex: 1,
    color: colors.textSoft,
    fontFamily: fonts.mono,
    fontSize: 10.5,
    lineHeight: 17,
  },
  warning: {
    gap: 8,
    padding: 12,
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(178, 58, 47, 0.35)',
    backgroundColor: 'rgba(178, 58, 47, 0.06)',
  },
  warningTitle: {
    color: colors.error,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  warningText: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 11.5,
    lineHeight: 18,
  },
  configure: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.selected,
  },
  configureText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  code: {
    color: colors.textSoft,
    fontFamily: fonts.mono,
    fontSize: 11,
    lineHeight: 18,
    padding: 11,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  codeSmall: {
    color: colors.textSoft,
    fontFamily: fonts.mono,
    fontSize: 10,
    lineHeight: 16,
    padding: 9,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.backgroundSoft,
  },
  note: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 17,
  },
  toolList: {
    gap: 7,
  },
  toolRow: {
    gap: 2,
    padding: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  toolHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  toolName: {
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 10.5,
  },
  toolState: {
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 0.6,
  },
  toolOn: {
    color: colors.toolResult,
  },
  toolOff: {
    color: colors.faint,
  },
  toolLabel: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  toolDescription: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 16,
  },
  step: {
    gap: 7,
    padding: 11,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  stepHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  stepMeta: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 9,
  },
  stepNote: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 15,
  },
  message: {
    gap: 3,
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.backgroundSoft,
  },
  messageRole: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 0.8,
  },
  messageLine: {
    color: colors.dim,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 15,
  },
  messageContent: {
    color: colors.textSoft,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 15,
  },
  messageMeta: {
    color: colors.faint,
    fontFamily: fonts.mono,
    fontSize: 8.5,
  },
  truncated: {
    color: colors.toolCall,
    fontFamily: fonts.regular,
    fontSize: 8.5,
  },
  stepError: {
    color: colors.error,
    fontFamily: fonts.mono,
    fontSize: 10,
    lineHeight: 16,
  },
  call: {
    gap: 4,
    padding: 9,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.backgroundSoft,
  },
  callHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  callName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 10,
  },
  callState: {
    color: colors.toolResult,
    fontFamily: fonts.bold,
    fontSize: 8.5,
  },
  callError: {
    color: colors.error,
    fontFamily: fonts.mono,
    fontSize: 9.5,
    lineHeight: 15,
  },
  callLabel: {
    color: colors.faint,
    fontFamily: fonts.bold,
    fontSize: 8.5,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  answer: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 21,
    padding: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  footerNote: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 16,
    marginTop: 6,
  },
  pressed: {
    opacity: 0.6,
  },
});
