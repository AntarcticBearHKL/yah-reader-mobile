import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import MaskedView from '@react-native-masked-view/masked-view';
import { useEffect, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const MaskedViewCompat = MaskedView as unknown as ComponentType<{
  style?: any;
  maskElement?: ReactNode;
  children?: ReactNode;
}>;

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

/**
 * BiliPai-style progressive top blur: the blur is strongest under the status
 * bar and fades to clear before the bottom edge. The slab has the same 12dp
 * bottom radius as BiliPai's home continuous top chrome, plus a soft scrim so
 * status-bar content stays readable over cream paper.
 */
export function TopBlur({
  target,
  color,
  dark = false,
  fade = 34,
  blurExtra = 0,
  bottomRadius = 12,
}: {
  target: RefObject<ViewInstance | null>;
  color: string;
  dark?: boolean;
  fade?: number;
  blurExtra?: number;
  bottomRadius?: number;
}) {
  const insets = useSafeAreaInsets();
  const statusHeight = Math.max(insets.top, 0);
  const blurHeight = statusHeight + Math.max(0, blurExtra);
  const total = blurHeight + Math.max(0, fade);
  const [blurReady, setBlurReady] = useState(false);

  useEffect(() => {
    if (target.current) setBlurReady(true);
  }, [target]);

  const top = tintColor(color, dark ? 0.54 : 0.72);
  const mid = tintColor(color, dark ? 0.28 : 0.3);
  const clear = tintColor(color, 0);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          height: total,
          borderBottomLeftRadius: bottomRadius,
          borderBottomRightRadius: bottomRadius,
        },
      ]}>
      {blurReady ? (
        <MaskedViewCompat
          style={{ height: total, width: '100%' }}
          maskElement={
            <LinearGradient
              colors={['#000000', '#000000', 'transparent']}
              locations={[0, 0.18, 1]}
              style={{ height: total, width: '100%' }}
            />
          }>
          <BlurView
            blurTarget={target}
            tint={dark ? 'dark' : 'light'}
            intensity={dark ? 55 : 78}
            blurReductionFactor={1.1}
            blurMethod="dimezisBlurViewSdk31Plus"
            style={{ height: total, width: '100%' }}
          />
        </MaskedViewCompat>
      ) : null}
      <LinearGradient
        colors={[top, mid, clear]}
        locations={[0, 0.28, 1]}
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
    overflow: 'hidden',
  },
});
