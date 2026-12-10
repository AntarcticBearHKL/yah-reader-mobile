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
  fade = 26,
}: {
  target: RefObject<ViewInstance | null>;
  color: string;
  dark?: boolean;
  fade?: number;
}) {
  const insets = useSafeAreaInsets();
  const statusHeight = Math.max(insets.top, 0);
  const total = statusHeight + fade;
  const share = total > 0 ? statusHeight / total : 0;
  const [blurReady, setBlurReady] = useState(false);

  useEffect(() => {
    if (target.current) setBlurReady(true);
  }, [target]);

  return (
    <View pointerEvents="none" style={[styles.wrap, { height: total }]}>
      {blurReady ? (
        <BlurView
          blurTarget={target}
          tint={dark ? 'dark' : 'light'}
          intensity={dark ? 50 : 68}
          blurReductionFactor={1.6}
          blurMethod="dimezisBlurViewSdk31Plus"
          style={{ height: statusHeight, width: '100%' }}
        />
      ) : null}
      <LinearGradient
        colors={[
          tintColor(color, dark ? 0.42 : 0.5),
          tintColor(color, dark ? 0.26 : 0.32),
          tintColor(color, 0),
        ]}
        locations={[0, share, 1]}
        style={StyleSheet.absoluteFill}
      />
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
