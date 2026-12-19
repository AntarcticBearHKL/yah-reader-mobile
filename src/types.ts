export type View = 'shelf' | 'reading' | 'notes';
export type ReadingStatsMode = 'weekly' | 'monthly' | 'annually' | 'overall';
export type BookFilter = 'all' | 'reading' | 'finished';
export type AgentPhase = 'idle' | 'syncing' | 'thinking' | 'tools' | 'writing' | 'done' | 'error';
export type DetailTab = 'chapters' | 'highlights' | 'thoughts';
export type ReaderTheme = 'paper' | 'sepia' | 'green' | 'gray' | 'night';
export type ReaderFont = 'system' | 'serif' | 'sans' | 'rounded' | 'custom';
export type ReaderTextAlign = 'left' | 'right' | 'justify';

export interface WeReadStatus {
  loggedIn: boolean;
  hasApiKey: boolean;
  vid?: string;
  nickname?: string;
  avatar?: string;
  lastSyncAt?: number;
  error?: string;
}

export interface Book {
  bookId: string;
  title: string;
  author: string;
  translator?: string;
  cover?: string;
  category?: string;
  intro?: string;
  publisher?: string;
  publishTime?: string;
  isbn?: string;
  wordCount?: number;
  rating?: number;
  ratingCount?: number;
  ratingLabel?: string;
  price?: number;
  payType?: number;
  format?: string;
  soldout?: boolean;
  finishReading?: boolean;
  isTop?: boolean;
  secret?: boolean;
  readUpdateTime?: number;
  updateTime?: number;
  progress?: number;
  readingTime?: number;
  noteCount?: number;
  bookmarkCount?: number;
  reviewCount?: number;
  chapterCount?: number;
  readerLink?: string;
  deepLink?: string;
  imported?: boolean;
  importedChapters?: number;
  importedChars?: number;
  importedAt?: number;
}

export interface Chapter {
  chapterUid: number;
  chapterIdx: number;
  title: string;
  level: number;
  wordCount?: number;
  price?: number;
  paid?: boolean;
  updateTime?: number;
  anchors?: string[];
}

export interface ChapterBlock {
  type: 'p' | 'h1' | 'h2' | 'h3' | 'img';
  text?: string;
  src?: string;
  hidden?: boolean;
  blockId?: string;
  blockIndex?: number;
  blockHash?: string;
  charOffset?: number;
}

export interface ChapterContent {
  bookId: string;
  chapterUid: number;
  blocks: ChapterBlock[];
  parseVersion?: number;
}

export interface BlockSummary {
  blockId: string;
  blockHash: string;
  gist: string;
  updatedAt: number;
}

export interface ChapterSummary {
  overview: string;
  updatedAt: number;
}

export interface AiBookState {
  enabled: boolean;
  startChapterUid?: number;
  endChapterUid?: number;
  updatedAt: number;
}

export interface AiSummaryState {
  running: boolean;
  bookId?: string;
  totalChapters: number;
  doneChapters: number;
  totalBlocks: number;
  doneBlocks: number;
  failedBlocks: number;
  error?: string;
}

export interface Highlight {
  bookmarkId: string;
  bookId: string;
  chapterUid?: number;
  chapterTitle?: string;
  markText: string;
  createTime?: number;
  range?: string;
  colorStyle?: number;
}

export interface Thought {
  reviewId: string;
  content: string;
  abstract?: string;
  chapterUid?: number;
  chapterIdx?: number;
  chapterName?: string;
  createTime?: number;
  star?: number;
  range?: string;
  isFinish?: boolean;
}

export interface PublicReview {
  reviewId: string;
  content: string;
  authorName?: string;
  authorAvatar?: string;
  star?: number;
  createTime?: number;
  chapterName?: string;
  isFinish?: boolean;
}

export interface PopularHighlight {
  bookmarkId?: string;
  markText: string;
  chapterUid?: number;
  chapterTitle?: string;
  totalCount?: number;
  range?: string;
}

export interface BookProgress {
  progress: number;
  chapterUid?: number;
  chapterIdx?: number;
  chapterTitle?: string;
  chapterOffset?: number;
  summary?: string;
  readingTime?: number;
  updateTime?: number;
  finishTime?: number;
  isStarted?: boolean;
}

export interface BookDetail {
  book: Book;
  chapters: Chapter[];
  highlights: Highlight[];
  thoughts: Thought[];
  popular: PopularHighlight[];
  reviews: PublicReview[];
  progress?: BookProgress;
  syncedAt: number;
}

export interface Notebook {
  bookId: string;
  book: Book;
  reviewCount: number;
  noteCount: number;
  bookmarkCount: number;
  readingProgress?: number;
  markedStatus?: number;
  sort?: number;
}

export interface ReadingBucket {
  at: number;
  seconds: number;
}

