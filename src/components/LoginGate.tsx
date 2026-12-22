import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Check, Download, RefreshCw } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radius } from '@/lib/theme';
import { useApp } from '@/state/app';
import { IconButton } from './ui';

export function LoginGate() {
  const {
    showLogin,
    qrData,
    qrExpired,
    webLoginDetected,
    loginState,
    loginMode,
    loginError,
    loginDebug,
    loginBusy,
    refreshQr,
    prepareQr,
    checkLoginStatus,
    checkWebLogin,
    checkSessionLogin,
    submitLoginOtp,
    logLogin,
    requestClientQr,
    pollClientQr,
    exchangeClientLogin,
    completeClientLogin,
    clientWriteEnabled,
  } = useApp();
  const insets = useSafeAreaInsets();
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [otp, setOtp] = useState('');
  const [localError, setLocalError] = useState<string | undefined>(undefined);
  const [clientQr, setClientQr] = useState('');
  const [clientUuid, setClientUuid] = useState('');
  const [clientPhase, setClientPhase] = useState<
    'idle' | 'loading' | 'waiting' | 'scanned' | 'error'
  >('idle');
  const [clientError, setClientError] = useState('');
  const [useWeb, setUseWeb] = useState(false);
  const savingRef = useRef(false);
  const gateAlive = useRef(true);
  const autoCheckedRef = useRef(false);
  const pendingDownloadRef = useRef(false);
  const downloadTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const debugRef = useRef<any>(null);
  const qrRef = useRef<any>(null);
  const clientConfirmingRef = useRef(false);
  const clientPhaseRef = useRef(clientPhase);
  clientPhaseRef.current = clientPhase;
  const clientRequestIdRef = useRef(0);

  useEffect(() => {
    gateAlive.current = true;
    return () => {
      gateAlive.current = false;
    };
  }, []);

  const saveQr = async (data: string) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setLocalError(undefined);
    try {
      let prepared: string;
      if (data.startsWith('data:')) {
        prepared = await prepareQr(data);
      } else if (/^https?:\/\//i.test(data)) {
        // In session mode qrData is the confirm URL (the QR content), not an
        // image URL. Render the visible <QRCode> to a PNG.
        for (let index = 0; index < 12 && !qrRef.current; index += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        prepared = await new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('二维码生成超时')), 4000);
          qrRef.current?.toDataURL((value: string) => {
            clearTimeout(timer);
            resolve(value);
          });
        });
      } else {
        prepared = await prepareQr(data);
      }
      const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '';
      const path = `${directory}pagehound-qr.png`;
      let uri = path;
      if (prepared.startsWith('data:')) {
        const base64 = prepared.replace(/^data:image\/png;base64,/, '');
        await FileSystem.writeAsStringAsync(path, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
      } else if (/^https?:\/\//i.test(prepared)) {
        const downloaded = await FileSystem.downloadAsync(prepared, path);
        uri = downloaded.uri;
      } else {
        // react-native-svg toDataURL returns raw base64 on Android.
        await FileSystem.writeAsStringAsync(path, prepared, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }
      const permission = await MediaLibrary.getPermissionsAsync(true, ['photo']);
      if (!permission.granted) {
        const requested = await MediaLibrary.requestPermissionsAsync(true, ['photo']);
        if (!requested.granted) throw new Error('没有相册权限');
      }
      await MediaLibrary.saveToLibraryAsync(uri);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      logLogin('二维码已保存到相册，正在打开微信');
      try {
        await Linking.openURL('weixin://scanqrcode');
      } catch {
        try {
          await IntentLauncher.openApplication('com.tencent.mm');
        } catch {
          // The QR is already in the gallery; WeChat just is not available.
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存失败';
      setLocalError(message);
      logLogin(`保存二维码失败：${message}`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const startClientQr = async (attempt = 0) => {
    const requestId = ++clientRequestIdRef.current;
    clientConfirmingRef.current = false;
    setClientPhase('loading');
    setClientQr('');
    setClientUuid('');
    setClientError('');
    try {
      const result = await requestClientQr();
      if (requestId !== clientRequestIdRef.current || !gateAlive.current) return;
      setClientUuid(result.uuid);
      setClientQr(result.qrDataUrl);
      setClientPhase('waiting');
      logLogin('客户端二维码已生成');
    } catch (error) {
      if (requestId !== clientRequestIdRef.current || !gateAlive.current) return;
      const message = error instanceof Error ? error.message : String(error);
      if (
        attempt < 20 &&
        (message.includes('准备好') || message.includes('还没'))
      ) {
        setTimeout(() => {
          if (gateAlive.current) void startClientQr(attempt + 1);
        }, 700);
        return;
      }
      setClientPhase('error');
      setClientError(message);
      logLogin(`客户端二维码失败：${message}`);
    }
  };

  // The client QR login is the primary path: it logs into the e-ink client
  // (granting shelf writes) and seeds the web cookies needed for reading.
  useEffect(() => {
    if (!showLogin) return;
    let cancelled = false;
    if (clientWriteEnabled) {
      void (async () => {
        const ok = await completeClientLogin();
        if (!ok && !cancelled && gateAlive.current) {
          setUseWeb(false);
          await startClientQr();
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    setUseWeb(false);
    void startClientQr();
    // Only react to the login sheet opening; clientWriteEnabled changes while
    // this sheet is open (right after a scan) must not restart the flow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLogin]);

  useEffect(() => {
    if (
      !showLogin ||
      useWeb ||
      !clientUuid ||
      clientPhaseRef.current === 'error'
    ) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (cancelled || clientConfirmingRef.current) return;
      try {
        const result = await pollClientQr(clientUuid);
        if (cancelled) return;
        if (result.status === 'confirmed' && result.code) {
          clientConfirmingRef.current = true;
          setClientPhase('scanned');
          try {
            await exchangeClientLogin(result.code);
            const ok = await completeClientLogin();
            if (!ok && gateAlive.current) {
              setUseWeb(true);
              setClientPhase('idle');
              logLogin('客户端登录成功，但阅读会话需要网页二维码');
              await refreshQr();
            }
          } catch (error) {
            if (gateAlive.current) {
              const message =
                error instanceof Error ? error.message : String(error);
              setClientPhase('error');
              setClientError(message);
              logLogin(`客户端登录失败：${message}`);
            }
          }
          return;
        }
        if (result.status === 'scanned') {
          if (clientPhaseRef.current !== 'scanned') {
            setClientPhase('scanned');
          }
        } else if (clientPhaseRef.current !== 'waiting') {
          setClientPhase('waiting');
        }
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('过期') || message.includes('取消')) {
          setClientPhase('error');
          setClientError(message);
          return;
        }
        setClientError(message);
      }
      if (!cancelled && !clientConfirmingRef.current) {
        timer = setTimeout(poll, 800);
      }
    };
    timer = setTimeout(poll, 400);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    clientUuid,
    completeClientLogin,
    exchangeClientLogin,
    pollClientQr,
    refreshQr,
    showLogin,
    useWeb,
  ]);


  // When the official page reports a confirmed login, complete it automatically.
  // The manual check button stays as a fallback if the cookie write is slow.
  useEffect(() => {
    if (!showLogin || !webLoginDetected) {
      autoCheckedRef.current = false;
      return;
    }
    if (autoCheckedRef.current) return;
    autoCheckedRef.current = true;
    const timer = setTimeout(() => {
      if (gateAlive.current) void checkWebLogin();
    }, 500);
    return () => clearTimeout(timer);
  }, [checkWebLogin, showLogin, webLoginDetected]);


  // Download means: generate a brand-new QR first, show it, then save that
  // exact image and jump to WeChat. The 60s lifetime starts at this tap.
  const download = async () => {
    if (savingRef.current || pendingDownloadRef.current) return;
    if (!useWeb) {
      if (!clientQr) {
        await startClientQr();
        return;
      }
      await saveQr(clientQr);
      return;
    }
    pendingDownloadRef.current = true;
    setSaving(true);
    setLocalError(undefined);
    logLogin('点击下载：先生成一张全新的二维码');
    await refreshQr();
    if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
    downloadTimerRef.current = setTimeout(() => {
      if (!pendingDownloadRef.current) return;
      pendingDownloadRef.current = false;
      setSaving(false);
      setLocalError('二维码生成超时，请再点一次下载');
      logLogin('下载失败：等待新二维码超时');
    }, 20_000);
  };

  useEffect(() => {
    if (!pendingDownloadRef.current || !qrData || qrExpired) return;
    pendingDownloadRef.current = false;
    if (downloadTimerRef.current) {
      clearTimeout(downloadTimerRef.current);
      downloadTimerRef.current = undefined;
    }
    void saveQr(qrData);
  }, [qrData, qrExpired]);

  useEffect(
    () => () => {
      if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
    },
    []
  );

  const clientMode = !useWeb;
  const displayQr = clientMode ? clientQr || null : qrData;
  const statusText = loginBusy
    ? '正在完成登录…'
    : clientMode
      ? clientPhase === 'loading'
        ? '正在生成客户端二维码…'
        : clientPhase === 'waiting'
          ? '用微信扫码，扫完自动确认'
          : clientPhase === 'scanned'
            ? '已扫码，请在微信里确认'
            : clientPhase === 'error'
              ? clientError || '客户端二维码获取失败'
              : '客户端登录'
      : loginState === 'loading'
        ? '正在生成新二维码…'
        : loginState === 'waiting'
          ? webLoginDetected
            ? '微信已确认，点击下面按钮完成登录'
            : '用微信扫码，扫完回到这里'
          : loginState === 'otp'
            ? '输入微信里显示的验证码'
            : loginState === 'expired'
              ? '二维码已失效，点刷新重新获取'
              : loginState === 'error'
                ? (loginError ?? '获取二维码失败')
                : '点刷新或下载，生成一张新二维码';

  const message = clientMode ? clientError : localError ?? loginError;
  const showQr =
    Boolean(displayQr) && (clientMode ? clientPhase !== 'error' : !qrExpired);
  const hasQrAttempt = clientMode
    ? Boolean(clientQr)
    : loginState !== 'idle' || Boolean(qrData);

  return (
    <Modal
      visible={showLogin}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => undefined}>
      <View style={styles.root}>
        <LinearGradient
          colors={['#fbf6ef', '#f6e7d4', '#fbf6ef']}
          locations={[0, 0.52, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.orbA} />
        <View style={styles.orbB} />
        <BlurView
          intensity={Platform.OS === 'android' ? 22 : 38}
          tint="light"
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.safe,
            { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 },
          ]}>
          <View style={styles.head}>
            <View style={styles.brandRow}>
              <Text style={styles.brand}>寻页</Text>
              <View style={styles.brandDot} />
            </View>
            <Text style={styles.brandSub}>PageHound · AI 阅读助手</Text>
          </View>

          <View style={styles.qrCard}>
            {showQr ? (
              <View style={styles.qrInner}>
                {displayQr?.startsWith('data:') ? (
                  <Image
                    source={{ uri: displayQr }}
                    style={styles.qrImage}
                    contentFit="contain"
                  />
                ) : (
                  <QRCode
                    value={displayQr ?? ''}
                    size={224}
                    color="#2b211a"
                    backgroundColor="#ffffff"
                    quietZone={8}
                    getRef={(ref: any) => {
                      qrRef.current = ref;
                    }}
                  />
                )}
              </View>
            ) : (
              <Pressable
                onPress={() =>
                  void (clientMode ? startClientQr() : refreshQr())
                }
                disabled={
                  saving ||
                  (clientMode
                    ? clientPhase === 'loading'
                    : loginState === 'loading')
                }
                style={styles.wait}>
                {saving ||
                (clientMode
                  ? clientPhase === 'loading'
                  : loginState === 'loading') ? (
                  <ActivityIndicator color={colors.accent} size="small" />
                ) : clientMode ? (
                  clientPhase === 'error' ? (
                    <>
                      <RefreshCw color={colors.accentDeep} size={24} />
                      <Text style={styles.waitText}>客户端二维码失败</Text>
                      <Text style={styles.waitSub}>点这里重试</Text>
                    </>
                  ) : (
                    <>
                      <RefreshCw color={colors.accentDeep} size={24} />
                      <Text style={styles.waitText}>点这里获取客户端二维码</Text>
                      <Text style={styles.waitSub}>或点下载，保存并打开微信</Text>
                    </>
                  )
                ) : qrExpired ? (
                  <>
                    <RefreshCw color={colors.accentDeep} size={24} />
                    <Text style={styles.waitText}>二维码已失效</Text>
                    <Text style={styles.waitSub}>点这里重新获取</Text>
                  </>
                ) : webLoginDetected ? (
                  <>
                    <Check color={colors.toolResult} size={26} />
                    <Text style={styles.waitText}>微信已确认</Text>
                    <Text style={styles.waitSub}>点下面按钮完成登录</Text>
                  </>
                ) : loginState === 'error' ? (
                  <>
                    <RefreshCw color={colors.accentDeep} size={24} />
                    <Text style={styles.waitText}>获取失败</Text>
                    <Text style={styles.waitSub}>点这里重试</Text>
                  </>
                ) : (
                  <>
                    <RefreshCw color={colors.accentDeep} size={24} />
                    <Text style={styles.waitText}>点这里获取二维码</Text>
                    <Text style={styles.waitSub}>或点下载，保存并打开微信</Text>
                  </>
                )}
              </Pressable>
            )}
          </View>

          <Text style={[styles.status, message ? styles.statusError : null]}>
            {message ?? statusText}
          </Text>

          {showQr ? (
            <Text style={styles.validHint}>
              {clientMode
                ? '客户端二维码约 5 分钟内有效，失效后点刷新'
                : '约 60 秒内有效，失效后点刷新'}
            </Text>
          ) : null}

          {(!clientMode && hasQrAttempt) || webLoginDetected ? (
            <Pressable
              onPress={() =>
                void (webLoginDetected
                  ? checkWebLogin()
                  : loginMode === 'web'
                    ? checkWebLogin()
                    : loginMode === 'session'
                      ? checkSessionLogin()
                      : checkLoginStatus())
              }
              disabled={loginBusy || loginState === 'loading'}
              style={({ pressed }) => [
                styles.checkButton,
                pressed ? styles.pressed : null,
                loginBusy || loginState === 'loading' ? styles.checkButtonBusy : null,
              ]}>
              {loginBusy ? (
                <ActivityIndicator color={colors.background} size="small" />
              ) : (
                <Text style={styles.checkButtonText}>
                  {webLoginDetected ? '完成登录' : '我已扫码，检查登录状态'}
                </Text>
              )}
            </Pressable>
          ) : null}

          {loginState === 'otp' ? (
            <View style={styles.otpBox}>
              <TextInput
                value={otp}
                onChangeText={setOtp}
                style={styles.otpInput}
                keyboardType="number-pad"
                maxLength={4}
                placeholder="0000"
                placeholderTextColor={colors.faint}
                autoFocus
              />
              <Pressable
                onPress={() => void submitLoginOtp(otp)}
                style={({ pressed }) => [styles.otpButton, pressed ? styles.pressed : null]}>
                <Text style={styles.otpButtonText}>验证</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={[styles.actions, { opacity: loginState === 'loading' ? 0.5 : 1 }]}>
            {saving ? (
              <View style={styles.actionSlot}>
                <ActivityIndicator color={colors.accentDeep} size="small" />
              </View>
            ) : (
              <IconButton
                icon={saved ? Check : Download}
                onPress={download}
                disabled={loginState === 'loading'}
                color={saved ? colors.toolResult : colors.accentDeep}
                size={20}
              />
            )}
            <IconButton
              icon={RefreshCw}
              onPress={() =>
                void (clientMode ? startClientQr() : refreshQr())
              }
              disabled={
                saving ||
                (clientMode
                  ? clientPhase === 'loading'
                  : loginState === 'loading')
              }
              color={colors.accentDeep}
              size={19}
            />
          </View>

          {loginDebug.length ? (
            <View style={styles.debugBox}>
              <ScrollView
                ref={debugRef}
                style={styles.debugScroll}
                nestedScrollEnabled
                onContentSizeChange={() =>
                  debugRef.current?.scrollToEnd({ animated: false })
                }>
                <Text style={styles.debugText} selectable>
                  {loginDebug.join('\n')}
                </Text>
              </ScrollView>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  orbA: {
    position: 'absolute',
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: 'rgba(210, 138, 85, 0.24)',
    top: -120,
    right: -90,
  },
  orbB: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(185, 111, 61, 0.14)',
    bottom: -80,
    left: -70,
  },
  safe: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  head: {
    alignItems: 'center',
    gap: 8,
    marginBottom: 30,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brand: {
    color: colors.accent,
    fontFamily: fonts.bold,
    fontSize: 17,
    letterSpacing: 5,
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  brandSub: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 11,
    letterSpacing: 2.4,
  },
  qrCard: {
    width: 272,
    height: 272,
    borderRadius: radius.sheet,
    backgroundColor: 'rgba(255, 252, 247, 0.78)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(185, 111, 61, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    shadowColor: '#5a3a24',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  qrInner: {
    width: 224,
    height: 224,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrImage: {
    width: 224,
    height: 224,
  },
  wait: {
    width: 224,
    height: 224,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  waitText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  waitSub: {
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 11,
    textAlign: 'center',
  },
  validHint: {
    marginTop: 8,
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10,
    letterSpacing: 0.2,
  },
  status: {
    marginTop: 18,
    color: colors.dim,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  statusError: {
    color: colors.error,
  },
  checkButton: {
    marginTop: 14,
    minHeight: 44,
    paddingHorizontal: 24,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkButtonBusy: {
    opacity: 0.7,
  },
  checkButtonText: {
    color: colors.background,
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  debugBox: {
    marginTop: 16,
    width: '100%',
    maxWidth: 360,
    maxHeight: 170,
    borderRadius: 12,
    padding: 10,
    backgroundColor: 'rgba(43, 33, 26, 0.05)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  debugScroll: {
    maxHeight: 148,
  },
  debugText: {
    color: colors.textSoft,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
  },
  otpBox: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  otpInput: {
    width: 104,
    height: 42,
    borderRadius: 21,
    paddingHorizontal: 14,
    backgroundColor: 'rgba(255, 252, 247, 0.9)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(185, 111, 61, 0.24)',
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 18,
    letterSpacing: 8,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  otpButton: {
    height: 42,
    paddingHorizontal: 20,
    borderRadius: 21,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpButtonText: {
    color: colors.background,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  actions: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  webLink: {
    marginTop: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  webLinkText: {
    color: colors.faint,
    fontFamily: fonts.regular,
    fontSize: 10.5,
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  actionSlot: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
