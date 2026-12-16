import { Download, Sparkles } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { readBookListStatus } from '@/lib/bookListStatus';
import { colors, fonts } from '@/lib/theme';
import { useApp } from '@/state/app';
import type { Book } from '@/types';

export function BookListAction({ book }: { book: Book }) {
  const { downloads, downloadBook, aiSummary, summarizeBook } = useApp();
  const download = downloads.find((item) => item.bookId === book.bookId);
  const downloadStatus = download?.status;
  const [persisted, setPersisted] = useState({
    downloaded: false,
    summarized: false,
  });
  const summaryRunning =
    aiSummary.running && aiSummary.bookId === book.bookId;

  useEffect(() => {
    let alive = true;
    void readBookListStatus(book).then((status) => {
      if (alive) setPersisted(status);
    });
    return () => {
      alive = false;
    };
  }, [
    book.bookId,
    book.imported,
    book.chapterCount,
    book.importedChapters,
    downloadStatus,
    aiSummary.running,
    aiSummary.bookId,
  ]);

  const downloaded = downloadStatus === 'done' || persisted.downloaded;

  if (!downloaded) {
    if (downloadStatus === 'running') {
      return (
        <View style={styles.action}>
          <ActivityIndicator size="small" color={colors.accent} />
        </View>
      );
    }
    if (downloadStatus === 'queued') {
      return (
        <View style={styles.action}>
          <Text style={styles.queued}>排队</Text>
        </View>
      );
    }
    return (
      <Pressable
        onPress={() => void downloadBook(book.bookId)}
        hitSlop={8}
        style={({ pressed }) => [
          styles.action,
          pressed ? styles.pressed : null,
        ]}>
        <Download size={16} color={colors.dim} strokeWidth={1.8} />
      </Pressable>
    );
  }

  if (summaryRunning) {
    return (
      <View style={styles.action}>
        <ActivityIndicator size="small" color={colors.accent} />
      </View>
    );
  }

  if (persisted.summarized) return null;

  return (
    <Pressable
      onPress={async () => {
        const error = await summarizeBook(book.bookId);
        if (error) Alert.alert('无法开始摘要', error);
      }}
      hitSlop={8}
      style={({ pressed }) => [
        styles.action,
        pressed ? styles.pressed : null,
      ]}>
      <Sparkles size={16} color={colors.accentDeep} strokeWidth={1.8} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  queued: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  pressed: {
    opacity: 0.55,
  },
});
