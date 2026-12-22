import CookieManager from '@preeternal/react-native-cookie-manager';
import * as FileSystem from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';

import type { WebViewHostHandle } from './bridge';
import { ORIGIN } from './constants';

const FINGERPRINT_KEY = 'pagehound-fp';
const LOGIN_REFERER = `${ORIGIN}/r/weread-skills`;
const JSON_ACCEPT = 'application/json, text/plain, */*';

let cachedFingerprint: string | undefined;

export async function logQrLogin(message: string) {
  try {
    const directory = FileSystem.documentDirectory;
    if (!directory) return;
    const path = `${directory}pagehound-login.log`;
    const previous = await FileSystem.readAsStringAsync(path).catch(() => '');
    const line = `${new Date().toISOString()} ${message}\n`;
    await FileSystem.writeAsStringAsync(path, (previous + line).slice(-12000));
  } catch {
    // Diagnostics must never block login.
  }
}

export interface QrLoginSession {
  uid: string;
  confirmUrl: string;
}

export interface QrLoginPoll {
  succeed: boolean;
  logicCode?: string;
  webLoginVid?: string;
  accessToken?: string;
  refreshToken?: string;
}

function randomFingerprint() {
  return String(Math.floor(Math.random() * 0xffffffff) >>> 0);
}

async function freshFingerprint() {
  const value = randomFingerprint();
  cachedFingerprint = value;
  await SecureStore.setItemAsync(FINGERPRINT_KEY, value).catch(() => undefined);
  return value;
}

async function setCookie(cookie: {
  name: string;
  value: string;
  httpOnly?: boolean;
  maxAge?: number;
}) {
  await CookieManager.set(`${ORIGIN}/`, {
    name: cookie.name,
    value: cookie.value,
    domain: '.weread.qq.com',
    path: '/',
    secure: true,
    httpOnly: cookie.httpOnly,
    maxAge: cookie.maxAge,
  });
}

function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('微信读书返回了无法识别的数据');
  }
}

const LOGIN_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';

async function nativeGet(
  path: string,
  fingerprint: string,
  options: { accept?: string; signal?: AbortSignal; timeoutMs?: number; cookieHeader?: string } = {}
) {
  const controller = new AbortController();
  const timer = options.timeoutMs
    ? setTimeout(() => controller.abort(), options.timeoutMs)
    : undefined;
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(`${ORIGIN}${path}`, {
      headers: {
        'User-Agent': LOGIN_UA,
        Accept: options.accept ?? JSON_ACCEPT,
        Referer: LOGIN_REFERER,
        Cookie: options.cookieHeader ?? `wr_fp=${fingerprint}`,
      },
      signal: controller.signal,
    });
    const text = await response.text();
    return { status: response.status, text };
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/** Creates a QR login session with a dedicated cookie, exactly like the verified flow. */
export async function createQrLogin(): Promise<QrLoginSession & { fingerprint: string }> {
  // Every QR attempt starts from a fresh fingerprint and an empty cookie jar,
  // exactly like the verified standalone flow. Reusing a fingerprint that has
  // accumulated failed sessions makes WeRead answer 401 after a scan.
  const fingerprint = await freshFingerprint();
  await CookieManager.clearAll().catch(() => undefined);
  await nativeGet('/r/weread-skills', fingerprint, {
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    timeoutMs: 20_000,
  }).catch(() => undefined);

  const response = await nativeGet('/api/auth/getLoginUid', fingerprint, {
    timeoutMs: 20_000,
  });
  if (response.status < 200 || response.status >= 400) {
    throw new Error(`获取登录二维码失败（${response.status}）`);
  }
  const data = parseJson(response.text);
  const uid = data.uid !== undefined && data.uid !== null ? String(data.uid) : '';
  if (!uid) throw new Error('微信读书没有返回登录 UID');
  await logQrLogin(`uid created fingerprint=${fingerprint.length}`);
  return {
    uid,
    fingerprint,
    confirmUrl: `${ORIGIN}/web/confirm?uid=${encodeURIComponent(uid)}`,
  };
}

function mapPoll(data: any): QrLoginPoll {
  return {
    succeed: data.succeed === true || data.succeed === 1 || data.succeed === '1',
    logicCode: typeof data.logicCode === 'string' ? data.logicCode : undefined,
    webLoginVid:
      data.webLoginVid !== undefined && data.webLoginVid !== null
        ? String(data.webLoginVid)
        : undefined,
    accessToken:
      data.accessToken !== undefined && data.accessToken !== null
        ? String(data.accessToken)
        : undefined,
    refreshToken:
      data.refreshToken !== undefined && data.refreshToken !== null
        ? String(data.refreshToken)
        : undefined,
  };
}

export interface LoginCheckResult {
  status: number;
  text: string;
  poll: QrLoginPoll;
}

/** One explicit status check. Never loops; the UI decides when to call it. */
export async function checkQrLoginOnce(
  uid: string,
  fingerprint: string,
  otp = '',
  cookieHeader?: string
): Promise<LoginCheckResult> {
  const query = `uid=${encodeURIComponent(uid)}&otp=${encodeURIComponent(otp)}`;
  const response = await nativeGet(`/api/auth/getLoginInfo?${query}`, fingerprint, {
    timeoutMs: 20_000,
    cookieHeader,
  });
  let poll: QrLoginPoll = { succeed: false };
  try {
    poll = mapPoll(parseJson(response.text));
  } catch {
    // The raw body is returned for the UI even when it is not JSON.
  }
  await logQrLogin(
    `manual check status=${response.status} body=${response.text
      .replace(/\s+/g, ' ')
      .slice(0, 300)}`
  );
  return { status: response.status, text: response.text, poll };
}

/** One manual check through the WebView, so the request uses the exact
 * Chrome cookie jar that generated the QR UID (native fetch may merge or drop
 * the manual Cookie header and answer -2013 鉴权失败). */
export async function checkQrLoginViaHost(
  host: WebViewHostHandle,
  uid: string,
  otp = ''
): Promise<LoginCheckResult> {
  const query = `uid=${encodeURIComponent(uid)}&otp=${encodeURIComponent(otp)}`;
  let response: { status: number; text: string } | undefined;
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await host.request(`/api/auth/getLoginInfo?${query}`, {
        method: 'GET',
        headers: { Accept: JSON_ACCEPT, Referer: LOGIN_REFERER },
        referrer: LOGIN_REFERER,
        timeoutMs: 20_000,
      });
      break;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('__pagehoundRequest') && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        continue;
      }
      throw error;
    }
  }
  if (!response) throw lastError instanceof Error ? lastError : new Error(String(lastError));
  let poll: QrLoginPoll = { succeed: false };
  try {
    poll = mapPoll(parseJson(response.text));
  } catch {
    // Raw body is shown in the UI.
  }
  await logQrLogin(
    `host check status=${response.status} body=${response.text
      .replace(/\s+/g, ' ')
      .slice(0, 300)}`
  );
  return { status: response.status, text: response.text, poll };
}

