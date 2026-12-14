import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MarkdownIt from 'markdown-it';
import MarkdownDisplay, {
  type RenderRules,
} from 'react-native-markdown-display';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import mark from 'markdown-it-mark';
import katexPlugin from '@vscode/markdown-it-katex';
import Katex from 'react-native-katex';

import { colors, fonts } from '@/lib/theme';

/**
 * Port of cream-launcher's MarkdownRenderer/Markwon stack:
 * tables, task glyphs, strikethrough, sub/sup, ==highlight==, math,
 * linkify, images, plus the same CJK bold and escaped-newline fixes.
 */
const markdownIt = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: true,
})
  .use(sub)
  .use(sup)
  .use(mark)
  .use(katexPlugin, { throwOnError: false });

const CJK_BOLD =
  /(\*\*)([^*\n]*?[）】」』，。！？；：、,.!?;:])(\*\*)(?=[\u4e00-\u9fff])/g;
const CJK_BOLD_UNDERSCORE =
  /(__)([^_\n]*?[）】」』，。！？；：、,.!?;:])(__)(?=[\u4e00-\u9fff])/g;

function unescapeLines(markdown: string): string {
  if (
    !markdown.includes('\\n') &&
    !markdown.includes('\\r') &&
    !markdown.includes('\\t')
  ) {
    return markdown;
  }
  let fenced = false;
  return markdown
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        fenced = !fenced;
        return line;
      }
      if (fenced) return line;
      return line
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\n')
        .replace(/\\t/g, '\t');
    })
    .join('\n');
}

function normalizeTaskLists(markdown: string): string {
  return markdown.replace(
    /^(\s*[-*+]\s+)\[([ xX])\]\s+/gm,
    (_match, prefix: string, checked: string) =>
      `${prefix}${checked.toLowerCase() === 'x' ? '☑' : '☐'} `
  );
}

function normalizeMarkdown(input: string): string {
  let markdown = unescapeLines(input ?? '');
  markdown = normalizeTaskLists(markdown);
  // CommonMark refuses to close ** before CJK punctuation followed by CJK;
  // a trailing space keeps the bold intact without changing reading order.
  markdown = markdown
    .replace(CJK_BOLD, '$1$2$3 ')
    .replace(CJK_BOLD_UNDERSCORE, '$1$2$3 ');
  return markdown;
}

const rules: RenderRules = {
  // Launcher renders HTML; RN has no HTML engine, so keep its text content.
  html_block: (node) => {
    const text = node.content
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    return text ? (
      <Text key={node.key} style={styles.paragraph}>
        {text}
      </Text>
    ) : null;
  },
  html_inline: (node) => {
    const text = node.content.replace(/<[^>]+>/g, '').trim();
    return text ? <Text key={node.key}>{text}</Text> : null;
  },
  sub: (node, children) => (
    <Text key={node.key} style={styles.sub}>
      {children}
    </Text>
  ),
  sup: (node, children) => (
    <Text key={node.key} style={styles.sup}>
      {children}
    </Text>
  ),
  mark: (node, children) => (
    <Text key={node.key} style={styles.mark}>
      {children}
    </Text>
  ),
  math_inline: (node) => (
    <Text key={node.key} style={styles.mathInline}>
      {node.content}
    </Text>
  ),
  math_block: (node) => (
    <View key={node.key} style={styles.mathBlock}>
      <Katex
        expression={node.content}
        displayMode
        throwOnError={false}
        style={styles.katex}
      />
    </View>
  ),
};

