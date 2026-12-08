import { useRouter } from 'expo-router';
import { Check, ChevronRight, Minus, Plus } from 'lucide-react-native';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  colors,
  fonts,
  readerFontFamily,
  readerPalettes,
  readerThemeLabels,
  spacing,
} from '@/lib/theme';
import { useApp } from '@/state/app';
import type { ReaderFont, ReaderTextAlign, ReaderTheme } from '@/types';
import { Chip, IconButton, SectionLabel, SheetModal } from './ui';

const fontOptions: { id: ReaderFont; label: string }[] = [
  { id: 'system', label: '系统' },
  { id: 'serif', label: '宋体' },
  { id: 'sans', label: '黑体' },
  { id: 'rounded', label: '圆体' },
];

const lineOptions = [
  { value: 1.5, label: '紧' },
  { value: 1.75, label: '中' },
  { value: 2.0, label: '松' },
  { value: 2.25, label: '超' },
];

const alignOptions: { id: ReaderTextAlign; label: string }[] = [
  { id: 'left', label: '左对齐' },
  { id: 'right', label: '右对齐' },
  { id: 'justify', label: '两端对齐' },
];

const themeOptions: ReaderTheme[] = ['paper', 'sepia', 'green', 'gray', 'night'];

export function ReaderSettingsSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { settings, updateSettings, customFonts } = useApp();
  const router = useRouter();
  const { height } = useWindowDimensions();
  const reader = settings.reader;
  const palette = readerPalettes[reader.theme];
  const customFont = customFonts.find((font) => font.key === reader.customFont);

  const update = (patch: Partial<typeof reader>) => {
    void updateSettings({ reader: patch });
  };

  const step = (
    key: 'marginTop' | 'marginBottom' | 'marginLeft' | 'marginRight',
    delta: number,
    min: number,
    max: number
  ) => {
    update({ [key]: Math.max(min, Math.min(max, reader[key] + delta)) });
  };

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      height={Math.min(height * 0.9, 820)}
      padded={false}>
      <View style={styles.sheet}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}>
          <View
            style={[
              styles.preview,
              {
                backgroundColor: palette.paper,
                borderColor: palette.line,
                paddingTop: Math.min(reader.marginTop, 24),
                paddingBottom: Math.min(reader.marginBottom, 24),
                paddingLeft: Math.min(reader.marginLeft, 30),
                paddingRight: Math.min(reader.marginRight, 30),
              },
            ]}>
            <Text
              style={{
                color: palette.soft,
                fontFamily: readerFontFamily(reader.font, false, reader.customFont),
                fontSize: reader.fontSize,
                lineHeight: reader.fontSize * reader.lineHeight,
                textAlign: reader.textAlign,
              }}>
              天地玄黄，宇宙洪荒。日月盈昃，辰宿列张。寒来暑往，秋收冬藏。
            </Text>
          </View>

          <SectionLabel>字体</SectionLabel>
          <View style={styles.fontRow}>
            {fontOptions.map((item) => {
              const active = reader.font === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => update({ font: item.id })}
                  style={({ pressed }) => [
                    styles.fontChip,
                    active ? styles.fontChipActive : null,
                    pressed ? styles.pressed : null,
                  ]}>
                  <Text
                    style={[
                      styles.fontChipText,
                      {
                        fontFamily: readerFontFamily(item.id),
                        color: active ? colors.accentDeep : colors.dim,
                      },
                    ]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            onPress={() => {
              onClose();
              router.push('/fonts');
            }}
            style={({ pressed }) => [styles.libraryRow, pressed ? styles.pressed : null]}>
            <Text style={styles.libraryLabel}>字体库</Text>
            <Text
              style={[
                styles.libraryValue,
                reader.font === 'custom' ? styles.libraryValueActive : null,
              ]}
              numberOfLines={1}>
              {customFont?.family ?? 'Google Fonts'}
            </Text>
            <ChevronRight size={15} color={colors.faint} strokeWidth={1.8} />
          </Pressable>

          <SectionLabel>字号</SectionLabel>
          <View style={styles.sizeRow}>
            <IconButton
              icon={Minus}
              onPress={() => update({ fontSize: Math.max(14, reader.fontSize - 1) })}
              color={colors.dim}
              size={18}
            />
            <Text style={styles.sizeValue}>{reader.fontSize}</Text>
            <IconButton
              icon={Plus}
              onPress={() => update({ fontSize: Math.min(26, reader.fontSize + 1) })}
              color={colors.dim}
              size={18}
            />
          </View>

          <SectionLabel>行距</SectionLabel>
          <View style={styles.chips}>
            {lineOptions.map((item) => (
              <Chip
                key={item.label}
                label={item.label}
                active={Math.abs(reader.lineHeight - item.value) < 0.02}
                onPress={() => update({ lineHeight: item.value })}
              />
            ))}
          </View>

          <SectionLabel>对齐</SectionLabel>
          <View style={styles.chips}>
            {alignOptions.map((item) => (
              <Chip
                key={item.id}
                label={item.label}
                active={reader.textAlign === item.id}
                onPress={() => update({ textAlign: item.id })}
              />
            ))}
          </View>

          <SectionLabel>边距</SectionLabel>
          <View style={styles.margins}>
            <MarginRow
              label="上"
              value={reader.marginTop}
              min={8}
              max={64}
              onChange={(delta) => step('marginTop', delta, 8, 64)}
            />
            <MarginRow
              label="下"
              value={reader.marginBottom}
              min={8}
              max={64}
              onChange={(delta) => step('marginBottom', delta, 8, 64)}
            />
            <MarginRow
              label="左"
              value={reader.marginLeft}
              min={0}
              max={48}
              onChange={(delta) => step('marginLeft', delta, 0, 48)}
            />
            <MarginRow
              label="右"
              value={reader.marginRight}
              min={0}
              max={48}
              onChange={(delta) => step('marginRight', delta, 0, 48)}
            />
          </View>

          <SectionLabel>背景</SectionLabel>
          <View style={styles.swatches}>
            {themeOptions.map((theme) => {
              const item = readerPalettes[theme];
              const active = reader.theme === theme;
              return (
                <Pressable
                  key={theme}
                  onPress={() => update({ theme })}
                  style={({ pressed }) => [styles.swatchWrap, pressed ? styles.pressed : null]}>
                  <View
                    style={[
                      styles.swatch,
                      { backgroundColor: item.paper, borderColor: item.line },
                      active ? styles.swatchActive : null,
                    ]}>
                    {active ? (
                      <Check
                        size={14}
                        color={theme === 'night' ? item.text : colors.accentDeep}
                        strokeWidth={2.2}
                      />
                    ) : null}
                  </View>
                  <Text style={styles.swatchLabel}>{readerThemeLabels[theme]}</Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </SheetModal>
  );
}

function MarginRow({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (delta: number) => void;
}) {
  return (
    <View style={styles.marginRow}>
      <Text style={styles.marginLabel}>{label}</Text>
      <IconButton
        icon={Minus}
        onPress={() => onChange(-4)}
        disabled={value <= min}
        color={colors.dim}
        size={15}
      />
      <Text style={styles.marginValue}>{value}</Text>
      <IconButton
        icon={Plus}
        onPress={() => onChange(4)}
        disabled={value >= max}
        color={colors.dim}
        size={15}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    paddingHorizontal: spacing.three,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingTop: spacing.two,
    paddingBottom: spacing.five,
    gap: 8,
  },
  preview: {
    minHeight: 96,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    marginBottom: 6,
  },
  fontRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
  fontChip: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  fontChipActive: {
    backgroundColor: colors.selected,
    borderColor: colors.accentLine,
  },
  fontChipText: {
    fontSize: 15,
  },
  libraryRow: {
    minHeight: 38,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  libraryLabel: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  libraryValue: {
    flex: 1,
    textAlign: 'right',
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11.5,
  },
  libraryValueActive: {
    color: colors.accentDeep,
  },
  sizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  sizeValue: {
    minWidth: 38,
    textAlign: 'center',
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  chips: {
    flexDirection: 'row',
    gap: 4,
    marginBottom: 8,
  },
  margins: {
    marginBottom: 8,
  },
  marginRow: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  marginLabel: {
    width: 26,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  marginValue: {
    minWidth: 34,
    textAlign: 'center',
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  swatches: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 8,
  },
  swatchWrap: {
    alignItems: 'center',
    gap: 5,
  },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchActive: {
    borderWidth: 2,
    borderColor: colors.accent,
  },
  swatchLabel: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  pressed: {
    opacity: 0.6,
  },
});
