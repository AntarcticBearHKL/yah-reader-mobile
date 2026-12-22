import CookieManager from '@preeternal/react-native-cookie-manager';
import * as FileSystem from 'expo-file-system/legacy';
import * as Font from 'expo-font';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import WebViewHost from '@/components/WebViewHost';
import type { WebViewHostHandle } from '@/lib/bridge';
import { ORIGIN } from '@/lib/constants';
import { dbDelete, dbDeletePrefix, dbGet, dbKeys, dbSet } from '@/lib/db';
import {
  getImportMeta,
  importBookText,
  readImportedChapterBlocks,
  removeImport as removeImportFile,
} from '@/lib/import';
import { deleteFontFile } from '@/lib/googleFonts';
import { startLoginKeepAlive, stopLoginKeepAlive } from '@/lib/keepAlive';
import { setBackgroundTask } from '@/lib/backgroundWork';
import {
  AgentRunner,
  type AgentDownloadResult,
  type AgentDownloadStatusResult,
  type AgentSummaryProgressResult,
  type AgentSummaryResult,
} from '@/lib/agent';
import { downloadedChapterUids } from '@/lib/chapterCache';
import { CHAPTER_PARSE_VERSION } from '@/lib/chapter';
import { cacheChapterImages } from '@/lib/imageCache';
import { LlmError } from '@/lib/llm';
import { isSummaryTarget, segmentChapter } from '@/lib/segment';
import {
  summarizeBlocksWithLlm,
  summarizeChapterWithLlm,
  type BlockSummaryDraft,
} from '@/lib/summary';
import {
  addUsage,
  readBookUsage,
  type BookUsage,
  type UsageScope,
} from '@/lib/usage';
import type { QrLoginPoll, QrLoginSession } from '@/lib/qrLogin';
import {
  checkQrLoginOnce,
  checkQrLoginViaHost,
  createQrLogin,
  fetchApiKeyWithToken,
  logQrLogin,
  saveClientAuthCookies,
  saveQrLoginCookies,
} from '@/lib/qrLogin';
import type { ReadingTimePosition, WereadClient } from '@/lib/weread';
import { WereadClient as Weread } from '@/lib/weread';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  settingsView,
} from '@/lib/settings';
import type {
  AgentMessage,
  AgentState,
  AiSummaryState,
  AppSettings,
  BlockSummary,
  Book,
  AiBookState,
  BookDetail,
  BookDownloadState,
  Chapter,
  ChatHistoryEntry,
  ChapterBlock,
  ChapterContent,
  ChapterSummary,
  CustomFont,
  ImportedBookMeta,
  Notebook,
  ReadingStats,
  ReadingStatsMode,
  SettingsPatch,
  SettingsView,
  ShelfSnapshot,
  WeReadStatus,
} from '@/types';

const WEREAD_KEY = 'pagehound.weread.key';
const LLM_KEY = 'pagehound.llm.key';
const LLM_DEFAULT_APPLIED_KEY = 'pagehound.llm.default-applied';
const CLIENT_WEB_LINKED_KEY = 'pagehound.weread.clientWebLinked';

/**
 * Older builds injected the whole OpenCode credential JSON blob
 * (`{"type":"key","key":"oc_..."}`) as the API key. Accept both shapes and
 * migrate the stored key to the bare token so upgraded installs work.
 */
function normalizeLlmKey(raw: string | null | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  if (value.startsWith('{')) {
    try {
      const parsed = JSON.parse(value) as { key?: unknown; apiKey?: unknown };
      const token =
        typeof parsed.key === 'string'
          ? parsed.key.trim()
          : typeof parsed.apiKey === 'string'
            ? parsed.apiKey.trim()
            : '';
      if (token) return token;
    } catch {
      // Not a JSON credential blob; use the raw value.
    }
  }
  return value;
}

const DEFAULT_LLM_KEY = normalizeLlmKey(
  process.env.EXPO_PUBLIC_LLM_API_KEY
);
const COOKIE_URL = 'https://weread.qq.com/';
const PENDING_LOGIN_KEY = 'pagehound.weread.pending-login';
const PENDING_LOGIN_TTL = 4 * 60_000;

interface PendingLogin {
  uid: string;
  fingerprint: string;
  confirmUrl: string;
  createdAt: number;
  savedAt?: number;
}

async function savePendingLogin(pending: PendingLogin) {
  await SecureStore.setItemAsync(PENDING_LOGIN_KEY, JSON.stringify(pending)).catch(
    () => undefined
  );
}

