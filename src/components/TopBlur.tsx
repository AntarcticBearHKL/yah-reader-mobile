import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type RefObject } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function tintColor(hex: string, alpha: number) {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((part) => part + part)
          .join('')
      : value;
  const red = parseInt(full.slice(0, 2), 16);
  const green = parseInt(full.slice(2, 4), 16);
  const blue = parseInt(full.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export function TopBlur({
  target,
  color,
  dark = false,
  fade = 34,
  blurExtra = 0,
}: {
  target: RefObject<ViewInstance | null>;
  color: string;
  dark?: boolean;
  fade?: number;
  blurExtra?: number;
}) {
  const insets = useSafeAreaInsets();
  const statusHeight = Math.max(insets.top, 0);
  const blurHeight = statusHeight + Math.max(0, blurExtra);
  const total = blurHeight + fade;
  const statusShare = total > 0 ? statusHeight / total : 0;
  const blurShare = total > 0 ? blurHeight / total : 0;
  const [blurReady, setBlurReady] = useState(false);

  useEffect(() => {
    if (target.current) setBlurReady(true);
  }, [target]);

  const top = tintColor(color, dark ? 0.38 : 0.42);
  const underStatus = tintColor(color, dark ? 0.24 : 0.3);
  const underBlur = tintColor(color, dark ? 0.2 : 0.26);
  const clear = tintColor(color, 0);

  return (
    <View pointerEvents="none" style={[styles.wrap, { height: total }]}>
      {blurReady ? (
        <BlurView
          blurTarget={target}
          tint={dark ? 'dark' : 'light'}
          intensity={dark ? 58 : 82}
          blurReductionFactor={1.2}
          blurMethod="dimezisBlurViewSdk31Plus"
          style={{ height: blurHeight, width: '100%' }}
        />
      ) : null}
      {blurExtra > 0 ? (
        <LinearGradient
          colors={[top, underStatus, underBlur, clear]}
          locations={[0, statusShare, blurShare, 1]}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <LinearGradient
          colors={[top, underStatus, clear]}
          locations={[0, statusShare, 1]}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
