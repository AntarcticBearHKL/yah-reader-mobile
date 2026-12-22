import CookieManager from '@preeternal/react-native-cookie-manager';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  WebView as WebViewBase,
  type WebViewMessageEvent,
  type WebViewNavigation,
} from 'react-native-webview';

const WebView = WebViewBase as any;

import type { BridgeRequest, BridgeResponse, WebViewHostHandle } from '@/lib/bridge';
import { BridgeError } from '@/lib/bridge';
import { ORIGIN, UA } from '@/lib/constants';

const COOKIE_URL = `${ORIGIN}/`;
const REQUEST_TIMEOUT = 60_000;
const QR_TIMEOUT = 15_000;

const LOGIN_CAPTURE = `
(function () {
  if (window.__pagehoundLoginCapture) return;
  window.__pagehoundLoginCapture = true;
  function send(payload) {
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    } catch (error) {}
  }
  function inspect(url, text) {
    try {
      var target = String(url);
      if (target.indexOf('/api/auth/getLoginUid') >= 0) {
        var data = JSON.parse(text);
        if (data && data.uid) send({ type: 'login-uid', uid: String(data.uid) });
        return;
      }
      if (target.indexOf('/api/auth/getLoginInfo') >= 0) {
        var info = JSON.parse(text);
        var extra = info && info.data ? info.data : {};
        send({
          type: 'login-poll',
          succeed: !!(info && info.succeed),
          logicCode: info && typeof info.logicCode === 'string' ? info.logicCode : '',
          errcode: extra && extra.errcode !== undefined ? String(extra.errcode) : '',
          errmsg: extra && extra.errmsg ? String(extra.errmsg) : ''
        });
      }
    } catch (error) {}
  }
  var originalFetch = window.fetch;
  if (originalFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var promise = originalFetch.apply(this, arguments);
      if (String(url).indexOf('/api/auth/getLoginUid') >= 0) {
        promise.then(function (response) {
          return response.clone().text().then(function (text) { inspect(url, text); });
        }).catch(function () {});
      }
      return promise;
    };
  }
  var originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__pagehoundLoginUrl = url;
    return originalOpen.apply(this, arguments);
  };
  var originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body) {
    var xhr = this;
    xhr.addEventListener('load', function () {
      inspect(xhr.__pagehoundLoginUrl, xhr.responseText);
    });
    return originalSend.apply(this, arguments);
  };
})();
true;
`;

