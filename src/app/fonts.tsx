import { useRouter } from 'expo-router';
import { ArrowLeft, Check, Download, RefreshCw, Search, Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { Chip, IconButton } from '@/components/ui';
import { dbGet, dbSet } from '@/lib/db';
import {
  downloadGoogleFont,
  fetchGoogleFontsCatalog,
  formatBytes,
  type GoogleFontEntry,
} from '@/lib/googleFonts';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';

type Filter = 'all' | 'downloaded';

const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'downloaded', label: '已下载' },
];

const categories: Record<string, string> = {
  'Sans Serif': '黑体',
  Serif: '宋体',
  Display: '展示',
  Handwriting: '手写',
  Monospace: '等宽',
};

interface CatalogCache {
  at: number;
  families: GoogleFontEntry[];
}

export default function FontsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings, customFonts, addCustomFont, removeCustomFont, applyCustomFont } = useApp();
  const [catalog, setCatalog] = useState<GoogleFontEntry[]>([]);
  const [selected, setSelected] = useState<GoogleFontEntry | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [downloading, setDownloading] = useState<{ family: string; progress: number } | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const downloadedByFamily = useMemo(
    () => new Map(customFonts.map((font) => [font.family, font])),
    [customFonts]
  );
  const selectedCustom = selected ? downloadedByFamily.get(selected.family) : undefined;
  const selectedActive =
    Boolean(selectedCustom) &&
    settings.reader.font === 'custom' &&
    settings.reader.customFont === selectedCustom?.key;

  const load = async (force = false) => {
    if (force) setLoading(true);
    setError(false);
    try {
      const cached = await dbGet<CatalogCache>('googleFontsCatalogCN');
      if (cached?.families?.length) {
        const chineseOnly = cached.families.filter((font) => font.chinese);
        setCatalog(chineseOnly);
        setLoading(false);
        if (!force && Date.now() - cached.at < 7 * 24 * 60 * 60 * 1000) return;
      }
      const families = await fetchGoogleFontsCatalog();
      setCatalog(families);
      await dbSet('googleFontsCatalogCN', { at: Date.now(), families });
    } catch {
      if (!catalog.length) setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // The catalog is refreshed on demand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!catalog.length) return;
    setSelected((current) => {
      if (current) return current;
      const currentCustom = customFonts.find(
        (font) => font.key === settings.reader.customFont
      );
      return (
        catalog.find((font) => font.family === currentCustom?.family) ??
        catalog.find((font) => font.family === 'Noto Sans SC') ??
        catalog.find((font) => font.chinese) ??
        catalog[0] ??
        null
      );
    });
  }, [catalog, customFonts, settings.reader.customFont]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const listed =
      filter === 'downloaded'
        ? catalog.filter((font) => downloadedByFamily.has(font.family))
        : catalog;
    return listed
      .filter(
        (font) =>
          !needle ||
          font.family.toLowerCase().includes(needle) ||
          (font.displayName ?? '').toLowerCase().includes(needle)
      )
      .sort(
        (a, b) =>
          (a.popularity ?? 9999) - (b.popularity ?? 9999) ||
          a.family.localeCompare(b.family)
      );
  }, [catalog, downloadedByFamily, filter, query]);

  const previewHtml = useMemo(() => {
    if (!selected) return '';
    const familyParam = encodeURIComponent(selected.family).replace(/%20/g, '+');
    const familyCss = selected.family.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${familyParam}&amp;display=swap">
<style>
  html, body { margin: 0; height: 100%; background: #fbf6ef; overflow: hidden; }
  body {
    box-sizing: border-box;
    padding: 12px 16px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    color: #4a3a2e;
    font-family: '${familyCss}', serif;
  }
  .cn { font-size: 22px; line-height: 1.55; margin-bottom: 4px; }
  .cn2 { font-size: 16px; line-height: 1.5; opacity: .84; }
  .small { font-size: 10px; opacity: .46; margin-top: 7px; letter-spacing: .4px; }
</style>
</head>
<body>
  <div class="cn">天地玄黄，宇宙洪荒。</div>
  <div class="cn2">永和九年，岁在癸丑。</div>
  <div class="small">山水有相逢</div>
</body>
</html>`;
  }, [selected]);

  const downloadAndUse = async () => {
    if (!selected || downloading) return;
    setDownloadError(null);
    setSelected((current) => current ?? selected);
    if (selectedCustom) {
      await applyCustomFont(selectedCustom.key).catch(() => setDownloadError(selected.family));
      return;
    }
    setDownloading({ family: selected.family, progress: 0 });
    try {
      const font = await downloadGoogleFont(selected, (progress) =>
        setDownloading({ family: selected.family, progress })
      );
      await addCustomFont(font);
      await applyCustomFont(font.key);
    } catch {
      setDownloadError(selected.family);
    } finally {
      setDownloading(null);
    }
  };

  const removeSelected = async () => {
    if (!selectedCustom) return;
    await removeCustomFont(selectedCustom.key);
    setDownloadError(null);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 4 }]}>
      <View style={styles.header}>
        <IconButton icon={ArrowLeft} onPress={() => router.back()} color={colors.textSoft} size={19} />
        <Text style={styles.title}>中文字体</Text>
        <Text style={styles.count}>{catalog.length}</Text>
        <IconButton
          icon={RefreshCw}
          onPress={() => void load(true)}
          color={colors.faint}
          size={16}
        />
      </View>

      <View style={styles.previewCard}>
        {selected ? (
          <View pointerEvents="none" style={styles.previewWeb}>
            <WebView
              key={selected.family}
              source={{ html: previewHtml }}
              style={styles.webview}
              originWhitelist={['*']}
              javaScriptEnabled
              domStorageEnabled
              setSupportMultipleWindows={false}
              androidLayerType="hardware"
            />
          </View>
        ) : (
          <View style={styles.previewEmpty}>
            {loading ? <ActivityIndicator color={colors.accent} size="small" /> : null}
          </View>
        )}
      </View>

      {selected ? (
        <View style={styles.previewMeta}>
          <View style={styles.previewText}>
            <Text style={styles.previewName} numberOfLines={1}>
              {selected.displayName ?? selected.family}
            </Text>
            <Text style={styles.previewSub} numberOfLines={1}>
              {categories[selected.category] ?? selected.category} · 中文
              {selected.size ? ` · ${formatBytes(selected.size)}` : ''}
            </Text>
          </View>
          <View style={styles.actions}>
            {selectedCustom ? (
              <IconButton
                icon={Trash2}
                onPress={() => void removeSelected()}
                color={colors.faint}
                size={16}
              />
            ) : null}
            <Pressable
              onPress={() => void downloadAndUse()}
              disabled={Boolean(downloading) || selectedActive}
              style={({ pressed }) => [
                styles.action,
                selectedCustom ? styles.actionSecondary : styles.actionPrimary,
                pressed ? styles.pressed : null,
                selectedActive ? styles.actionDisabled : null,
              ]}>
              {downloading?.family === selected.family ? (
                <Text style={styles.actionText}>{Math.round(downloading.progress * 100)}%</Text>
              ) : selectedActive ? (
                <>
                  <Check size={14} color={colors.accentDeep} strokeWidth={2.2} />
                  <Text style={[styles.actionText, styles.actionTextSecondary]}>使用中</Text>
                </>
              ) : selectedCustom ? (
                <>
                  <Check size={14} color={colors.accentDeep} strokeWidth={2.2} />
                  <Text style={[styles.actionText, styles.actionTextSecondary]}>使用</Text>
                </>
              ) : downloadError === selected.family ? (
                <Text style={styles.actionText}>重试</Text>
              ) : (
                <>
                  <Download size={14} color={colors.background} strokeWidth={2} />
                  <Text style={styles.actionText}>下载</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      ) : null}

      {downloading ? (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${downloading.progress * 100}%` }]} />
        </View>
      ) : null}

      <View style={styles.search}>
        <Search size={15} color={colors.faint} strokeWidth={1.8} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          placeholder=""
          placeholderTextColor={colors.faint}
        />
      </View>

      <View style={styles.filters}>
        {filters.map((item) => (
          <Chip
            key={item.id}
            label={item.label}
            active={filter === item.id}
            onPress={() => setFilter(item.id)}
          />
        ))}
      </View>

      {loading && !catalog.length ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} size="small" />
        </View>
      ) : error && !catalog.length ? (
        <View style={styles.center}>
          <IconButton
            icon={RefreshCw}
            onPress={() => void load(true)}
            color={colors.accentDeep}
            size={20}
          />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.family}
          style={styles.list}
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={18}
          maxToRenderPerBatch={24}
          windowSize={8}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const downloaded = downloadedByFamily.get(item.family);
            const active = settings.reader.font === 'custom' && settings.reader.customFont === downloaded?.key;
            return (
              <Pressable
                onPress={() => setSelected(item)}
                style={({ pressed }) => [
                  styles.row,
                  selected?.family === item.family ? styles.rowActive : null,
                  pressed ? styles.pressed : null,
                ]}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowFamily} numberOfLines={1}>
                    {item.family}
                  </Text>
                  {item.displayName && item.displayName !== item.family ? (
                    <Text style={styles.rowDisplay} numberOfLines={1}>
                      {item.displayName}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.rowMeta}>
                  {item.size ? <Text style={styles.rowSize}>{formatBytes(item.size)}</Text> : null}
                  {downloaded ? (
                    <Check
                      size={14}
                      color={active ? colors.accent : colors.toolResult}
                      strokeWidth={2.2}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.empty}>—</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    minHeight: 44,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 18,
  },
  count: {
    flex: 1,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  previewCard: {
    marginHorizontal: spacing.three,
    height: 142,
    borderRadius: radius.panel,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  previewWeb: {
    flex: 1,
  },
  webview: {
    flex: 1,
    backgroundColor: colors.panel,
  },
  previewEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewMeta: {
    marginHorizontal: spacing.three,
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  previewText: {
    flex: 1,
    gap: 3,
  },
  previewName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  previewSub: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  action: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  actionPrimary: {
    backgroundColor: colors.accent,
  },
  actionSecondary: {
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  actionDisabled: {
    opacity: 0.45,
  },
  actionText: {
    color: colors.background,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  actionTextSecondary: {
    color: colors.accentDeep,
  },
  pressed: {
    opacity: 0.6,
  },
  progressTrack: {
    height: 2,
    marginHorizontal: spacing.three,
    marginTop: 8,
    backgroundColor: colors.line,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
  search: {
    marginHorizontal: spacing.three,
    marginTop: 12,
    minHeight: 40,
    borderRadius: 20,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    paddingVertical: 0,
  },
  filters: {
    flexDirection: 'row',
    gap: 2,
    paddingHorizontal: spacing.three - 8,
    marginTop: 6,
  },
  list: {
    flex: 1,
    marginTop: 4,
  },
  row: {
    minHeight: 54,
    marginHorizontal: spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    paddingHorizontal: 8,
  },
  rowActive: {
    backgroundColor: colors.selected,
    borderRadius: radius.card,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
  },
  rowFamily: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  rowDisplay: {
    marginTop: 1,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  rowTag: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
  },
  rowSize: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9,
    fontVariant: ['tabular-nums'],
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 30,
  },
  empty: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
});
