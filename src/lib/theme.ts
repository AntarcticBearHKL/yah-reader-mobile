import { Platform } from 'react-native';

import type { ReaderFont, ReaderTheme } from '@/types';

export const colors = {
  background: '#fbf6ef',
  backgroundSoft: '#f9f1e7',
  panel: '#fffaf3',
  card: 'rgba(255, 252, 247, 0.92)',
  white: '#ffffff',

  text: '#2b211a',
  textSoft: '#4a3a2e',
  dim: '#6f5d4f',
  faint: '#9a8878',

  accent: '#b96f3d',
  accentSoft: '#d28a55',
  accentDeep: '#94522a',
  accentLine: 'rgba(185, 111, 61, 0.45)',

  line: 'rgba(74, 54, 40, 0.14)',
  lineStrong: 'rgba(74, 54, 40, 0.22)',
  hover: 'rgba(74, 54, 40, 0.06)',
  selected: 'rgba(185, 111, 61, 0.14)',

  userBubble: 'rgba(238, 198, 160, 0.72)',
  toolCall: '#c08a3e',
  toolResult: '#6f8a5c',
  error: '#b23a2f',
} as const;

export const fonts = {
  // System fonts keep the first frame instant. The two bundled CJK fonts are
  // ~28MB and used to block startup; they are now loaded only when the reader
  // font is actually set to "rounded".
  regular:
    Platform.select({
      ios: 'System',
      android: 'sans-serif',
      default: 'sans-serif',
    }) ?? 'sans-serif',
  bold:
    Platform.select({
      ios: 'System',
      android: 'sans-serif-medium',
      default: 'sans-serif',
    }) ?? 'sans-serif',
  roundedRegular: 'PageHoundRounded-Regular',
  roundedBold: 'PageHoundRounded-Bold',
  serif:
    Platform.select({
      ios: 'Songti SC',
      android: 'serif',
      default: 'serif',
    }) ?? 'serif',
  mono:
    Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: 'monospace',
    }) ?? 'monospace',
} as const;

export const spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const radius = {
  card: 12,
  panel: 18,
  sheet: 24,
  pill: 999,
} as const;

export const readerPalettes: Record<
  ReaderTheme,
  { background: string; paper: string; text: string; soft: string; faint: string; line: string }
> = {
  paper: {
    background: '#fbf6ef',
    paper: '#fbf6ef',
    text: '#2b211a',
    soft: '#4a3a2e',
    faint: '#9a8878',
    line: 'rgba(74, 54, 40, 0.14)',
  },
  sepia: {
    background: '#f3e6d2',
    paper: '#f6ebda',
    text: '#3b2b1e',
    soft: '#5b4432',
    faint: '#967b62',
    line: 'rgba(91, 68, 50, 0.16)',
  },
  green: {
    background: '#e9f0e4',
    paper: '#eef4ea',
    text: '#253026',
    soft: '#3c4a3b',
    faint: '#7b8977',
    line: 'rgba(60, 74, 59, 0.16)',
  },
  gray: {
    background: '#f1f0ec',
    paper: '#f4f3ef',
    text: '#2b2b2a',
    soft: '#464643',
    faint: '#8b8983',
    line: 'rgba(70, 70, 67, 0.14)',
  },
  night: {
    background: '#171310',
    paper: '#171310',
    text: '#e8dccb',
    soft: '#d2c2ad',
    faint: '#8e7b67',
    line: 'rgba(232, 220, 203, 0.14)',
  },
};

export const readerThemeLabels: Record<ReaderTheme, string> = {
  paper: '纸',
  sepia: '米',
  green: '绿',
  gray: '灰',
  night: '夜',
};

export const readerFontLabels: Record<ReaderFont, string> = {
  system: '系统',
  serif: '宋体',
  sans: '黑体',
  rounded: '圆体',
  custom: '字体库',
};

export function readerFontFamily(
  font: ReaderFont,
  bold = false,
  customFont?: string
): string | undefined {
  if (font === 'custom') return customFont ?? fonts.serif;
  if (font === 'rounded') return bold ? fonts.roundedBold : fonts.roundedRegular;
  if (font === 'serif') return fonts.serif;
  if (font === 'sans') {
    return Platform.select({ ios: 'Helvetica', android: 'sans-serif', default: 'sans-serif' });
  }
  return undefined;
}

export function readerFontWeight(font: ReaderFont, bold = false): '400' | '700' {
  return bold ? '700' : '400';
}
