import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ArrowLeft, RefreshCw } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui';
import { colors, fonts, radius, spacing } from '@/lib/theme';
import { useApp } from '@/state/app';

type Phase = 'loading' | 'waiting' | 'scanned' | 'success' | 'error';

export default function ClientLoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    requestClientQr,
    pollClientQr,
    exchangeClientLogin,
    clientWriteEnabled,
  } = useApp();
  const [phase, setPhase] = useState<Phase>('loading');
  const [qr, setQr] = useState('');
  const [uuid, setUuid] = useState('');
  const [message, setMessage] = useState('正在获取二维码…');
  const alive = useRef(true);
  const polling = useRef(false);

  const loadQr = useCallback(async () => {
    setPhase('loading');
    setQr('');
    setUuid('');
    setMessage('正在获取二维码…');
    try {
      const result = await requestClientQr();
      if (!alive.current) return;
      setUuid(result.uuid);
      setQr(result.qrDataUrl);
      setPhase('waiting');
      setMessage('用微信扫描二维码，并在手机上确认登录');
    } catch (error) {
      if (!alive.current) return;
      setPhase('error');
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }, [requestClientQr]);

  useEffect(() => {
    alive.current = true;
    void loadQr();
    return () => {
      alive.current = false;
    };
  }, [loadQr]);

  useEffect(() => {
    if (!uuid || phase === 'success' || phase === 'error') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      if (cancelled || polling.current) return;
      polling.current = true;
      try {
        const result = await pollClientQr(uuid);
        if (cancelled) return;
        if (result.status === 'confirmed' && result.code) {
          setMessage('登录成功，正在启用书架写权限…');
          try {
            await exchangeClientLogin(result.code);
          } catch (error) {
            if (!cancelled) {
              setPhase('error');
              setMessage(error instanceof Error ? error.message : String(error));
            }
            return;
          }
          if (!cancelled) {
            setPhase('success');
            setMessage('书架写权限已启用');
            setTimeout(() => {
              if (!cancelled) router.back();
            }, 1200);
          }
          return;
        }
        if (result.status === 'scanned') {
          setPhase('scanned');
          setMessage('已扫码，请在微信里点“确认登录”');
        } else if (phase !== 'scanned') {
          setPhase('waiting');
        }
      } catch (error) {
        if (cancelled) return;
        const text = error instanceof Error ? error.message : String(error);
        if (text.includes('取消')) {
          setPhase('error');
          setMessage(text);
          return;
        }
        if (!text.includes('过期')) {
          setMessage(text);
        } else {
          setPhase('error');
          setMessage(text);
          return;
        }
      } finally {
        polling.current = false;
      }
      if (!cancelled) {
        timer = setTimeout(poll, 800);
      }
    };

    timer = setTimeout(poll, 500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [exchangeClientLogin, phase, pollClientQr, router, uuid]);

  const enabled = clientWriteEnabled && phase !== 'loading';

  return (
    <View style={styles.page}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <IconButton
          icon={ArrowLeft}
          onPress={() => router.back()}
          color={colors.textSoft}
          size={20}
        />
        <View style={styles.headerText}>
          <Text style={styles.headerKicker}>WEREAD CLIENT</Text>
          <Text style={styles.headerTitle}>书架写权限</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom + 28, 40) },
        ]}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.lead}>
          微信读书网页登录只能读书架。建组、移书、删组需要客户端登录，扫一次码就能启用。
        </Text>

        <View style={styles.qrPanel}>
          {phase === 'success' || (enabled && !qr) ? (
            <View style={styles.successBox}>
              <Text style={styles.successMark}>✓</Text>
              <Text style={styles.successText}>书架写权限已启用</Text>
            </View>
          ) : qr ? (
            <Image
              source={{ uri: qr }}
              style={styles.qr}
              contentFit="contain"
              transition={120}
            />
          ) : (
            <View style={styles.qrPlaceholder}>
              <ActivityIndicator color={colors.accent} />
            </View>
          )}
          <View style={styles.statusRow}>
            {phase === 'loading' || phase === 'success' ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <View
                style={[
                  styles.dot,
                  phase === 'scanned' ? styles.dotScanned : null,
                  phase === 'error' ? styles.dotError : null,
                ]}
              />
            )}
            <Text style={styles.statusText}>{message}</Text>
          </View>
        </View>

        {phase === 'error' || enabled ? (
          <Pressable
            onPress={() => void loadQr()}
            style={({ pressed }) => [
              styles.retry,
              pressed ? styles.pressed : null,
            ]}>
            <RefreshCw size={15} color={colors.accentDeep} strokeWidth={1.8} />
            <Text style={styles.retryText}>
              {enabled ? '重新扫码登录' : '重新获取二维码'}
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.note}>
          <Text style={styles.noteTitle}>扫码后可以做什么</Text>
          <Text style={styles.noteText}>
            · 新建书架分组{'\n'}
            · 把书移动到指定分组{'\n'}
            · 删除分组（书会保留在书架）{'\n\n'}
            这是微信读书客户端登录，不会退出你现在的网页登录；写权限只保存在本机。
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: spacing.three,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  headerKicker: {
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 9,
    letterSpacing: 2.4,
  },
  headerTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 16,
  },
  content: {
    padding: spacing.three,
    gap: 14,
  },
  lead: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 21,
  },
  qrPanel: {
    alignItems: 'center',
    gap: 14,
    padding: 18,
    borderRadius: radius.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  qr: {
    width: 220,
    height: 220,
    borderRadius: 12,
    backgroundColor: '#ffffff',
  },
  qrPlaceholder: {
    width: 220,
    height: 220,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundSoft,
  },
  successBox: {
    width: 220,
    height: 220,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.selected,
  },
  successMark: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 44,
  },
  successText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 300,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  dotScanned: {
    backgroundColor: colors.toolCall,
  },
  dotError: {
    backgroundColor: colors.error,
  },
  statusText: {
    flex: 1,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 18,
    textAlign: 'center',
  },
  retry: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    backgroundColor: colors.selected,
  },
  retryText: {
    color: colors.accentDeep,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  note: {
    gap: 6,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: colors.backgroundSoft,
  },
  noteTitle: {
    color: colors.textSoft,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  noteText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 19,
  },
  pressed: {
    opacity: 0.6,
  },
});
