import { Check } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isFinished } from '@/lib/format';
import { colors, fonts } from '@/lib/theme';
import type { Book } from '@/types';
import { Cover } from './Cover';

export function BookCard({ book, onPress }: { book: Book; onPress: () => void }) {
  const progress = Math.max(0, Math.min(100, book.progress ?? 0));
  const progressText = progress >= 100 ? '100%' : progress > 0 ? `${progress}%` : '';
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}>
      <View style={styles.coverWrap}>
        <Cover book={book} fill />
        {isFinished(book) ? (
          <View style={styles.done}>
            <Check size={10} color={colors.white} strokeWidth={2.4} />
          </View>
        ) : null}
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {book.title}
      </Text>
      <Text style={styles.author} numberOfLines={1}>
        {book.author}
      </Text>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${progress}%` }]} />
      </View>
      {progressText ? <Text style={styles.meta}>{progressText}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 0,
    paddingBottom: 2,
    marginBottom: 18,
  },
  pressed: {
    opacity: 0.72,
  },
  coverWrap: {
    width: '100%',
  },
  done: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.toolResult,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: 9,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  author: {
    marginTop: 2,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
  },
  progressTrack: {
    marginTop: 7,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 1,
    backgroundColor: colors.accent,
  },
  meta: {
    marginTop: 4,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
  },
});
