import * as FileSystem from 'expo-file-system/legacy';

import type { CustomFont } from '@/types';

const CATALOG_URL = 'https://fonts.google.com/metadata/fonts';
const TTF_UA =
  'Mozilla/5.0 (Linux; U; Android 4.2.2; en-us; Galaxy Nexus Build/JDQ39) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30';

export interface GoogleFontEntry {
  family: string;
  displayName?: string;
  category: string;
  chinese: boolean;
  english: boolean;
  subsets: string[];
  size?: number;
  popularity?: number;
}

interface RawFamily {
  family?: string;
  displayName?: string | null;
  category?: string;
  subsets?: string[];
  size?: number;
  popularity?: number;
}

interface RawCatalog {
  familyMetadataList?: RawFamily[];
}

export async function fetchGoogleFontsCatalog(): Promise<GoogleFontEntry[]> {
  const response = await fetch(CATALOG_URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Google Fonts HTTP ${response.status}`);
  const raw = (await response.json()) as RawCatalog;
  const families: GoogleFontEntry[] = [];
  for (const item of raw.familyMetadataList ?? []) {
    const family = String(item.family ?? '').trim();
    if (!family) continue;
    const subsets = Array.isArray(item.subsets) ? item.subsets : [];
    const chinese = subsets.some((subset) => subset.startsWith('chinese'));
    // The library is Chinese-only. Latin is still reported for metadata but
    // English-only families are not offered.
    if (!chinese) continue;
    const english = subsets.includes('latin') || subsets.includes('latin-ext');
    families.push({
      family,
      displayName: item.displayName ?? undefined,
      category: item.category ?? 'Sans Serif',
      chinese,
      english,
      subsets,
      size: item.size,
      popularity: item.popularity,
    });
  }
  return families;
}

function familyQuery(family: string): string {
  return encodeURIComponent(family).replace(/%20/g, '+');
}

export function customFontKey(family: string): string {
  return `GF_${family
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80)}`;
}

async function resolveTtfUrl(family: string): Promise<string> {
  const query = familyQuery(family);
  const urls = [
    `https://fonts.googleapis.com/css2?family=${query}:wght@400&display=swap`,
    `https://fonts.googleapis.com/css2?family=${query}&display=swap`,
    `https://fonts.googleapis.com/css?family=${query}`,
  ];
  for (const url of urls) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': TTF_UA } });
      if (!response.ok) continue;
      const css = await response.text();
      const match = css.match(/url\((https:\/\/[^)]+\.(?:ttf|otf))\)/i);
      if (match?.[1]) return match[1];
    } catch {
      // Try the next Google Fonts entry point.
    }
  }
  throw new Error('这个字体暂时拿不到 TTF');
}

export async function downloadGoogleFont(
  entry: GoogleFontEntry,
  onProgress?: (ratio: number) => void
): Promise<CustomFont> {
  if (!FileSystem.documentDirectory) throw new Error('本地字体目录不可用');
  const url = await resolveTtfUrl(entry.family);
  const key = customFontKey(entry.family);
  const directory = `${FileSystem.documentDirectory}fonts`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true }).catch(() => undefined);
  const extension = /\.otf(?:$|[?#])/i.test(url) ? 'otf' : 'ttf';
  const target = `${directory}/${key}.${extension}`;
  const download = FileSystem.createDownloadResumable(url, target, {}, (progress) => {
    const total = progress.totalBytesExpectedToWrite;
    if (total > 0) onProgress?.(Math.max(0, Math.min(1, progress.totalBytesWritten / total)));
  });
  const result = await download.downloadAsync();
  if (!result?.uri) throw new Error('字体下载失败');
  const info = await FileSystem.getInfoAsync(target);
  return {
    key,
    family: entry.family,
    displayName: entry.displayName,
    category: entry.category,
    chinese: entry.chinese,
    uri: target,
    size: info.exists && 'size' in info ? info.size : entry.size,
    downloadedAt: Date.now(),
  };
}

export async function deleteFontFile(uri: string): Promise<void> {
  await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

export function formatBytes(value?: number): string {
  const bytes = Number(value ?? 0);
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
