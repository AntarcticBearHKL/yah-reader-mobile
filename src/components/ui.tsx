import { X } from 'lucide-react-native';
import type { ComponentType } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radius, spacing } from '@/lib/theme';

export type IconComponent = ComponentType<{
  size?: number;
  color?: string;
  strokeWidth?: number;
}>;

export function IconButton({
  icon: Icon,
  onPress,
  color = colors.textSoft,
  size = 20,
  disabled = false,
  style,
}: {
  icon: IconComponent;
  onPress?: () => void;
  color?: string;
  size?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
        style,
      ]}>
      <Icon size={size} color={color} strokeWidth={1.8} />
    </Pressable>
  );
}

export function Brand({ muted = false }: { muted?: boolean }) {
  return (
    <View style={styles.brandRow}>
      <Text style={[styles.brand, muted ? { color: colors.faint } : null]}>WeRead</Text>
      <View style={[styles.brandDot, muted ? { backgroundColor: colors.faint } : null]} />
    </View>
  );
}

export function ScreenTitle({ children }: { children: string }) {
  return <Text style={styles.screenTitle}>{children}</Text>;
}

export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        active ? styles.chipActive : null,
        pressed ? styles.pressed : null,
      ]}>
      <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{label}</Text>
    </Pressable>
  );
}

export function SectionLabel({ children }: { children: string }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

export function EmptyMark({ label = 'WeRead' }: { label?: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyMark}>{label}</Text>
    </View>
  );
}

export function SheetModal({
  visible,
  onClose,
  children,
  height,
  padded = true,
  showGrabber = true,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  height?: number;
  padded?: boolean;
  showGrabber?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.sheetLayer}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            height ? { height } : null,
            { paddingBottom: Math.max(insets.bottom, 12) },
          ]}>
          {showGrabber ? <View style={styles.grabber} /> : null}
          <View style={padded ? styles.sheetContent : styles.sheetContentBare}>{children}</View>
        </View>
      </View>
    </Modal>
  );
}

export function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.sheetHeader}>
      <Text style={styles.sheetTitle}>{title}</Text>
      <IconButton icon={X} onPress={onClose} size={18} />
    </View>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  pressed: {
    opacity: 0.55,
  },
  disabled: {
    opacity: 0.25,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  brand: {
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 3,
  },
  brandDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  screenTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 24,
    letterSpacing: 0.2,
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  chipActive: {
    backgroundColor: colors.selected,
  },
  chipText: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  chipTextActive: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
  },
  sectionLabel: {
    color: colors.faint,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.6,
  },
  empty: {
    paddingVertical: 90,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMark: {
    color: colors.accentLine,
    fontFamily: fonts.bold,
    fontSize: 22,
    letterSpacing: 6,
  },
  sheetLayer: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(43, 33, 26, 0.28)',
  },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
  },
  grabber: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.lineStrong,
    marginTop: 8,
    marginBottom: 4,
  },
  sheetContent: {
    paddingHorizontal: spacing.three,
    paddingTop: spacing.two,
  },
  sheetContentBare: {
    flex: 1,
    paddingTop: spacing.two,
  },
  sheetHeader: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 4,
  },
  sheetTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
});
