import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft, History, Trash2 } from 'lucide-react-native';
import { useCallback } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { ChatHistoryEntry } from '@/types';

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function previewOf(entry: ChatHistoryEntry): string {
  const last = [...entry.messages]
    .reverse()
    .find((message) => message.content.trim());
  return (last?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

export default function ChatHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    chatHistory,
    refreshChatHistory,
    openChatHistory,
    deleteChatHistoryEntry,
    agent,
  } = useApp();

  useFocusEffect(
    useCallback(() => {
      void refreshChatHistory();
    }, [refreshChatHistory])
  );

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/ai');
  };

  const openEntry = async (entry: ChatHistoryEntry) => {
    if (agent.running) {
      Alert.alert('正在回答', '等当前回答完成后再切换对话。');
      return;
    }
    await openChatHistory(entry.id);
    if (router.canGoBack()) router.back();
    else router.replace('/ai');
  };

  const confirmDelete = (entry: ChatHistoryEntry) => {
    Alert.alert('删除历史对话', `删除「${entry.title}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => void deleteChatHistoryEntry(entry.id),
      },
    ]);
  };

  return (
    <View style={styles.page}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <IconButton
          icon={ArrowLeft}
          onPress={back}
          color={colors.dim}
          size={19}
        />
        <View style={styles.headerMain}>
          <Text style={styles.title}>聊天历史</Text>
          <Text style={styles.subtitle}>{chatHistory.length} 条记录</Text>
        </View>
      </View>

      <FlatList
        data={chatHistory}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.list,
          {
            paddingBottom: insets.bottom + 32,
            flexGrow: chatHistory.length ? 0 : 1,
          },
        ]}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              onPress={() => void openEntry(item)}
              style={({ pressed }) => [
                styles.rowTap,
                pressed ? styles.pressed : null,
              ]}>
              <View style={styles.rowIcon}>
                <History size={16} color={colors.accentDeep} strokeWidth={1.8} />
              </View>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.rowPreview} numberOfLines={2}>
                  {previewOf(item)}
                </Text>
                <Text style={styles.rowMeta}>
                  {timeLabel(item.updatedAt)} · {item.messages.length} 条消息
                </Text>
              </View>
            </Pressable>
            <IconButton
              icon={Trash2}
              onPress={() => confirmDelete(item)}
              color={colors.faint}
              size={16}
            />
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyMark}>YAH</Text>
            <Text style={styles.emptyTitle}>还没有历史对话</Text>
            <Text style={styles.emptyHint}>
              在聊天页点右下角「新对话」，当前对话会保存到这里。
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  headerMain: {
    flex: 1,
    gap: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 22,
  },
  subtitle: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  list: {
    paddingHorizontal: spacing.three,
    paddingTop: 4,
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    paddingRight: 4,
  },
  rowTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minWidth: 0,
  },
  rowIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.selected,
    marginTop: 1,
  },
  rowMain: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  rowTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  rowPreview: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 17,
  },
  rowMeta: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 32,
  },
  emptyMark: {
    color: colors.accentLine,
    fontFamily: fonts.bold,
    fontSize: 22,
    letterSpacing: 6,
  },
  emptyTitle: {
    color: colors.textSoft,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  emptyHint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 18,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
