import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import type { BookDetail, Thought } from '@/types';

function cleanLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function buildBookNotesMarkdown(detail: BookDetail): string {
  const { book, highlights, thoughts } = detail;
  const lines: string[] = [];
  lines.push(`# ${book.title}`);
  lines.push('');
  lines.push(`- 作者：${book.author}`);
  lines.push(`- 进度：${detail.progress?.progress ?? book.progress ?? 0}%`);
  lines.push(`- 划线 ${highlights.length} 条 · 想法 ${thoughts.length} 条`);
  lines.push('');

  if (highlights.length) {
    lines.push('## 划线');
    lines.push('');
    const byChapter = new Map<string, string[]>();
    for (const item of highlights) {
      const key = item.chapterTitle?.trim() || '未分章';
      const list = byChapter.get(key);
      const text = cleanLine(item.markText);
      if (!text) continue;
      if (list) list.push(text);
      else byChapter.set(key, [text]);
    }
    for (const [chapter, items] of byChapter) {
      lines.push(`### ${chapter}`);
      lines.push('');
      for (const text of items) {
        lines.push(`> ${text}`);
        lines.push('');
      }
    }
  }

  if (thoughts.length) {
    lines.push('## 想法');
    lines.push('');
    const byChapter = new Map<string, Thought[]>();
    for (const item of thoughts) {
      const key = item.chapterName?.trim() || '未分章';
      const list = byChapter.get(key);
      if (list) list.push(item);
      else byChapter.set(key, [item]);
    }
    for (const [chapter, items] of byChapter) {
      lines.push(`### ${chapter}`);
      lines.push('');
      for (const item of items) {
        const quote = cleanLine(item.abstract ?? '');
        const content = cleanLine(item.content ?? '');
        if (quote) {
          lines.push(`> ${quote}`);
          lines.push('');
        }
        if (content) lines.push(`- ${content}`);
      }
      lines.push('');
    }
  }

  if (!highlights.length && !thoughts.length) {
    lines.push('这本书还没有划线和想法。');
  }
  return `${lines.join('\n').trim()}\n`;
}

export async function shareBookNotesMarkdown(detail: BookDetail): Promise<void> {
  const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!directory) throw new Error('设备存储目录不可用');
  const safeTitle =
    detail.book.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) ||
    detail.book.bookId;
  const target = `${directory}${safeTitle}-笔记.md`;
  await FileSystem.writeAsStringAsync(target, buildBookNotesMarkdown(detail), {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error('当前设备不支持分享文件');
  await Sharing.shareAsync(target, {
    mimeType: 'text/markdown',
    dialogTitle: `导出《${detail.book.title}》笔记`,
    UTI: 'net.daringfireball.markdown',
  });
}
