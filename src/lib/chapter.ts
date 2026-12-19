import { toByteArray } from 'base64-js';
import md5 from 'js-md5';

import type { ChapterBlock } from '@/types';
import { ORIGIN } from './constants';
import { utf8Decode } from './text';

/**
 * Bump whenever block parsing changes so cached chapters are re-parsed from
 * the server instead of keeping old malformed blocks.
 */
export const CHAPTER_PARSE_VERSION = 6;

export class WereadError extends Error {
  status?: number;
  apiName?: string;

  constructor(message: string, options: { status?: number; apiName?: string } = {}) {
    super(message);
    this.name = 'WereadError';
    this.status = options.status;
    this.apiName = options.apiName;
  }
}

/** Web-reader IDs and chapter payloads, adapted from weread-omni (MIT). */
export function encodeReaderId(input: string | number): string {
  const value = String(input);
  const hash = md5(value);
  const numeric = /^\d+$/.test(value);
  const parts = numeric
    ? (value.match(/.{1,9}/g) ?? []).map((part) => Number(part).toString(16))
    : [Array.from(value).map((char) => char.charCodeAt(0).toString(16)).join('')];
  let result = `${hash.slice(0, 3)}${numeric ? '3' : '4'}2${hash.slice(-2)}`;
  result += parts.map((part) => part.length.toString(16).padStart(2, '0') + part).join('g');
  if (result.length < 20) result += hash.slice(0, 20 - result.length);
  return result + md5(result).slice(0, 3);
}

export function readerChecksum(payload: Record<string, string | number>): string {
  const text = Object.keys(payload)
    .sort()
    .map((key) => `${key}=${encodeURIComponent(payload[key] ?? '')}`)
    .join('&');
  let left = 0x15051505;
  let right = left;
  for (let index = text.length - 1; index > 0; index -= 2) {
    left = 0x7fffffff & (left ^ (text.charCodeAt(index) << ((text.length - index) % 30)));
    right = 0x7fffffff & (right ^ (text.charCodeAt(index - 1) << (index % 30)));
  }
  return (left + right).toString(16);
}

export function decodeChapterParts(parts: string[]): string {
  const checked = parts
    .map((part) => {
      if (part.length <= 32 || part.slice(0, 32) !== md5(part.slice(32)).toUpperCase()) {
        throw new WereadError('chapter checksum mismatch');
      }
      return part.slice(32);
    })
    .join('');
  const value = checked.slice(1);
  const length = value.length;
  const swaps: number[] = [];
  if (length >= 4 && length < 11) swaps.push(0, 2);
  else if (length >= 11) {
    const count = Math.min(4, Math.ceil(length / 10));
    let seed = '';
    for (let index = length - 1; index > length - 1 - count; index -= 1) {
      seed += Number.parseInt(value.charCodeAt(index).toString(2), 4);
    }
    const modulus = length - count - 2;
    const width = String(modulus).length;
    for (let index = 0; swaps.length < 10 && index + width < seed.length; index += width) {
      swaps.push(Number.parseInt(seed.slice(index, index + width), 10) % modulus);
      swaps.push(Number.parseInt(seed.slice(index + 1, index + 1 + width), 10) % modulus);
    }
  }
  const chars = value.split('');
  for (let index = swaps.length - 1; index >= 1; index -= 2) {
    for (let shift = 1; shift >= 0; shift -= 1) {
      const first = (swaps[index] ?? 0) + shift;
      const second = (swaps[index - 1] ?? 0) + shift;
      const temporary = chars[first];
      chars[first] = chars[second] ?? '';
      chars[second] = temporary ?? '';
    }
  }
  const encoded = chars.join('');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    throw new WereadError('invalid chapter encoding');
  }
  try {
    return utf8Decode(toByteArray(encoded));
  } catch {
    throw new WereadError('invalid chapter text');
  }
}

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

function stripHtml(text: string): string {
  return decodeEntities(text.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function parsePlainTextBlocks(text: string): ChapterBlock[] {
  const blocks: ChapterBlock[] = [];
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  for (const raw of normalized.split(/\n+/)) {
    const line = raw.replace(/[ \t]+/g, ' ').trim();
    if (line) blocks.push({ type: 'p', text: line });
  }
  return blocks;
}

export function parseChapterBlocks(html: string): ChapterBlock[] {
  // Long chapters can arrive as multiple concatenated XHTML documents (the
  // reader title page followed by content pages, etc). Keep the body of every
  // document instead of only the first one.
  const bodies = Array.from(
    html.matchAll(/<body[^>]*>([\s\S]*?)<\/body>/gi),
    (match) => match[1]
  );
  const body = bodies.length ? bodies.join('\n\n') : html;
  const marked = body
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(
      /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi,
      (_, level: string, inner: string) => {
        if (/<img\b/i.test(inner)) return `\n\n${inner}\n\n`;
        // Strip tags/newlines inside the heading before inserting the marker.
        // A fixed-width <br> inside a heading must never split the marker
        // across paragraphs later on.
        const text = stripHtml(inner);
        return text ? `\n\n[[H${level}:${text}]]\n\n` : '';
      }
    )
    .replace(/<img\b[^>]*>/gi, (tag: string) => {
      const src =
        tag.match(/\bsrc\s*=\s*"([^"]+)"/i)?.[1] ??
        tag.match(/\bsrc\s*=\s*'([^']+)'/i)?.[1] ??
        tag.match(/\bdata-src\s*=\s*"([^"]+)"/i)?.[1];
      return src ? `\n\n[[IMG:${src}]]\n\n` : '';
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|blockquote|li|tr|td|h[1-6])>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');

  const chunks = decodeEntities(marked)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  const blocks: ChapterBlock[] = [];
  for (const chunk of chunks) {
    const heading = chunk.match(/^\[\[H([1-3]):([\s\S]*)\]\]$/);
    if (heading) {
      const text = stripHtml(heading[2]);
      if (text) blocks.push({ type: `h${heading[1]}` as 'h1' | 'h2' | 'h3', text });
      continue;
    }
    const image = chunk.match(/^\[\[IMG:([\s\S]*)\]\]$/);
    if (image) {
      const src = image[1].trim();
      if (src) {
        let resolved = src;
        if (src.startsWith('//')) resolved = `https:${src}`;
        else if (/^https?:/i.test(src)) resolved = src;
        else resolved = `${ORIGIN}/${src.replace(/^\/+/, '')}`;
        blocks.push({ type: 'img', src: resolved });
      }
      continue;
    }
    const text = chunk
      .replace(/\[\[[A-Z0-9]+:[\s\S]*?\]\]/g, '')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) blocks.push({ type: 'p', text });
  }
  return blocks;
}

export function webReaderUrl(bookId: string, readerLink?: string): string {
  const link = readerLink?.trim();
  const path = link?.match(/\/web\/reader\/([^/?#]+)/)?.[1];
  if (path) return `${ORIGIN}/web/reader/${path}`;
  const bId = link?.match(/[?&](?:bId|bookId)=([^&]+)/)?.[1];
  if (bId) return `${ORIGIN}/web/reader/${bId.split('k')[0]}`;
  return `${ORIGIN}/web/reader/${encodeURIComponent(bookId)}`;
}