const styles = StyleSheet.create({
  body: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 23,
  },
  paragraph: {
    marginTop: 0,
    marginBottom: 8,
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    width: '100%',
  },
  text: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 23,
  },
  strong: {
    fontFamily: fonts.bold,
    fontWeight: 'bold',
    color: colors.text,
  },
  em: {
    fontStyle: 'italic',
  },
  s: {
    textDecorationLine: 'line-through',
    color: colors.faint,
  },
  link: {
    color: colors.accentDeep,
    textDecorationLine: 'none',
  },
  heading1: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 30,
    marginTop: 8,
    marginBottom: 6,
  },
  heading2: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 19,
    lineHeight: 27,
    marginTop: 8,
    marginBottom: 5,
  },
  heading3: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 24,
    marginTop: 6,
    marginBottom: 4,
  },
  heading4: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 6,
    marginBottom: 4,
  },
  heading5: {
    color: colors.textSoft,
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 4,
    marginBottom: 3,
  },
  heading6: {
    color: colors.textSoft,
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 4,
    marginBottom: 3,
  },
  blockquote: {
    backgroundColor: colors.selected,
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginVertical: 6,
  },
  code_inline: {
    fontFamily: fonts.mono,
    fontSize: 12,
    color: colors.accentDeep,
    backgroundColor: colors.backgroundSoft,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  code_block: {
    fontFamily: fonts.mono,
    fontSize: 11.5,
    lineHeight: 18,
    color: colors.textSoft,
    backgroundColor: colors.backgroundSoft,
    padding: 10,
    borderRadius: 8,
    marginVertical: 6,
  },
  fence: {
    fontFamily: fonts.mono,
    fontSize: 11.5,
    lineHeight: 18,
    color: colors.textSoft,
    backgroundColor: colors.backgroundSoft,
    padding: 10,
    borderRadius: 8,
    marginVertical: 6,
  },
  table: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
    borderRadius: 8,
    overflow: 'hidden',
    marginVertical: 6,
  },
  thead: {
    backgroundColor: colors.selected,
  },
  tbody: {},
  th: {
    flex: 1,
    padding: 6,
  },
  tr: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  td: {
    flex: 1,
    padding: 6,
  },
  bullet_list: {
    marginVertical: 4,
  },
  ordered_list: {
    marginVertical: 4,
  },
  list_item: {
    marginVertical: 2,
  },
  bullet_list_icon: {
    color: colors.accent,
    marginLeft: 2,
    marginRight: 8,
  },
  ordered_list_icon: {
    color: colors.accent,
    marginLeft: 2,
    marginRight: 8,
  },
  image: {
    borderRadius: 8,
    marginVertical: 6,
  },
  hr: {
    backgroundColor: colors.line,
    height: StyleSheet.hairlineWidth,
    marginVertical: 12,
  },
  sub: {
    fontSize: 10,
    lineHeight: 14,
  },
  sup: {
    fontSize: 10,
    lineHeight: 14,
  },
  mark: {
    backgroundColor: 'rgba(217, 95, 61, 0.18)',
    color: colors.text,
  },
  mathInline: {
    fontFamily: fonts.mono,
    fontSize: 12,
    color: colors.accentDeep,
  },
  mathBlock: {
    backgroundColor: colors.backgroundSoft,
    borderRadius: 8,
    overflow: 'hidden',
    marginVertical: 6,
  },
  katex: {
    width: '100%',
    height: 90,
    backgroundColor: 'transparent',
  },
});

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const source = useMemo(() => normalizeMarkdown(text), [text]);
  return (
    <MarkdownDisplay
      markdownit={markdownIt}
      style={styles}
      rules={rules}
      mergeStyle>
      {source}
    </MarkdownDisplay>
  );
});

/** Strip Markdown syntax for collapsed block previews (launcher RichText). */
export function markdownExcerpt(input: string, max = 110): string {
  let plain = unescapeLines(input ?? '');
  plain = plain.replace(/```[\s\S]*?```/g, ' ');
  plain = plain.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  plain = plain.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  plain = plain.replace(/^\s{0,3}#{1,6}\s*/gm, '');
  plain = plain.replace(/^\s*[-*+]\s+/gm, '');
  plain = plain.replace(/^\s*\d+[.)]\s+/gm, '');
  plain = plain.replace(/^\s*>\s?/gm, '');
  plain = plain.replace(
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/gm,
    ' '
  );
  plain = plain.replace(/^\s*\|(.*)\|\s*$/gm, ' $1 ');
  plain = plain.replace(/\|/g, ' ');
  plain = plain.replace(/<[^>]+>/g, ' ');
  plain = plain.replace(/[*_`~#=]+/g, ' ');
  plain = plain.replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  const cut = Math.min(max, plain.length);
  const result = plain.slice(0, cut).trim();
  return plain.length > cut ? `${result}…` : result;
}
