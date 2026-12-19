import { toByteArray } from 'base64-js';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { strFromU8, unzipSync } from 'fflate';

import type { ChapterBlock, ImportedBookMeta } from '@/types';
import { dbDelete, dbGet, dbSet } from './db';
import { segmentChapter } from './segment';
import { utf8Decode } from './text';

interface ImportedChapter {
  index: number;
  title: string;
  text: string;
}

interface ImportedBook {
  bookId: string;
  title: string;
  source: string;
  importedAt: number;
  chars: number;
  chapters: ImportedChapter[];
}

const MAX_CHARS = 4_000_000;
const MAX_CHAPTERS = 300;

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<head[\s\S]*?<\/head>/gi, '')
      .replace(/<svg[\s\S]*?<\/svg>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article|blockquote)>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[\t\u00a0]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractTitle(html: string, fallback: string): string {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const heading = html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1];
  const value = htmlToText(title ?? heading ?? '').replace(/\s+/g, ' ').trim();
  return value || fallback;
}

function bodyOf(html: string): string {
  return html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
}

function normalizePath(value: string): string {
  const parts = value.replace(/\\/g, '/').split('/');
  const output: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') output.pop();
    else output.push(part);
  }
  return output.join('/');
}

function dirname(value: string): string {
  const index = value.lastIndexOf('/');
  return index >= 0 ? value.slice(0, index) : '';
}

function resolveHref(baseDir: string, href: string): string {
  return normalizePath(`${baseDir}/${href.split('#')[0]}`);
}

function parseContainer(xml: string): string | null {
  return (
    xml.match(/full-path\s*=\s*"([^"]+)"/i)?.[1] ??
    xml.match(/full-path\s*=\s*'([^']+)'/i)?.[1] ??
    null
  );
}

function parseOpf(opf: string): { spine: string[]; manifest: Map<string, string> } {
  const manifest = new Map<string, string>();
  for (const match of opf.matchAll(/<item\b[^>]*>/gi)) {
    const tag = match[0];
    const id =
      tag.match(/\bid\s*=\s*"([^"]+)"/i)?.[1] ?? tag.match(/\bid\s*=\s*'([^']+)'/i)?.[1];
    const href =
      tag.match(/\bhref\s*=\s*"([^"]+)"/i)?.[1] ?? tag.match(/\bhref\s*=\s*'([^']+)'/i)?.[1];
    const media =
      tag.match(/\bmedia-type\s*=\s*"([^"]+)"/i)?.[1] ??
      tag.match(/\bmedia-type\s*=\s*'([^']+)'/i)?.[1];
    if (id && href && (!media || /xhtml|html|xml/.test(media))) manifest.set(id, href);
  }
  const spine: string[] = [];
  for (const match of opf.matchAll(/<itemref\b[^>]*>/gi)) {
    const idref =
      match[0].match(/\bidref\s*=\s*"([^"]+)"/i)?.[1] ??
      match[0].match(/\bidref\s*=\s*'([^']+)'/i)?.[1];
    if (idref && manifest.has(idref)) spine.push(manifest.get(idref) as string);
  }
  return { spine, manifest };
}

function parseEpub(bytes: Uint8Array, titleHint: string): ImportedBook {
  const files = unzipSync(bytes);
  const containerRaw = files['META-INF/container.xml'];
  if (!containerRaw) throw new Error('EPUB 缺少 META-INF/container.xml');
  const container = strFromU8(containerRaw);
  const opfPath = parseContainer(container);
  if (!opfPath) throw new Error('EPUB 缺少 OPF 路径');
  const opfRaw = files[opfPath];
  if (!opfRaw) throw new Error('EPUB 缺少 OPF 文件');
  const opf = strFromU8(opfRaw);
  const baseDir = dirname(opfPath);
  const { spine, manifest } = parseOpf(opf);
  const order = spine.length
    ? spine
    : [...manifest.values()].filter((href) => /\.(xhtml|html|htm)$/i.test(href));

  const chapters: ImportedChapter[] = [];
  let chars = 0;
  for (const href of order) {
    if (chapters.length >= MAX_CHAPTERS || chars >= MAX_CHARS) break;
    const key = resolveHref(baseDir, href);
    const raw = files[key];
    if (!raw) continue;
    const html = strFromU8(raw);
    const text = htmlToText(bodyOf(html));
    if (text.length < 20) continue;
    const title = extractTitle(html, `第 ${chapters.length + 1} 节`);
    const clipped = text.slice(0, Math.max(0, MAX_CHARS - chars));
    chapters.push({ index: chapters.length, title, text: clipped });
    chars += clipped.length;
  }
  if (!chapters.length) throw new Error('EPUB 里没有找到可读章节');
  return {
    bookId: '',
    title: titleHint || '导入的书',
    source: 'epub',
    importedAt: Date.now(),
    chars,
    chapters,
  };
}

function decodeText(bytes: Uint8Array): string {
  // EPUB bodies are UTF-8; plain text from the document picker is almost always
  // UTF-8 too. Keeping this single path avoids a Node buffer polyfill.
  return utf8Decode(bytes);
}