export interface ReadingStats {
  mode: string;
  totalReadTime: number;
  readDays: number;
  dayAverageReadTime: number;
  compare?: number;
  updatedAt: number;
  readTimes: ReadingBucket[];
  readLongest: Array<{
    bookId?: string;
    title?: string;
    author?: string;
    cover?: string;
    readTime: number;
    tags?: string[];
  }>;
  readStat: Array<{ stat: string; counts: string }>;
  preferCategory: Array<{
    title: string;
    readingTime: number;
    readingCount: number;
  }>;
  preferAuthor: Array<{ name: string; readTime: string; count: number }>;
  preferTimeWord?: string;
  preferCategoryWord?: string;
  rankText?: string;
}

export interface ShelfGroup {
  archiveId: number;
  name: string;
  bookIds: string[];
}

export interface ShelfSnapshot {
  books: Book[];
  total: number;
  syncedAt: number;
  groups?: ShelfGroup[];
}

export interface AgentToolCall {
  name: string;
  label: string;
  status: 'running' | 'done' | 'error';
  detail?: string;
  durationMs?: number;
}

export interface AgentDebugMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: Array<{ id: string; name: string; arguments: string }>;
  toolCallId?: string;
  truncated?: boolean;
}

export interface AgentDebugCall {
  id: string;
  name: string;
  label: string;
  arguments: string;
  argumentsTruncated?: boolean;
  result?: string;
  resultChars?: number;
  resultTruncated?: boolean;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
  error?: string;
}

export interface AgentDebugStep {
  round: number;
  messages: AgentDebugMessage[];
  reasoning?: string;
  response?: string;
  responseTruncated?: boolean;
  calls: AgentDebugCall[];
  durationMs?: number;
  usage?: unknown;
  error?: string;
}

export interface AgentDebugTool {
  name: string;
  label: string;
  description: string;
  enabled: boolean;
}

export interface AgentDebug {
  startedAt: number;
  finishedAt?: number;
  model: {
    baseUrl: string;
    model: string;
    temperature: number;
    maxTokens: number;
    maxToolCalls: number;
  };
  systemPrompt: string;
  userMessage: string;
  userMessageTruncated?: boolean;
  tools: AgentDebugTool[];
  steps: AgentDebugStep[];
  fallback?: 'no-key' | 'llm-error';
  error?: string;
  usage?: unknown;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  source?: 'llm' | 'local';
  tools?: AgentToolCall[];
  pending?: boolean;
  error?: boolean;
  debug?: AgentDebug;
  durationMs?: number;
}

export interface ChatHistoryEntry {
  id: string;
  title: string;
  messages: AgentMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface AgentState {
  running: boolean;
  phase: AgentPhase;
  bookId?: string;
  bookTitle?: string;
  messages: AgentMessage[];
  lastAction?: string;
}

export interface LlmSettings {
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  maxToolCalls: number;
}

export interface ReadingSettings {
  maxToolCalls: number;
  contextNotes: number;
  includePublicReviews: boolean;
  autoSync: boolean;
  syncReadingTime: boolean;
  downloadConcurrency: number;
}

export type DownloadStatus = 'queued' | 'running' | 'done' | 'failed';

export interface BookDownloadState {
  bookId: string;
  title: string;
  done: number;
  total: number;
  status: DownloadStatus;
  error?: string;
}


export interface ReaderPreferences {
  fontSize: number;
  lineHeight: number;
  theme: ReaderTheme;
  font: ReaderFont;
  customFont?: string;
  textAlign: ReaderTextAlign;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
}

export interface CustomFont {
  key: string;
  family: string;
  displayName?: string;
  category?: string;
  chinese: boolean;
  uri: string;
  size?: number;
  downloadedAt: number;
}

export interface AppSettings {
  llm: LlmSettings;
  reading: ReadingSettings;
  reader: ReaderPreferences;
  tools: Record<string, boolean>;
}

export interface SettingsView {
  llm: LlmSettings & { hasApiKey: boolean };
  reading: ReadingSettings;
  reader: ReaderPreferences;
  tools: Record<string, boolean>;
  wereadApiKeySet: boolean;
}

export interface SettingsPatch {
  llm?: Partial<LlmSettings> & { apiKey?: string };
  reading?: Partial<ReadingSettings>;
  reader?: Partial<ReaderPreferences>;
  tools?: Record<string, boolean>;
}

export interface ToolMeta {
  name: string;
  label: string;
  description: string;
  group: '书籍' | '笔记' | '阅读' | '检索';
  defaultEnabled: boolean;
  parameters: Record<string, unknown>;
}

export interface ImportedBookMeta {
  bookId: string;
  title: string;
  chapters: number;
  chars: number;
  importedAt: number;
  source: string;
}