async function readPendingLogin(): Promise<PendingLogin | undefined> {
  try {
    const raw = await SecureStore.getItemAsync(PENDING_LOGIN_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as PendingLogin;
    if (
      typeof parsed.uid !== 'string' ||
      typeof parsed.fingerprint !== 'string' ||
      typeof parsed.confirmUrl !== 'string' ||
      Date.now() - parsed.createdAt > PENDING_LOGIN_TTL
    ) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

async function clearPendingLogin() {
  await SecureStore.deleteItemAsync(PENDING_LOGIN_KEY).catch(() => undefined);
}

async function markPendingLoginSaved() {
  const pending = await readPendingLogin();
  if (!pending) return;
  await savePendingLogin({ ...pending, savedAt: Date.now() });
}

async function importDevelopmentState(): Promise<void> {
  if (!__DEV__ || !FileSystem.documentDirectory) return;
  const path = `${FileSystem.documentDirectory}pagehound-debug.json`;
  try {
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return;
    const raw = await FileSystem.readAsStringAsync(path);
    const data = JSON.parse(raw) as {
      wereadKey?: string;
      llmKey?: string;
      profile?: Profile;
      cookies?: Array<{
        name: string;
        value: string;
        domain?: string;
        path?: string;
        secure?: boolean;
        httpOnly?: boolean;
        expirationDate?: number;
      }>;
    };
    if (data.wereadKey) await SecureStore.setItemAsync(WEREAD_KEY, data.wereadKey);
    if (data.llmKey) await SecureStore.setItemAsync(LLM_KEY, data.llmKey);
    if (data.profile) await dbSet('profile', data.profile);
    for (const cookie of data.cookies ?? []) {
      await CookieManager.set(COOKIE_URL, {
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain ?? '.weread.qq.com',
        path: cookie.path ?? '/',
        secure: cookie.secure ?? false,
        httpOnly: cookie.httpOnly ?? false,
        ...(cookie.expirationDate
          ? { expires: new Date(cookie.expirationDate * 1000).toISOString() }
          : {}),
      }).catch(() => undefined);
    }
    await CookieManager.flush().catch(() => undefined);
    await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => undefined);
  } catch {
    // Debug import is best-effort.
  }
}

const EMPTY_AGENT: AgentState = {
  running: false,
  phase: 'idle',
  messages: [],
};

const CHAT_MESSAGES_KEY = 'messages:chat';
const CHAT_HISTORY_KEY = 'chat:history';
const CHAT_HISTORY_LIMIT = 100;

function compactMessageForStorage(message: AgentMessage): AgentMessage {
  const debug = message.debug;
  if (!debug) {
    return message.pending ? { ...message, pending: false } : message;
  }
  return {
    ...message,
    pending: false,
    debug: {
      ...debug,
      systemPrompt: '',
      userMessage: '',
      userMessageTruncated: false,
      tools: [],
      steps: debug.steps.map((step) => ({
        ...step,
        messages: [],
        calls: step.calls.map((call) => ({ ...call })),
      })),
    },
  };
}

function reviveAgentMessages(messages: AgentMessage[]): AgentMessage[] {
  return messages.map((message) => {
    if (!message.debug) {
      return message.pending ? { ...message, pending: false } : message;
    }
    let changed = false;
    const steps = message.debug.steps.map((step) => ({
      ...step,
      calls: step.calls.map((call) => {
        if (call.status !== 'running') return call;
        changed = true;
        return {
          ...call,
          status: 'error' as const,
          error: call.error ?? '上次工具执行被中断（App 被关闭或重启）',
        };
      }),
    }));
    const tools = message.tools?.map((call) => {
      if (call.status !== 'running') return call;
      changed = true;
      return {
        ...call,
        status: 'error' as const,
        detail: call.detail ?? '上次工具执行被中断（App 被关闭或重启）',
      };
    });
    if (!changed && !message.pending) return message;
    return {
      ...message,
      pending: false,
      debug: { ...message.debug, steps },
      ...(tools ? { tools } : {}),
    };
  });
}

function archiveChatMessages(messages: AgentMessage[]): ChatHistoryEntry | null {
  const cleaned = messages
    .filter((message) => !message.pending && message.content.trim())
    .map((message) => compactMessageForStorage({ ...message, pending: false }));
  if (!cleaned.length) return null;
  const firstUser = cleaned.find((message) => message.role === 'user');
  const titleSource = (firstUser?.content ?? cleaned[0].content)
    .replace(/\s+/g, ' ')
    .trim();
  const createdAt = cleaned[0].createdAt || Date.now();
  const updatedAt = cleaned[cleaned.length - 1].createdAt || Date.now();
  return {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: titleSource.slice(0, 40) || '新对话',
    messages: cleaned.slice(-80),
    createdAt,
    updatedAt,
  };
}

interface Profile {
  vid?: string;
  nickname?: string;
  avatar?: string;
}

type LoginStage = 'idle' | 'loading' | 'waiting' | 'otp' | 'expired' | 'error';
type LoginMode = 'web' | 'native' | 'session';

interface AppContextValue {
  checking: boolean;
  loginBusy: boolean;
  status: WeReadStatus;
  showLogin: boolean;
  searchOpen: boolean;
  setSearchOpen(open: boolean): void;
  qrData: string | null;
  qrExpired: boolean;
  webLoginDetected: boolean;
  loginState: LoginStage;
  loginMode: LoginMode;
  loginError?: string;
  loginDebug: string[];
  settings: SettingsView;
  shelf: ShelfSnapshot | null;
  loadingShelf: boolean;
  notebooks: Notebook[];
  loadingNotebooks: boolean;
  detail: BookDetail | null;
  detailLoading: boolean;
  selectedBookId?: string;
  stats: ReadingStats | null;
  loadingStats: boolean;
  agent: AgentState;
  agentOpen: boolean;
  agentBook?: Book;
  customFonts: CustomFont[];
  readingSync: {
    state: 'idle' | 'syncing' | 'ok' | 'error';
    at?: number;
    message?: string;
  };
  downloads: BookDownloadState[];
  aiSummary: AiSummaryState;
  usageVersion: number;
  getBookUsage(bookId: string): Promise<BookUsage>;
  startAiSummary(
    bookId: string,
    startChapterUid: number,
    chapterCount: number,
    maxBlocks: number,
    regenerate?: boolean
  ): Promise<void>;
  summarizeBook(bookId: string, regenerate?: boolean): Promise<string | undefined>;
  cancelAiSummary(): void;
  login(): void;
  webLogin(): void;
  refreshQr(): Promise<void>;
  logLogin(message: string): void;
  markLoginQrSaved(): Promise<void>;
  checkLoginNow(): void;
  checkLoginStatus(): Promise<void>;
  checkWebLogin(): Promise<void>;
  checkSessionLogin(): Promise<void>;
  submitLoginOtp(code: string): Promise<void>;
  prepareQr(data: string): Promise<string>;
  logout(): Promise<void>;
  relogin(): void;
  refreshShelf(): Promise<void>;
  refreshNotebooks(): Promise<void>;
  removeFromShelf(bookId: string): Promise<void>;
  loadBook(bookId: string, force?: boolean, full?: boolean): Promise<BookDetail | null>;
  getChapter(bookId: string, chapterUid: number, readerLink?: string): Promise<ChapterContent>;
  downloadBook(bookId: string): Promise<void>;
  cancelDownloads(): void;
  updateReadingProgress(bookId: string, chapterUid: number): void;
  reportReadingTime(
    bookId: string,
    seconds: number,
    fallback?: ReadingTimePosition
  ): Promise<boolean>;
  importBook(bookId: string, title?: string): Promise<ImportedBookMeta | null>;
  removeImport(bookId: string): Promise<void>;
  updateSettings(patch: SettingsPatch): Promise<SettingsView>;
  clearLlmKey(): Promise<void>;
  refreshWereadKey(): Promise<void>;
  loadStats(mode?: ReadingStatsMode): Promise<void>;
  addCustomFont(font: CustomFont): Promise<void>;
  removeCustomFont(key: string): Promise<void>;
  applyCustomFont(key: string): Promise<void>;
  openAgent(): Promise<void>;
  selectAgentBook(bookId: string): Promise<void>;
  closeAgent(): void;
  ask(question: string, surface?: string): Promise<void>;
  startCoReading(): Promise<void>;
  clearChat(): Promise<void>;
  chatHistory: ChatHistoryEntry[];
  refreshChatHistory(): Promise<void>;
  newChat(): Promise<void>;
  openChatHistory(id: string): Promise<void>;
  deleteChatHistoryEntry(id: string): Promise<void>;
  requestClientQr(): Promise<{ uuid: string; qrDataUrl: string }>;
  pollClientQr(
    uuid: string,
    last?: number
  ): Promise<{ status: 'waiting' | 'scanned' | 'confirmed'; code?: string }>;
  exchangeClientLogin(code: string): Promise<void>;
  completeClientLogin(): Promise<boolean>;
  clearAllData(): Promise<void>;
  clientWriteEnabled: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

function mergeMessage(list: AgentMessage[], message: AgentMessage): AgentMessage[] {
  return [...list.filter((item) => item.id !== message.id), message]
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-80);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SUMMARY_CONCURRENCY = 6;
const SUMMARY_BATCH_SIZE = 8;
const SUMMARY_CANCELLED = Symbol('summary-cancelled');
const MAX_DOWNLOAD_CONCURRENCY = 4;
const CHAPTER_DOWNLOAD_WORKERS = 6;
const CHAPTER_DOWNLOAD_RETRIES = 2;

type DownloadJob = {
  bookId: string;
  title: string;
  done: number;
  total: number;
  status: BookDownloadState['status'];
  error?: string;
  pending: Chapter[];
  chapters: Chapter[];
  readerLink?: string;
  active: boolean;
};

type SummaryQueueEntry = {
  bookId: string;
  title: string;
  chapterCount: number;
  firstChapterUid: number;
  regenerate: boolean;
  waitingDownload: boolean;
  addedAt: number;
};

function createLimiter(max: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const acquire = () =>
    new Promise<void>((resolve) => {
      if (active < max) {
        active += 1;
        resolve();
      } else {
        queue.push(resolve);
      }
    });
  const release = () => {
    const next = queue.shift();
    if (next) next();
    else active -= 1;
  };
  return async function limit<T>(work: () => Promise<T>): Promise<T> {
    await acquire();
    try {
      return await work();
    } finally {
      release();
    }
  };
}

async function retry<T>(work: () => Promise<T>, count: number, wait: number): Promise<T | undefined> {
  let lastError: unknown;
  for (let index = 0; index < count; index += 1) {
    try {
      return await work();
    } catch (error) {
      lastError = error;
      await delay(wait);
    }
  }
  if (lastError) return undefined;
  return undefined;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms)),
  ]);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const hostRef = useRef<WebViewHostHandle>(null);
  const webReadyRef = useRef(false);
  const initializedRef = useRef(false);
  const bootstrappedRef = useRef(false);
  const finishingRef = useRef(false);
  const finishRef = useRef<(prefetchedKey?: string) => Promise<void>>(async () => undefined);

  const wereadKeyRef = useRef<string | undefined>(undefined);
  const llmKeyRef = useRef<string | undefined>(undefined);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const statusRef = useRef<WeReadStatus>({ loggedIn: false, hasApiKey: false });
  const clientWebLinkedRef = useRef(false);
  const shelfRef = useRef<ShelfSnapshot | null>(null);
  const notebooksRef = useRef<Notebook[]>([]);
  const detailRef = useRef<BookDetail | null>(null);
  const agentRef = useRef<AgentState>(EMPTY_AGENT);
  const selectedBookIdRef = useRef<string | undefined>(undefined);
  const agentBookIdRef = useRef<string | undefined>(undefined);
  const customFontsRef = useRef<CustomFont[]>([]);
  const loginGenerationRef = useRef(0);
  const loginStartingRef = useRef(false);
  const loginUidRef = useRef<string | undefined>(undefined);
  const loginFingerprintRef = useRef('');
  const loginWebUidRef = useRef('');
  const webLoginActiveRef = useRef(false);
  const qrAcceptRef = useRef(false);
  const qrReceivedRef = useRef(false);
  const qrKeyRef = useRef('');
  const qrTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const qrExpiryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const webLoginDetectedRef = useRef(false);
  const lastLoginPollRef = useRef('');
  const completeLoginRef = useRef<(result: QrLoginPoll) => Promise<void>>(async () => undefined);

  const [checking, setChecking] = useState(true);
  const [webMounted, setWebMounted] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [status, setStatusState] = useState<WeReadStatus>({ loggedIn: false, hasApiKey: false });
  const [showLogin, setShowLogin] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [qrData, setQrData] = useState<string | null>(null);
  const [qrExpired, setQrExpired] = useState(false);
  const [webLoginDetected, setWebLoginDetected] = useState(false);
  const [loginState, setLoginState] = useState<LoginStage>('idle');
  const [loginMode, setLoginMode] = useState<LoginMode>('session');
  const loginModeRef = useRef<LoginMode>(loginMode);
  loginModeRef.current = loginMode;
  const [loginError, setLoginError] = useState<string | undefined>(undefined);
  const [loginDebug, setLoginDebug] = useState<string[]>([]);
  const appendLoginDebug = useCallback((line: string) => {
    const stamp = new Date().toLocaleTimeString();
    setLoginDebug((previous) => [...previous.slice(-29), `${stamp} ${line}`]);
  }, []);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [wereadKey, setWereadKey] = useState<string | undefined>(undefined);
  const [llmKey, setLlmKey] = useState<string | undefined>(undefined);
  const [shelf, setShelfState] = useState<ShelfSnapshot | null>(null);
  const [loadingShelf, setLoadingShelf] = useState(true);
  const [notebooks, setNotebooksState] = useState<Notebook[]>([]);
  const [loadingNotebooks, setLoadingNotebooks] = useState(true);
  const [detail, setDetailState] = useState<BookDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState<string | undefined>(undefined);
  const [stats, setStats] = useState<ReadingStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [downloads, setDownloads] = useState<BookDownloadState[]>([]);
  const [aiSummary, setAiSummaryState] = useState<AiSummaryState>({
    running: false,
    totalChapters: 0,
    doneChapters: 0,
    totalBlocks: 0,
    doneBlocks: 0,
    failedBlocks: 0,
  });
  const aiSummaryRef = useRef<AiSummaryState>(aiSummary);
  const setAiSummary = useCallback(
    (
      update:
        | AiSummaryState
        | ((previous: AiSummaryState) => AiSummaryState)
    ) => {
      const next =
        typeof update === 'function'
          ? (update as (previous: AiSummaryState) => AiSummaryState)(
              aiSummaryRef.current
            )
          : update;
      aiSummaryRef.current = next;
      setAiSummaryState(next);
    },
    []
  );
  const [usageVersion, setUsageVersion] = useState(0);
  const aiRunningRef = useRef(false);
  const aiCancelRef = useRef(false);
  const summaryQueueRef = useRef<SummaryQueueEntry[]>([]);
  const summaryPumpRunningRef = useRef(false);
  const pumpSummaryQueueRef = useRef<() => void>(() => undefined);
  const summaryErrorsRef = useRef(
    new Map<string, { title: string; error: string; at: number }>()
  );
  const [agent, setAgentState] = useState<AgentState>(EMPTY_AGENT);
  const [chatHistory, setChatHistory] = useState<ChatHistoryEntry[]>([]);
  const [agentOpen, setAgentOpen] = useState(false);
  const [clientWriteEnabled, setClientWriteEnabled] = useState(false);
  const [customFonts, setCustomFontsState] = useState<CustomFont[]>([]);
  const [readingSync, setReadingSync] = useState<{
    state: 'idle' | 'syncing' | 'ok' | 'error';
    at?: number;
    message?: string;
  }>({ state: 'idle' });

  const setStatus = useCallback((value: WeReadStatus | ((previous: WeReadStatus) => WeReadStatus)) => {
    setStatusState((previous) => {
      const next = typeof value === 'function' ? value(previous) : value;
      statusRef.current = next;
      return next;
    });
  }, []);

  const setShelf = useCallback((value: ShelfSnapshot | null) => {
    shelfRef.current = value;
    setShelfState(value);
  }, []);

  const setNotebooks = useCallback((value: Notebook[]) => {
    notebooksRef.current = value;
    setNotebooksState(value);
  }, []);

  const setDetail = useCallback((value: BookDetail | null) => {
    detailRef.current = value;
    setDetailState(value);
  }, []);

  const recordUsage = useCallback(
    async (scope: UsageScope, bookId: string, usage: unknown) => {
      const next = await addUsage(scope, bookId, usage);
      if (next) setUsageVersion((value) => value + 1);
      return next;
    },
    []
  );

  const getBookUsage = useCallback(
    (bookId: string) => readBookUsage(bookId),
    []
  );

  const setAgent = useCallback((value: AgentState | ((previous: AgentState) => AgentState)) => {
    setAgentState((previous) => {
      const next = typeof value === 'function' ? value(previous) : value;
      agentRef.current = next;
      return next;
    });
  }, []);

  const setCustomFonts = useCallback((value: CustomFont[]) => {
    customFontsRef.current = value;
    setCustomFontsState(value);
  }, []);

  const weread = useMemo(
    () =>
      new Weread(
        () => hostRef.current,
        () => wereadKeyRef.current,
        {
          onClientAuthChange: (enabled) => setClientWriteEnabled(enabled),
          onClientCredentials: (auth) => {
            if (clientWebLinkedRef.current) {
              void saveClientAuthCookies(auth).catch(() => undefined);
            }
          },
        }
      ),
    []
  ) as WereadClient;
  const runner = useMemo(() => new AgentRunner(weread), [weread]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        clientWebLinkedRef.current =
          (await SecureStore.getItemAsync(CLIENT_WEB_LINKED_KEY).catch(
            () => null
          )) === '1';
        if (!alive) return;
        const auth = await weread.ensureFreshClientAuth();
        if (!alive) return;
        setClientWriteEnabled(Boolean(auth));
      } catch (error) {
        console.log(
          '[client-sync] failed',
          error instanceof Error ? error.message : String(error)
        );
        if (alive) {
          const has = await weread.hasClientAuth().catch(() => false);
          if (alive) setClientWriteEnabled(has);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [weread]);

  const shelfLoadingRef = useRef(false);
  const shelfGenerationRef = useRef(0);
  const notebooksLoadingRef = useRef(false);
  const bookPromisesRef = useRef(new Map<string, Promise<BookDetail | null>>());
  const chapterPromisesRef = useRef(new Map<string, Promise<ChapterContent>>());
  const downloadJobsRef = useRef(new Map<string, DownloadJob>());
  const downloadPendingRef = useRef(new Set<string>());
  const downloadRunningRef = useRef(0);
  const pumpDownloadsRef = useRef<() => void>(() => undefined);
  const downloadPublishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const statsLoadingRef = useRef<Set<string>>(new Set());

  const publishDownloadsNow = useCallback(() => {
    const jobs = [...downloadJobsRef.current.values()];
    setDownloads(
      jobs.map((job) => ({
        bookId: job.bookId,
        title: job.title,
        done: job.done,
        total: job.total,
        status: job.status,
        error: job.error,
      }))
    );

    const running = jobs.filter((job) => job.status === 'running');
    const queued = jobs.filter((job) => job.status === 'queued').length;
    if (!running.length) {
      void setBackgroundTask('download', null);
      return;
    }
    const detail = running
      .map((job) => `《${job.title.slice(0, 12)}》${job.done}/${job.total}`)
      .join(' · ');
    void setBackgroundTask('download', {
      title:
        running.length > 1
          ? `正在下载 ${running.length} 本`
          : `正在下载《${running[0].title}》`,
      text: queued ? `${detail} · 排队 ${queued} 本` : detail,
    });
  }, []);

  // Chapter completions arrive in bursts when downloads run in parallel; a
  // short trailing publish keeps the progress UI fresh without re-rendering
  // the whole app once per chapter.
  const publishDownloads = useCallback(() => {
    if (downloadPublishTimerRef.current) return;
    downloadPublishTimerRef.current = setTimeout(() => {
      downloadPublishTimerRef.current = null;
      publishDownloadsNow();
    }, 120);
  }, [publishDownloadsNow]);

  const cancelDownloads = useCallback(() => {
    for (const job of downloadJobsRef.current.values()) job.active = false;
    downloadJobsRef.current.clear();
    publishDownloads();
    void setBackgroundTask('download', null);
  }, [publishDownloads]);

  const clearSummaryQueue = useCallback(() => {
    summaryQueueRef.current = [];
    summaryErrorsRef.current.clear();
  }, []);

  const loadShelf = useCallback(
    async (force = false, silent = false) => {
      if (shelfLoadingRef.current && !force) return;
      const generation = ++shelfGenerationRef.current;
      shelfLoadingRef.current = true;
      if (!silent) setLoadingShelf(true);
      try {
        if (!force) {
          const cached = shelfRef.current ?? (await dbGet<ShelfSnapshot>('shelf'));
          if (cached) {
            setShelf(cached);
            if (
              Date.now() - cached.syncedAt < 5 * 60_000 &&
              cached.groups !== undefined
            ) {
              return;
            }
          }
        }
        let lastError: unknown;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const next = await weread.fetchShelfBest();
            if (generation !== shelfGenerationRef.current) return;
            setShelf(next);
            await dbSet('shelf', next);
            const nextStatus = { ...statusRef.current, lastSyncAt: next.syncedAt };
            setStatus(nextStatus);
            await dbSet('status', nextStatus);
            return;
          } catch (error) {
            lastError = error;
            if (attempt < 2) await delay(600 + attempt * 400);
          }
        }
        const shelfError =
          lastError instanceof Error ? lastError.message : String(lastError);
        console.log('[shelf] load failed', shelfError);
        if (
          /登录超时|用户不存在|鉴权失败|HTTP 401|网页错误 -(2010|2012|2013)/.test(
            shelfError
          )
        ) {
          setShowLogin(true);
          const host = hostRef.current;
          if (host) void host.loadLoginPage().catch(() => undefined);
        }
      } finally {
        if (generation === shelfGenerationRef.current) {
          shelfLoadingRef.current = false;
          setLoadingShelf(false);
        }
      }
    },
    [setShelf, setStatus, weread]
  );

  const loadNotebooks = useCallback(
    async (force = false) => {
      if (notebooksLoadingRef.current && !force) return;
      notebooksLoadingRef.current = true;
      setLoadingNotebooks(true);
      try {
        if (!force) {
          const cached = notebooksRef.current.length
            ? notebooksRef.current
            : (await dbGet<Notebook[]>('notebooks')) ?? [];
          if (cached.length) {
            setNotebooks(cached);
            return;
          }
        }
        let list: Notebook[] | undefined;
        let firstPage = false;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            list = await weread.fetchNotebooks((items) => {
              if (!items.length) return;
              setNotebooks(items);
              if (!firstPage) {
                firstPage = true;
                setLoadingNotebooks(false);
              }
            });
            break;
          } catch {
            if (attempt === 0) await delay(700);
          }
        }
        if (list) {
          setNotebooks(list);
          await dbSet('notebooks', list);
        }
      } finally {
        notebooksLoadingRef.current = false;
        setLoadingNotebooks(false);
      }
    },
    [setNotebooks, weread]
  );

  const removeFromShelf = useCallback(
    async (bookId: string) => {
      const cleanId = bookId.trim();
      if (!cleanId) return;
      await weread.removeBooksFromShelf([cleanId], { cleanup: false });
      const current = shelfRef.current;
      if (current) {
        const books = current.books.filter((book) => book.bookId !== cleanId);
        const removed = current.books.length - books.length;
        const next: ShelfSnapshot = {
          ...current,
          books,
          total:
            typeof current.total === 'number' && current.total >= removed
              ? current.total - removed
              : books.length,
          groups: current.groups?.map((group) => ({
            ...group,
            bookIds: group.bookIds.filter((id) => id !== cleanId),
          })),
        };
        setShelf(next);
        await dbSet('shelf', next);
      }
      void loadShelf(true, true);
    },
    [loadShelf, setShelf, weread]
  );

  const finishLogin = useCallback(async (prefetchedKey?: string) => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setLoginBusy(true);
    stopLoginKeepAlive();
    // The web cookies are authoritative. Enter the app and start loading the
    // shelf immediately, without waiting for the hidden WebView to navigate.
    const initialStatus: WeReadStatus = {
      ...statusRef.current,
      loggedIn: true,
      hasApiKey: Boolean(prefetchedKey ?? wereadKeyRef.current),
      lastSyncAt: shelfRef.current?.syncedAt,
    };
    setStatus(initialStatus);
    setShowLogin(false);
    setChecking(false);
    setQrData(null);
    setQrExpired(false);
    setWebLoginDetected(false);
    webLoginDetectedRef.current = false;
    qrAcceptRef.current = false;
    qrReceivedRef.current = false;
    if (qrTimeoutRef.current) {
      clearTimeout(qrTimeoutRef.current);
      qrTimeoutRef.current = undefined;
    }
    if (qrExpiryTimerRef.current) {
      clearTimeout(qrExpiryTimerRef.current);
      qrExpiryTimerRef.current = undefined;
    }
    void clearPendingLogin();
    appendLoginDebug('登录成功，开始加载书架');
    // Keep the page stable while the data requests run. Only navigate the
    // hidden WebView afterwards; navigating first was making the first shelf
    // request fail and left every page empty until a manual refresh.
    void (async () => {
      await Promise.all([loadShelf(true, false), loadNotebooks(true)]);
      appendLoginDebug('书架加载完成');
    })();
    void (async () => {
      try {
        appendLoginDebug('获取 API Key…');
        const key =
          prefetchedKey?.trim() ||
          (await withTimeout(retry(() => weread.getApiKey(), 2, 700), 4_000))?.trim();
        appendLoginDebug(
          key ? 'API Key 已获取' : 'API Key 未获取，使用网页 Cookie'
        );
        if (key) {
          await SecureStore.setItemAsync(WEREAD_KEY, key);
          wereadKeyRef.current = key;
          setWereadKey(key);
        }
        appendLoginDebug('获取用户资料…');
        const profile = (await withTimeout(
          weread.fetchProfile().catch(() => ({})),
          4_000
        )) as Profile | undefined;
        if (profile?.vid || profile?.nickname || profile?.avatar) {
          await dbSet('profile', profile);
        }
        const nextStatus: WeReadStatus = {
          ...statusRef.current,
          loggedIn: true,
          hasApiKey: Boolean(key ?? wereadKeyRef.current),
          ...(profile ?? {}),
          lastSyncAt: shelfRef.current?.syncedAt,
        };
        setStatus(nextStatus);
        await dbSet('status', nextStatus);
        appendLoginDebug(
          `登录完成${profile?.nickname ? `：${profile.nickname}` : ''}`
        );
        webLoginActiveRef.current = false;
      } finally {
        finishingRef.current = false;
        setLoginBusy(false);
      }
    })();
  }, [appendLoginDebug, loadNotebooks, loadShelf, setStatus, weread]);

  useEffect(() => {
    finishRef.current = finishLogin;
  }, [finishLogin]);

  const completeClientLogin = useCallback(async (): Promise<boolean> => {
    const auth = await weread.ensureFreshClientAuth();
    if (!auth) return false;
    await saveClientAuthCookies(auth).catch(() => undefined);
    try {
      await weread.fetchShelf();
    } catch (error) {
      console.log(
        '[client-login] web shelf failed',
        error instanceof Error ? error.message : String(error)
      );
      clientWebLinkedRef.current = false;
      await SecureStore.deleteItemAsync(CLIENT_WEB_LINKED_KEY).catch(
        () => undefined
      );
      await Promise.all(
        ['wr_vid', 'wr_skey', 'wr_rt', 'wr_fp', 'wr_ql'].map((name) =>
          CookieManager.clearByName(COOKIE_URL, name).catch(() => undefined)
        )
      );
      await CookieManager.flush().catch(() => undefined);
      setWebLoginDetected(false);
      webLoginDetectedRef.current = false;
      return false;
    }
    clientWebLinkedRef.current = true;
    await SecureStore.setItemAsync(CLIENT_WEB_LINKED_KEY, '1').catch(
      () => undefined
    );
    await finishLogin();
    return true;
  }, [finishLogin, weread]);

  const startQrLogin = useCallback(async (options?: { resume?: boolean }): Promise<string | undefined> => {
    const host = hostRef.current;
    if (!host) {
      setTimeout(() => {
        void startQrLogin(options);
      }, 600);
      return undefined;
    }
    if (loginStartingRef.current) return undefined;
    loginStartingRef.current = true;
    setLoginMode('native');
    const generation = ++loginGenerationRef.current;
    loginUidRef.current = undefined;
    setQrData(null);
    setLoginState('loading');
    setLoginError(undefined);
    setShowLogin(true);

    try {
      let session: (QrLoginSession & { fingerprint: string }) | undefined;
      if (options?.resume) {
        const pending = await readPendingLogin();
        if (pending?.savedAt) session = pending;
        if (session) void logQrLogin('resumed saved qr');
      }
      if (!session) {
        // Park the hidden WebView on a no-JS same-origin page so it cannot add
        // guest cookies while the native login session is being verified.
        await host.loadLoginPage().catch(() => undefined);
        session = await createQrLogin();
        if (generation !== loginGenerationRef.current) return undefined;
        await savePendingLogin({ ...session, createdAt: Date.now() });
        void logQrLogin('saved pending qr');
      }
      if (generation !== loginGenerationRef.current) return;
      loginUidRef.current = session.uid;
      loginFingerprintRef.current = session.fingerprint;
      setQrData(session.confirmUrl);
      setLoginState('waiting');
      setChecking(false);
      console.log('[qr-login] ready');
      void logQrLogin('qr ready');
      const confirmUrl = session.confirmUrl;

      let completed = false;
      const complete = async (result: QrLoginPoll) => {
        if (completed || generation !== loginGenerationRef.current) return;
        completed = true;
        setLoginState('waiting');
        void logQrLogin('complete start');
        try {
          const credentials = await saveQrLoginCookies(result, session.fingerprint);
          const apiKey = await fetchApiKeyWithToken(
            host,
            credentials.webLoginVid,
            credentials.accessToken
          );
          void logQrLogin(apiKey ? 'api key ready' : 'api key missing');
          if (generation !== loginGenerationRef.current) return;
          await finishRef.current(apiKey);
          if (generation === loginGenerationRef.current) {
            setLoginState('idle');
            setQrData(null);
          }
          await clearPendingLogin();
          void logQrLogin('complete done');
        } catch (error) {
          if (generation !== loginGenerationRef.current) return;
          completed = false;
          setLoginState('error');
          setLoginError(error instanceof Error ? error.message : '登录失败');
          void logQrLogin(
            `complete error ${error instanceof Error ? error.message : String(error)}`
          );
        }
      };
      completeLoginRef.current = complete;
      return confirmUrl;
    } catch (error) {
      if (generation !== loginGenerationRef.current) return;
      setChecking(false);
      setLoginState('error');
      setLoginError(error instanceof Error ? error.message : '无法获取登录二维码');
      console.log(
        '[qr-login] failed',
        error instanceof Error ? error.message : String(error)
      );
      void logQrLogin(
        `start error ${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      loginStartingRef.current = false;
    }
  }, []);

  const checkLoginStatus = useCallback(async () => {
    const uid = loginUidRef.current;
    const fingerprint = loginFingerprintRef.current;
    if (!uid || !fingerprint) {
      appendLoginDebug('没有二维码会话，请刷新二维码');
      return;
    }
    setLoginBusy(true);
    setLoginError(undefined);
    appendLoginDebug(
      `GET /api/auth/getLoginInfo uid=${uid.slice(0, 8)}… cookie=wr_fp(${fingerprint.length})`
    );
    try {
      const host = hostRef.current;
      if (!host) throw new Error('微信读书网页还没准备好');
      const result = await checkQrLoginViaHost(host, uid);
      appendLoginDebug(
        `HTTP ${result.status} ${result.text.replace(/\s+/g, ' ').slice(0, 500)}`
      );
      if (result.poll.succeed) {
        await completeLoginRef.current(result.poll);
        return;
      }
      if (result.poll.logicCode === 'NEED_OTP') {
        setLoginState('otp');
        setLoginError(undefined);
        return;
      }
      if (
        result.poll.logicCode === 'LOGIN_TIMEOUT' ||
        result.poll.logicCode === 'OTP_EXPIRED'
      ) {
        setLoginState('expired');
        setLoginError(
          result.poll.logicCode === 'OTP_EXPIRED' ? '验证码已过期' : '二维码已过期'
        );
        void clearPendingLogin();
        return;
      }
      if (result.status === 401) {
        setLoginState('expired');
        setLoginError('登录会话失效，请刷新二维码');
        void clearPendingLogin();
        return;
      }
      setLoginState('waiting');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendLoginDebug(`请求失败 ${message}`);
      setLoginError(message);
    } finally {
      setLoginBusy(false);
    }
  }, [appendLoginDebug]);

  const submitLoginOtp = useCallback(async (code: string) => {
    const uid = loginUidRef.current;
    const host = hostRef.current;
    const value = code.trim();
    if (!uid || !host) return;
    if (!/^\d{4}$/.test(value)) {
      setLoginError('请输入 4 位验证码');
      return;
    }
    setLoginBusy(true);
    setLoginError(undefined);
    appendLoginDebug(`GET /api/auth/getLoginInfo otp=${value}`);
    try {
      const result = await checkQrLoginViaHost(host, uid, value);
      const safe = result.poll.succeed
        ? 'succeed=true（已拿到登录凭证）'
        : result.text.replace(/\s+/g, ' ').slice(0, 500);
      appendLoginDebug(`HTTP ${result.status} ${safe}`);
      if (result.poll.succeed) {
        if (qrExpiryTimerRef.current) {
          clearTimeout(qrExpiryTimerRef.current);
          qrExpiryTimerRef.current = undefined;
        }
        const cookies = await host.cookies();
        await saveQrLoginCookies(result.poll, cookies.wr_fp ?? '');
        await finishRef.current();
        return;
      }
      if (
        result.poll.logicCode === 'OTP_NOT_MATCH' ||
        result.poll.logicCode === 'NEED_OTP'
      ) {
        setLoginState('otp');
        setLoginError('验证码不正确');
        return;
      }
      if (result.poll.logicCode === 'OTP_EXPIRED' || result.status === 401) {
        setLoginState('expired');
        setLoginError('验证码已过期，请重新获取二维码');
        return;
      }
      setLoginState('otp');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendLoginDebug(`验证失败 ${message}`);
      setLoginState('otp');
      setLoginError(message);
    } finally {
      setLoginBusy(false);
    }
  }, [appendLoginDebug]);

  const startWebLogin = useCallback((force = false) => {
    if (webLoginActiveRef.current && !force) return;
    webLoginActiveRef.current = true;
    qrAcceptRef.current = false;
    qrReceivedRef.current = false;
    qrKeyRef.current = '';
    webLoginDetectedRef.current = false;
    lastLoginPollRef.current = '';
    if (qrTimeoutRef.current) {
      clearTimeout(qrTimeoutRef.current);
      qrTimeoutRef.current = undefined;
    }
    if (qrExpiryTimerRef.current) {
      clearTimeout(qrExpiryTimerRef.current);
      qrExpiryTimerRef.current = undefined;
    }
    loginUidRef.current = undefined;
    setLoginMode('web');
    setQrData(null);
    setQrExpired(false);
    setWebLoginDetected(false);
    setLoginState('idle');
    setLoginError(undefined);
    setLoginDebug([]);
    setShowLogin(true);
    setChecking(false);
    stopLoginKeepAlive();
    // Park the hidden WebView on a harmless same-origin page. The login page
    // itself is loaded only when the user asks for a QR.
    const host = hostRef.current;
    if (host) {
      void host.loadLoginPage().catch(() => undefined);
    }
    appendLoginDebug('登录页已打开：点刷新或下载，才会生成新二维码');
  }, [appendLoginDebug]);

  const onWebQr = useCallback((data: string | null, expired: boolean) => {
    if (loginModeRef.current !== 'web') return;
    if (!qrAcceptRef.current) return;
    if (!data) {
      setQrData(null);
      return;
    }
    const key = `${data}|${expired ? 'expired' : 'live'}`;
    if (key === qrKeyRef.current) return;
    qrKeyRef.current = key;
    setQrData(data);
    setQrExpired(expired);
    if (qrTimeoutRef.current) {
      clearTimeout(qrTimeoutRef.current);
      qrTimeoutRef.current = undefined;
    }
    if (expired) {
      qrReceivedRef.current = true;
      setLoginState('expired');
      setLoginError('二维码已失效，点刷新重新获取');
      appendLoginDebug('官方登录页状态：二维码已失效');
      stopLoginKeepAlive();
      return;
    }
    qrReceivedRef.current = true;
    setLoginState('waiting');
    setLoginError(undefined);
    appendLoginDebug('新二维码已生成（约 60 秒内有效）');
  }, [appendLoginDebug]);

  const requestQr = useCallback(async () => {
    qrAcceptRef.current = false;
    qrReceivedRef.current = false;
    qrKeyRef.current = '';
    webLoginDetectedRef.current = false;
    lastLoginPollRef.current = '';
    if (qrTimeoutRef.current) {
      clearTimeout(qrTimeoutRef.current);
      qrTimeoutRef.current = undefined;
    }
    if (qrExpiryTimerRef.current) {
      clearTimeout(qrExpiryTimerRef.current);
      qrExpiryTimerRef.current = undefined;
    }
    loginUidRef.current = undefined;
    loginFingerprintRef.current = '';
    setQrData(null);
    setQrExpired(false);
    setWebLoginDetected(false);
    setLoginState('loading');
    setLoginError(undefined);
    setLoginMode('web');
    let host = hostRef.current;
    for (let attempt = 0; attempt < 20 && !host; attempt += 1) {
      await delay(150);
      host = hostRef.current;
    }
    if (!host) {
      setLoginState('error');
      setLoginError('微信读书网页还没准备好，请稍后再试');
      appendLoginDebug('刷新失败：微信读书网页还没准备好');
      return;
    }
    appendLoginDebug('重新加载官方登录页，生成新二维码');
    const keptAlive = await startLoginKeepAlive();
    appendLoginDebug(`后台保活：${keptAlive ? '已启动' : '不可用'}`);
    try {
      await host.startLogin();
      qrAcceptRef.current = true;
      appendLoginDebug('官方登录页已加载，等待二维码');
      qrTimeoutRef.current = setTimeout(() => {
        if (qrReceivedRef.current) return;
        stopLoginKeepAlive();
        setLoginState('error');
        setLoginError('二维码获取超时，请再点一次刷新');
        appendLoginDebug('二维码获取超时');
      }, 15_000);
    } catch (error) {
      stopLoginKeepAlive();
      setLoginState('error');
      setLoginError(error instanceof Error ? error.message : '刷新二维码失败');
      appendLoginDebug(
        `刷新失败：${error instanceof Error ? error.message : String(error)}`
      );
    }
  }, [appendLoginDebug]);

  const onWebLoginUid = useCallback((uid: string) => {
    if (!uid) return;
    loginWebUidRef.current = uid;
    appendLoginDebug(`捕获网页登录 UID：${uid.slice(0, 8)}…`);
  }, [appendLoginDebug]);

  const onWebLoginPoll = useCallback(
    (info: {
      succeed: boolean;
      logicCode?: string;
      errcode?: string;
      errmsg?: string;
    }) => {
      const key = `${info.succeed}|${info.logicCode ?? ''}|${info.errcode ?? ''}`;
      if (key === lastLoginPollRef.current) return;
      lastLoginPollRef.current = key;
      if (info.succeed) {
        appendLoginDebug('官方网页轮询：登录成功，等待 Cookie 写入');
        return;
      }
      if (info.logicCode === 'LOGIN_TIMEOUT') {
        appendLoginDebug('官方网页轮询：LOGIN_TIMEOUT（二维码已失效）');
        return;
      }
      if (info.logicCode === 'NEED_OTP') {
        appendLoginDebug('官方网页轮询：需要 4 位验证码');
        return;
      }
      if (info.logicCode) {
        appendLoginDebug(`官方网页轮询：${info.logicCode}`);
        return;
      }
      if (info.errcode) {
        appendLoginDebug(
          `官方网页轮询：errcode=${info.errcode} ${info.errmsg ?? ''}`.trim()
        );
        return;
      }
      appendLoginDebug('官方网页轮询：等待微信确认');
    },
    [appendLoginDebug]
  );

  const finishSessionLogin = useCallback(
    async (poll: QrLoginPoll) => {
      const host = hostRef.current;
      if (!host) throw new Error('微信读书网页还没准备好');
      if (qrExpiryTimerRef.current) {
        clearTimeout(qrExpiryTimerRef.current);
        qrExpiryTimerRef.current = undefined;
      }
      const cookies = await host.cookies();
      appendLoginDebug('微信读书已确认，写入登录 Cookie');
      await saveQrLoginCookies(poll, cookies.wr_fp ?? '');
      appendLoginDebug('登录 Cookie 已写入，完成登录');
      await finishRef.current();
      appendLoginDebug('登录流程结束');
    },
    [appendLoginDebug]
  );

  const checkSessionLogin = useCallback(async () => {
    const host = hostRef.current;
    const uid = loginUidRef.current;
    if (!host) {
      appendLoginDebug('错误：微信读书网页还没准备好');
      return;
    }
    if (!uid) {
      appendLoginDebug('错误：没有二维码会话，请刷新二维码');
      setLoginError('没有二维码会话，请刷新');
      return;
    }
    setLoginBusy(true);
    setLoginError(undefined);
    appendLoginDebug(`GET /api/auth/getLoginInfo uid=${uid.slice(0, 8)}…`);
    try {
      const result = await checkQrLoginViaHost(host, uid);
      const safe = result.poll.succeed
        ? 'succeed=true（已拿到登录凭证）'
        : result.text.replace(/\s+/g, ' ').slice(0, 500);
      appendLoginDebug(`HTTP ${result.status} ${safe}`);
      if (result.poll.succeed) {
        await finishSessionLogin(result.poll);
        return;
      }
      if (result.poll.logicCode === 'NEED_OTP') {
        setLoginState('otp');
        setLoginError(undefined);
        appendLoginDebug('需要输入微信里的 4 位验证码');
        return;
      }
      if (
        result.poll.logicCode === 'LOGIN_TIMEOUT' ||
        result.poll.logicCode === 'OTP_EXPIRED'
      ) {
        setQrExpired(true);
        setLoginState('expired');
        setLoginError('二维码已失效，请重新获取');
        appendLoginDebug(`微信读书返回 ${result.poll.logicCode}`);
        return;
      }
      if (result.status === 401) {
        setQrExpired(true);
        setLoginState('expired');
        setLoginError('二维码已失效，请重新获取');
        appendLoginDebug('查询返回 401，二维码已失效');
        return;
      }
      setLoginState('waiting');
      setLoginError('还没确认：请确认微信里已点“确认登录”，然后再点一次');
      appendLoginDebug('查询未返回成功：还没确认');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendLoginDebug(`查询失败：${message}`);
      setLoginError('还没确认或网络超时，请确认后再点一次');
    } finally {
      setLoginBusy(false);
    }
  }, [appendLoginDebug, finishSessionLogin]);

  const checkWebLogin = useCallback(async () => {
    const host = hostRef.current;
    if (!host) {
      appendLoginDebug('错误：微信读书网页还没准备好');
      return;
    }
    setLoginBusy(true);
    setLoginError(undefined);
    appendLoginDebug('点击检查登录：读取官方网页写入的 Cookie');
    try {
      let all = await host.cookies();
      appendLoginDebug(
        `Cookie：wr_vid=${all.wr_vid ? '有' : '无'}，wr_skey=${
          all.wr_skey ? '有' : '无'
        }，wr_rt=${all.wr_rt ? '有' : '无'}，wr_fp=${all.wr_fp ? '有' : '无'}`
      );
      let loggedIn = Boolean(all.wr_vid && (all.wr_skey || all.wr_rt));
      if (!loggedIn) {
        appendLoginDebug(
          webLoginDetectedRef.current
            ? '网页已提示确认登录，等待 Cookie 写入后再读一次'
            : '暂未读到登录 Cookie，等待 800ms 后重读一次'
        );
        await delay(800);
        all = await host.cookies();
        loggedIn = Boolean(all.wr_vid && (all.wr_skey || all.wr_rt));
        appendLoginDebug(
          `重读 Cookie：wr_vid=${all.wr_vid ? '有' : '无'}，wr_skey=${
            all.wr_skey ? '有' : '无'
          }`
        );
      }
      if (!loggedIn) {
        appendLoginDebug(
          qrExpired
            ? '二维码已失效，网页没有写入登录 Cookie。点下载或刷新重新生成。'
            : '网页还没有写入登录 Cookie。请确认微信里已点“确认登录”，回到 WeRead 后等 2 秒再点一次。'
        );
        setLoginError(
          qrExpired
            ? '二维码已失效，请重新获取'
            : '还没完成：请确认微信里已点确认，然后再点一次'
        );
        return;
      }
      appendLoginDebug('检测到登录 Cookie，开始完成登录');
      await finishRef.current();
      appendLoginDebug('登录流程结束');
    } catch (error) {
      appendLoginDebug(
        `检查失败：${error instanceof Error ? error.message : String(error)}`
      );
      setLoginError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoginBusy(false);
    }
  }, [appendLoginDebug, qrExpired]);

  const bootstrapWeb = useCallback(async () => {
    const host = hostRef.current;
    if (!host) return;
    const cookies = await host.cookies();
    const hasSession = Boolean(cookies.wr_vid && (cookies.wr_skey || cookies.wr_rt));
    if (hasSession) {
      if (statusRef.current.loggedIn) {
        void loadShelf(true, Boolean(shelfRef.current));
        void loadNotebooks(true);
      } else {
        appendLoginDebug('检测到已有登录 Cookie，请点击“检查登录状态”');
        setShowLogin(true);
        startWebLogin();
        setLoginState('waiting');
      }
      return;
    }
    if (wereadKeyRef.current) {
      setStatus((previous) => ({ ...previous, loggedIn: true }));
      setChecking(false);
      setShowLogin(false);
      void loadShelf(true, Boolean(shelfRef.current));
      void loadNotebooks(true);
      return;
    }
    setChecking(false);
    setShowLogin(true);
    startWebLogin();
  }, [appendLoginDebug, loadNotebooks, loadShelf, setStatus, startWebLogin]);

  const onReady = useCallback(() => {
    webReadyRef.current = true;
    if (initializedRef.current && !bootstrappedRef.current) {
      bootstrappedRef.current = true;
      void bootstrapWeb();
    }
  }, [bootstrapWeb]);

  const onCookieState = useCallback(
    (state: { loggedIn: boolean; cookies: Record<string, string> }) => {
      appendLoginDebug(
        `Cookie 状态：${state.loggedIn ? '已登录' : '未登录'}（wr_vid=${
          state.cookies.wr_vid ? '有' : '无'
        }，wr_skey=${state.cookies.wr_skey ? '有' : '无'}，wr_rt=${
          state.cookies.wr_rt ? '有' : '无'
        }）`
      );
    },
    [appendLoginDebug]
  );

  const onLoginDetected = useCallback(() => {
    webLoginDetectedRef.current = true;
    setWebLoginDetected(true);
    appendLoginDebug('官方网页已确认登录并写入 Cookie，请点击“检查登录状态”完成');
  }, [appendLoginDebug]);

  useEffect(() => {
    const timer = setTimeout(() => setWebMounted(true), 320);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await importDevelopmentState();
      const [
        savedSettings,
        savedProfile,
        savedShelf,
        savedNotebooks,
        savedStatus,
        savedCustomFonts,
        savedStats,
        wKey,
        lKey,
        appliedLlmDefault,
      ] = await Promise.all([
        dbGet<AppSettings>('settings'),
        dbGet<Profile>('profile'),
        dbGet<ShelfSnapshot>('shelf'),
        dbGet<Notebook[]>('notebooks'),
        dbGet<WeReadStatus>('status'),
        dbGet<CustomFont[]>('customFonts'),
        dbGet<ReadingStats>('readingStats:monthly'),
        SecureStore.getItemAsync(WEREAD_KEY),
        SecureStore.getItemAsync(LLM_KEY),
        SecureStore.getItemAsync(LLM_DEFAULT_APPLIED_KEY),
      ]);
      if (!alive) return;

      const customFontList = savedCustomFonts ?? [];
      setCustomFonts(customFontList);

      let nextSettings = mergeSettings(DEFAULT_SETTINGS, savedSettings ?? undefined);
      if (nextSettings.reader.font === 'custom' && nextSettings.reader.customFont) {
        const active = customFontList.find((font) => font.key === nextSettings.reader.customFont);
        if (active) {
          // Do not block app startup on a potentially large custom font.
          void Font.loadAsync({ [active.key]: { uri: active.uri } }).catch(() => {
            const fallback = {
              ...nextSettings,
              reader: { ...nextSettings.reader, font: 'serif' as const, customFont: undefined },
            };
            settingsRef.current = fallback;
            setSettings(fallback);
            void dbSet('settings', fallback);
          });
        } else {
          nextSettings = {
            ...nextSettings,
            reader: { ...nextSettings.reader, font: 'serif', customFont: undefined },
          };
          await dbSet('settings', nextSettings);
        }
      }
      settingsRef.current = nextSettings;
      setSettings(nextSettings);

      wereadKeyRef.current = wKey ?? undefined;
      setWereadKey(wKey ?? undefined);
      let effectiveLlmKey = normalizeLlmKey(lKey);
      if (effectiveLlmKey && effectiveLlmKey !== lKey) {
        await SecureStore.setItemAsync(LLM_KEY, effectiveLlmKey).catch(
          () => undefined
        );
      }
      if (DEFAULT_LLM_KEY && appliedLlmDefault !== DEFAULT_LLM_KEY) {
        // The build embeds the current OpenCode key. Apply it whenever the
        // bundled key changes so existing installs do not keep using an older
        // stored key.
        effectiveLlmKey = DEFAULT_LLM_KEY;
        await SecureStore.setItemAsync(LLM_KEY, DEFAULT_LLM_KEY).catch(
          () => undefined
        );
        await SecureStore.setItemAsync(
          LLM_DEFAULT_APPLIED_KEY,
          DEFAULT_LLM_KEY
        ).catch(() => undefined);
      } else if (!effectiveLlmKey && DEFAULT_LLM_KEY) {
        effectiveLlmKey = DEFAULT_LLM_KEY;
        await SecureStore.setItemAsync(LLM_KEY, DEFAULT_LLM_KEY).catch(
          () => undefined
        );
        await SecureStore.setItemAsync(
          LLM_DEFAULT_APPLIED_KEY,
          DEFAULT_LLM_KEY
        ).catch(() => undefined);
      }
      llmKeyRef.current = effectiveLlmKey;
      setLlmKey(effectiveLlmKey);

      const profile = savedProfile ?? {};
      const cachedShelf = savedShelf ?? null;
      const cachedNotebooks = savedNotebooks ?? [];
      if (cachedShelf) {
        shelfRef.current = cachedShelf;
        setShelfState(cachedShelf);
      }
      if (cachedNotebooks.length) {
        notebooksRef.current = cachedNotebooks;
        setNotebooksState(cachedNotebooks);
      }
      if (savedStats) setStats(savedStats);
      const loggedIn = Boolean(wKey) || Boolean(savedStatus?.loggedIn);
      const nextStatus: WeReadStatus = {
        loggedIn,
        hasApiKey: Boolean(wKey),
        ...profile,
        lastSyncAt: cachedShelf?.syncedAt,
      };
      statusRef.current = nextStatus;
      setStatusState(nextStatus);
      setShowLogin(!loggedIn);
      setChecking(false);
      initializedRef.current = true;

      if (webReadyRef.current && !bootstrappedRef.current) {
        bootstrappedRef.current = true;
        void bootstrapWeb();
      }
    })();
    return () => {
      alive = false;
    };
  }, [bootstrapWeb]);

  const login = useCallback(() => {
    startWebLogin();
  }, [startWebLogin]);

  const refreshQr = useCallback(async () => {
    await requestQr();
  }, [requestQr]);

  const markLoginQrSaved = useCallback(async () => {
    await markPendingLoginSaved();
  }, []);

  const checkLoginNow = useCallback(() => {
    void checkLoginStatus();
  }, [checkLoginStatus]);

  const prepareQr = useCallback(async (data: string) => {
    const host = hostRef.current;
    if (!host || !data.startsWith('data:')) return data;
    try {
      return await host.upscaleQr(data, 720);
    } catch {
      return data;
    }
  }, []);

  const relogin = useCallback(() => {
    startWebLogin();
  }, [startWebLogin]);

  const logout = useCallback(async () => {
    loginGenerationRef.current += 1;
    loginUidRef.current = undefined;
    stopLoginKeepAlive();
    void clearPendingLogin();
    setLoginState('idle');
    setLoginError(undefined);
    clientWebLinkedRef.current = false;
    await SecureStore.deleteItemAsync(CLIENT_WEB_LINKED_KEY).catch(
      () => undefined
    );
    await CookieManager.clearAll().catch(() => undefined);
    await weread.clearClientAuth().catch(() => undefined);
    setClientWriteEnabled(false);
    await SecureStore.deleteItemAsync(WEREAD_KEY).catch(() => undefined);
    wereadKeyRef.current = undefined;
    setWereadKey(undefined);
    await Promise.all([
      dbDelete('shelf'),
      dbDelete('notebooks'),
      dbDelete('profile'),
      dbDelete('status'),
      dbDeletePrefix('readingStats:'),
    ]);
    await Promise.all([
      dbDeletePrefix('book:'),
      dbDeletePrefix('chapter:'),
      dbDeletePrefix('messages:'),
      dbDelete(CHAT_HISTORY_KEY),
    ]);
    setShelf(null);
    setNotebooks([]);
    setDetail(null);
    setSelectedBookId(undefined);
    selectedBookIdRef.current = undefined;
    agentBookIdRef.current = undefined;
    setAgent(EMPTY_AGENT);
    setChatHistory([]);
    setAgentOpen(false);
    setStats(null);
    cancelDownloads();
    clearSummaryQueue();
    const nextStatus: WeReadStatus = { loggedIn: false, hasApiKey: false };
    setStatus(nextStatus);
    setShowLogin(true);
    setSearchOpen(false);
    setQrData(null);
    setQrExpired(false);
    setWebLoginDetected(false);
    webLoginDetectedRef.current = false;
    qrAcceptRef.current = false;
    qrReceivedRef.current = false;
    if (qrTimeoutRef.current) {
      clearTimeout(qrTimeoutRef.current);
      qrTimeoutRef.current = undefined;
    }
    if (qrExpiryTimerRef.current) {
      clearTimeout(qrExpiryTimerRef.current);
      qrExpiryTimerRef.current = undefined;
    }
    setChecking(false);
    bootstrappedRef.current = true;
    webLoginActiveRef.current = false;
  }, [cancelDownloads, clearSummaryQueue, setAgent, setDetail, setNotebooks, setShelf, setStatus, weread]);

  const clearAllData = useCallback(async () => {
    await logout();
    await Promise.all([
      dbDeletePrefix('cs:'),
      dbDeletePrefix('bs:'),
      dbDeletePrefix('csx:'),
      dbDeletePrefix('usage:'),
      dbDeletePrefix('lastpos:'),
      dbDeletePrefix('imgs:'),
      dbDeletePrefix('sumscan:'),
      dbDeletePrefix('booklist:'),
    ]);
  }, [logout]);

  const loadBook = useCallback(
    (bookId: string, force = false, full = false): Promise<BookDetail | null> => {
      const existing = bookPromisesRef.current.get(bookId);
      if (existing && !force) return existing;
      const work = (async (): Promise<BookDetail | null> => {
        const cached =
          detailRef.current?.book.bookId === bookId
            ? detailRef.current
            : await dbGet<BookDetail>(`book:${bookId}`);
        const fresh =
          cached &&
          cached.book.title !== '未命名' &&
          Date.now() - cached.syncedAt < 10 * 60_000;
        if (cached && fresh && !force && !full) {
          setDetail(cached);
          setSelectedBookId(bookId);
          selectedBookIdRef.current = bookId;
          return cached;
        }
        if (cached) {
          setDetail(cached);
          setSelectedBookId(bookId);
          selectedBookIdRef.current = bookId;
        } else {
          setDetail(null);
          setSelectedBookId(bookId);
          selectedBookIdRef.current = bookId;
        }
        setDetailLoading(true);
        try {
          const shelfBook = shelfRef.current?.books.find((book) => book.bookId === bookId);
          // Warm the reader HTML/session while the detail is in flight.
          void weread.warmReader(
            bookId,
            shelfBook?.readerLink ?? cached?.book.readerLink
          );
          let next: BookDetail | undefined;
          let lastError: unknown;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              const result = await weread.fetchBook(
                bookId,
                shelfBook ?? cached?.book,
                full
              );
              if (!result.chapters.length) {
                lastError = new Error('章节列表为空');
                if (cached?.chapters.length) {
                  next = { ...result, chapters: cached.chapters };
                  break;
                }
                if (attempt === 0) {
                  await delay(600);
                  continue;
                }
              }
              next = result;
              break;
            } catch (error) {
              lastError = error;
              if (attempt === 0) await delay(600);
            }
          }
          if (!next) {
            throw lastError instanceof Error ? lastError : new Error('书籍加载失败');
          }
          if (!next.book.title || next.book.title === '未命名') {
            const fixedTitle =
              shelfBook?.title ??
              cached?.book.title ??
              weread.getCachedBook(bookId)?.title;
            if (fixedTitle && fixedTitle !== '未命名') {
              next.book = { ...next.book, title: fixedTitle };
            }
          }
          const meta = await getImportMeta(bookId);
          if (meta) {
            next.book = {
              ...next.book,
              imported: true,
              importedChapters: meta.chapters,
              importedChars: meta.chars,
              importedAt: meta.importedAt,
            };
          }
          setDetail(next);
          setSelectedBookId(bookId);
          selectedBookIdRef.current = bookId;
          await dbSet(`book:${bookId}`, next);
          return next;
        } catch {
          if (cached) {
            setDetail(cached);
            return cached;
          }
          return null;
        } finally {
          setDetailLoading(false);
        }
      })();
      bookPromisesRef.current.set(bookId, work);
      void work.finally(() => {
        if (bookPromisesRef.current.get(bookId) === work) {
          bookPromisesRef.current.delete(bookId);
        }
      });
      return work;
    },
    [setDetail, weread]
  );

  const getChapter = useCallback(
    (bookId: string, chapterUid: number, readerLink?: string) => {
      const key = `chapter:${bookId}:${chapterUid}`;
      const existing = chapterPromisesRef.current.get(key);
      if (existing) return existing;
      const work = (async () => {
        const cached = await dbGet<ChapterContent>(key);
        const cachedIsCurrent =
          Boolean(cached?.blocks?.length) &&
          cached?.parseVersion === CHAPTER_PARSE_VERSION;
        let source: ChapterContent;
        let refreshed = false;
        if (cachedIsCurrent && cached) {
          source = cached;
        } else {
          try {
            source = await weread.getChapter(bookId, chapterUid, readerLink);
            refreshed = true;
          } catch (error) {
            if (cached?.blocks?.length) {
              source = cached;
            } else {
              throw error;
            }
          }
        }
        const hasRemoteImages = source.blocks.some(
          (block) => block.type === 'img' && /^https?:\/\//i.test(block.src ?? '')
        );
        const cookie = hasRemoteImages ? await weread.cookieHeader() : undefined;
        const images = await cacheChapterImages(source.blocks, cookie);
        const segmented: ChapterContent = {
          ...source,
          blocks: segmentChapter(images.blocks),
          parseVersion: refreshed
            ? CHAPTER_PARSE_VERSION
            : source.parseVersion,
        };
        if (segmented.blocks.length) {
          await dbSet(key, segmented);
          // The chapter text is cached even when some remote image could not
          // be fetched. Mark it downloaded so one broken illustration does not
          // pin the whole book at N-1/N forever; reading the chapter later
          // retries any missing image in the background.
          await dbSet(`imgs:${bookId}:${chapterUid}`, {
            done: true,
            imagesComplete: images.complete,
            updatedAt: Date.now(),
          });
          if (refreshed) {
            // Re-parsed content may now contain summary targets; the old
            // "nothing to summarize" marker is no longer valid.
            if (segmented.blocks.some(isSummaryTarget)) {
              await dbDelete(`csx:${bookId}:${chapterUid}`);
            }
            await dbDelete(`sumscan:${bookId}`);
          }
        }
        return segmented;
      })();
      chapterPromisesRef.current.set(key, work);
      void work.finally(() => {
        if (chapterPromisesRef.current.get(key) === work) {
          chapterPromisesRef.current.delete(key);
        }
      });
      return work;
    },
    [weread]
  );

  const cancelAiSummary = useCallback(() => {
    aiCancelRef.current = true;
  }, []);

  const startAiSummary = useCallback(
    async (
      bookId: string,
      startChapterUid: number,
      chapterCount: number,
      maxBlocks: number,
      regenerate = false
    ) => {
      if (aiRunningRef.current) return;
      aiRunningRef.current = true;
      aiCancelRef.current = false;
      const failBeforeRun = (message: string) => {
        aiRunningRef.current = false;
        setAiSummary((previous) => ({
          ...previous,
          bookId,
          running: false,
          error: message,
        }));
      };
      const apiKey = llmKeyRef.current;
      let detail: BookDetail | null = null;
      try {
        detail = await loadBook(bookId);
      } catch (error) {
        failBeforeRun(error instanceof Error ? error.message : String(error));
        return;
      }
      if (!detail?.chapters.length) {
        failBeforeRun('这本书还没有目录，无法开始 AI 总结。');
        return;
      }
      if (!detail.book.imported) {
        const downloaded = await downloadedChapterUids(bookId);
        const missing = detail.chapters.filter(
          (chapter) => !downloaded.has(chapter.chapterUid)
        );
        if (missing.length) {
          failBeforeRun(
            `还有 ${missing.length} 章未下载，请先点「下载全书」，完成后再开始总结。`
          );
          return;
        }
      }
      if (!apiKey) {
        failBeforeRun('没有配置模型 API Key。');
        return;
      }

      const startIndex = Math.max(
        0,
        detail.chapters.findIndex((chapter) => chapter.chapterUid === startChapterUid)
      );
      const selected = detail.chapters.slice(
        startIndex,
        startIndex + Math.max(1, Math.min(detail.chapters.length, chapterCount))
      );
      if (!selected.length) {
        aiRunningRef.current = false;
        return;
      }

      const range: AiBookState = {
        enabled: true,
        startChapterUid: selected[0].chapterUid,
        endChapterUid: selected[selected.length - 1].chapterUid,
        updatedAt: Date.now(),
      };
      await dbSet(`ai:${bookId}`, range);

      let totalChapters = 0;
      let doneChapters = 0;
      let totalBlocks = 0;
      let doneBlocks = 0;
      let failedBlocks = 0;
      let fatalError: string | undefined;
      const finishRun = (error?: string) => {
        aiRunningRef.current = false;
        setAiSummary((previous) => ({
          ...previous,
          running: false,
          totalChapters,
          doneChapters,
          totalBlocks,
          doneBlocks,
          failedBlocks,
          error:
            error ??
            fatalError ??
            (aiCancelRef.current
              ? '已取消总结。'
              : failedBlocks > 0
                ? `${failedBlocks} 段总结失败，重新开始会跳过已成功的段落。`
                : undefined),
        }));
        void setBackgroundTask('summary', null);
      };
      setAiSummary({
        running: true,
        bookId,
        totalChapters: 0,
        doneChapters: 0,
        totalBlocks: 0,
        doneBlocks: 0,
        failedBlocks: 0,
      });
      void setBackgroundTask('summary', {
        title: `正在摘要《${detail.book.title}》`,
        text: '正在分析需要摘要的章节',
      });

      // Only chapters that contain at least one summary-target paragraph take
      // part in progress. Short/title/image-only chapters are marked skipped
      // and excluded from both the numerator and the denominator.
      const loadedImported = detail.book.imported
        ? await readImportedChapterBlocks(bookId, 40_000).catch(() => null)
        : null;
      const importedByIndex = new Map(
        (loadedImported ?? []).map((item) => [item.index, item.blocks])
      );
      const scanChapter = async (chapter: Chapter): Promise<ChapterBlock[]> => {
        try {
          const content = await getChapter(
            bookId,
            chapter.chapterUid,
            detail.book.readerLink
          );
          if (content.blocks.length) return content.blocks;
        } catch {
          // Imported books may still have local text below.
        }
        if (detail.book.imported) {
          const sourceIndex = detail.chapters.findIndex(
            (item) => item.chapterUid === chapter.chapterUid
          );
          if (sourceIndex >= 0) {
            const blocks =
              importedByIndex.get(sourceIndex) ??
              loadedImported?.[sourceIndex]?.blocks;
            if (blocks?.length) return blocks;
          }
        }
        return [];
      };
      const scanLimit = createLimiter(SUMMARY_CONCURRENCY);
      let scanned: {
        chapter: Chapter;
        targets: ChapterBlock[];
        hasContent: boolean;
      }[] = [];
      try {
        scanned = await Promise.all(
          selected.map((chapter) =>
            scanLimit(async () => {
              if (aiCancelRef.current) {
                return { chapter, targets: [], hasContent: false };
              }
              const blocks = await scanChapter(chapter);
              return {
                chapter,
                targets: blocks.filter(isSummaryTarget),
                hasContent: blocks.length > 0,
              };
            })
          )
        );
      } catch (error) {
        finishRun(error instanceof Error ? error.message : String(error));
        return;
      }
      if (aiCancelRef.current) {
        finishRun('已取消总结。');
        return;
      }

      const budget = maxBlocks > 0 ? maxBlocks : Number.POSITIVE_INFINITY;
      let remainingBudget = budget;
      const prepared: { chapter: Chapter; targets: ChapterBlock[] }[] = [];
      for (const item of scanned) {
        if (!item.hasContent) {
          failedBlocks += 1;
          continue;
        }
        if (!item.targets.length) {
          await dbSet(`csx:${bookId}:${item.chapter.chapterUid}`, {
            skipped: true,
            updatedAt: Date.now(),
          });
          continue;
        }
        if (remainingBudget <= 0) continue;
        const targets = item.targets.slice(
          0,
          Number.isFinite(remainingBudget) ? remainingBudget : undefined
        );
        remainingBudget -= targets.length;
        prepared.push({ chapter: item.chapter, targets });
      }
      totalChapters = prepared.length;
      totalBlocks = prepared.reduce((sum, item) => sum + item.targets.length, 0);
      setAiSummary((previous) => ({
        ...previous,
        totalChapters,
        doneChapters: 0,
        totalBlocks,
        doneBlocks: 0,
        failedBlocks,
      }));
      if (!prepared.length) {
        finishRun();
        return;
      }
      void setBackgroundTask('summary', {
        title: `正在摘要《${detail.book.title}》`,
        text: `0/${totalChapters} 章 · 0/${totalBlocks} 段`,
      });

      const publishProgress = () => {
        setAiSummary((previous) => ({
          ...previous,
          totalBlocks,
          doneBlocks,
          failedBlocks,
        }));
      };

      const finishChapter = () => {
        doneChapters += 1;
        setAiSummary((previous) => ({
          ...previous,
          totalBlocks,
          doneBlocks,
          failedBlocks,
          doneChapters: Math.min(
            previous.totalChapters,
            previous.doneChapters + 1
          ),
        }));
        void setBackgroundTask('summary', {
          title: `正在摘要《${detail.book.title}》`,
          text: `${Math.min(totalChapters, doneChapters)}/${totalChapters} 章`,
        });
      };

      const limit = createLimiter(SUMMARY_CONCURRENCY);

      const processChapter = async (entry: {
        chapter: Chapter;
        targets: ChapterBlock[];
      }) => {
        if (aiCancelRef.current) return;
        const { chapter, targets } = entry;
        if (!targets.length) return;

        const missing: ChapterBlock[] = [];
        for (const block of targets) {
          if (!block.blockId || !block.blockHash) continue;
          if (!regenerate) {
            const existing = await dbGet<BlockSummary>(
              `bs:${bookId}:${chapter.chapterUid}:${block.blockId}`
            );
            if (existing?.blockHash === block.blockHash && existing.gist) {
              doneBlocks += 1;
              continue;
            }
          }
          missing.push(block);
        }
        publishProgress();

        let newSummaryCount = 0;
        const runBatch = async (batch: ChapterBlock[]): Promise<void> => {
          if (!batch.length || aiCancelRef.current) return;
          try {
            const result = await limit(async () => {
              if (aiCancelRef.current) throw SUMMARY_CANCELLED;
              return summarizeBlocksWithLlm(
                batch.map((block) => ({
                  blockId: block.blockId as string,
                  text: block.text ?? '',
                })),
                settingsRef.current.llm,
                apiKey,
                {
                  onUsage: (usage) =>
                    recordUsage('summary', bookId, usage),
                }
              );
            });
            const drafts = result.drafts;
            const byId = new Map(drafts.map((draft) => [draft.blockId, draft]));
            const missingDrafts: ChapterBlock[] = [];
            for (const block of batch) {
              const draft = block.blockId ? byId.get(block.blockId) : undefined;
              if (!draft || !block.blockHash) {
                missingDrafts.push(block);
                continue;
              }
              const summary: BlockSummary = {
                blockId: block.blockId as string,
                blockHash: block.blockHash,
                gist: draft.gist,
                updatedAt: Date.now(),
              };
              await dbSet(
                `bs:${bookId}:${chapter.chapterUid}:${block.blockId}`,
                summary
              );
              newSummaryCount += 1;
              doneBlocks += 1;
            }
            if (missingDrafts.length === batch.length) {
              throw new Error('模型没有返回可用总结');
            }
            if (missingDrafts.length) {
              await runBatch(missingDrafts);
            }
          } catch (error) {
            if (error === SUMMARY_CANCELLED) return;
            if (
              error instanceof LlmError &&
              (error.status === 401 || error.status === 403)
            ) {
              fatalError = `模型 API Key 无效或已过期，请在「我的 → 模型」重新填写（${error.message}）`;
              aiCancelRef.current = true;
              return;
            }
            // Only malformed / truncated model output benefits from splitting
            // the batch. HTTP, auth and network failures are not fixed by
            // sending seven more doomed requests.
            if (batch.length > 1 && !(error instanceof LlmError)) {
              const middle = Math.ceil(batch.length / 2);
              await runBatch(batch.slice(0, middle));
              await runBatch(batch.slice(middle));
              return;
            }
            // Missing drafts are counted from persisted summaries below, so
            // a failed call never inflates progress or completion.
          }
        };

        const batches: Promise<void>[] = [];
        for (let offset = 0; offset < missing.length; offset += SUMMARY_BATCH_SIZE) {
          batches.push(
            runBatch(missing.slice(offset, offset + SUMMARY_BATCH_SIZE)).then(() =>
              publishProgress()
            )
          );
        }
        if (batches.length) await Promise.all(batches);

        if (aiCancelRef.current) return;

        // Trust only persisted summaries for progress: failed or partial LLM
        // calls must not advance chapter progress or completion.
        let missingBlocks = 0;
        for (const block of targets) {
          if (!block.blockId || !block.blockHash) continue;
          const saved = await dbGet<BlockSummary>(
            `bs:${bookId}:${chapter.chapterUid}:${block.blockId}`
          );
          if (!saved || saved.blockHash !== block.blockHash || !saved.gist) {
            missingBlocks += 1;
          }
        }
        if (missingBlocks > 0) {
          failedBlocks += missingBlocks;
          publishProgress();
          return;
        }

        const existingChapter = regenerate
          ? null
          : await dbGet<ChapterSummary>(`cs:${bookId}:${chapter.chapterUid}`);
        if (regenerate || !existingChapter?.overview || newSummaryCount > 0) {
          const summaries: BlockSummaryDraft[] = [];
          for (const block of targets) {
            if (!block.blockId) continue;
            const saved = await dbGet<BlockSummary>(
              `bs:${bookId}:${chapter.chapterUid}:${block.blockId}`
            );
            if (saved && saved.blockHash === block.blockHash && saved.gist) {
              summaries.push({
                blockId: saved.blockId,
                gist: saved.gist,
              });
            }
          }
          if (summaries.length) {
            try {
              const result = await limit(async () => {
                if (aiCancelRef.current) throw SUMMARY_CANCELLED;
                return summarizeChapterWithLlm(
                  chapter.title,
                  summaries,
                  settingsRef.current.llm,
                  apiKey,
                  {
                    onUsage: (usage) =>
                      recordUsage('summary', bookId, usage),
                  }
                );
              });
              const chapterSummary: ChapterSummary = {
                overview: result.draft.overview,
                updatedAt: Date.now(),
              };
              await dbSet(`cs:${bookId}:${chapter.chapterUid}`, chapterSummary);
              await dbDelete(`csx:${bookId}:${chapter.chapterUid}`);
            } catch (error) {
              if (error === SUMMARY_CANCELLED) return;
              if (
                error instanceof LlmError &&
                (error.status === 401 || error.status === 403)
              ) {
                fatalError = `模型 API Key 无效或已过期，请在「我的 → 模型」重新填写（${error.message}）`;
                aiCancelRef.current = true;
                return;
              }
              failedBlocks += 1;
            }
          }
        }

        if (aiCancelRef.current) return;
        const chapterSummary = await dbGet<ChapterSummary>(
          `cs:${bookId}:${chapter.chapterUid}`
        );
        if (chapterSummary?.overview) {
          finishChapter();
        } else {
          publishProgress();
        }
      };

      let cursor = 0;
      const worker = async () => {
        while (!aiCancelRef.current) {
          const index = cursor;
          cursor += 1;
          if (index >= prepared.length) return;
          await processChapter(prepared[index]);
        }
      };
      const workerCount = Math.min(SUMMARY_CONCURRENCY, prepared.length);
      try {
        await Promise.all(
          Array.from({ length: workerCount }, () => worker())
        );
      } catch (error) {
        finishRun(error instanceof Error ? error.message : String(error));
        return;
      }
      finishRun();
    },
    [getChapter, loadBook, recordUsage]
  );

  const summarizeBook = useCallback(
    async (bookId: string, regenerate = false): Promise<string | undefined> => {
      if (aiRunningRef.current) {
        return '正在总结另一本书，等这一本完成后再开始。';
      }
      if (!llmKeyRef.current) {
        return '还没有配置模型。先在「我的 → 模型」填写 API Key。';
      }
      const cached = await dbGet<BookDetail>(`book:${bookId}`);
      const detail =
        cached?.chapters.length ? cached : await loadBook(bookId);
      const chapters = detail?.chapters ?? [];
      if (!detail || !chapters.length) {
        return '这本书的目录还没有加载出来。';
      }
      if (detail.book.soldout) {
        return `《${detail.book.title}》在微信读书已下架/售罄，无法生成摘要。`;
      }
      if (!detail.book.imported) {
        const downloaded = await downloadedChapterUids(bookId);
        const missing = chapters.filter(
          (chapter) => !downloaded.has(chapter.chapterUid)
        );
        if (missing.length) {
          return `还有 ${missing.length} 章未下载完，下载完成后再开始摘要。`;
        }
      }
      const first = chapters[0];
      const last = chapters[chapters.length - 1];
      await dbSet(`ai:${bookId}`, {
        enabled: true,
        startChapterUid: first.chapterUid,
        endChapterUid: last.chapterUid,
        updatedAt: Date.now(),
      } satisfies AiBookState);
      void startAiSummary(
        bookId,
        first.chapterUid,
        chapters.length,
        0,
        regenerate
      );
      return undefined;
    },
    [loadBook, startAiSummary]
  );

  const pumpSummaryQueue = useCallback(() => {
    if (summaryPumpRunningRef.current) return;
    summaryPumpRunningRef.current = true;
    void (async () => {
      try {
        while (summaryQueueRef.current.length) {
          const entry = summaryQueueRef.current[0];
          if (entry.waitingDownload) {
            const startedAt = Date.now();
            let failed: string | undefined;
            for (;;) {
              if (summaryQueueRef.current[0] !== entry) break;
              const job = downloadJobsRef.current.get(entry.bookId);
              if (job) {
                if (job.status === 'queued' || job.status === 'running') {
                  if (Date.now() - startedAt > 10 * 60_000) {
                    failed = '等待下载超时，摘要没有开始。';
                    break;
                  }
                  await delay(400);
                  continue;
                }
                if (job.status !== 'done') {
                  failed = job.error ?? '下载没有完成，摘要未开始。';
                }
                entry.waitingDownload = false;
                break;
              }
              if (downloadPendingRef.current.has(entry.bookId)) {
                if (Date.now() - startedAt > 30_000) {
                  failed = '下载任务没有成功启动，摘要没有开始。';
                  break;
                }
                await delay(200);
                continue;
              }
              failed = '下载没有完成，摘要未开始。';
              break;
            }
            if (summaryQueueRef.current[0] !== entry) continue;
            if (failed) {
              summaryQueueRef.current.shift();
              summaryErrorsRef.current.set(entry.bookId, {
                title: entry.title,
                error: failed,
                at: Date.now(),
              });
              continue;
            }
          }
          if (summaryQueueRef.current[0] !== entry) continue;
          while (aiRunningRef.current) {
            if (summaryQueueRef.current[0] !== entry) break;
            await delay(300);
          }
          if (summaryQueueRef.current[0] !== entry) continue;
          if (aiRunningRef.current) {
            await delay(300);
            continue;
          }
          summaryQueueRef.current.shift();
          summaryErrorsRef.current.delete(entry.bookId);
          await startAiSummary(
            entry.bookId,
            entry.firstChapterUid,
            entry.chapterCount,
            0,
            entry.regenerate
          );
        }
      } finally {
        summaryPumpRunningRef.current = false;
        if (summaryQueueRef.current.length) {
          setTimeout(() => pumpSummaryQueueRef.current(), 0);
        }
      }
    })();
  }, [startAiSummary]);

  useEffect(() => {
    pumpSummaryQueueRef.current = pumpSummaryQueue;
  }, [pumpSummaryQueue]);

  const runDownloadJob = useCallback(
    async (job: DownloadJob) => {
      job.status = 'running';
      publishDownloads();
      const runRound = async (chapters: Chapter[]) => {
        let cursor = 0;
        const failed: Chapter[] = [];
        const worker = async () => {
          while (job.active) {
            const index = cursor;
            cursor += 1;
            if (index >= chapters.length) return;
            const chapter = chapters[index];
            try {
              await getChapter(job.bookId, chapter.chapterUid, job.readerLink);
              if (!job.active) return;
              job.done += 1;
              publishDownloads();
            } catch {
              failed.push(chapter);
            }
          }
        };
        const workers = Math.max(
          1,
          Math.min(CHAPTER_DOWNLOAD_WORKERS, chapters.length)
        );
        await Promise.all(Array.from({ length: workers }, () => worker()));
        return failed;
      };

      let failed = await runRound(job.pending);
      for (
        let attempt = 0;
        attempt < CHAPTER_DOWNLOAD_RETRIES && job.active && failed.length;
        attempt += 1
      ) {
        await delay(400 + attempt * 600);
        if (!job.active) return;
        failed = await runRound(failed);
      }
      if (!job.active) return;
      const finalDownloaded = await downloadedChapterUids(job.bookId);
      job.done = job.chapters.filter((chapter) =>
        finalDownloaded.has(chapter.chapterUid)
      ).length;
      job.status = job.done >= job.total ? 'done' : 'failed';
      job.error =
        job.status === 'failed'
          ? `${Math.max(0, job.total - job.done)} 章未下载，可再点下载`
          : undefined;
      await dbDelete(`sumscan:${job.bookId}`);
      publishDownloads();
    },
    [getChapter, publishDownloads]
  );

  const pumpDownloads = useCallback(() => {
    const limit = Math.max(
      1,
      Math.min(
        MAX_DOWNLOAD_CONCURRENCY,
        Math.floor(settingsRef.current.reading.downloadConcurrency) || 1
      )
    );
    while (downloadRunningRef.current < limit) {
      let next: DownloadJob | undefined;
      for (const job of downloadJobsRef.current.values()) {
        if (job.status === 'queued') {
          next = job;
          break;
        }
      }
      if (!next) break;
      next.status = 'running';
      downloadRunningRef.current += 1;
      publishDownloads();
      void runDownloadJob(next)
        .catch(() => undefined)
        .finally(() => {
          downloadRunningRef.current = Math.max(
            0,
            downloadRunningRef.current - 1
          );
          publishDownloads();
          pumpDownloadsRef.current();
        });
    }
  }, [publishDownloads, runDownloadJob]);

  useEffect(() => {
    pumpDownloadsRef.current = pumpDownloads;
  }, [pumpDownloads]);

  useEffect(() => {
    pumpDownloadsRef.current();
  }, [settings.reading.downloadConcurrency]);

  const downloadBook = useCallback(
    async (bookId: string) => {
      const existing = downloadJobsRef.current.get(bookId);
      if (
        downloadPendingRef.current.has(bookId) ||
        existing?.status === 'queued' ||
        existing?.status === 'running'
      ) {
        return;
      }
      if (existing) downloadJobsRef.current.delete(bookId);
      downloadPendingRef.current.add(bookId);
      try {
        const cached = await dbGet<BookDetail>(`book:${bookId}`);
        const detail =
          cached?.book.bookId === bookId && cached.chapters.length
            ? cached
            : await loadBook(bookId);
        if (!detail || !detail.chapters.length || detail.book.imported) return;
        if (detail.book.soldout) {
          throw new Error(
            `《${detail.book.title}》在微信读书已下架/售罄，无法下载。`
          );
        }
        const currentIndex = detail.chapters.findIndex(
          (chapter) => chapter.chapterUid === detail.progress?.chapterUid
        );
        const ordered =
          currentIndex > 0
            ? [
                ...detail.chapters.slice(currentIndex),
                ...detail.chapters.slice(0, currentIndex),
              ]
            : detail.chapters;
        const downloaded = await downloadedChapterUids(bookId);
        const pending = ordered.filter(
          (chapter) => !downloaded.has(chapter.chapterUid)
        );
        const title =
          detail.book.title && detail.book.title !== '未命名'
            ? detail.book.title
            : shelfRef.current?.books.find((book) => book.bookId === bookId)
                ?.title ??
              weread.getCachedBook(bookId)?.title ??
              detail.book.title;
        const job: DownloadJob = {
          bookId,
          title,
          done: detail.chapters.length - pending.length,
          total: detail.chapters.length,
          status: pending.length ? 'queued' : 'done',
          pending,
          chapters: detail.chapters,
          readerLink: detail.book.readerLink,
          active: true,
        };
        downloadJobsRef.current.set(bookId, job);
        publishDownloads();
        if (job.status === 'queued') pumpDownloadsRef.current();
      } finally {
        downloadPendingRef.current.delete(bookId);
      }
    },
    [loadBook, publishDownloads, weread]
  );

  const agentDownloadBook = useCallback(
    async (bookId: string): Promise<AgentDownloadResult> => {
      const cachedDetail = await dbGet<BookDetail>(`book:${bookId}`);
      const meta = weread.getCachedBook(bookId) ?? cachedDetail?.book;
      if (meta?.soldout) {
        return {
          ok: false,
          error: `《${meta.title}》在微信读书已下架/售罄，无法下载。`,
        };
      }
      const existing = downloadJobsRef.current.get(bookId);
      if (
        !downloadPendingRef.current.has(bookId) &&
        (!existing || existing.status === 'failed')
      ) {
        try {
          await downloadBook(bookId);
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }
      const job = downloadJobsRef.current.get(bookId);
      if (job) {
        const percent =
          job.total > 0
            ? Math.min(100, Math.round((job.done / job.total) * 100))
            : 0;
        const error =
          job.status === 'failed'
            ? job.error ?? '下载失败，可重试'
            : job.error;
        return {
          ok: job.status !== 'failed',
          status: job.status,
          title: job.title,
          done: job.done,
          total: job.total,
          percent,
          ...(error ? { error } : {}),
          ...(job.status === 'queued' || job.status === 'running'
            ? {
                message: `已提交下载《${job.title}》：当前 ${job.done}/${job.total} 章（${percent}%），可用 get_download_status 查看进度`,
              }
            : {}),
        };
      }
      if (downloadPendingRef.current.has(bookId)) {
        const cached = await dbGet<BookDetail>(`book:${bookId}`);
        const shelfBook = shelfRef.current?.books.find(
          (item) => item.bookId === bookId
        );
        const title =
          cached?.book.title ??
          shelfBook?.title ??
          weread.getCachedBook(bookId)?.title;
        const total =
          cached?.chapters.length || shelfBook?.chapterCount || 0;
        return {
          ok: true,
          status: 'running',
          title,
          done: 0,
          total,
          percent: 0,
          message: '已提交下载，正在准备任务；可用 get_download_status 查看进度',
        };
      }
      return {
        ok: false,
        error: '这本书没有可下载的章节（可能是本机导入书或目录为空）。',
      };
    },
    [downloadBook, weread]
  );

  const agentSummarizeBook = useCallback(
    async (
      bookId: string,
      options?: { regenerate?: boolean }
    ): Promise<AgentSummaryResult> => {
      if (!llmKeyRef.current) {
        return {
          ok: false,
          error: '还没有配置模型。先在「我的 → 模型」填写 API Key。',
        };
      }
      summaryErrorsRef.current.delete(bookId);
      const queued = summaryQueueRef.current.find(
        (entry) => entry.bookId === bookId
      );
      if (queued) {
        return {
          ok: true,
          started: false,
          queued: true,
          status: 'queued',
          bookId,
          title: queued.title,
          chapters: queued.chapterCount,
          message: `《${queued.title}》已在摘要队列里，${
            queued.waitingDownload ? '会先下载再自动开始摘要' : '会按顺序等待前面任务完成'
          }；可用 get_download_status 和 get_summary_status 查看进度。`,
        };
      }
      const activeMeta =
        weread.getCachedBook(bookId) ??
        (await dbGet<BookDetail>(`book:${bookId}`))?.book;
      if (aiRunningRef.current && aiSummaryRef.current.bookId === bookId) {
        return {
          ok: true,
          started: false,
          queued: false,
          status: 'running',
          bookId,
          title: activeMeta?.title,
          message: `《${activeMeta?.title ?? bookId}》正在生成摘要；可用 get_summary_status 查看进度。`,
        };
      }
      if (activeMeta?.soldout) {
        return {
          ok: false,
          error: `《${activeMeta.title}》在微信读书已下架/售罄，无法生成摘要。`,
        };
      }
      const cached = await dbGet<BookDetail>(`book:${bookId}`);
      const detail =
        cached?.chapters.length ? cached : await loadBook(bookId);
      if (!detail || !detail.chapters.length) {
        return { ok: false, error: '这本书的目录还没有加载出来。' };
      }
      if (detail.book.soldout) {
        return {
          ok: false,
          error: `《${detail.book.title}》在微信读书已下架/售罄，无法生成摘要。`,
        };
      }
      const meta = weread.getCachedBook(bookId);
      const title =
        detail.book.title && detail.book.title !== '未命名'
          ? detail.book.title
          : meta?.title ?? detail.book.title ?? bookId;
      let waitingDownload = false;
      if (!detail.book.imported) {
        const downloaded = await downloadedChapterUids(bookId);
        const missing = detail.chapters.filter(
          (chapter) => !downloaded.has(chapter.chapterUid)
        );
        if (missing.length) {
          const downloadedResult = await agentDownloadBook(bookId);
          if (!downloadedResult.ok) {
            return {
              ok: false,
              error: `摘要前需要先下载全书，但提交下载失败：${downloadedResult.error ?? '未知错误'}`,
            };
          }
          const job = downloadJobsRef.current.get(bookId);
          if (job?.status === 'failed') {
            return {
              ok: false,
              error: `摘要前需要先下载全书，但下载失败：${job.error ?? '未知错误'}`,
            };
          }
          waitingDownload =
            downloadPendingRef.current.has(bookId) ||
            !job ||
            job.status === 'queued' ||
            job.status === 'running';
        }
      }
      const first = detail.chapters[0];
      const entry: SummaryQueueEntry = {
        bookId,
        title,
        chapterCount: detail.chapters.length,
        firstChapterUid: first.chapterUid,
        regenerate: options?.regenerate === true,
        waitingDownload,
        addedAt: Date.now(),
      };
      const willStartNow =
        !aiRunningRef.current &&
        summaryQueueRef.current.length === 0 &&
        !waitingDownload;
      summaryQueueRef.current.push(entry);
      pumpSummaryQueue();
      return {
        ok: true,
        started: willStartNow,
        queued: !willStartNow,
        status: willStartNow ? 'started' : 'queued',
        bookId,
        title,
        chapters: detail.chapters.length,
        message: waitingDownload
          ? `已提交《${title}》的全书摘要：尚有未下载章节，会先下载，完成后自动按队列开始摘要。可用 get_download_status 和 get_summary_status 查看进度。`
          : willStartNow
            ? `已提交并为《${title}》启动全书摘要（${detail.chapters.length} 章），摘要会在后台写入书内；可用 get_summary_status 查看进度。`
            : `已提交《${title}》的全书摘要，正在队列中等待前面的摘要任务完成。可用 get_summary_status 查看进度。`,
      };
    },
    [agentDownloadBook, loadBook, pumpSummaryQueue, weread]
  );

  const getAgentDownloadStatus = useCallback(
    async (bookId?: string): Promise<AgentDownloadStatusResult> => {
      const jobs = [...downloadJobsRef.current.values()].map((job) => ({
        bookId: job.bookId,
        title: job.title,
        status: job.status as 'queued' | 'running' | 'done' | 'failed',
        done: job.done,
        total: job.total,
        percent:
          job.total > 0
            ? Math.min(100, Math.round((job.done / job.total) * 100))
            : 0,
        ...(job.error ? { error: job.error } : {}),
      }));
      if (!bookId) return { jobs };

      const job = downloadJobsRef.current.get(bookId);
      const downloaded = await downloadedChapterUids(bookId).catch(
        () => new Set<number>()
      );
      let title = job?.title;
      let totalChapters = job?.total ?? 0;
      if (!title || !totalChapters) {
        const cached = await dbGet<BookDetail>(`book:${bookId}`);
        const shelfBook = shelfRef.current?.books.find(
          (item) => item.bookId === bookId
        );
        title =
          title || cached?.book.title || shelfBook?.title || undefined;
        totalChapters =
          totalChapters ||
          cached?.chapters.length ||
          shelfBook?.chapterCount ||
          0;
      }
      if (job) {
        const percent =
          job.total > 0
            ? Math.min(100, Math.round((job.done / job.total) * 100))
            : 0;
        return {
          bookId,
          title: job.title || title,
          status: job.status,
          done: job.done,
          total: job.total,
          percent,
          downloadedChapters: downloaded.size,
          totalChapters: job.total || totalChapters,
          ...(job.error ? { error: job.error } : {}),
          jobs,
        };
      }
      const downloadedChapters = downloaded.size;
      const percent =
        totalChapters > 0
          ? Math.min(100, Math.round((downloadedChapters / totalChapters) * 100))
          : 0;
      return {
        bookId,
        title,
        status:
          totalChapters > 0 && downloadedChapters >= totalChapters
            ? 'done'
            : downloadedChapters > 0
              ? 'partial'
              : 'idle',
        done: downloadedChapters,
        total: totalChapters,
        percent,
        downloadedChapters,
        totalChapters,
        jobs,
      };
    },
    []
  );

  const getAgentSummaryProgress = useCallback(
    async (bookId?: string): Promise<AgentSummaryProgressResult> => {
      const current = aiSummaryRef.current;
      const queue = summaryQueueRef.current;
      const queueSummary = queue.map((entry) => ({
        bookId: entry.bookId,
        title: entry.title,
        status: entry.waitingDownload ? 'waiting-download' : 'queued',
      }));
      const errorEntry = bookId
        ? summaryErrorsRef.current.get(bookId)
        : undefined;
      if (errorEntry) {
        return {
          running: current.running,
          queued: false,
          activeBookId: current.running ? current.bookId : undefined,
          bookId,
          title: errorEntry.title,
          matchesBook: true,
          totalChapters: 0,
          doneChapters: 0,
          totalBlocks: 0,
          doneBlocks: 0,
          failedBlocks: 0,
          percent: 0,
          error: errorEntry.error,
          ...(queueSummary.length ? { queue: queueSummary } : {}),
        };
      }
      const activeMatches = Boolean(
        current.running && (!bookId || current.bookId === bookId)
      );
      if (activeMatches) {
        let title: string | undefined;
        if (current.bookId) {
          const cached = await dbGet<BookDetail>(`book:${current.bookId}`);
          title =
            cached?.book.title ??
            shelfRef.current?.books.find(
              (item) => item.bookId === current.bookId
            )?.title ??
            weread.getCachedBook(current.bookId)?.title;
        }
        const percent =
          current.totalChapters > 0
            ? Math.min(
                100,
                Math.round(
                  (current.doneChapters / current.totalChapters) * 100
                )
              )
            : current.totalBlocks > 0
              ? Math.min(
                  100,
                  Math.round(
                    (current.doneBlocks / current.totalBlocks) * 100
                  )
                )
              : 0;
        return {
          running: true,
          activeBookId: current.bookId,
          bookId: current.bookId,
          title,
          matchesBook: bookId ? current.bookId === bookId : true,
          totalChapters: current.totalChapters,
          doneChapters: current.doneChapters,
          totalBlocks: current.totalBlocks,
          doneBlocks: current.doneBlocks,
          failedBlocks: current.failedBlocks,
          percent,
          ...(current.error ? { error: current.error } : {}),
          ...(queueSummary.length ? { queue: queueSummary } : {}),
        };
      }
      const queuedEntry = bookId
        ? queue.find((entry) => entry.bookId === bookId)
        : queue[0];
      if (queuedEntry) {
        return {
          running: current.running,
          queued: true,
          queuedBookId: queuedEntry.bookId,
          queuedTitle: queuedEntry.title,
          queuedReason: queuedEntry.waitingDownload
            ? '等待下载完成后自动开始摘要'
            : '排队等待前面的摘要任务完成',
          activeBookId: current.running ? current.bookId : undefined,
          bookId: queuedEntry.bookId,
          title: queuedEntry.title,
          matchesBook: bookId ? queuedEntry.bookId === bookId : true,
          totalChapters: 0,
          doneChapters: 0,
          totalBlocks: 0,
          doneBlocks: 0,
          failedBlocks: 0,
          percent: 0,
          ...(queueSummary.length ? { queue: queueSummary } : {}),
        };
      }
      let title: string | undefined;
      if (current.bookId) {
        const cached = await dbGet<BookDetail>(`book:${current.bookId}`);
        title =
          cached?.book.title ??
          shelfRef.current?.books.find(
            (item) => item.bookId === current.bookId
          )?.title ??
          weread.getCachedBook(current.bookId)?.title;
      }
      const percent =
        current.totalChapters > 0
          ? Math.min(
              100,
              Math.round(
                (current.doneChapters / current.totalChapters) * 100
              )
            )
          : current.totalBlocks > 0
            ? Math.min(
                100,
                Math.round((current.doneBlocks / current.totalBlocks) * 100)
              )
            : current.bookId && !current.running
              ? 100
              : 0;
      return {
        running: current.running,
        activeBookId: current.running ? current.bookId : undefined,
        bookId: current.bookId,
        title,
        matchesBook: bookId ? current.bookId === bookId : true,
        totalChapters: current.totalChapters,
        doneChapters: current.doneChapters,
        totalBlocks: current.totalBlocks,
        doneBlocks: current.doneBlocks,
        failedBlocks: current.failedBlocks,
        percent,
        ...(current.error ? { error: current.error } : {}),
        ...(queueSummary.length ? { queue: queueSummary } : {}),
      };
    },
    [weread]
  );

  const updateReadingProgress = useCallback(
    (bookId: string, chapterUid: number) => {
      const current = detailRef.current;
      if (current && current.book.bookId === bookId) {
        const index = current.chapters.findIndex((item) => item.chapterUid === chapterUid);
        if (index >= 0) {
          const progress = Math.round(((index + 1) / current.chapters.length) * 100);
          const next: BookDetail = {
            ...current,
            progress: {
              progress,
              chapterUid,
              chapterTitle: current.chapters[index]?.title,
              readingTime: current.progress?.readingTime,
              updateTime: Math.floor(Date.now() / 1000),
            },
          };
          setDetail(next);
          void dbSet(`book:${bookId}`, next);
        }
      }
      const currentShelf = shelfRef.current;
      if (currentShelf) {
        const nextShelf: ShelfSnapshot = {
          ...currentShelf,
          books: currentShelf.books.map((book) =>
            book.bookId === bookId
              ? {
                  ...book,
                  progress:
                    detailRef.current?.progress?.progress ?? book.progress,
                  readUpdateTime: Math.floor(Date.now() / 1000),
                }
              : book
          ),
        };
        setShelf(nextShelf);
        void dbSet('shelf', nextShelf);
      }
      void dbGet<number[]>(`read:${bookId}`).then((list) => {
        const read = new Set(list ?? []);
        if (read.has(chapterUid)) return;
        read.add(chapterUid);
        void dbSet(`read:${bookId}`, [...read]);
      });
    },
    [setDetail, setShelf]
  );

  const reportReadingTime = useCallback(
    async (bookId: string, seconds: number, fallback?: ReadingTimePosition) => {
      const amount = Math.max(0, Math.floor(seconds));
      if (!amount) return false;
      const known =
        detailRef.current?.book.bookId === bookId
          ? detailRef.current.book
          : shelfRef.current?.books.find((item) => item.bookId === bookId);
      if (known?.imported) return false;
      setReadingSync({ state: 'syncing' });
      try {
        const result = await weread.reportReadingTime(bookId, amount, fallback);
        if (!result.accepted) {
          setReadingSync({ state: 'error', at: Date.now(), message: '未被微信读书接受' });
          return false;
        }
        const current = detailRef.current;
        if (current && current.book.bookId === bookId) {
          const next: BookDetail = {
            ...current,
            book: {
              ...current.book,
              readingTime: (current.book.readingTime ?? 0) + amount,
            },
            progress: current.progress
              ? {
                  ...current.progress,
                  readingTime: (current.progress.readingTime ?? 0) + amount,
                }
              : current.progress,
          };
          setDetail(next);
          void dbSet(`book:${bookId}`, next);
        }
        setReadingSync({ state: 'ok', at: Date.now() });
        return true;
      } catch (error) {
        setReadingSync({
          state: 'error',
          at: Date.now(),
          message: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },
    [setDetail, weread]
  );

  const importBook = useCallback(
    async (bookId: string, title?: string) => {
      const meta = await importBookText(bookId, title);
      if (!meta) return null;
      const current = detailRef.current;
      if (current && current.book.bookId === bookId) {
        const next: BookDetail = {
          ...current,
          book: {
            ...current.book,
            imported: true,
            importedChapters: meta.chapters,
            importedChars: meta.chars,
            importedAt: meta.importedAt,
          },
        };
        setDetail(next);
        void dbSet(`book:${bookId}`, next);
      }
      return meta;
    },
    [setDetail]
  );

  const removeImport = useCallback(
    async (bookId: string) => {
      await removeImportFile(bookId);
      const current = detailRef.current;
      if (current && current.book.bookId === bookId) {
        const next: BookDetail = {
          ...current,
          book: {
            ...current.book,
            imported: false,
            importedChapters: undefined,
            importedChars: undefined,
            importedAt: undefined,
          },
        };
        setDetail(next);
        void dbSet(`book:${bookId}`, next);
      }
    },
    [setDetail]
  );

  const updateSettings = useCallback(async (patch: SettingsPatch) => {
    const incoming = normalizeLlmKey(patch.llm?.apiKey);
    if (incoming) {
      await SecureStore.setItemAsync(LLM_KEY, incoming);
      llmKeyRef.current = incoming;
      setLlmKey(incoming);
    }
    const next = mergeSettings(settingsRef.current, patch);
    settingsRef.current = next;
    setSettings(next);
    await dbSet('settings', next);
    return settingsView(next, Boolean(wereadKeyRef.current), Boolean(llmKeyRef.current));
  }, []);

  const addCustomFont = useCallback(
    async (font: CustomFont) => {
      const list = [
        ...customFontsRef.current.filter((item) => item.key !== font.key),
        font,
      ];
      setCustomFonts(list);
      await dbSet('customFonts', list);
      await Font.loadAsync({ [font.key]: { uri: font.uri } }).catch(() => undefined);
    },
    [setCustomFonts]
  );

  const applyCustomFont = useCallback(
    async (key: string) => {
      const font = customFontsRef.current.find((item) => item.key === key);
      if (!font) return;
      if (!Font.isLoaded(font.key)) {
        await Font.loadAsync({ [font.key]: { uri: font.uri } });
      }
      await updateSettings({ reader: { font: 'custom', customFont: key } });
    },
    [updateSettings]
  );

  const removeCustomFont = useCallback(
    async (key: string) => {
      const font = customFontsRef.current.find((item) => item.key === key);
      if (font) await deleteFontFile(font.uri);
      await Font.unloadAsync(key).catch(() => undefined);
      const list = customFontsRef.current.filter((item) => item.key !== key);
      setCustomFonts(list);
      await dbSet('customFonts', list);
      if (
        settingsRef.current.reader.font === 'custom' &&
        settingsRef.current.reader.customFont === key
      ) {
        await updateSettings({ reader: { font: 'serif', customFont: undefined } });
      }
    },
    [setCustomFonts, updateSettings]
  );

  const clearLlmKey = useCallback(async () => {
    await SecureStore.deleteItemAsync(LLM_KEY).catch(() => undefined);
    llmKeyRef.current = undefined;
    setLlmKey(undefined);
  }, []);

  const refreshWereadKey = useCallback(async () => {
    try {
      const key = await weread.getApiKey();
      if (key) {
        await SecureStore.setItemAsync(WEREAD_KEY, key);
        wereadKeyRef.current = key;
        setWereadKey(key);
        setStatus((previous) => ({ ...previous, hasApiKey: true }));
      }
    } catch {
      // The QR gate remains available.
    }
  }, [setStatus, weread]);

  const loadStats = useCallback(
    async (mode: ReadingStatsMode = 'monthly') => {
      if (statsLoadingRef.current.has(mode)) return;
      statsLoadingRef.current.add(mode);
      setLoadingStats(true);
      const cacheKey = `readingStats:${mode}`;
      try {
        const cached = await dbGet<ReadingStats>(cacheKey);
        if (cached) {
          setStats((previous) =>
            previous && previous.mode === cached.mode && previous.updatedAt >= cached.updatedAt
              ? previous
              : cached
          );
        }
        const next = await weread.fetchReadingStats(mode);
        if (next) {
          const normalized = { ...next, mode };
          setStats(normalized);
          await dbSet(cacheKey, normalized);
        }
      } catch (error) {
        console.log(
          '[stats] load failed',
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        statsLoadingRef.current.delete(mode);
        if (!statsLoadingRef.current.size) setLoadingStats(false);
      }
    },
    [weread]
  );

  const selectAgentBook = useCallback(
    async (bookId: string) => {
      agentBookIdRef.current = bookId;
      const messages = (await dbGet<AgentMessage[]>(`messages:${bookId}`)) ?? [];
      const book =
        detailRef.current?.book.bookId === bookId
          ? detailRef.current.book
          : shelfRef.current?.books.find((item) => item.bookId === bookId);
      setAgent({
        running: false,
        phase: 'idle',
        bookId,
        bookTitle: book?.title,
        messages: reviveAgentMessages(messages),
      });
      setAgentOpen(true);
    },
    [setAgent]
  );

  const openAgent = useCallback(async () => {
    setAgentOpen(true);
    if (agentRef.current.running) return;
    if (!agentRef.current.bookId && agentRef.current.messages.length) return;
    const messages = (await dbGet<AgentMessage[]>(CHAT_MESSAGES_KEY)) ?? [];
    setAgent({
      running: false,
      phase: 'idle',
      messages: reviveAgentMessages(messages),
    });
  }, [setAgent]);

  const closeAgent = useCallback(() => setAgentOpen(false), []);

  const ask = useCallback(
    async (question: string, surface?: string) => {
      if (agentRef.current.running) return;
      const bookId = agentRef.current.bookId;
      const chatKey = bookId ? `messages:${bookId}` : CHAT_MESSAGES_KEY;
      const clean = question.trim() || '有什么可以帮你？';
      const now = Date.now();
      const userMessage: AgentMessage = {
        id: `${now}-user`,
        role: 'user',
        content: clean,
        createdAt: now,
      };
      const assistant: AgentMessage = {
        id: `${now}-assistant`,
        role: 'assistant',
        content: '',
        createdAt: now + 1,
        pending: true,
      };
      const history = agentRef.current.messages;
      const baseMessages = mergeMessage(
        mergeMessage(agentRef.current.messages, userMessage),
        assistant
      );
      // Streaming mutates the assistant message many times per second. Keep
      // React updates live but coalesce SQLite writes, and flush on finish.
      let persistTimer: ReturnType<typeof setTimeout> | null = null;
      let pendingMessages: AgentMessage[] | null = null;
      const writeMessages = (messages: AgentMessage[]) => {
        void dbSet(chatKey, messages.map(compactMessageForStorage));
      };
      const persistMessages = (
        messages: AgentMessage[],
        immediate = false
      ) => {
        pendingMessages = messages;
        if (immediate) {
          if (persistTimer) {
            clearTimeout(persistTimer);
            persistTimer = null;
          }
          const next = pendingMessages;
          pendingMessages = null;
          if (next) writeMessages(next);
          return;
        }
        if (persistTimer) return;
        persistTimer = setTimeout(() => {
          persistTimer = null;
          const next = pendingMessages;
          pendingMessages = null;
          if (next) writeMessages(next);
        }, 900);
      };
      // Show the question and the pending reply before loading a book detail
      // or calling the model. The general chat never waits for a book.
      setAgent({
        running: true,
        phase: 'syncing',
        bookId,
        bookTitle: agentRef.current.bookTitle,
        messages: baseMessages,
      });
      persistMessages(baseMessages, true);

      let detail: BookDetail | undefined;
      if (bookId) {
        const cachedDetail =
          detailRef.current?.book.bookId === bookId ? detailRef.current : null;
        detail = cachedDetail ?? (await loadBook(bookId)) ?? undefined;
        if (!detail) {
          const failed: AgentMessage = {
            ...assistant,
            content: '这本书暂时读不到。',
            pending: false,
            error: true,
          };
          setAgent((previous) => {
            const messages = mergeMessage(previous.messages, failed);
            persistMessages(messages, true);
            return { ...previous, running: false, phase: 'error', messages };
          });
          return;
        }
        setAgent((previous) => ({
          ...previous,
          bookTitle: detail?.book.title,
        }));
      }

      const onUpdate = (message: AgentMessage) => {
        setAgent((previous) => {
          const messages = mergeMessage(previous.messages, message);
          persistMessages(messages);
          return { ...previous, messages };
        });
      };
      const onPhase = (phase: AgentState['phase']) => {
        setAgent((previous) => ({ ...previous, phase }));
      };

      try {
        const final = await runner.run({
          bookId,
          surface: bookId ? undefined : surface,
          question: clean,
          detail,
          settings: settingsRef.current,
          apiKey: llmKeyRef.current,
          assistant,
          history,
          shelf: shelfRef.current?.books ?? [],
          shelfGroups: shelfRef.current?.groups ?? [],
          onUpdate,
          onPhase,
          onUsage: async (usage) => {
            await recordUsage('chat', bookId ?? 'global', usage);
          },
          onShelfChanged: () => {
            void loadShelf(true, true);
            void loadNotebooks(true);
          },
          clientWriteEnabled,
          actions: {
            downloadBook: agentDownloadBook,
            summarizeBook: agentSummarizeBook,
            getDownloadStatus: getAgentDownloadStatus,
            getSummaryProgress: getAgentSummaryProgress,
          },
        });
        setAgent((previous) => {
          const messages = mergeMessage(previous.messages, final);
          persistMessages(messages, true);
          return { ...previous, running: false, phase: 'done', messages };
        });
      } catch (error) {
        const failed: AgentMessage = {
          ...assistant,
          content: error instanceof Error ? error.message : String(error),
          pending: false,
          error: true,
        };
        setAgent((previous) => {
          const messages = mergeMessage(previous.messages, failed);
          persistMessages(messages, true);
          return { ...previous, running: false, phase: 'error', messages };
        });
      }
    },
    [
      agentDownloadBook,
      agentSummarizeBook,
      clientWriteEnabled,
      getAgentDownloadStatus,
      getAgentSummaryProgress,
      loadBook,
      loadNotebooks,
      loadShelf,
      runner,
      setAgent,
      recordUsage,
    ]
  );

  const startCoReading = useCallback(
    () =>
      ask('先给我一张共读卡：这本书在讲什么、我的划线集中在哪、接下来读哪一章、再给我三个追问。'),
    [ask]
  );

  const clearChat = useCallback(async () => {
    const bookId = agentRef.current.bookId;
    await dbDelete(bookId ? `messages:${bookId}` : CHAT_MESSAGES_KEY);
    setAgent((previous) => ({ ...previous, messages: [] }));
  }, [setAgent]);

  const saveChatHistory = useCallback(async (list: ChatHistoryEntry[]) => {
    const next = [...list]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, CHAT_HISTORY_LIMIT);
    await dbSet(CHAT_HISTORY_KEY, next);
    setChatHistory(next);
  }, []);

  const refreshChatHistory = useCallback(async () => {
    const stored = (await dbGet<ChatHistoryEntry[]>(CHAT_HISTORY_KEY)) ?? [];
    await saveChatHistory(stored);
  }, [saveChatHistory]);

  const newChat = useCallback(async () => {
    if (agentRef.current.running) return;
    if (!agentRef.current.bookId) {
      const entry = archiveChatMessages(agentRef.current.messages);
      if (entry) {
        const stored = (await dbGet<ChatHistoryEntry[]>(CHAT_HISTORY_KEY)) ?? [];
        await saveChatHistory([entry, ...stored]);
      }
      await dbDelete(CHAT_MESSAGES_KEY);
    } else {
      await dbDelete(`messages:${agentRef.current.bookId}`);
    }
    setAgent((previous) => ({ ...previous, messages: [] }));
  }, [saveChatHistory, setAgent]);

  const openChatHistory = useCallback(
    async (id: string) => {
      if (agentRef.current.running) return;
      const stored = (await dbGet<ChatHistoryEntry[]>(CHAT_HISTORY_KEY)) ?? [];
      const target = stored.find((item) => item.id === id);
      if (!target) return;
      const activeEntry = agentRef.current.bookId
        ? null
        : archiveChatMessages(agentRef.current.messages);
      const remaining = stored.filter((item) => item.id !== id);
      await saveChatHistory(activeEntry ? [activeEntry, ...remaining] : remaining);
      const messages = reviveAgentMessages(
        target.messages.slice(-80).map((message) => ({
          ...message,
          pending: false,
        }))
      );
      await dbSet(CHAT_MESSAGES_KEY, messages);
      agentBookIdRef.current = undefined;
      setAgent({
        running: false,
        phase: 'idle',
        messages,
      });
    },
    [saveChatHistory, setAgent]
  );

  const deleteChatHistoryEntry = useCallback(
    async (id: string) => {
      const stored = (await dbGet<ChatHistoryEntry[]>(CHAT_HISTORY_KEY)) ?? [];
      await saveChatHistory(stored.filter((item) => item.id !== id));
    },
    [saveChatHistory]
  );

  const requestClientQr = useCallback(
    () => weread.requestClientQr(),
    [weread]
  );
  const pollClientQr = useCallback(
    (uuid: string, last?: number) => weread.pollClientQr(uuid, last),
    [weread]
  );
  const exchangeClientLogin = useCallback(
    async (code: string) => {
      await weread.exchangeClientLogin(code);
      setClientWriteEnabled(true);
    },
    [weread]
  );

  const settingsValue = useMemo(
    () => settingsView(settings, Boolean(wereadKey), Boolean(llmKey)),
    [llmKey, settings, wereadKey]
  );

  const agentBook = useMemo(() => {
    const id = agent.bookId;
    if (!id) return undefined;
    if (detail?.book.bookId === id) return detail.book;
    return shelf?.books.find((book) => book.bookId === id);
  }, [agent.bookId, detail, shelf]);

  const value = useMemo<AppContextValue>(
    () => ({
      checking,
      loginBusy,
      status,
      showLogin,
      searchOpen,
      setSearchOpen,
      qrData,
      qrExpired,
      webLoginDetected,
      loginState,
      loginMode,
      loginError,
      loginDebug,
      settings: settingsValue,
      shelf,
      loadingShelf,
      notebooks,
      loadingNotebooks,
      detail,
      detailLoading,
      selectedBookId,
      stats,
      loadingStats,
      agent,
      agentOpen,
      agentBook,
      chatHistory,
      customFonts,
      readingSync,
      downloads,
      aiSummary,
      usageVersion,
      getBookUsage,
      startAiSummary,
      summarizeBook,
      cancelAiSummary,
      login,
      webLogin: startWebLogin,
      refreshQr,
      logLogin: appendLoginDebug,
      markLoginQrSaved,
      checkLoginNow,
      checkLoginStatus,
      checkWebLogin,
      checkSessionLogin,
      submitLoginOtp,
      prepareQr,
      logout,
      relogin,
      refreshShelf: () => loadShelf(true),
      refreshNotebooks: () => loadNotebooks(true),
      removeFromShelf,
      loadBook,
      getChapter,
      downloadBook,
      cancelDownloads,
      updateReadingProgress,
      reportReadingTime,
      importBook,
      removeImport,
      updateSettings,
      clearLlmKey,
      refreshWereadKey,
      loadStats,
      addCustomFont,
      removeCustomFont,
      applyCustomFont,
      openAgent,
      selectAgentBook,
      closeAgent,
      ask,
      startCoReading,
      clearChat,
      refreshChatHistory,
      newChat,
      openChatHistory,
      deleteChatHistoryEntry,
      requestClientQr,
      pollClientQr,
      exchangeClientLogin,
      completeClientLogin,
      clearAllData,
      clientWriteEnabled,
    }),
    [
      agent,
      agentBook,
      agentOpen,
      chatHistory,
      aiSummary,
      usageVersion,
      getBookUsage,
      appendLoginDebug,
      ask,
      checking,
      checkLoginNow,
      checkLoginStatus,
      checkWebLogin,
      checkSessionLogin,
      clearChat,
      refreshChatHistory,
      newChat,
      openChatHistory,
      deleteChatHistoryEntry,
      clearLlmKey,
      clearAllData,
      closeAgent,
      clientWriteEnabled,
      completeClientLogin,
      exchangeClientLogin,
      pollClientQr,
      requestClientQr,
      customFonts,
      detail,
      detailLoading,
      getChapter,
      downloadBook,
      cancelDownloads,
      importBook,
      loadBook,
      loadNotebooks,
      loadShelf,
      loadStats,
      loadingNotebooks,
      loadingShelf,
      loadingStats,
      login,
      loginBusy,
      loginDebug,
      loginError,
      loginMode,
      loginState,
      logout,
      markLoginQrSaved,
      notebooks,
      openAgent,
      prepareQr,
      qrData,
      qrExpired,
      webLoginDetected,
      readingSync,
      downloads,
      downloadBook,
      cancelDownloads,
      refreshQr,
      refreshWereadKey,
      relogin,
      removeCustomFont,
      removeFromShelf,
      removeImport,
      selectAgentBook,
      selectedBookId,
      settingsValue,
      shelf,
      showLogin,
      searchOpen,
      startAiSummary,
      summarizeBook,
      cancelAiSummary,
      startCoReading,
      startWebLogin,
      stats,
      status,
      submitLoginOtp,
      addCustomFont,
      applyCustomFont,
      updateReadingProgress,
      reportReadingTime,
      updateSettings,
    ]
  );

  return (
    <AppContext.Provider value={value}>
      {webMounted ? (
        <WebViewHost
          ref={hostRef}
          onQr={onWebQr}
          onLoginUid={onWebLoginUid}
          onLoginPoll={onWebLoginPoll}
          onCookieState={onCookieState}
          onLoginDetected={onLoginDetected}
          onReady={onReady}
        />
      ) : null}
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}