export async function pollQrLogin(
  uid: string,
  fingerprint: string,
  otp = '',
  signal?: AbortSignal
): Promise<QrLoginPoll> {
  const query = `uid=${encodeURIComponent(uid)}&otp=${encodeURIComponent(otp)}`;
  try {
    const response = await nativeGet(`/api/auth/getLoginInfo?${query}`, fingerprint, {
      signal,
    });
    if (response.status < 200 || response.status >= 400) {
      await logQrLogin(
        `native status ${response.status} body ${response.text
          .replace(/\s+/g, ' ')
          .slice(0, 220)}`
      );
      throw new Error(`登录状态检查失败（${response.status}）`);
    }
    const result = mapPoll(parseJson(response.text));
    await logQrLogin(
      `native ${result.succeed ? 'ok' : result.logicCode || 'waiting'}`
    );
    return result;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    await logQrLogin(
      `native error ${error instanceof Error ? error.message : String(error)}`
    );
    throw error;
  }
}

export async function fetchApiKeyWithToken(
  host: WebViewHostHandle,
  webLoginVid: string,
  accessToken: string
): Promise<string | undefined> {
  try {
    const response = await host.request('/api/skills/apikeyGet?only_show=1', {
      method: 'GET',
      headers: {
        Accept: JSON_ACCEPT,
        Referer: LOGIN_REFERER,
        'X-Vid': webLoginVid,
        'X-Skey': accessToken,
      },
      referrer: LOGIN_REFERER,
    });
    if (response.status < 200 || response.status >= 400) return undefined;
    const data = parseJson(response.text);
    return typeof data.apikey === 'string' ? data.apikey : undefined;
  } catch {
    return undefined;
  }
}

export async function saveClientAuthCookies(auth: {
  vid: string;
  accessToken: string;
  refreshToken?: string;
}) {
  let fingerprint: string;
  try {
    const existing = await CookieManager.get(`${ORIGIN}/`, false);
    fingerprint = existing?.wr_fp?.value || (await freshFingerprint());
  } catch {
    fingerprint = await freshFingerprint();
  }
  await setCookie({
    name: 'wr_fp',
    value: fingerprint,
    maxAge: 365 * 24 * 60 * 60,
  });
  await setCookie({ name: 'wr_vid', value: auth.vid });
  await setCookie({
    name: 'wr_skey',
    value: auth.accessToken,
    httpOnly: true,
  });
  await setCookie({ name: 'wr_ql', value: '0' });
  if (auth.refreshToken) {
    await setCookie({
      name: 'wr_rt',
      value: encodeURIComponent(auth.refreshToken),
      httpOnly: true,
    });
  }
  await CookieManager.flush().catch(() => undefined);
}

export async function saveQrLoginCookies(
  result: QrLoginPoll,
  fingerprint: string
) {
  const webLoginVid = result.webLoginVid?.trim();
  const accessToken = result.accessToken?.trim();
  if (!webLoginVid || !accessToken) {
    throw new Error('登录成功但没有拿到账号凭证');
  }
  await setCookie({
    name: 'wr_fp',
    value: fingerprint,
    maxAge: 365 * 24 * 60 * 60,
  });
  await setCookie({ name: 'wr_vid', value: webLoginVid });
  await setCookie({ name: 'wr_skey', value: accessToken, httpOnly: true });
  await setCookie({ name: 'wr_ql', value: '0' });
  if (result.refreshToken) {
    await setCookie({
      name: 'wr_rt',
      value: encodeURIComponent(result.refreshToken),
      httpOnly: true,
    });
  }
  await CookieManager.flush().catch(() => undefined);
  console.log('[qr-login] cookies saved');
  await logQrLogin('cookies saved');
  return { webLoginVid, accessToken };
}