function parseTxt(text: string, titleHint: string): ImportedBook {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  const heading =
    /^(第[一二三四五六七八九十百千万零〇两0-9]+[章节卷回部篇][^\n]{0,40}|Chapter\s+\d+[^\n]{0,60})$/gim;
  const matches = [...clean.matchAll(heading)];
  const chapters: ImportedChapter[] = [];
  let chars = 0;

  if (matches.length >= 2 && (matches[0].index ?? 0) < 6000) {
    for (let index = 0; index < matches.length; index += 1) {
      const start = matches[index].index ?? 0;
      const end = index + 1 < matches.length ? (matches[index + 1].index ?? clean.length) : clean.length;
      const title = matches[index][1].trim();
      const body = clean.slice(start + matches[index][0].length, end).trim();
      if (body.length < 20) continue;
      const clipped = body.slice(0, Math.max(0, MAX_CHARS - chars));
      chapters.push({ index: chapters.length, title, text: clipped });
      chars += clipped.length;
      if (chapters.length >= MAX_CHAPTERS || chars >= MAX_CHARS) break;
    }
  }

  if (!chapters.length) {
    const size = 9000;
    for (let offset = 0; offset < clean.length; offset += size) {
      const body = clean.slice(offset, offset + size).trim();
      if (body.length < 20) continue;
      chapters.push({ index: chapters.length, title: `第 ${chapters.length + 1} 节`, text: body });
      chars += body.length;
      if (chapters.length >= MAX_CHAPTERS || chars >= MAX_CHARS) break;
    }
  }

  if (!chapters.length) throw new Error('文本文件里没有可读内容');
  return {
    bookId: '',
    title: titleHint || '导入的书',
    source: 'txt',
    importedAt: Date.now(),
    chars,
    chapters,
  };
}

function metaOf(book: ImportedBook): ImportedBookMeta {
  return {
    bookId: book.bookId,
    title: book.title,
    chapters: book.chapters.length,
    chars: book.chars,
    importedAt: book.importedAt,
    source: book.source,
  };
}

async function load(bookId: string): Promise<ImportedBook | null> {
  return dbGet<ImportedBook>(`import:${bookId}`);
}

export async function importBookText(bookId: string, titleHint = ''): Promise<ImportedBookMeta | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['text/plain', 'application/epub+zip', 'application/octet-stream'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  const base64 = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = toByteArray(base64);
  const ext = (asset.name ?? '').toLowerCase().endsWith('.epub') ? 'epub' : 'txt';
  const title = (asset.name ?? '').replace(/\.(epub|txt)$/i, '') || titleHint;
  const book = ext === 'epub' ? parseEpub(bytes, title) : parseTxt(decodeText(bytes), title);
  book.bookId = bookId;
  await dbSet(`import:${bookId}`, book);
  await dbSet(`importMeta:${bookId}`, metaOf(book));
  return metaOf(book);
}

export async function getImportMeta(bookId: string): Promise<ImportedBookMeta | null> {
  return dbGet<ImportedBookMeta>(`importMeta:${bookId}`);
}

export async function removeImport(bookId: string): Promise<boolean> {
  await dbDelete(`import:${bookId}`);
  await dbDelete(`importMeta:${bookId}`);
  return true;
}

export async function readImportedChapter(
  bookId: string,
  index: number,
  maxChars = 12_000
): Promise<{ index: number; title: string; text: string; total: number } | null> {
  const book = await load(bookId);
  if (!book) return null;
  const chapter = book.chapters.find((item) => item.index === index) ?? book.chapters[index];
  if (!chapter) return null;
  return {
    index: chapter.index,
    title: chapter.title,
    text: chapter.text.slice(0, Math.max(500, Math.min(40_000, maxChars))),
    total: chapter.text.length,
  };
}

export interface ImportedChapterBlocks {
  index: number;
  title: string;
  blocks: ChapterBlock[];
}

/**
 * Segmented blocks for every imported chapter, loaded once so summary
 * planning does not re-read the imported book per chapter.
 */
export async function readImportedChapterBlocks(
  bookId: string,
  maxChars = 40_000
): Promise<ImportedChapterBlocks[] | null> {
  const book = await load(bookId);
  if (!book) return null;
  const limit = Math.max(500, Math.min(40_000, maxChars));
  return book.chapters.map((chapter) => ({
    index: chapter.index,
    title: chapter.title,
    blocks: segmentChapter(
      chapter.text
        .slice(0, limit)
        .split(/\n{2,}/)
        .map((text) => text.trim())
        .filter(Boolean)
        .map((text) => ({ type: 'p' as const, text }))
    ),
  }));
}

export async function searchImportedText(
  bookId: string,
  query: string,
  limit = 6
): Promise<Array<{ chapterIndex: number; chapterTitle: string; text: string }>> {
  const book = await load(bookId);
  if (!book) return [];
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results: Array<{ chapterIndex: number; chapterTitle: string; text: string }> = [];
  for (const chapter of book.chapters) {
    const paragraphs = chapter.text.split(/\n{2,}/);
    for (const paragraph of paragraphs) {
      if (paragraph.toLowerCase().includes(needle)) {
        results.push({
          chapterIndex: chapter.index,
          chapterTitle: chapter.title,
          text: paragraph.length > 1200 ? `${paragraph.slice(0, 1200)}…` : paragraph,
        });
        if (results.length >= Math.max(1, Math.min(20, limit))) return results;
      }
    }
  }
  return results;
}

export async function hasImport(bookId: string): Promise<boolean> {
  return Boolean(await getImportMeta(bookId));
}
