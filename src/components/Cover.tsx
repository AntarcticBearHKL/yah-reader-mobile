import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { fonts, radius } from '@/lib/theme';
import type { Book } from '@/types';

const tones = [
  ['#c28d63', '#8e5938'],
  ['#93a07b', '#61704b'],
  ['#b78a78', '#7c5145'],
  ['#a99a86', '#6f6252'],
  ['#c3a46d', '#8a6a36'],
  ['#8fa0a8', '#5a6c73'],
];

function toneFor(title: string): string[] {
  let hash = 0;
  for (let index = 0; index < title.length; index += 1) {
    hash = (hash * 31 + title.charCodeAt(index)) >>> 0;
  }
  return tones[hash % tones.length];
}

const sizes = {
  xs: { width: 28, height: 38 },
  sm: { width: 44, height: 60 },
  md: { width: 96, height: 132 },
  lg: { width: 112, height: 154 },
} as const;

export function Cover({
  book,
  size = 'md',
  fill = false,
  style,
}: {
  book: Pick<Book, 'title' | 'author' | 'cover'>;
  size?: keyof typeof sizes;
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const [failed, setFailed] = useState(false);
  const [from, to] = toneFor(book.title ?? '');
  const dimensions = fill ? { width: '100%' as const, aspectRatio: 3 / 4 } : sizes[size];
  return (
    <View style={[styles.cover, dimensions, { backgroundColor: from }, style]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: to, opacity: 0.72 }]} />
      <View style={styles.fallback}>
        <Text style={[styles.fallbackTitle, size === 'xs' ? styles.tiny : null]}>
          {book.title?.slice(0, 2) ?? '书'}
        </Text>
        {size !== 'xs' ? (
          <Text style={styles.fallbackAuthor} numberOfLines={2}>
            {book.author?.slice(0, 12)}
          </Text>
        ) : null}
      </View>
      {book.cover && !failed ? (
        <Image
          source={{ uri: book.cover }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
          cachePolicy="memory-disk"
          onError={() => setFailed(true)}
        />
      ) : null}
      <View style={styles.gloss} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    overflow: 'hidden',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(43, 33, 26, 0.12)',
  },
  fallback: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    gap: 4,
  },
  fallbackTitle: {
    color: 'rgba(255,255,255,0.92)',
    fontFamily: fonts.bold,
    fontSize: 18,
    textAlign: 'center',
  },
  tiny: {
    fontSize: 9,
  },
  fallbackAuthor: {
    color: 'rgba(255,255,255,0.62)',
    fontFamily: fonts.regular,
    fontSize: 8,
    textAlign: 'center',
  },
  gloss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '34%',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
});