type Pending = {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const RUNTIME = `
(function () {
  window.__pagehoundAborts = window.__pagehoundAborts || {};
  window.__pagehoundRequest = function (req) {
    try {
      var headers = Object.assign({
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
      }, req.headers || {});
      var controller = new AbortController();
      window.__pagehoundAborts[req.id] = controller;
      var init = {
        method: req.method || 'GET',
        credentials: 'include',
        headers: headers,
        signal: controller.signal
      };
      if (req.referrer) init.referrer = req.referrer;
      if (req.body !== undefined && req.body !== null) {
        init.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
      }
      fetch(req.path, init)
        .then(function (res) {
          return res.text().then(function (text) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'rpc', id: req.id, status: res.status, text: text
            }));
          });
        })
        .catch(function (error) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'rpc-error', id: req.id, message: String(error && error.message || error)
          }));
        })
        .finally(function () {
          delete window.__pagehoundAborts[req.id];
        });
    } catch (error) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'rpc-error', id: req.id, message: String(error && error.message || error)
      }));
    }
  };

  window.__pagehoundAbort = function (id) {
    try {
      var controller = window.__pagehoundAborts[id];
      if (controller) controller.abort();
    } catch (error) {}
  };

  window.__pagehoundUpscale = function (id, dataUrl, size) {
    try {
      var image = new Image();
      image.onload = function () {
        try {
          var canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          var context = canvas.getContext('2d');
          var pad = Math.round(size * 0.06);
          context.imageSmoothingEnabled = false;
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, size, size);
          context.drawImage(image, pad, pad, size - pad * 2, size - pad * 2);
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'qr-data', id: id, data: canvas.toDataURL('image/png')
          }));
        } catch (error) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'rpc-error', id: id, message: String(error && error.message || error)
          }));
        }
      };
      image.onerror = function () {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'rpc-error', id: id, message: 'qr image failed'
        }));
      };
      image.src = dataUrl;
    } catch (error) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'rpc-error', id: id, message: String(error && error.message || error)
      }));
    }
  };

  if (window.__pagehoundQrTimer) clearInterval(window.__pagehoundQrTimer);
  window.__pagehoundQrLast = '';
  window.__pagehoundQrTimer = setInterval(function () {
    try {
      var image = document.querySelector('img.wr_login_modal_qr_img')
        || document.querySelector('.wr_login_modal img[src^="data:image"]')
        || document.querySelector('.wxlogin-container img[src^="data:image"]');
      var source = image && image.getAttribute('src');
      // The official modal dims the QR and shows a "二维码已失效" overlay the
      // moment its 60s login poll ends. A captured <img> alone would keep
      // showing a dead code forever, so carry that state through.
      var expired = !!(
        (image && image.classList && image.classList.contains('wr_login_modal_qr_img_expired')) ||
        document.querySelector('.wr_login_modal_qr_overlay')
      );
      var key = source ? source + (expired ? '|expired' : '|live') : '';
      if (key !== window.__pagehoundQrLast) {
        window.__pagehoundQrLast = key;
        if (source) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'qr', data: source, expired: expired
          }));
        } else {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'qr-clear' }));
        }
      }
      if (document.cookie && document.cookie.indexOf('wr_vid=') >= 0) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'login-cookie' }));
      }
    } catch (error) {
      // The page is mid-navigation.
    }
  }, 700);

  window.__pagehoundRefreshLoginQr = function (id) {
    var ok = false;
    try {
      var target = document.querySelector('.wr_login_modal_qr_overlay');
      if (!target) {
        var delegate = document.querySelector('.login_dialog_retry_delegate');
        if (delegate && delegate.offsetParent !== null) target = delegate;
      }
      if (target) {
        target.click();
        ok = true;
      }
    } catch (error) {}
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'login-refresh', id: id, ok: ok
    }));
  };
})();
true;
`;

const CLIENT_RUNTIME = `
(function () {
  window.__pagehoundClientRequest = function (req) {
    var body = {};
    try {
      if (req.body && typeof req.body === 'object') {
        for (var key in req.body) body[key] = req.body[key];
      }
    } catch (error) {}
    if (req.auth) {
      body.vid = req.auth.vid;
      body.skey = req.auth.skey;
      if (req.auth.accessToken) body.accessToken = req.auth.accessToken;
    }
    body.v = req.v || '10.2.1.87';
    var method = req.method || 'POST';
    var init = {
      method: method,
      credentials: 'include'
    };
    if (method !== 'GET') {
      init.headers = { 'Content-Type': 'text/plain' };
      init.body = JSON.stringify(body);
    }
    fetch(req.path, init)
      .then(function (res) {
        return res.text().then(function (text) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'client-rpc', id: req.id, status: res.status, text: text
          }));
        });
      })
      .catch(function (error) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'client-error', id: req.id, message: String(error && error.message || error)
        }));
      });
  };
})();
true;
`;

export interface WebViewHostProps {
  onQr: (data: string | null, expired: boolean) => void;
  onLoginUid: (uid: string) => void;
  onLoginPoll: (info: {
    succeed: boolean;
    logicCode?: string;
    errcode?: string;
    errmsg?: string;
  }) => void;
  onCookieState: (state: { loggedIn: boolean; cookies: Record<string, string> }) => void;
  onLoginDetected: () => void;
  onReady: () => void;
}

const WebViewHost = forwardRef<WebViewHostHandle, WebViewHostProps>(function WebViewHost(
  { onQr, onLoginUid, onLoginPoll, onCookieState, onLoginDetected, onReady },
  ref
) {
  const webview = useRef<any>(null);
  const pending = useRef(new Map<string, Pending>());
  const clientWebview = useRef<any>(null);
  const clientPending = useRef(new Map<string, Pending>());
  const clientReady = useRef(false);
  const clientSource = useRef({
    html: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>',
    baseUrl: 'https://i.weread.qq.com',
  });
  const ready = useRef(false);
  const source = useRef(`${ORIGIN}/robots.txt?t=${Date.now()}`);
  const [uri, setUri] = useState(source.current);
  const loadWaiters = useRef<Array<() => void>>([]);
  const loginDetected = useRef(false);

  const settle = useCallback((id: string, ok: boolean, value: any) => {
    const item = pending.current.get(id);
    if (!item) return;
    clearTimeout(item.timer);
    pending.current.delete(id);
    if (ok) item.resolve(value);
    else item.reject(value instanceof Error ? value : new Error(String(value)));
  }, []);

  const request = useCallback(
    (path: string, init: BridgeRequest = {}) =>
      new Promise<BridgeResponse>((resolve, reject) => {
        if (!ready.current || !webview.current) {
          reject(new BridgeError('微信读书网页还没准备好'));
          return;
        }
        const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const timer = setTimeout(() => {
          try {
            webview.current?.injectJavaScript(
              `try { window.__pagehoundAbort && window.__pagehoundAbort(${JSON.stringify(
                id
              )}); } catch (error) {} true;`
            );
          } catch {
            // The page may be mid-navigation.
          }
          settle(id, false, new BridgeError('请求超时'));
        }, init.timeoutMs ?? REQUEST_TIMEOUT);
        pending.current.set(id, { resolve, reject, timer });
        const payload = JSON.stringify({
          id,
          path,
          method: init.method ?? 'GET',
          body: init.body,
          headers: init.headers,
          referrer: init.referrer,
        })
          .replace(/\u2028/g, '\\u2028')
          .replace(/\u2029/g, '\\u2029');
        webview.current.injectJavaScript(RUNTIME);
        webview.current.injectJavaScript(
          `try { window.__pagehoundRequest(${payload}); } catch (error) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'rpc-error', id: ${JSON.stringify(
            id
          )}, message: String(error && error.message || error) })); } true;`
        );
      }),
    [settle]
  );

  const cookies = useCallback(async () => {
    try {
      const value = await CookieManager.get(COOKIE_URL, Platform.OS === 'ios');
      const result: Record<string, string> = {};
      for (const [name, cookie] of Object.entries(value)) {
        result[name] = cookie.value;
      }
      return result;
    } catch {
      return {};
    }
  }, []);

  const cookie = useCallback(
    async (name: string) => {
      const all = await cookies();
      return all[name];
    },
    [cookies]
  );

  const refreshSession = useCallback(
    () =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          loadWaiters.current = loadWaiters.current.filter((item) => item !== done);
          resolve();
        }, 20_000);
        const done = () => {
          clearTimeout(timer);
          loadWaiters.current = loadWaiters.current.filter((item) => item !== done);
          resolve();
        };
        loadWaiters.current.push(done);
        const next = `${ORIGIN}/web/shelf?t=${Date.now()}`;
        if (source.current === next) {
          webview.current?.reload();
        } else {
          source.current = next;
          setUri(next);
        }
      }),
    []
  );

  const startLogin = useCallback(
    () =>
      new Promise<void>((resolve) => {
        loginDetected.current = false;
        onQr(null, false);
        const timer = setTimeout(() => {
          loadWaiters.current = loadWaiters.current.filter((item) => item !== done);
          resolve();
        }, 20_000);
        const done = () => {
          clearTimeout(timer);
          loadWaiters.current = loadWaiters.current.filter((item) => item !== done);
          resolve();
        };
        loadWaiters.current.push(done);
        const next = `${ORIGIN}/?t=${Date.now()}#login`;
        source.current = next;
        setUri(next);
      }),
    [onQr]
  );

  const refreshLoginQr = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        if (!ready.current || !webview.current) {
          resolve(false);
          return;
        }
        const id = `refresh-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const timer = setTimeout(() => settle(id, true, false), 6_000);
        pending.current.set(id, { resolve, reject: () => resolve(false), timer });
        webview.current.injectJavaScript(
          `try { window.__pagehoundRefreshLoginQr(${JSON.stringify(id)}); } catch (error) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'login-refresh', id: ${JSON.stringify(
            id
          )}, ok: false })); } true;`
        );
      }),
    [settle]
  );

  const loadShelf = useCallback(() => {
    const next = `${ORIGIN}/web/shelf?t=${Date.now()}`;
    source.current = next;
    setUri(next);
  }, []);

  const loadLoginPage = useCallback(
    () =>
      new Promise<void>((resolve) => {
        if (source.current.startsWith(`${ORIGIN}/robots.txt`)) {
          setTimeout(resolve, 200);
          return;
        }
        const timer = setTimeout(() => {
          loadWaiters.current = loadWaiters.current.filter((item) => item !== done);
          resolve();
        }, 12_000);
        const done = () => {
          clearTimeout(timer);
          loadWaiters.current = loadWaiters.current.filter((item) => item !== done);
          // onLoadEnd injects the bridge runtime; give the WebView a moment to
          // evaluate it before the login flow starts using __pagehoundRequest.
          setTimeout(resolve, 900);
        };
        loadWaiters.current.push(done);
        const next = `${ORIGIN}/robots.txt?t=${Date.now()}`;
        source.current = next;
        setUri(next);
      }),
    []
  );

  const reload = useCallback(() => {
    webview.current?.reload();
  }, []);

  const upscaleQr = useCallback(
    (dataUrl: string, size = 720) =>
      new Promise<string>((resolve, reject) => {
        if (!ready.current || !webview.current) {
          reject(new BridgeError('微信读书网页还没准备好'));
          return;
        }
        const id = `qr-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const timer = setTimeout(() => settle(id, false, new BridgeError('二维码处理超时')), QR_TIMEOUT);
        pending.current.set(id, { resolve, reject, timer });
        webview.current.injectJavaScript(
          `try { window.__pagehoundUpscale(${JSON.stringify(id)}, ${JSON.stringify(
            dataUrl
          )}, ${size}); } catch (error) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'rpc-error', id: ${JSON.stringify(
            id
          )}, message: String(error && error.message || error) })); } true;`
        );
      }),
    [settle]
  );

  const clientSettle = useCallback((id: string, ok: boolean, value: any) => {
    const item = clientPending.current.get(id);
    if (!item) return;
    clearTimeout(item.timer);
    clientPending.current.delete(id);
    if (ok) item.resolve(value);
    else item.reject(value instanceof Error ? value : new Error(String(value)));
  }, []);

  const clientRequest = useCallback(
    (
      path: string,
      body: unknown,
      auth?: { vid: string; skey: string; accessToken?: string },
      method: 'GET' | 'POST' = 'POST'
    ) =>
      new Promise<BridgeResponse>((resolve, reject) => {
        if (!clientReady.current || !clientWebview.current) {
          reject(new BridgeError('微信读书客户端页面还没准备好'));
          return;
        }
        const id = `client-${Date.now()}-${Math.random()
          .toString(16)
          .slice(2)}`;
        const timer = setTimeout(() => {
          clientPending.current.delete(id);
          reject(new BridgeError('客户端请求超时'));
        }, 20_000);
        clientPending.current.set(id, { resolve, reject, timer });
        const payload = JSON.stringify({ id, path, body, auth, method })
          .replace(/\u2028/g, '\\u2028')
          .replace(/\u2029/g, '\\u2029');
        clientWebview.current.injectJavaScript(
          `${CLIENT_RUNTIME}\ntry { window.__pagehoundClientRequest(${payload}); } catch (error) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'client-error', id: ${JSON.stringify(
            id
          )}, message: String(error && error.message || error) })); } true;`
        );
      }),
    []
  );


  useImperativeHandle(
    ref,
    () => ({
      request,
      clientRequest,
      cookie,
      cookies,
      refreshSession,
      loadLoginPage,
      startLogin,
      refreshLoginQr,
      loadShelf,
      reload,
      upscaleQr,
      isReady: () => ready.current,
    }),
    [clientRequest, cookie, cookies, loadLoginPage, loadShelf, refreshLoginQr, refreshSession, reload, request, startLogin, upscaleQr]
  );



  useEffect(
    () => () => {
      for (const item of pending.current.values()) {
        clearTimeout(item.timer);
        item.reject(new BridgeError('页面已关闭'));
      }
      pending.current.clear();
      for (const item of clientPending.current.values()) {
        clearTimeout(item.timer);
        item.reject(new BridgeError('客户端页面已关闭'));
      }
      clientPending.current.clear();
    },
    []
  );

  const onMessage = (event: WebViewMessageEvent) => {
    let payload: any;
    try {
      payload = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (payload?.type === 'rpc') {
      settle(payload.id, true, { status: Number(payload.status) || 0, text: String(payload.text ?? '') });
    } else if (payload?.type === 'rpc-error') {
      settle(payload.id, false, new BridgeError(String(payload.message ?? '请求失败')));
    } else if (payload?.type === 'qr-data') {
      settle(payload.id, true, String(payload.data ?? ''));
    } else if (payload?.type === 'qr') {
      onQr(
        typeof payload.data === 'string' ? payload.data : null,
        Boolean(payload.expired)
      );
    } else if (payload?.type === 'login-refresh') {
      settle(payload.id, true, Boolean(payload.ok));
    } else if (payload?.type === 'qr-clear') {
      onQr(null, false);
    } else if (payload?.type === 'login-cookie') {
      if (!loginDetected.current) {
        loginDetected.current = true;
        onLoginDetected();
      }
    } else if (payload?.type === 'login-uid') {
      onLoginUid(String(payload.uid ?? ''));
    } else if (payload?.type === 'login-poll') {
      onLoginPoll({
        succeed: Boolean(payload.succeed),
        logicCode: payload.logicCode ? String(payload.logicCode) : undefined,
        errcode: payload.errcode ? String(payload.errcode) : undefined,
        errmsg: payload.errmsg ? String(payload.errmsg) : undefined,
      });
    }
  };

  const onClientMessage = (event: WebViewMessageEvent) => {
    let payload: any;
    try {
      payload = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (payload?.type === 'client-rpc') {
      clientSettle(payload.id, true, {
        status: Number(payload.status) || 0,
        text: String(payload.text ?? ''),
      });
    } else if (payload?.type === 'client-error') {
      clientSettle(
        payload.id,
        false,
        new BridgeError(String(payload.message ?? '请求失败'))
      );
    }
  };

  const onClientLoadEnd = () => {
    clientReady.current = true;
    clientWebview.current?.injectJavaScript(CLIENT_RUNTIME);
  };

  const onLoadEnd = () => {
    ready.current = true;
    webview.current?.injectJavaScript(RUNTIME);
    onReady();
    const waiters = loadWaiters.current;
    loadWaiters.current = [];
    for (const waiter of waiters) waiter();
  };

  const onShouldStartLoadWithRequest = (request: { url: string }) => {
    if (request.url.startsWith('http://')) return false;
    return true;
  };

  const onNavigation = (_event: WebViewNavigation) => {
    // The page URL changes after the scan; cookie polling is authoritative.
  };

  return (
    <View pointerEvents="none" style={styles.host}>
      <WebView
        ref={webview}
        source={{ uri }}
        style={styles.webview}
        userAgent={UA}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        cacheEnabled
        originWhitelist={['https://*', 'about:blank']}
        injectedJavaScript={RUNTIME}
        injectedJavaScriptBeforeContentLoaded={LOGIN_CAPTURE}
        onMessage={onMessage}
        onLoadEnd={onLoadEnd}
        onNavigationStateChange={onNavigation}
        onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
        setSupportMultipleWindows={false}
        mixedContentMode="compatibility"
        androidLayerType="hardware"
        allowsBackForwardNavigationGestures={false}
        onError={() => {
          ready.current = false;
        }}
      />
      <WebView
        ref={clientWebview}
        source={clientSource.current}
        style={styles.clientWebview}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        originWhitelist={['https://*']}
        injectedJavaScript={CLIENT_RUNTIME}
        onMessage={onClientMessage}
        onLoadEnd={onClientLoadEnd}
        onError={() => {
          clientReady.current = false;
        }}
        setSupportMultipleWindows={false}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: -1,
    opacity: 0.01,
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  clientWebview: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
    opacity: 0.01,
    backgroundColor: 'transparent',
  },
});

export default WebViewHost;
