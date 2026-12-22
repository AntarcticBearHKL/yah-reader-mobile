import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronRight,
  Download,
  KeyRound,
  LogOut,
  QrCode,
  RefreshCw,
  Timer,
  Trash2,
  Type,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ReaderSettingsSheet } from '@/components/ReaderSettingsSheet';
import { Brand, Chip, IconButton, SectionLabel } from '@/components/ui';
import { dbClearChapters } from '@/lib/db';
import { formatHours } from '@/lib/format';
import {
  colors,
  fonts,
  radius,
  readerFontLabels,
  readerThemeLabels,
  spacing,
} from '@/lib/theme';
import { useApp } from '@/state/app';

export function SettingsView() {
  const {
    status,
    settings,
    stats,
    updateSettings,
    clearLlmKey,
    refreshWereadKey,
    refreshShelf,
    refreshNotebooks,
    loadStats,
    logout,
    relogin,
    customFonts,
    readingSync,
    clientWriteEnabled,
    clearAllData,
  } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [baseUrl, setBaseUrl] = useState(settings.llm.baseUrl);
  const [model, setModel] = useState(settings.llm.model);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const initialized = useRef(false);

  useEffect(() => {
    if (!initialized.current) {
      setBaseUrl(settings.llm.baseUrl);
      setModel(settings.llm.model);
      initialized.current = true;
    }
  }, [settings.llm.baseUrl, settings.llm.model]);

  useEffect(() => {
    if (status.loggedIn) void loadStats();
  }, [loadStats, status.loggedIn]);

  const save = async () => {
    setSaving(true);
    try {
      await updateSettings({
        llm: {
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          apiKey: apiKey.trim() || undefined,
        },
      });
      setApiKey('');
      setSaved(true);
      setTimeout(() => setSaved(false), 1400);
      void loadStats();
    } finally {
      setSaving(false);
    }
  };

  const clearCache = async () => {
    setClearing(true);
    try {
      await dbClearChapters();
    } finally {
      setClearing(false);
    }
  };

  const initial = (status.nickname ?? '微').slice(0, 1).toUpperCase();
  const themeLabel = readerThemeLabels[settings.reader.theme];
  const customFont = customFonts.find((font) => font.key === settings.reader.customFont);
  const fontLabel =
    settings.reader.font === 'custom'
      ? customFont?.family ?? '字体库'
      : readerFontLabels[settings.reader.font];

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <IconButton
            icon={ArrowLeft}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            color={colors.dim}
            size={19}
          />
          <Brand />
        </View>

        <View style={styles.account}>
          <View style={styles.avatar}>
            {status.avatar ? (
              <Image source={{ uri: status.avatar }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
              <Text style={styles.avatarText}>{initial}</Text>
            )}
          </View>
          <View style={styles.accountMain}>
            <Text style={styles.accountName} numberOfLines={1}>
              {status.nickname ?? '微信读书'}
            </Text>
            <View style={styles.accountMeta}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: status.loggedIn ? colors.toolResult : colors.faint },
                ]}
              />
              <Text style={styles.accountSub}>
                {status.hasApiKey ? 'API' : 'Web'}
              </Text>
            </View>
          </View>
          <IconButton icon={QrCode} onPress={relogin} color={colors.dim} size={18} />
          <IconButton
            icon={RefreshCw}
            onPress={() => void refreshWereadKey()}
            color={colors.dim}
            size={17}
          />
          <IconButton icon={LogOut} onPress={() => void logout()} color={colors.dim} size={18} />
        </View>

        {stats ? (
          <View style={styles.stats}>
            <View style={styles.statsHead}>
              <SectionLabel>本月</SectionLabel>
              <IconButton icon={RefreshCw} onPress={() => void loadStats()} color={colors.faint} size={14} />
            </View>
            <View style={styles.statRow}>
              <View style={styles.stat}>
                <Text style={styles.statValue} numberOfLines={1}>
                  {formatHours(stats.totalReadTime)}
                </Text>
                <Text style={styles.statLabel}>时长</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{stats.readDays}</Text>
                <Text style={styles.statLabel}>天</Text>
              </View>
              <View style={[styles.stat, styles.statWide]}>
                <Text style={styles.statValue} numberOfLines={1}>
                  {stats.readLongest[0]?.title ?? '—'}
                </Text>
                <Text style={styles.statLabel}>最多</Text>
              </View>
            </View>
          </View>
        ) : null}

        <Pressable
          onPress={() => setReaderOpen(true)}
          style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
          <Type size={18} color={colors.dim} strokeWidth={1.8} />
          <Text style={styles.rowLabel}>阅读</Text>
          <Text style={styles.rowValue}>
            {settings.reader.fontSize} · {fontLabel} · {themeLabel}
          </Text>
          <ChevronRight size={16} color={colors.faint} strokeWidth={1.8} />
        </Pressable>

        <Pressable
          onPress={() => router.push('/fonts')}
          style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
          <Type size={18} color={colors.dim} strokeWidth={1.8} />
          <Text style={styles.rowLabel}>字体库</Text>
          <Text style={styles.rowValue}>
            {customFonts.length ? `${customFonts.length} 个` : 'Google Fonts'}
          </Text>
          <ChevronRight size={16} color={colors.faint} strokeWidth={1.8} />
        </Pressable>

        <SectionLabel>模型</SectionLabel>
        <View style={styles.form}>
          <TextInput
            value={baseUrl}
            onChangeText={setBaseUrl}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            placeholder="Base URL"
            placeholderTextColor={colors.faint}
          />
          <TextInput
            value={model}
            onChangeText={setModel}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            placeholder="Model"
            placeholderTextColor={colors.faint}
          />
          <View style={styles.keyRow}>
            <TextInput
              value={apiKey}
              onChangeText={setApiKey}
              style={[styles.input, styles.keyInput]}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              secureTextEntry
              placeholder={settings.llm.hasApiKey ? '已保存' : 'API Key'}
              placeholderTextColor={colors.faint}
            />
            <IconButton
              icon={KeyRound}
              onPress={() => void clearLlmKey()}
              color={settings.llm.hasApiKey ? colors.dim : colors.faint}
              size={16}
              disabled={!settings.llm.hasApiKey}
            />
          </View>
          <Pressable
            onPress={() => void save()}
            disabled={saving}
            style={({ pressed }) => [styles.save, pressed ? styles.pressed : null]}>
            {saving ? (
              <ActivityIndicator size="small" color={colors.background} />
            ) : saved ? (
              <Check size={16} color={colors.background} strokeWidth={2.2} />
            ) : (
              <Text style={styles.saveText}>保存</Text>
            )}
          </Pressable>
        </View>

        <SectionLabel>微信读书</SectionLabel>
        <View style={styles.list}>
          <View style={styles.row}>
            <Timer size={17} color={colors.dim} strokeWidth={1.8} />
            <Text style={styles.rowLabel}>阅读时长</Text>
            <Text style={styles.rowValue}>
              {!settings.reading.syncReadingTime
                ? '关闭'
                : readingSync.state === 'error'
                  ? '待重试'
                  : readingSync.state === 'ok'
                    ? '已同步'
                    : '每 30 秒'}
            </Text>
            <Switch
              value={settings.reading.syncReadingTime}
              onValueChange={(value) =>
                void updateSettings({ reading: { syncReadingTime: value } })
              }
              trackColor={{ false: colors.line, true: colors.accent }}
              thumbColor={colors.background}
              style={styles.switch}
            />
          </View>
          <Pressable
            onPress={() => router.push('/client-login')}
            style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
            <QrCode size={17} color={colors.dim} strokeWidth={1.8} />
            <Text style={styles.rowLabel}>书架写权限</Text>
            <Text style={styles.rowValue}>
              {clientWriteEnabled ? '已启用' : '扫码启用'}
            </Text>
            <ChevronRight size={15} color={colors.faint} strokeWidth={1.8} />
          </Pressable>
          <Pressable
            onPress={() => void refreshShelf()}
            style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
            <RefreshCw size={17} color={colors.dim} strokeWidth={1.8} />
            <Text style={styles.rowLabel}>书架</Text>
            <Text style={styles.rowValue}>同步</Text>
          </Pressable>
          <Pressable
            onPress={() => void refreshNotebooks()}
            style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
            <Bookmark size={17} color={colors.dim} strokeWidth={1.8} />
            <Text style={styles.rowLabel}>笔记</Text>
            <Text style={styles.rowValue}>同步</Text>
          </Pressable>
          <Pressable
            onPress={() => void clearCache()}
            style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
            {clearing ? (
              <ActivityIndicator size="small" color={colors.faint} />
            ) : (
              <Trash2 size={17} color={colors.dim} strokeWidth={1.8} />
            )}
            <Text style={styles.rowLabel}>正文缓存</Text>
            <Text style={styles.rowValue}>清除</Text>
          </Pressable>
          <Pressable
            onPress={() => void clearAllData()}
            style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
            <Trash2 size={17} color={colors.error} strokeWidth={1.8} />
            <Text style={styles.rowLabel}>清除全部数据</Text>
            <Text style={styles.rowValue}>对话 + 缓存 + 退出</Text>
          </Pressable>
        </View>

        <SectionLabel>下载</SectionLabel>
        <View style={styles.list}>
          <View style={[styles.row, styles.rowNoBorder]}>
            <Download size={17} color={colors.dim} strokeWidth={1.8} />
            <Text style={styles.rowLabel}>同时下载</Text>
            <Text style={styles.rowValue}>
              {settings.reading.downloadConcurrency} 本
            </Text>
          </View>
          <View style={styles.chipsRow}>
            {[1, 2, 3, 4].map((value) => (
              <Chip
                key={value}
                label={`${value} 本`}
                active={settings.reading.downloadConcurrency === value}
                onPress={() =>
                  void updateSettings({
                    reading: { downloadConcurrency: value },
                  })
                }
              />
            ))}
          </View>
          <Text style={styles.hint}>
            同时下载这么多本，超出的会自动排队；锁屏和切到后台后继续下载。
          </Text>
        </View>

        <Text style={styles.version}>寻页 PageHound 0.1.0</Text>
      </ScrollView>
      <ReaderSettingsSheet visible={readerOpen} onClose={() => setReaderOpen(false)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    paddingHorizontal: spacing.three,
    gap: 18,
  },
  header: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  account: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    overflow: 'hidden',
    backgroundColor: colors.backgroundSoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  avatarText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 17,
  },
  accountMain: {
    flex: 1,
    gap: 4,
    marginLeft: 6,
  },
  accountName: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 15,
  },
  accountMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  accountSub: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    letterSpacing: 1,
  },
  stats: {
    borderRadius: radius.panel,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  statsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statRow: {
    flexDirection: 'row',
    gap: 14,
  },
  stat: {
    gap: 3,
  },
  statWide: {
    flex: 1,
    minWidth: 0,
  },
  statValue: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  statLabel: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 46,
    paddingHorizontal: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowLabel: {
    flex: 1,
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  rowValue: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  switch: {
    transform: [{ scaleX: 0.78 }, { scaleY: 0.78 }],
    marginRight: -6,
  },
  pressed: {
    opacity: 0.55,
  },
  form: {
    gap: 8,
  },
  input: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.card,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 13.5,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  keyInput: {
    flex: 1,
  },
  save: {
    minHeight: 42,
    borderRadius: 21,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  saveText: {
    color: colors.background,
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  list: {
    marginTop: -6,
  },
  rowNoBorder: {
    borderBottomWidth: 0,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    paddingBottom: 4,
  },
  hint: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 15,
    paddingBottom: 6,
  },
  version: {
    marginTop: 4,
    textAlign: 'center',
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 9.5,
    letterSpacing: 1,
  },
});
