import type {
  AgentDebug,
  AgentDebugCall,
  AgentDebugMessage,
  AgentDebugStep,
  AgentDebugTool,
  AgentMessage,
  AgentToolCall,
  AppSettings,
  BlockSummary,
  Book,
  BookDetail,
  ChapterBlock,
  ChapterContent,
  ChapterSummary,
  ReadingSettings,
  ShelfGroup,
} from '@/types';
import { dbGet, dbKeys } from './db';
import { CHAPTER_PARSE_VERSION } from './chapter';
import {
  readChapterSummaries,
  readSummaryChapterSets,
} from './chapterCache';
import { readImportedChapter, searchImportedText } from './import';
import { chat, type LlmMessage, type LlmResult, type LlmTool } from './llm';
import { isSummaryTarget, segmentChapter } from './segment';
import { TOOL_META } from './tools';
import { searchWeb } from './webSearch';
import type { BookAvailability, WereadClient } from './weread';

export const SYSTEM_PROMPT = `你是寻页（PageHound），一个中文阅读助手。

这个对话不绑定某一本书。你可以聊书架上的任何书、帮读者找书、查阅读进度、整理笔记，也可以联网查资料。

规则：
1. 只根据工具返回的书架、书籍资料、目录、正文、读者本人的划线/想法、热门划线、公开书评和外部资料回答。没有依据时直接说没有看到，不要编造原文。
2. 用户提到某本书时，先用 list_shelf_books、search_library 或 search_weread_books 找到它，再用返回的 bookId 调用需要书籍的工具。不要默认在聊最近读的那本，也不要把别的书的内容套到当前问题里。
3. 严格区分三种材料：读者的划线/想法（“你”）、热门划线（“很多读者”）、公开书评（“别人”）。不要把热门划线说成读者自己的。
4. 引用原文时尽量注明章节名；不确定章节就不写章节。引用联网搜索结果时注明来源链接。
5. 回答要短、具体、有判断。不要写营销文案，不要用“首先/其次/最后”堆结构。
6. 如果读者问某本书讲什么，先给一句判断，再给两三条依据；不要复述简介。
7. 如果读者问“我读到哪了”但没有指定书，先按最近阅读挑一本并说明是哪本，再给进度、当前章节、剩余章节和一个具体的下一步。
8. 如果读者问“帮我整理笔记”，按主题归类，不要按时间流水账。
9. 如果读者问“给我问题”，问题要能直接带到阅读里，不要泛泛而谈。
10. 需要更多材料时调用工具；不要凭空猜测。可以按需连续调用工具，不限次数，直到资料足够回答；互不依赖的工具调用可以放在同一轮同时发起（应用会并发执行），有先后依赖的工具必须等上一步成功后再调用（例如先 search_weread_books / add_shelf_books 再加书或移书，先 download_book 完成后再 summarize_book），资料足够后直接给出最终回答。
11. 可以用 list_shelf_books 分页浏览书架，用 get_shelf_categories 看分类构成和代表书，用 search_weread_books 搜微信读书全站，用 check_book_availability 检查一本/多本或一组候选书是否已售罄下架（传 bookIds/bookId 或 query；soldout=true 时返回 available=false 和原因），用 web_search 查外部资料；用 get_book_info / get_chapters / read_chapter_segments 查看书籍信息、目录和逐段正文（含图片路径）。搜到书后先看 soldout/available：soldout=true 的书不要推荐、加入书架、下载或摘要；不确定时先调用 check_book_availability，若书已售罄就告知读者并优先推荐 available=true 的其他结果。推荐书单或加入书架前把不可用书排除掉，不要对同一本下架书反复重试工具。
12. 书内找原句优先 search_book_text / find_quote；看段落前后用 get_chapter_context；检查总结覆盖用 get_summary_status；读后复盘用 get_book_digest；跨书找笔记用 search_all_notes；搜索笔记用 search_notes / list_notes；对比热门划线用 compare_highlights；导出笔记用 export_notes。首页「分析」页的数据用 get_reading_overview；首页「笔记」页的笔记总览、书单和具体笔记用 get_notes_overview / list_notebooks / list_notes。
13. 书架写操作（添加书、建组、移书、删组、删除书并清理记录）已经可用：用户明确要求时直接调用 add_shelf_books / delete_books / create_shelf_group / move_books_to_group / delete_shelf_group。添加书先用 search_weread_books 或 search_library 找到 bookId，再用 add_shelf_books 加入书架，不要说不能加书；搜索结果里 soldout=true（或 check_book_availability 返回 status=soldout）表示该书在微信读书已售罄/下架，无法加入书架，也无法下载或摘要，不要反复重试同一本，直接告诉读者这本书暂不可用并推荐同主题的可用版本；批量加入时如实报告成功和失败的书。删除书用 delete_books：它会自动把书移出书架，并清理相关划线与笔记、书签、想法/书评、阅读记录/阅读状态、浏览记录以及本机缓存，不需要读者手动删记录，不要说不能删书；导入书的上传源文件可能仍由微信读书服务端保留。建组先用 get_shelf_groups 确认分组，用 list_shelf_books / search_library 确认 bookId；一次最多添加、移或删除 40 本。如果读者要求连同分组里的书一起删除，先用 get_shelf_groups 查组内 bookIds，再用 delete_books 移除这些书，最后删除分组。删除非空分组要先说明书默认会保留在书架，并在用户确认后传 force=true。写成功后按工具返回确认，不要再说“不能写”或“没有工具”；移书只移动已在书架里的书，不在书架的书不会生效。
14. 如果写工具返回凭据或权限错误，让读者打开「我的 → 书架写权限」扫码启用客户端登录；不要编造成功，也不要反复重试同一个失败请求。
15. 下载与 AI 摘要已经可以在系统里操作：用户要求下载某本书到本机时调用 download_book；要求给某本书生成/写入摘要时调用 summarize_book（它会生成段总结、章概要和书内摘要并写回书籍，不是只在聊天里说摘要）。summarize_book 会在需要时自动先下载未下载章节；也可以先调用 download_book 再调用 summarize_book。download_book 和 summarize_book 都只是提交任务，调用后立即返回，不会等待整本下载或摘要全部完成；多本书可以分别调用，摘要会按队列顺序执行。用户问下载进度时调用 get_download_status（可传 bookId），问摘要进度或哪些段落已总结时调用 get_summary_status，能看到实时运行进度和已保存覆盖情况。启动后不要谎称已完成，可说明正在后台执行并报告工具查到的进度；不要把摘要、下载说成做不到。对已售罄/下架（soldout=true）或加入书架失败的书，不要下载或摘要，先解决书是否可用。
16. 用简体中文回答，并使用标准 Markdown：标题、列表、粗体、引用、表格、任务列表、删除线、==高亮==、~下标~、^上标^、$行内公式$、$$块公式$$。短回答优先用段落，不要为了排版堆标题；不要输出 HTML。`;

const PROMPT_LIMIT = 40_000;
const MESSAGE_LIMIT = 6_000;
const ARGUMENT_LIMIT = 4_000;
const RESULT_LIMIT = 4_000;
const RESPONSE_LIMIT = 8_000;
const ERROR_LIMIT = 1_500;
const HISTORY_MAX_MESSAGES = 20;
const HISTORY_MAX_CHARS = 16_000;
const HISTORY_MESSAGE_CHARS = 4_000;
const SEARCH_ALL_BUDGET_MS = 60_000;
const SEARCH_DOWNLOADED_BUDGET_MS = 30_000;
const SEARCH_CONCURRENCY = 4;
const TOOL_TIMEOUT_MS = 60_000;
const SEARCH_TOOL_TIMEOUT_MS = 90_000;

function toolOutputError(output: unknown): string | undefined {
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return undefined;
  }
  const error = (output as Record<string, unknown>).error;
  return typeof error === 'string' && error.trim() ? error.trim() : undefined;
}

function bookLabel(bookId: string, known?: Book): string {
  return known?.title && known.title !== '未命名'
    ? `《${known.title}》`
    : bookId;
}

const DETAIL_TOOLS = new Set([
  'get_book_info',
  'get_chapters',
  'get_progress',
  'get_my_notes',
  'list_notes',
  'get_popular_highlights',
  'get_public_reviews',
  'read_chapter_segments',
  'search_book_text',
  'find_quote',
  'get_chapter_context',
  'get_summary_status',
  'get_book_digest',
  'compare_highlights',
  'export_notes',
  'read_book_chapter',
]);

const BOOK_ID_TOOLS = new Set([
  ...DETAIL_TOOLS,
  'search_imported_text',
  'read_imported_chapter',
  'download_book',
  'summarize_book',
]);

function capForDebug(text: string, limit: number): { text: string; truncated: boolean } {
  const value = text ?? '';
  return value.length > limit
    ? { text: `${value.slice(0, limit)}…`, truncated: true }
    : { text: value, truncated: false };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) return Promise.reject(new Error('timeout'));
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function formatHours(seconds?: number): string {
  const value = Math.max(0, Math.round(seconds ?? 0));
  if (!value) return '还没有记录';
  const hours = Math.floor(value / 3600);
  const minutes = Math.round((value % 3600) / 60);
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  return `${minutes} 分钟`;
}

function formatRating(value?: number): string {
  if (!value) return '暂无评分';
  let rating = value;
  while (rating > 100) rating /= 10;
  return `${rating.toFixed(1)}%`;
}

function clip(text: string, length: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length)}…` : clean;
}

function truncateNumber(value?: number): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number) || number <= 0) return '0';
  if (number >= 100_000_000) return `${(number / 100_000_000).toFixed(1)} 亿`;
  if (number >= 10_000) return `${(number / 10_000).toFixed(1)} 万`;
  return String(Math.round(number));
}

export interface AgentDownloadResult {
  ok: boolean;
  status?: 'queued' | 'running' | 'done' | 'failed';
  title?: string;
  done?: number;
  total?: number;
  percent?: number;
  error?: string;
  message?: string;
}

export interface AgentSummaryResult {
  ok: boolean;
  started?: boolean;
  queued?: boolean;
  status?: string;
  bookId?: string;
  title?: string;
  chapters?: number;
  error?: string;
  message?: string;
}

export interface AgentDownloadStatusItem {
  bookId: string;
  title: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  done: number;
  total: number;
  percent: number;
  error?: string;
}

export interface AgentDownloadStatusResult {
  bookId?: string;
  title?: string;
  status?: 'idle' | 'partial' | 'queued' | 'running' | 'done' | 'failed';
  done?: number;
  total?: number;
  percent?: number;
  downloadedChapters?: number;
  totalChapters?: number;
  error?: string;
  jobs: AgentDownloadStatusItem[];
}

export interface AgentSummaryProgressResult {
  running: boolean;
  queued?: boolean;
  queuedBookId?: string;
  queuedTitle?: string;
  queuedReason?: string;
  activeBookId?: string;
  bookId?: string;
  title?: string;
  matchesBook?: boolean;
  totalChapters: number;
  doneChapters: number;
  totalBlocks: number;
  doneBlocks: number;
  failedBlocks: number;
  percent: number;
  error?: string;
  queue?: Array<{
    bookId: string;
    title: string;
    status: string;
  }>;
}

export interface AgentActions {
  downloadBook?: (bookId: string) => Promise<AgentDownloadResult>;
  summarizeBook?: (
    bookId: string,
    options?: { regenerate?: boolean }
  ) => Promise<AgentSummaryResult>;
  getDownloadStatus?: (bookId?: string) => Promise<AgentDownloadStatusResult>;
  getSummaryProgress?: (
    bookId?: string
  ) => Promise<AgentSummaryProgressResult>;
}

export interface AgentRunOptions {
  bookId?: string;
  /** Home tab / surface the reader opened the chat from. */
  surface?: string;
  question: string;
  detail?: BookDetail;
  settings: AppSettings;
  apiKey?: string;
  assistant: AgentMessage;
  /** Earlier turns in this same chat (book chat or general chat). */
  history?: AgentMessage[];
  shelf: Book[];
  shelfGroups?: ShelfGroup[];
  onUpdate: (message: AgentMessage) => void;
  onPhase: (phase: 'thinking' | 'tools' | 'writing' | 'done' | 'error') => void;
  onUsage?: (usage: unknown) => void | Promise<void>;
  onShelfChanged?: () => void | Promise<void>;
  clientWriteEnabled?: boolean;
  actions?: AgentActions;
}

interface AgentRunInternal extends AgentRunOptions {
  debug: AgentDebug;
  userMessage: string;
}

export class AgentRunner {
  private shelfChanged = false;

  constructor(private readonly weread: WereadClient) {}

  private enabledTools(settings: AppSettings): LlmTool[] {
    return TOOL_META.filter((tool) => settings.tools[tool.name] !== false).map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }

  private toolLabel(name: string): string {
    return TOOL_META.find((tool) => tool.name === name)?.label ?? name;
  }

  private debugToolList(settings: AppSettings): AgentDebugTool[] {
    return TOOL_META.map((tool) => ({
      name: tool.name,
      label: tool.label,
      description: tool.description,
      enabled: settings.tools[tool.name] !== false,
    }));
  }

  private createDebug(settings: AppSettings, userMessage: string): AgentDebug {
    const prompt = capForDebug(userMessage, PROMPT_LIMIT);
    return {
      startedAt: Date.now(),
      model: {
        baseUrl: settings.llm.baseUrl,
        model: settings.llm.model,
        temperature: settings.llm.temperature,
        maxTokens: settings.llm.maxTokens,
        maxToolCalls: settings.reading.maxToolCalls,
      },
      systemPrompt: SYSTEM_PROMPT,
      userMessage: prompt.text,
      userMessageTruncated: prompt.truncated,
      tools: this.debugToolList(settings),
      steps: [],
    };
  }

  private debugMessage(message: LlmMessage): AgentDebugMessage {
    const content = capForDebug(message.content ?? '', MESSAGE_LIMIT);
    const toolCalls = message.tool_calls?.map((call) => ({
      id: call.id,
      name: call.function.name,
      arguments: capForDebug(call.function.arguments ?? '', ARGUMENT_LIMIT).text,
    }));
    const toolArgumentsTruncated = (message.tool_calls ?? []).some(
      (call) => (call.function.arguments ?? '').length > ARGUMENT_LIMIT
    );
    return {
      role: message.role,
      content: content.text,
      toolCalls,
      toolCallId: message.tool_call_id,
      truncated: content.truncated || toolArgumentsTruncated,
    };
  }

  private noteContext(detail: BookDetail, settings: ReadingSettings): string {
    const lines: string[] = [];
    const budget = Math.max(8, Math.min(80, settings.contextNotes));
    const highlights = detail.highlights.slice(0, budget);
    const thoughts = detail.thoughts.slice(0, Math.min(30, budget));
    if (highlights.length) {
      lines.push('【读者的划线】');
      for (const item of highlights) {
        lines.push(`- ${item.chapterTitle ? `[${item.chapterTitle}] ` : ''}${clip(item.markText, 180)}`);
      }
    } else {
      lines.push('【读者的划线】这本书还没有划线。');
    }
    if (thoughts.length) {
      lines.push('【读者的想法】');
      for (const item of thoughts) {
        lines.push(
          `- ${item.chapterName ? `[${item.chapterName}] ` : ''}${item.abstract ? `原文：${clip(item.abstract, 110)}；` : ''}想法：${clip(item.content, 160)}`
        );
      }
    }
    if (detail.popular.length) {
      lines.push('【热门划线（很多读者，不等于读者本人）】');
      for (const item of detail.popular.slice(0, 8)) {
        lines.push(
          `- ${item.chapterTitle ? `[${item.chapterTitle}] ` : ''}${clip(item.markText, 150)}（${item.totalCount ?? 0} 人划线）`
        );
      }
    }
    if (settings.includePublicReviews && detail.reviews.length) {
      lines.push('【公开书评（别人）】');
      for (const item of detail.reviews.slice(0, 5)) {
        lines.push(`- ${item.authorName ?? '读者'}：${clip(item.content, 220)}`);
      }
    }
    return lines.join('\n');
  }

  private bookContext(detail: BookDetail, settings: AppSettings): string {
    const { book, chapters, progress } = detail;
    const lines: string[] = [];
    lines.push('【书籍信息】');
    lines.push(`书名：${book.title}`);
    lines.push(`作者：${book.author}${book.translator ? `；译者：${book.translator}` : ''}`);
    if (book.publisher || book.publishTime) {
      lines.push(`版本：${book.publisher ?? '未知出版社'} ${book.publishTime ?? ''}`.trim());
    }
    if (book.isbn) lines.push(`ISBN：${book.isbn}`);
    if (book.wordCount) lines.push(`字数：${truncateNumber(book.wordCount)}`);
    lines.push(
      `评分：${formatRating(book.rating)}${book.ratingCount ? `（${truncateNumber(book.ratingCount)} 人评价）` : ''}`
    );
    if (book.category) lines.push(`分类：${book.category}`);
    if (book.intro) lines.push(`简介：${clip(book.intro, 600)}`);
    lines.push('');
    lines.push('【阅读进度】');
    lines.push(
      `进度：${progress?.progress ?? book.progress ?? 0}%${progress?.chapterTitle ? `；当前章节：${progress.chapterTitle}` : ''}`
    );
    lines.push(`累计阅读：${formatHours(progress?.readingTime ?? book.readingTime)}`);
    lines.push(`目录：${chapters.length} 章`);
    lines.push('');
    if (chapters.length) {
      lines.push('【目录】');
      const head = chapters.slice(0, 90);
      for (const chapter of head) {
        lines.push(
          `${'  '.repeat(Math.max(0, chapter.level - 1))}- [${chapter.chapterUid}] ${chapter.title}${chapter.wordCount ? `（${truncateNumber(chapter.wordCount)} 字）` : ''}`
        );
      }
      if (chapters.length > head.length) lines.push(`……还有 ${chapters.length - head.length} 章`);
      lines.push('');
    }
    lines.push(this.noteContext(detail, settings.reading));
    lines.push('');
    lines.push(
      '【正文】可以用 get_chapters 拿目录，用 read_chapter_segments 逐段查看正文、总结覆盖和图片路径；如果读者导入过这本书的正文，也可以用 search_imported_text / read_imported_chapter 读原文。不要编造没有读过的内容。'
    );
    return lines.join('\n');
  }

  private generalContext(options: AgentRunOptions): string {
    const { question, shelf, shelfGroups } = options;
    const lines: string[] = [];
    lines.push('【书架概况】');
    lines.push(`书架共 ${shelf.length} 本。`);
    if (shelfGroups?.length) {
      lines.push('分组：');
      for (const group of shelfGroups.slice(0, 20)) {
        lines.push(`- ${group.name}（${group.bookIds.length} 本，archiveId=${group.archiveId}）`);
      }
    }
    const recent = [...shelf]
      .sort((a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0))
      .slice(0, 8);
    if (recent.length) {
      lines.push('');
      lines.push('【最近阅读/更新】');
      for (const book of recent) {
        lines.push(
          `- ${book.title} · ${book.author} · ${book.progress ?? 0}% · bookId=${book.bookId}`
        );
      }
    }
    lines.push('');
    lines.push('【书架写权限】');
    lines.push(
      options.clientWriteEnabled
        ? '已启用。可以直接调用 add_shelf_books、delete_books、create_shelf_group、move_books_to_group、delete_shelf_group，不要再说没有写权限，也不要让读者手动加书、删书或建组。'
        : '未启用。读者要加书/删书/建组/移书/删组时，先让他到「我的 → 书架写权限」扫码启用，再调用写工具。'
    );
    lines.push('');
    lines.push('【对话方式】');
    lines.push(
      '这是通用对话，不绑定某一本书。用户提到书名时，先用 list_shelf_books、search_library 或 search_weread_books 找到对应 bookId，再调用需要 bookId 的工具；不要默认在聊最近读的那本。'
    );
    const surfaceLabel =
      options.surface === 'recent'
        ? '最近'
        : options.surface === 'insights'
          ? '分析'
          : options.surface === 'notes'
            ? '笔记'
            : options.surface === 'shelf'
              ? '书架'
              : '';
    if (surfaceLabel) {
      const hint =
        options.surface === 'recent'
          ? '优先使用 list_shelf_books / get_progress / get_reading_overview / search_library'
          : options.surface === 'insights'
            ? '优先使用 get_reading_overview / get_reading_stats / get_summary_status / get_download_status'
            : options.surface === 'notes'
              ? '优先使用 get_notes_overview / list_notebooks / list_notes / search_notes / search_all_notes / export_notes'
              : '优先使用 list_shelf_books / get_shelf_groups / add_shelf_books / delete_books / create_shelf_group / move_books_to_group / delete_shelf_group / download_book / summarize_book';
      lines.push('');
      lines.push(
        `【当前页面】读者从首页「${surfaceLabel}」标签进入对话，可优先考虑该页相关工具（${hint}），但不要限制回答其他问题。`
      );
    }
    lines.push('');
    lines.push('【读者的问题】');
    lines.push(question);
    return lines.join('\n');
  }

  private async chapterBlocks(
    bookId: string,
    chapterUid: number,
    readerLink?: string
  ): Promise<ChapterBlock[]> {
    const cached = await dbGet<ChapterContent>(
      `chapter:${bookId}:${chapterUid}`
    );
    const source =
      cached?.blocks?.length &&
      cached?.parseVersion === CHAPTER_PARSE_VERSION
        ? cached
        : await this.weread.getChapter(bookId, chapterUid, readerLink);
    return segmentChapter(source.blocks).filter((block) => !block.hidden);
  }

  private chapterTitle(
    detail: BookDetail,
    chapterUid: number
  ): string | undefined {
    return detail.chapters.find(
      (chapter) => chapter.chapterUid === chapterUid
    )?.title;
  }

  private async detailForNotes(
    bookId: string,
    detail: BookDetail
  ): Promise<BookDetail> {
    if (
      detail.highlights.length ||
      detail.thoughts.length ||
      detail.popular.length
    ) {
      return detail;
    }
    try {
      return await withTimeout(
        this.weread.fetchBook(bookId, detail.book, true),
        20_000
      );
    } catch {
      return detail;
    }
  }

  private async detailForTool(
    bookId: string,
    currentBookId: string | undefined,
    currentDetail: BookDetail | undefined
  ): Promise<BookDetail> {
    if (bookId === currentBookId && currentDetail) return currentDetail;
    const cached = await dbGet<BookDetail>(`book:${bookId}`);
    const known = this.weread.getCachedBook(bookId);
    if (cached?.chapters?.length) {
      const needsTitle =
        (!cached.book.title || cached.book.title === '未命名') &&
        Boolean(known?.title && known.title !== '未命名');
      const needsSoldout =
        known?.soldout === true && cached.book.soldout !== true;
      if (!needsTitle && !needsSoldout) return cached;
      return {
        ...cached,
        book: {
          ...cached.book,
          title: needsTitle ? known!.title : cached.book.title,
          soldout: known?.soldout === true || cached.book.soldout === true,
        },
      };
    }
    try {
      return await withTimeout(
        this.weread.fetchBook(bookId, cached?.book),
        20_000
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'timeout') {
        throw new Error(`读取书籍 ${bookId} 的信息超时，请稍后重试`);
      }
      throw error;
    }
  }

  private matchNotes(
    source: BookDetail,
    fallbackTitle: string | undefined,
    query: string,
    scope: 'highlights' | 'thoughts' | 'both',
    limit: number
  ): Record<string, unknown>[] {
    const needle = query.toLowerCase();
    const results: Record<string, unknown>[] = [];
    const bookTitle = source.book.title || fallbackTitle || '';
    if (scope !== 'thoughts') {
      for (const item of source.highlights) {
        if (results.length >= limit) break;
        if (!item.markText.toLowerCase().includes(needle)) continue;
        results.push({
          type: 'highlight',
          bookId: source.book.bookId,
          bookTitle,
          chapter: item.chapterTitle,
          text: clip(item.markText, 180),
          createTime: item.createTime,
        });
      }
    }
    if (scope !== 'highlights') {
      for (const item of source.thoughts) {
        if (results.length >= limit) break;
        const hay = `${item.abstract ?? ''}\n${item.content ?? ''}`.toLowerCase();
        if (!hay.includes(needle)) continue;
        results.push({
          type: 'thought',
          bookId: source.book.bookId,
          bookTitle,
          chapter: item.chapterName,
          quote: clip(item.abstract ?? '', 120),
          text: clip(item.content, 180),
        });
      }
    }
    return results;
  }

  private async searchCachedNotes(
    shelf: Book[],
    query: string,
    scope: 'highlights' | 'thoughts' | 'both',
    limit: number
  ): Promise<{ searchedBooks: number; results: Record<string, unknown>[] }> {
    const ordered = [...shelf]
      .sort((a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0))
      .slice(0, 60);
    const results: Record<string, unknown>[] = [];
    let searched = 0;
    for (const book of ordered) {
      if (results.length >= limit) break;
      const detail = await dbGet<BookDetail>(`book:${book.bookId}`);
      if (!detail) continue;
      searched += 1;
      results.push(
        ...this.matchNotes(detail, book.title, query, scope, limit - results.length)
      );
    }
    return { searchedBooks: searched, results };
  }

  private matchKey(text: string): string {
    return text
      .replace(/[\s\u3000]+/g, '')
      .replace(/[“”"'‘’…—\-·,，。！？!?；;：:（）()【】\[\]]/g, '')
      .toLowerCase();
  }

  private snippet(text: string, query: string, radius = 36): string {
    const clean = text.replace(/\s+/g, ' ').trim();
    const at = clean.toLowerCase().indexOf(query.toLowerCase());
    if (at < 0) return clip(clean, radius * 2);
    const start = Math.max(0, at - radius);
    const end = Math.min(clean.length, at + query.length + radius);
    return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${
      end < clean.length ? '…' : ''
    }`;
  }

  private async chapterUidsWithCache(bookId: string): Promise<Set<number>> {
    const prefix = `chapter:${bookId}:`;
    const keys = await dbKeys(prefix);
    const uids = new Set<number>();
    for (const key of keys) {
      const uid = Number(key.slice(prefix.length));
      if (Number.isFinite(uid)) uids.add(uid);
    }
    return uids;
  }

  private findShelfGroup(
    groups: ShelfGroup[],
    args: Record<string, unknown>
  ): ShelfGroup | undefined {
    const rawId = args.archiveId;
    const archiveId =
      rawId === undefined || rawId === null ? undefined : Number(rawId);
    if (archiveId !== undefined && Number.isFinite(archiveId)) {
      return groups.find((group) => group.archiveId === archiveId);
    }
    const name =
      typeof args.groupName === 'string' ? args.groupName.trim() : '';
    if (!name) return undefined;
    return (
      groups.find((group) => group.name === name) ??
      groups.find(
        (group) =>
          group.name.includes(name) || name.includes(group.name)
      )
    );
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
    bookId: string | undefined,
    detail: BookDetail | undefined,
    shelf: Book[],
    shelfGroups: ShelfGroup[] = [],
    actions?: AgentActions
  ): Promise<unknown> {
    // Tools that read a specific book need an explicit bookId in the general
    // chat. Legacy per-book conversations still supply a default.
    const resolvedBookId =
      typeof args.bookId === 'string' && args.bookId.trim()
        ? args.bookId.trim()
        : bookId;
    if (BOOK_ID_TOOLS.has(name) && !resolvedBookId) {
      return {
        error:
          '这个工具需要先确定一本书。先用 list_shelf_books、search_library 或 search_weread_books 找到 bookId，再带上 bookId 调用。',
      };
    }
    const targetBookId = resolvedBookId as string;
    const targetDetail = DETAIL_TOOLS.has(name)
      ? await this.detailForTool(targetBookId, bookId, detail)
      : (undefined as unknown as BookDetail);
    switch (name) {
      case 'get_book_info':
        return {
          book: targetDetail.book,
          progress: targetDetail.progress,
          chapterCount: targetDetail.chapters.length,
        };
      case 'get_chapters':
        return {
          bookId: targetBookId,
          count: targetDetail.chapters.length,
          chapters: targetDetail.chapters.slice(0, 220),
        };
      case 'get_progress':
        return {
          bookId: targetBookId,
          title: targetDetail.book.title,
          progress: targetDetail.progress?.progress ?? targetDetail.book.progress ?? 0,
          chapterTitle: targetDetail.progress?.chapterTitle,
          readingTime: targetDetail.progress?.readingTime ?? targetDetail.book.readingTime,
          updateTime: targetDetail.progress?.updateTime,
          chapters: targetDetail.chapters.length,
        };
      case 'get_my_notes': {
        const limit = Math.max(1, Math.min(120, Number(args.limit) || 40));
        const notesDetail = await this.detailForNotes(
          targetBookId,
          targetDetail
        );
        return {
          highlights: notesDetail.highlights.slice(0, limit).map((item) => ({
            chapter: item.chapterTitle,
            text: item.markText,
            createTime: item.createTime,
          })),
          thoughts: notesDetail.thoughts.slice(0, Math.min(40, limit)).map((item) => ({
            chapter: item.chapterName,
            quote: item.abstract,
            content: item.content,
            star: item.star,
          })),
        };
      }
      case 'list_notes': {
        const keyword = String(args.keyword ?? '').trim().toLowerCase();
        const limit = Math.max(1, Math.min(120, Number(args.limit) || 40));
        const type =
          args.type === 'highlights'
            ? 'highlights'
            : args.type === 'thoughts'
              ? 'thoughts'
              : 'all';
        const notesDetail = await this.detailForNotes(
          targetBookId,
          targetDetail
        );
        const highlights =
          type === 'thoughts'
            ? []
            : notesDetail.highlights
                .filter(
                  (item) =>
                    !keyword || item.markText.toLowerCase().includes(keyword)
                )
                .slice(0, limit)
                .map((item) => ({
                  chapter: item.chapterTitle,
                  text: item.markText,
                  createTime: item.createTime,
                }));
        const thoughts =
          type === 'highlights'
            ? []
            : notesDetail.thoughts
                .filter(
                  (item) =>
                    !keyword ||
                    `${item.abstract ?? ''}\n${item.content}`
                      .toLowerCase()
                      .includes(keyword)
                )
                .slice(0, limit)
                .map((item) => ({
                  chapter: item.chapterName,
                  quote: item.abstract,
                  content: item.content,
                  star: item.star,
                  createTime: item.createTime,
                }));
        return {
          bookId: targetBookId,
          title: notesDetail.book.title,
          author: notesDetail.book.author,
          keyword: keyword || undefined,
          type,
          totalHighlights: notesDetail.highlights.length,
          totalThoughts: notesDetail.thoughts.length,
          highlights,
          thoughts,
        };
      }
      case 'get_popular_highlights':
        return targetDetail.popular.slice(0, 20);
      case 'get_public_reviews': {
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 8));
        return targetDetail.reviews.slice(0, limit);
      }
      case 'search_library': {
        const keyword = String(args.keyword ?? '').trim().toLowerCase();
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 8));
        return shelf
          .filter(
            (book) =>
              book.title.toLowerCase().includes(keyword) ||
              book.author.toLowerCase().includes(keyword)
          )
          .slice(0, limit)
          .map((book) => ({
            bookId: book.bookId,
            title: book.title,
            author: book.author,
            progress: book.progress,
            notes: book.noteCount,
            finished: book.finishReading,
          }));
      }
      case 'list_shelf_books': {
        const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
        const limit = Math.max(
          1,
          Math.min(50, Math.floor(Number(args.limit) || 20))
        );
        return {
          total: shelf.length,
          offset,
          limit,
          books: shelf.slice(offset, offset + limit).map((book) => ({
            bookId: book.bookId,
            title: book.title,
            author: book.author,
            progress: book.progress,
            readingTime: book.readingTime,
            noteCount: book.noteCount,
            finishReading: book.finishReading,
            readUpdateTime: book.readUpdateTime,
          })),
        };
      }
      case 'get_shelf_groups': {
        let groups = shelfGroups;
        let groupBooks = shelf;
        try {
          const fresh = await this.weread.fetchShelfBest();
          groups = fresh.groups ?? [];
          groupBooks = fresh.books;
        } catch {
          // Fall through with whatever the app already has.
        }
        const archiveRaw = args.archiveId;
        const archiveId =
          archiveRaw === undefined || archiveRaw === null
            ? undefined
            : Number(archiveRaw);
        if (archiveId !== undefined && !Number.isFinite(archiveId)) {
          return { error: 'archiveId 必须是数字' };
        }
        if (archiveId !== undefined) {
          const group = groups.find(
            (item) => item.archiveId === archiveId
          );
          if (!group) {
            return {
              error: '没有找到这个分组，先用 get_shelf_groups 查看列表',
            };
          }
          const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
          const limit = Math.max(
            1,
            Math.min(100, Math.floor(Number(args.limit) || 40))
          );
          const books = group.bookIds
            .map((bookId) =>
              groupBooks.find((book) => book.bookId === bookId)
            )
            .filter((book): book is Book => Boolean(book))
            .slice(offset, offset + limit)
            .map((book) => ({
              bookId: book.bookId,
              title: book.title,
              author: book.author,
              progress: book.progress,
              finishReading: book.finishReading,
              noteCount: book.noteCount,
            }));
          return {
            archiveId,
            name: group.name,
            system: archiveId === 1,
            total: group.bookIds.length,
            offset,
            limit,
            books,
          };
        }
        return {
          total: groups.length,
          groups: groups.map((group) => ({
            archiveId: group.archiveId,
            name: group.name,
            bookCount: group.bookIds.length,
            system: group.archiveId === 1,
          })),
          ...(groups.length
            ? {}
            : {
                message:
                  '书架接口没有返回分组数据；可能是网页接口没有 archive 字段，或账号没有分组。',
              }),
        };
      }
      case 'get_shelf_categories': {
        const limit = Math.max(
          1,
          Math.min(80, Math.floor(Number(args.limit) || 30))
        );
        const samples = Math.max(
          0,
          Math.min(6, Math.floor(Number(args.samples) || 3))
        );
        const byCategory = new Map<string, Book[]>();
        for (const book of shelf) {
          const key = book.category?.trim() || '未分类';
          const list = byCategory.get(key);
          if (list) list.push(book);
          else byCategory.set(key, [book]);
        }
        const groupedIds = new Set(
          shelfGroups
            .filter((group) => group.archiveId !== 1)
            .flatMap((group) => group.bookIds)
        );
        const grouped = shelf.filter((book) =>
          groupedIds.has(book.bookId)
        ).length;
        return {
          total: shelf.length,
          grouped,
          ungrouped: shelf.length - grouped,
          categories: [...byCategory.entries()]
            .sort((a, b) => b[1].length - a[1].length)
            .slice(0, limit)
            .map(([name, books]) => ({
              name,
              count: books.length,
              samples: books.slice(0, samples).map((book) => book.title),
            })),
          note: '只读统计；需要建组、移书或从书架删除书时直接调用对应的书架写工具。',
        };
      }
      case 'create_shelf_group': {
        const name = String(args.name ?? '').trim();
        if (!name) return { error: 'name 不能为空' };
        if (name === '归档') {
          return { error: '「归档」是系统分组，不能新建同名分组' };
        }
        let groups = shelfGroups;
        if (!groups.length) {
          try {
            groups = (await this.weread.fetchShelfBest()).groups ?? [];
          } catch {
            // The create call below can still succeed.
          }
        }
        const existing = groups.find((group) => group.name === name);
        if (existing) {
          return {
            error: `分组「${name}」已存在`,
            archiveId: existing.archiveId,
            bookCount: existing.bookIds.length,
          };
        }
        const created = await this.weread.createShelfGroup(name);
        this.shelfChanged = true;
        return {
          ok: true,
          name: created.name,
          archiveId: created.archiveId ?? null,
          message: '分组已创建',
        };
      }
      case 'move_books_to_group': {
        const rawIds = Array.isArray(args.bookIds) ? args.bookIds : [];
        const bookIds = [
          ...new Set(
            rawIds.map((id) => String(id).trim()).filter(Boolean)
          ),
        ];
        if (!bookIds.length) return { error: 'bookIds 不能为空' };
        if (bookIds.length > 40) {
          return { error: '一次最多移动 40 本，请分批' };
        }
        let groups = shelfGroups;
        try {
          groups = (await this.weread.fetchShelfBest()).groups ?? [];
        } catch {
          // Fall through to the missing-group error.
        }
        const groupName =
          typeof args.groupName === 'string' ? args.groupName.trim() : '';
        let group = this.findShelfGroup(groups, args);
        if (!group && args.createIfMissing === true && groupName) {
          const created = await this.weread.createShelfGroup(groupName);
          this.shelfChanged = true;
          const fresh = await this.weread
            .fetchShelfBest()
            .catch(() => null);
          group =
            fresh?.groups?.find((item) => item.name === groupName) ??
            (created.archiveId !== undefined
              ? {
                  archiveId: created.archiveId,
                  name: created.name,
                  bookIds: [],
                }
              : undefined);
        }
        if (!group) {
          return {
            error:
              '没有找到目标分组；先用 get_shelf_groups 查看，或传 createIfMissing=true 和 groupName',
          };
        }
        if (group.archiveId === 1) {
          return { error: '「归档」是系统分组，不能移入' };
        }
        const outcome = await this.weread.moveBooksToGroup(
          group.archiveId,
          group.name,
          bookIds
        );
        const metaFor = (id: string) =>
          this.weread.getCachedBook(id) ??
          shelf.find((book) => book.bookId === id);
        const labelList = (ids: string[]) =>
          ids.map((id) => bookLabel(id, metaFor(id))).join('、');
        const warnings: string[] = [];
        if (outcome.notOnShelf.length) {
          warnings.push(
            `${labelList(outcome.notOnShelf)} 不在书架里，无法移入分组（先加入书架成功后再移动）`
          );
        }
        if (outcome.missing.length) {
          warnings.push(
            `${labelList(outcome.missing)} 已提交但书架同步里没有出现`
          );
        }
        const placed = outcome.moved.length + outcome.alreadyInGroup.length;
        if (placed > 0) this.shelfChanged = true;
        const warning = warnings.join('；');
        if (!placed) {
          return {
            ok: false,
            error: `没有书被移入「${group.name}」${warning ? `：${warning}` : ''}`,
            archiveId: group.archiveId,
            name: group.name,
            moved: outcome.moved,
            alreadyInGroup: outcome.alreadyInGroup,
            notOnShelf: outcome.notOnShelf,
            missing: outcome.missing,
          };
        }
        return {
          ok: true,
          archiveId: group.archiveId,
          name: group.name,
          moved: outcome.moved,
          movedCount: placed,
          alreadyInGroup: outcome.alreadyInGroup,
          notOnShelf: outcome.notOnShelf,
          missing: outcome.missing,
          partial: outcome.notOnShelf.length + outcome.missing.length > 0,
          ...(warning ? { warning, message: `已把 ${placed} 本书放入「${group.name}」；${warning}` } : { message: `已把 ${placed} 本书放入「${group.name}」` }),
          result: outcome.result,
        };
      }
      case 'add_shelf_books': {
        const rawIds = Array.isArray(args.bookIds)
          ? args.bookIds
          : args.bookId !== undefined && args.bookId !== null
            ? [args.bookId]
            : [];
        const bookIds = [
          ...new Set(
            rawIds.map((id) => String(id).trim()).filter(Boolean)
          ),
        ];
        if (!bookIds.length) return { error: 'bookIds 不能为空' };
        if (bookIds.length > 40) {
          return { error: '一次最多添加 40 本，请分批' };
        }
        const { shelfResult, added, alreadyOnShelf, unavailable, missing } =
          await this.weread.addBooksToShelf(bookIds);
        if (added.length) this.shelfChanged = true;
        const metaFor = (id: string) =>
          this.weread.getCachedBook(id) ??
          shelf.find((book) => book.bookId === id);
        const unavailableText = unavailable
          .map(
            (item) =>
              `${
                item.title && item.title !== '未命名'
                  ? `《${item.title}》`
                  : bookLabel(item.bookId, this.weread.getCachedBook(item.bookId))
              }（${item.reason}）`
          )
          .join('；');
        const missingText = missing
          .map((id) => bookLabel(id, metaFor(id)))
          .join('、');
        if (!added.length) {
          return {
            ok: false,
            error: unavailable.length
              ? `无法加入书架：${unavailableText}${
                  missing.length ? `；另有 ${missingText} 未能确认加入` : ''
                }`
              : `微信读书没有把书加入书架：${missingText || bookIds.join('、')} 未出现在书架同步里（可能已下架或账号不可用）`,
            addedCount: 0,
            alreadyOnShelfCount: alreadyOnShelf.length,
            added,
            alreadyOnShelf,
            unavailable,
            missing,
            result: shelfResult,
          };
        }
        const warnings: string[] = [];
        if (unavailable.length) warnings.push(unavailableText);
        if (missing.length) warnings.push(`${missingText} 未能确认加入书架`);
        return {
          ok: true,
          addedCount: added.length,
          alreadyOnShelfCount: alreadyOnShelf.length,
          added,
          alreadyOnShelf,
          unavailable,
          missing,
          partial: unavailable.length + missing.length > 0,
          result: shelfResult,
          message: `已加入书架 ${added.length} 本${
            alreadyOnShelf.length
              ? `，另有 ${alreadyOnShelf.length} 本原本就在书架`
              : ''
          }${warnings.length ? `；${warnings.join('；')}` : ''}`,
        };
      }
      case 'delete_books':
      case 'remove_shelf_books': {
        const rawIds = Array.isArray(args.bookIds)
          ? args.bookIds
          : args.bookId !== undefined && args.bookId !== null
            ? [args.bookId]
            : [];
        const bookIds = [
          ...new Set(
            rawIds.map((id) => String(id).trim()).filter(Boolean)
          ),
        ];
        if (!bookIds.length) return { error: 'bookIds 不能为空' };
        if (bookIds.length > 40) {
          return { error: '一次最多删除 40 本，请分批' };
        }
        const known = new Map(shelf.map((book) => [book.bookId, book.title]));
        const { shelfResult, cleanup } = await this.weread.removeBooksFromShelf(bookIds);
        this.shelfChanged = true;
        const cleanupSummary = cleanup.errors.length
          ? `已删除并从书架移除，自动清理关联记录；但有 ${cleanup.errors.length} 项清理失败：${cleanup.errors
              .slice(0, 3)
              .join('；')}`
          : `已删除并从书架移除，自动清理关联记录：划线/笔记/书签 ${cleanup.bookmarksDeleted} 条、想法/书评 ${cleanup.reviewsDeleted} 条、阅读记录 ${cleanup.readingRecordsDeleted} 条、浏览记录 ${cleanup.historyDeleted} 条，本机缓存已清理`;
        return {
          ok: true,
          removedCount: bookIds.length,
          removed: bookIds.map((bookId) => ({
            bookId,
            title: known.get(bookId),
          })),
          cleanup,
          message: cleanupSummary,
          result: shelfResult,
        };
      }
      case 'download_book': {
        if (!actions?.downloadBook) {
          return { error: '当前环境没有连接系统下载功能。' };
        }
        const result = await actions.downloadBook(targetBookId);
        if (!result.ok) {
          return {
            error: result.error ?? '下载失败',
            bookId: targetBookId,
            status: result.status,
            done: result.done,
            total: result.total,
          };
        }
        return {
          ok: true,
          submitted: true,
          bookId: targetBookId,
          title: result.title,
          status: result.status,
          done: result.done,
          total: result.total,
          percent: result.percent,
          message:
            result.message ??
            (result.status === 'done'
              ? `《${result.title ?? targetBookId}》已下载完成（${result.done ?? result.total ?? 0}/${result.total ?? 0} 章）`
              : `已提交下载《${result.title ?? targetBookId}》：当前 ${result.done ?? 0}/${result.total ?? 0} 章（${result.percent ?? 0}%），可用 get_download_status 查看进度`),
        };
      }
      case 'summarize_book': {
        if (!actions?.summarizeBook) {
          return { error: '当前环境没有连接系统摘要功能。' };
        }
        const result = await actions.summarizeBook(targetBookId, {
          regenerate: args.regenerate === true,
        });
        if (!result.ok) {
          return { error: result.error ?? '无法开始摘要', bookId: targetBookId };
        }
        return {
          ok: true,
          submitted: true,
          started: Boolean(result.started),
          queued: Boolean(result.queued),
          status: result.status ?? (result.queued ? 'queued' : 'started'),
          bookId: targetBookId,
          title: result.title,
          chapters: result.chapters,
          message: result.message,
        };
      }
      case 'get_download_status': {
        if (!actions?.getDownloadStatus) {
          return { error: '当前环境没有连接系统下载进度。' };
        }
        const statusBookId =
          typeof args.bookId === 'string' && args.bookId.trim()
            ? args.bookId.trim()
            : undefined;
        const status = await actions.getDownloadStatus(statusBookId);
        const active = status.jobs.filter(
          (job) => job.status === 'queued' || job.status === 'running'
        );
        return {
          ...status,
          activeCount: active.length,
          message: status.bookId
            ? status.status === 'running' || status.status === 'queued'
              ? `《${status.title ?? status.bookId}》正在下载：${status.done ?? 0}/${status.total ?? 0} 章（${status.percent ?? 0}%）`
              : status.status === 'done'
                ? `《${status.title ?? status.bookId}》已下载完成：${status.done ?? 0}/${status.total ?? 0} 章`
                : status.status === 'failed'
                  ? `《${status.title ?? status.bookId}》下载失败：${status.error ?? '未知错误'}（${status.done ?? 0}/${status.total ?? 0} 章）`
                  : `《${status.title ?? status.bookId}》当前没有下载任务，本机已缓存 ${status.downloadedChapters ?? 0}/${status.totalChapters ?? 0} 章`
            : active.length
              ? `当前有 ${active.length} 个下载任务进行中`
              : '当前没有正在进行的下载任务',
        };
      }
      case 'delete_shelf_group': {
        let groups = shelfGroups;
        try {
          groups = (await this.weread.fetchShelfBest()).groups ?? [];
        } catch {
          // Fall through to the missing-group error.
        }
        const group = this.findShelfGroup(groups, args);
        if (!group) {
          const rawId = args.archiveId;
          const archiveId =
            rawId === undefined || rawId === null ? undefined : Number(rawId);
          if (
            archiveId !== undefined &&
            Number.isFinite(archiveId) &&
            args.force === true
          ) {
            const result = await this.weread.deleteShelfGroup(archiveId);
            this.shelfChanged = true;
            return {
              ok: true,
              archiveId,
              name:
                typeof args.groupName === 'string' ? args.groupName : '',
              bookCount: null,
              result,
            };
          }
          return { error: '没有找到目标分组' };
        }
        if (group.archiveId === 1) {
          return { error: '「归档」是系统分组，不能删除' };
        }
        if (group.bookIds.length && args.force !== true) {
          return {
            error: `分组「${group.name}」还有 ${group.bookIds.length} 本书；确认删除请传 force=true，书会保留在书架。`,
          };
        }
        const result = await this.weread.deleteShelfGroup(group.archiveId);
        this.shelfChanged = true;
        return {
          ok: true,
          archiveId: group.archiveId,
          name: group.name,
          bookCount: group.bookIds.length,
          result,
        };
      }
      case 'search_weread_books': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query 不能为空' };
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 10));
        const books = await this.weread.searchBooks(query, limit);
        const availableCount = books.filter((book) => book.soldout !== true).length;
        const soldoutCount = books.length - availableCount;
        return {
          query,
          count: books.length,
          availableCount,
          soldoutCount,
          books: books.map((book) => ({
            bookId: book.bookId,
            title: book.title,
            author: book.author,
            rating: book.rating,
            ratingCount: book.ratingCount,
            category: book.category,
            intro: clip(book.intro ?? '', 180),
            wordCount: book.wordCount,
            payType: book.payType,
            format: book.format,
            price: book.price,
            soldout: book.soldout === true,
            available: book.soldout !== true,
          })),
          ...(soldoutCount
            ? {
                message: `搜索到 ${books.length} 本，其中 ${soldoutCount} 本已售罄/下架（soldout=true），不要加入书架、下载或摘要；优先选择 available=true 的书。可以用 check_book_availability 进一步检查某个 bookId 或按书名筛选候选书。`,
              }
            : {}),
        };
      }
      case 'check_book_availability': {
        const rawIds = Array.isArray(args.bookIds)
          ? args.bookIds
          : args.bookId !== undefined && args.bookId !== null
            ? [args.bookId]
            : [];
        const bookIds = [
          ...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean)),
        ];
        if (bookIds.length > 20) {
          return { error: '一次最多检查 20 本，请分批' };
        }
        const query = String(args.query ?? '').trim();
        const title =
          typeof args.title === 'string' ? args.title.trim() : '';
        if (!bookIds.length && !query) {
          return { error: '请传 bookIds/bookId，或传 query（书名/作者关键词）' };
        }
        const checks: BookAvailability[] = [];
        if (bookIds.length) {
          const results = await Promise.all(
            bookIds.map((bookId) =>
              this.weread.checkBookAvailability(bookId, {
                title: title || undefined,
              })
            )
          );
          checks.push(...results);
        }
        if (query) {
          const limit = Math.max(
            1,
            Math.min(20, Math.floor(Number(args.limit) || 8))
          );
          const books = await this.weread.searchBooks(query, limit);
          for (const book of books) {
            if (checks.some((item) => item.bookId === book.bookId)) continue;
            checks.push({
              bookId: book.bookId,
              title: book.title,
              author: book.author,
              rating: book.rating,
              price: book.price,
              payType: book.payType,
              format: book.format,
              status: book.soldout === true ? 'soldout' : 'available',
              available: book.soldout !== true,
              soldout: book.soldout === true,
              onShelf: shelf.some((item) => item.bookId === book.bookId),
              source: 'search',
              reason:
                book.soldout === true
                  ? '微信读书搜索结果显示已售罄/下架，无法加入书架、下载或摘要'
                  : '微信读书搜索结果显示该书可售，可以加入书架、下载或摘要',
            });
          }
        }
        const availableCount = checks.filter(
          (item) => item.status === 'available'
        ).length;
        const soldoutCount = checks.filter(
          (item) => item.status === 'soldout'
        ).length;
        const unknownCount = checks.filter(
          (item) => item.status === 'unknown'
        ).length;
        return {
          checked: checks.length,
          ...(bookIds.length ? { bookIds } : {}),
          ...(query ? { query } : {}),
          availableCount,
          soldoutCount,
          unknownCount,
          books: checks,
          ...(soldoutCount
            ? {
                message: `有 ${soldoutCount} 本已售罄/下架（status=soldout），不要加入书架、下载或摘要${
                  availableCount ? `；${availableCount} 本可用` : ''
                }${
                  unknownCount ? `；${unknownCount} 本暂时无法确认` : ''
                }。`,
              }
            : availableCount
              ? {
                  message: `${availableCount} 本确认可用${
                    unknownCount ? `，${unknownCount} 本暂时无法确认` : ''
                  }。`,
                }
              : { message: '没有确认可用的书。' }),
        };
      }
      case 'web_search': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query 不能为空' };
        const limit = Math.max(1, Math.min(10, Number(args.limit) || 6));
        return await searchWeb(query, limit);
      }
      case 'read_chapter_segments': {
        const chapterUid = Number(args.chapterUid);
        if (!Number.isFinite(chapterUid)) {
          return { error: 'chapterUid 必须是数字' };
        }
        const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
        const limit = Math.max(
          1,
          Math.min(120, Math.floor(Number(args.limit) || 40))
        );
        const includeSummaries = args.includeSummaries !== false;
        const cached = await dbGet<ChapterContent>(
          `chapter:${targetBookId}:${chapterUid}`
        );
        const source =
          cached?.blocks?.length &&
          cached?.parseVersion === CHAPTER_PARSE_VERSION
            ? cached
            : await this.weread.getChapter(
                targetBookId,
                chapterUid,
                targetDetail.book.readerLink
              );
        const blocks = segmentChapter(source.blocks).filter(
          (block) => !block.hidden
        );
        const chapterSummary = includeSummaries
          ? await dbGet<ChapterSummary>(`cs:${targetBookId}:${chapterUid}`)
          : null;
        const segments: Array<Record<string, unknown>> = [];
        for (const block of blocks.slice(offset, offset + limit)) {
          if (block.type === 'img') {
            segments.push({
              index: block.blockIndex,
              blockId: block.blockId,
              type: 'img',
              text: '[图片]',
              image: block.src,
            });
            continue;
          }
          let hasSummary = false;
          let summary: string | undefined;
          if (includeSummaries && block.blockId && block.blockHash) {
            const saved = await dbGet<BlockSummary>(
              `bs:${targetBookId}:${chapterUid}:${block.blockId}`
            );
            if (saved && saved.blockHash === block.blockHash && saved.gist) {
              hasSummary = true;
              summary = saved.gist;
            }
          }
          segments.push({
            index: block.blockIndex,
            blockId: block.blockId,
            type: block.type,
            text: block.text,
            chars: block.text?.length ?? 0,
            summaryTarget: isSummaryTarget(block),
            hasSummary,
            ...(summary ? { summary } : {}),
          });
        }
        return {
          bookId: targetBookId,
          chapterUid,
          title: targetDetail.chapters.find(
            (chapter) => chapter.chapterUid === chapterUid
          )?.title,
          chapterSummary: chapterSummary?.overview ?? null,
          total: blocks.length,
          offset,
          limit,
          segments,
        };
      }
      case 'search_book_text': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query 不能为空' };
        const scope = args.scope === 'all' ? 'all' : 'downloaded';
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 8));
        const maxChapters = Math.max(
          1,
          Math.min(200, Number(args.maxChapters) || 80)
        );
        let chaptersToSearch = targetDetail.chapters;
        if (scope === 'downloaded') {
          const cached = await this.chapterUidsWithCache(targetBookId);
          chaptersToSearch = chaptersToSearch.filter((chapter) =>
            cached.has(chapter.chapterUid)
          );
        }
        chaptersToSearch = chaptersToSearch.slice(0, maxChapters);
        const order = new Map(
          chaptersToSearch.map((chapter, index) => [chapter.chapterUid, index])
        );
        const needle = query.toLowerCase();
        const budget =
          scope === 'all' ? SEARCH_ALL_BUDGET_MS : SEARCH_DOWNLOADED_BUDGET_MS;
        const deadline = Date.now() + budget;
        const found: Array<Record<string, unknown>> = [];
        let searched = 0;
        let cursor = 0;
        let timedOut = false;
        const worker = async () => {
          while (found.length < limit) {
            const index = cursor;
            cursor += 1;
            if (index >= chaptersToSearch.length) return;
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
              timedOut = true;
              return;
            }
            const chapter = chaptersToSearch[index];
            try {
              const blocks = await withTimeout(
                this.chapterBlocks(
                  targetBookId,
                  chapter.chapterUid,
                  targetDetail.book.readerLink
                ),
                remaining
              );
              searched += 1;
              for (const block of blocks) {
                if (block.type === 'img' || !block.text) continue;
                if (!block.text.toLowerCase().includes(needle)) continue;
                found.push({
                  chapterUid: chapter.chapterUid,
                  chapterTitle: chapter.title,
                  blockId: block.blockId,
                  index: block.blockIndex,
                  snippet: this.snippet(block.text, query),
                });
                if (found.length >= limit) break;
              }
            } catch (error) {
              if (error instanceof Error && error.message === 'timeout') {
                timedOut = true;
                return;
              }
              // Skip chapters that cannot be loaded and keep searching.
            }
          }
        };
        await Promise.all(
          Array.from(
            {
              length: Math.min(
                SEARCH_CONCURRENCY,
                Math.max(1, chaptersToSearch.length)
              ),
            },
            () => worker()
          )
        );
        const results = found
          .sort(
            (a, b) =>
              (order.get(Number(a.chapterUid)) ?? 0) -
                (order.get(Number(b.chapterUid)) ?? 0) ||
              Number(a.index) - Number(b.index)
          )
          .slice(0, limit);
        const budgetSeconds = Math.round(budget / 1000);
        return {
          bookId: targetBookId,
          query,
          scope,
          budgetSeconds,
          searchedChapters: searched,
          totalChapters: targetDetail.chapters.length,
          timedOut,
          results,
          ...(results.length
            ? timedOut
              ? {
                  message: `搜索用完 ${budgetSeconds} 秒预算，已扫描 ${searched}/${chaptersToSearch.length} 章，只返回了前面找到的结果。`,
                }
              : {}
            : {
                message: timedOut
                  ? `搜索用完 ${budgetSeconds} 秒预算，已扫描 ${searched}/${chaptersToSearch.length} 章，暂时没有找到结果。`
                  : scope === 'downloaded'
                    ? '已缓存章节里没有找到；可以试 scope=all。'
                    : '全书没有找到。',
              }),
        };
      }
      case 'find_quote': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query 不能为空' };
        const needle = this.matchKey(query);
        if (needle.length < 2) {
          return { error: '引用太短，至少需要两个有效字符' };
        }
        const scope = args.scope === 'all' ? 'all' : 'downloaded';
        const limit = Math.max(1, Math.min(10, Number(args.limit) || 5));
        const matches: Array<Record<string, unknown>> = [];
        for (const item of targetDetail.highlights) {
          if (matches.length >= limit) break;
          if (this.matchKey(item.markText).includes(needle)) {
            matches.push({
              source: 'highlight',
              chapterUid: item.chapterUid,
              chapterTitle: item.chapterTitle,
              text: item.markText,
            });
          }
        }
        let chaptersToSearch = targetDetail.chapters;
        if (scope === 'downloaded') {
          const cached = await this.chapterUidsWithCache(targetBookId);
          chaptersToSearch = chaptersToSearch.filter((chapter) =>
            cached.has(chapter.chapterUid)
          );
        }
        const order = new Map(
          chaptersToSearch.map((chapter, index) => [chapter.chapterUid, index])
        );
        const budget =
          scope === 'all' ? SEARCH_ALL_BUDGET_MS : SEARCH_DOWNLOADED_BUDGET_MS;
        const deadline = Date.now() + budget;
        const found: Array<Record<string, unknown>> = [];
        let cursor = 0;
        let timedOut = false;
        const worker = async () => {
          while (matches.length + found.length < limit) {
            const chapterIndex = cursor;
            cursor += 1;
            if (chapterIndex >= chaptersToSearch.length) return;
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
              timedOut = true;
              return;
            }
            const chapter = chaptersToSearch[chapterIndex];
            try {
              const blocks = await withTimeout(
                this.chapterBlocks(
                  targetBookId,
                  chapter.chapterUid,
                  targetDetail.book.readerLink
                ),
                remaining
              );
              for (const block of blocks) {
                if (block.type === 'img' || !block.text) continue;
                if (!this.matchKey(block.text).includes(needle)) continue;
                found.push({
                  source: 'text',
                  chapterUid: chapter.chapterUid,
                  chapterTitle: chapter.title,
                  blockId: block.blockId,
                  index: block.blockIndex,
                  text: block.text,
                });
                if (matches.length + found.length >= limit) break;
              }
            } catch (error) {
              if (error instanceof Error && error.message === 'timeout') {
                timedOut = true;
                return;
              }
              // Keep searching the next chapter.
            }
          }
        };
        await Promise.all(
          Array.from(
            {
              length: Math.min(
                SEARCH_CONCURRENCY,
                Math.max(1, chaptersToSearch.length)
              ),
            },
            () => worker()
          )
        );
        found.sort(
          (a, b) =>
            (order.get(Number(a.chapterUid)) ?? 0) -
              (order.get(Number(b.chapterUid)) ?? 0) ||
            Number(a.index) - Number(b.index)
        );
        for (const item of found) {
          if (matches.length >= limit) break;
          matches.push(item);
        }
        const budgetSeconds = Math.round(budget / 1000);
        return {
          bookId: targetBookId,
          query,
          found: matches.length > 0,
          timedOut,
          matches,
          ...(matches.length
            ? timedOut
              ? {
                  message: `查找用完 ${budgetSeconds} 秒预算，只返回了前面找到的结果。`,
                }
              : {}
            : {
                message: timedOut
                  ? `查找用完 ${budgetSeconds} 秒预算，暂时没有找到。`
                  : '没有找到这句原文，可能记错了，或者不在已缓存章节里。',
              }),
        };
      }
      case 'get_chapter_context': {
        const chapterUid = Number(args.chapterUid);
        if (!Number.isFinite(chapterUid)) {
          return { error: 'chapterUid 必须是数字' };
        }
        const beforeRaw = Number(args.before);
        const afterRaw = Number(args.after);
        const before = Number.isFinite(beforeRaw)
          ? Math.max(0, Math.min(8, Math.floor(beforeRaw)))
          : 2;
        const after = Number.isFinite(afterRaw)
          ? Math.max(0, Math.min(8, Math.floor(afterRaw)))
          : 2;
        const blocks = await this.chapterBlocks(
          targetBookId,
          chapterUid,
          targetDetail.book.readerLink
        );
        if (!blocks.length) return { error: '这一章没有可读正文' };
        let targetIndex = -1;
        if (typeof args.blockId === 'string' && args.blockId.trim()) {
          targetIndex = blocks.findIndex(
            (block) => block.blockId === args.blockId
          );
        }
        if (targetIndex < 0 && Number.isFinite(Number(args.index))) {
          const wanted = Math.floor(Number(args.index));
          const found = blocks.findIndex(
            (block) => block.blockIndex === wanted
          );
          targetIndex =
            found >= 0
              ? found
              : Math.max(0, Math.min(blocks.length - 1, wanted));
        }
        if (targetIndex < 0) {
          const firstText = blocks.findIndex(
            (block) => block.type !== 'img' && block.text
          );
          targetIndex = firstText >= 0 ? firstText : 0;
        }
        const summaries = await readChapterSummaries(
          targetBookId,
          chapterUid,
          blocks
        );
        const start = Math.max(0, targetIndex - before);
        const end = Math.min(blocks.length, targetIndex + after + 1);
        const segments: Array<Record<string, unknown>> = [];
        for (let index = start; index < end; index += 1) {
          const block = blocks[index];
          if (block.type === 'img') {
            segments.push({
              index: block.blockIndex,
              blockId: block.blockId,
              type: 'img',
              image: block.src,
              text: '[图片]',
            });
            continue;
          }
          const summary =
            block.blockId && block.blockHash
              ? summaries.blockSummaries[block.blockId]
              : undefined;
          segments.push({
            index: block.blockIndex,
            blockId: block.blockId,
            type: block.type,
            text: block.text,
            summaryTarget: isSummaryTarget(block),
            hasSummary: Boolean(summary?.gist),
            ...(summary?.gist ? { summary: summary.gist } : {}),
          });
        }
        return {
          bookId: targetBookId,
          chapterUid,
          title: this.chapterTitle(targetDetail, chapterUid),
          chapterSummary: summaries.chapterSummary?.overview ?? null,
          targetIndex,
          total: blocks.length,
          segments,
        };
      }
      case 'get_summary_status': {
        const rawUid = args.chapterUid;
        const chapterUid =
          rawUid === undefined || rawUid === null ? undefined : Number(rawUid);
        if (chapterUid !== undefined && !Number.isFinite(chapterUid)) {
          return { error: 'chapterUid 必须是数字' };
        }
        if (chapterUid !== undefined) {
          const blocks = await this.chapterBlocks(
            targetBookId,
            chapterUid,
            targetDetail.book.readerLink
          );
          const targets = blocks.filter(
            (block) => isSummaryTarget(block) && block.blockId
          );
          const summaries = await readChapterSummaries(
            targetBookId,
            chapterUid,
            blocks
          );
          const missing = targets.filter(
            (block) => !summaries.blockSummaries[block.blockId as string]
          );
          const marker = await dbGet<{ skipped?: boolean }>(
            `csx:${targetBookId}:${chapterUid}`
          );
          const liveProgress = await actions?.getSummaryProgress?.(
            targetBookId
          );
          return {
            bookId: targetBookId,
            chapterUid,
            title: this.chapterTitle(targetDetail, chapterUid),
            totalBlocks: targets.length,
            contentBlocks: blocks.length,
            summaryTargets: targets.length,
            summarized: targets.length - missing.length,
            missing: missing.slice(0, 30).map((block) => ({
              blockId: block.blockId,
              index: block.blockIndex,
              text: clip(block.text ?? '', 80),
            })),
            hasChapterSummary: Boolean(
              summaries.chapterSummary?.overview
            ),
            chapterSummaryChars:
              summaries.chapterSummary?.overview?.length ?? 0,
            skipped: Boolean(marker?.skipped),
            live: liveProgress ?? null,
          };
        }
        const summarySets = await readSummaryChapterSets(targetBookId);
        const skipped = summarySets.skipped;
        const neededChapters = targetDetail.chapters.filter(
          (chapter) => !skipped.has(chapter.chapterUid)
        );
        const summarizedNeeded = neededChapters.filter((chapter) =>
          summarySets.summarized.has(chapter.chapterUid)
        );
        const missingChapters = neededChapters
          .filter((chapter) => !summarySets.summarized.has(chapter.chapterUid))
          .slice(0, 50)
          .map((chapter) => ({
            chapterUid: chapter.chapterUid,
            title: chapter.title,
          }));
        const liveProgress = await actions?.getSummaryProgress?.(
          targetBookId
        );
        return {
          bookId: targetBookId,
          title: targetDetail.book.title,
          totalChapters: neededChapters.length,
          summarizedChapters: summarizedNeeded.length,
          skippedChapters: skipped.size,
          bookChapters: targetDetail.chapters.length,
          missingChapters,
          live: liveProgress ?? null,
          ...(missingChapters.length
            ? {}
            : { message: '需要摘要的章节都已总结或被标记为无需摘要。' }),
        };
      }
      case 'get_book_digest': {
        const scope = args.scope === 'all' ? 'all' : 'read';
        const limitChapters = Math.max(
          1,
          Math.min(100, Math.floor(Number(args.limitChapters) || 30))
        );
        const includeNotes = args.includeNotes !== false;
        const source = includeNotes
          ? await this.detailForNotes(targetBookId, targetDetail)
          : targetDetail;
        const currentIndex = targetDetail.chapters.findIndex(
          (chapter) => chapter.chapterUid === targetDetail.progress?.chapterUid
        );
        const available =
          scope === 'read' && currentIndex >= 0
            ? currentIndex + 1
            : targetDetail.chapters.length;
        const selected = targetDetail.chapters.slice(
          0,
          Math.min(available, limitChapters)
        );
        const chapters: Array<Record<string, unknown>> = [];
        for (const chapter of selected) {
          const summary = await dbGet<ChapterSummary>(
            `cs:${targetBookId}:${chapter.chapterUid}`
          );
          if (summary?.overview) {
            chapters.push({
              chapterUid: chapter.chapterUid,
              title: chapter.title,
              overview: clip(summary.overview, 220),
            });
          }
        }
        return {
          book: {
            bookId: targetBookId,
            title: targetDetail.book.title,
            author: targetDetail.book.author,
            rating: targetDetail.book.rating,
            wordCount: targetDetail.book.wordCount,
          },
          progress:
            targetDetail.progress?.progress ??
            targetDetail.book.progress ??
            0,
          scope,
          totalChapters: targetDetail.chapters.length,
          includedChapters: selected.length,
          chapters,
          omittedChapters: Math.max(0, available - selected.length),
          highlights: includeNotes
            ? source.highlights.slice(0, 40).map((item) => ({
                chapter: item.chapterTitle,
                text: clip(item.markText, 160),
              }))
            : [],
          thoughts: includeNotes
            ? source.thoughts.slice(0, 30).map((item) => ({
                chapter: item.chapterName,
                quote: clip(item.abstract ?? '', 120),
                text: clip(item.content, 160),
              }))
            : [],
          ...(chapters.length
            ? {}
            : {
                message:
                  '这本书还没有章总结，先做全书摘要，或直接用 get_chapters / read_chapter_segments。',
              }),
        };
      }
      case 'get_notes_overview': {
        const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
        const all = await this.weread.fetchNotebooks();
        const totalHighlights = all.reduce(
          (sum, item) => sum + (item.noteCount || 0),
          0
        );
        const totalThoughts = all.reduce(
          (sum, item) => sum + (item.reviewCount || 0),
          0
        );
        const totalBookmarks = all.reduce(
          (sum, item) => sum + (item.bookmarkCount || 0),
          0
        );
        const topBooks = [...all]
          .sort(
            (a, b) =>
              (b.noteCount || 0) + (b.reviewCount || 0) -
              ((a.noteCount || 0) + (a.reviewCount || 0))
          )
          .slice(0, limit)
          .map((item) => ({
            bookId: item.bookId,
            title: item.book.title,
            author: item.book.author,
            highlights: item.noteCount || 0,
            thoughts: item.reviewCount || 0,
            bookmarks: item.bookmarkCount || 0,
            progress: item.readingProgress,
          }));
        return {
          booksWithNotes: all.length,
          totalHighlights,
          totalThoughts,
          totalBookmarks,
          topBooks,
        };
      }
      case 'list_notebooks': {
        const keyword = String(args.keyword ?? '').trim().toLowerCase();
        const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
        const limit = Math.max(1, Math.min(80, Number(args.limit) || 20));
        const all = await this.weread.fetchNotebooks();
        const filtered = (
          keyword
            ? all.filter(
                (item) =>
                  item.book.title.toLowerCase().includes(keyword) ||
                  item.book.author.toLowerCase().includes(keyword)
              )
            : all
        ).sort((a, b) => (b.sort ?? 0) - (a.sort ?? 0));
        return {
          total: filtered.length,
          offset,
          limit,
          books: filtered.slice(offset, offset + limit).map((item) => ({
            bookId: item.bookId,
            title: item.book.title,
            author: item.book.author,
            highlights: item.noteCount || 0,
            thoughts: item.reviewCount || 0,
            bookmarks: item.bookmarkCount || 0,
            progress: item.readingProgress,
            markedStatus: item.markedStatus,
          })),
        };
      }
      case 'search_all_notes': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query 不能为空' };
        const limit = Math.max(1, Math.min(40, Number(args.limit) || 10));
        const scope =
          args.scope === 'highlights'
            ? 'highlights'
            : args.scope === 'thoughts'
              ? 'thoughts'
              : 'both';
        const cached = await this.searchCachedNotes(shelf, query, scope, limit);
        return {
          query,
          scope,
          source: 'cached',
          searchedBooks: cached.searchedBooks,
          results: cached.results,
          note: '只搜索本机已缓存详情页的书籍笔记。',
        };
      }
      case 'search_notes': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query 不能为空' };
        const limit = Math.max(1, Math.min(40, Number(args.limit) || 10));
        const scope =
          args.scope === 'highlights'
            ? 'highlights'
            : args.scope === 'thoughts'
              ? 'thoughts'
              : 'both';
        const explicitBookId =
          typeof args.bookId === 'string' ? args.bookId.trim() : '';
        if (explicitBookId) {
          const detail = await this.detailForTool(
            explicitBookId,
            bookId,
            undefined
          );
          const source = await this.detailForNotes(explicitBookId, detail);
          return {
            query,
            scope,
            bookId: explicitBookId,
            bookTitle: source.book.title,
            source: 'live',
            totalHighlights: source.highlights.length,
            totalThoughts: source.thoughts.length,
            results: this.matchNotes(
              source,
              source.book.title,
              query,
              scope,
              limit
            ),
          };
        }
        const cached = await this.searchCachedNotes(shelf, query, scope, limit);
        return {
          query,
          scope,
          source: 'cached',
          searchedBooks: cached.searchedBooks,
          results: cached.results,
          note: '没有指定 bookId，只搜索了本机已缓存详情页的书籍笔记；可以先用 list_notebooks 找到 bookId 再传 bookId 搜索完整笔记。',
        };
      }
      case 'compare_highlights': {
        const rawUid = args.chapterUid;
        const chapterUid =
          rawUid === undefined || rawUid === null ? undefined : Number(rawUid);
        if (chapterUid !== undefined && !Number.isFinite(chapterUid)) {
          return { error: 'chapterUid 必须是数字' };
        }
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 8));
        const source = await this.detailForNotes(targetBookId, targetDetail);
        const mine = source.highlights.filter(
          (item) =>
            chapterUid === undefined || item.chapterUid === chapterUid
        );
        const popular = source.popular.filter(
          (item) =>
            chapterUid === undefined || item.chapterUid === chapterUid
        );
        const mineKeys = new Set(
          mine.map((item) => this.matchKey(item.markText))
        );
        const popularKeys = new Set(
          popular.map((item) => this.matchKey(item.markText))
        );
        const shared: Array<Record<string, unknown>> = [];
        const popularOnly: Array<Record<string, unknown>> = [];
        for (const item of popular) {
          const key = this.matchKey(item.markText);
          const entry = {
            text: clip(item.markText, 160),
            count: item.totalCount,
            chapter: item.chapterTitle,
          };
          if (mineKeys.has(key)) shared.push(entry);
          else popularOnly.push(entry);
        }
        const mineOnly = mine
          .filter((item) => !popularKeys.has(this.matchKey(item.markText)))
          .map((item) => ({
            text: clip(item.markText, 160),
            chapter: item.chapterTitle,
          }));
        return {
          bookId: targetBookId,
          title: targetDetail.book.title,
          chapterUid,
          myCount: mine.length,
          popularCount: popular.length,
          shared: shared.slice(0, limit),
          popularOnly: popularOnly.slice(0, limit),
          mineOnly: mineOnly.slice(0, limit),
          ...(mine.length || popular.length
            ? {}
            : { message: '这本书还没有划线和热门划线数据。' }),
        };
      }
      case 'export_notes': {
        const format = args.format === 'text' ? 'text' : 'markdown';
        const limit = Math.max(
          1,
          Math.min(200, Math.floor(Number(args.limit) || 80))
        );
        const source = await this.detailForNotes(targetBookId, targetDetail);
        const highlights = source.highlights.slice(0, limit);
        const thoughts = source.thoughts.slice(0, limit);
        const byChapter = new Map<
          string,
          { highlights: string[]; thoughts: string[] }
        >();
        const group = (chapter: string | undefined) => {
          const key = chapter?.trim() || '未分章';
          if (!byChapter.has(key)) {
            byChapter.set(key, { highlights: [], thoughts: [] });
          }
          return byChapter.get(key) as {
            highlights: string[];
            thoughts: string[];
          };
        };
        for (const item of highlights) {
          group(item.chapterTitle).highlights.push(item.markText);
        }
        for (const item of thoughts) {
          const entry = group(item.chapterName);
          if (item.abstract) entry.thoughts.push(`原文：${item.abstract}`);
          entry.thoughts.push(item.content);
        }
        const lines: string[] = [];
        if (format === 'markdown') {
          lines.push(`# ${targetDetail.book.title}`);
          lines.push(`作者：${targetDetail.book.author}`);
          lines.push(
            `进度：${targetDetail.progress?.progress ?? targetDetail.book.progress ?? 0}%`
          );
          lines.push('');
          for (const [chapter, data] of byChapter) {
            lines.push(`## ${chapter}`);
            for (const text of data.highlights) {
              lines.push(`> ${text}`, '');
            }
            for (const text of data.thoughts) {
              lines.push(`- ${text}`);
            }
            lines.push('');
          }
        } else {
          lines.push(
            `${targetDetail.book.title} / ${targetDetail.book.author} / ${
              targetDetail.progress?.progress ??
              targetDetail.book.progress ??
              0
            }%`,
            ''
          );
          for (const [chapter, data] of byChapter) {
            lines.push(chapter);
            for (const text of data.highlights) lines.push(`「${text}」`);
            for (const text of data.thoughts) lines.push(`- ${text}`);
            lines.push('');
          }
        }
        let text = lines.join('\n');
        const truncated = text.length > 20_000;
        if (truncated) {
          text = `${text.slice(0, 20_000)}\n\n…（已截断）`;
        }
        return {
          bookId: targetBookId,
          title: targetDetail.book.title,
          format,
          highlightCount: highlights.length,
          thoughtCount: thoughts.length,
          truncated,
          text: text || '这本书还没有划线和想法。',
        };
      }
      case 'get_reading_stats': {
        const mode = String(args.mode ?? 'monthly');
        const stats = await this.weread.fetchReadingStats(mode);
        if (!stats) return { error: '阅读统计暂时不可用' };
        return stats;
      }
      case 'get_reading_overview': {
        const allowed = new Set(['weekly', 'monthly', 'annually', 'overall']);
        const rawMode = String(args.mode ?? 'monthly');
        const mode = allowed.has(rawMode) ? rawMode : 'monthly';
        let stats = null;
        try {
          stats = await this.weread.fetchReadingStats(mode);
        } catch {
          stats = null;
        }
        const total = shelf.length;
        const finished = shelf.filter(
          (book) => book.finishReading || (book.progress ?? 0) >= 100
        ).length;
        const reading = shelf.filter(
          (book) =>
            !book.finishReading &&
            (book.progress ?? 0) < 100 &&
            ((book.progress ?? 0) > 0 || Boolean(book.readUpdateTime))
        ).length;
        const categoryMap = new Map<string, number>();
        for (const book of shelf) {
          const key = book.category?.trim() || '未分类';
          categoryMap.set(key, (categoryMap.get(key) ?? 0) + 1);
        }
        const categories = [...categoryMap.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([name, count]) => ({ name, count }));
        const recent = [...shelf]
          .sort(
            (a, b) => (b.readUpdateTime ?? 0) - (a.readUpdateTime ?? 0)
          )
          .slice(0, 8)
          .map((book) => ({
            bookId: book.bookId,
            title: book.title,
            author: book.author,
            progress: book.progress,
            finished: book.finishReading || (book.progress ?? 0) >= 100,
          }));
        return {
          mode,
          reading: stats
            ? {
                totalReadTime: stats.totalReadTime,
                readDays: stats.readDays,
                dayAverageReadTime: stats.dayAverageReadTime,
                compare: stats.compare,
                readLongest: stats.readLongest.slice(0, 8),
                preferCategory: stats.preferCategory.slice(0, 6),
                preferAuthor: stats.preferAuthor.slice(0, 6),
                readStat: stats.readStat.slice(0, 10),
                daily: stats.readTimes.slice(-14),
              }
            : null,
          shelf: {
            total,
            reading,
            finished,
            unread: Math.max(0, total - reading - finished),
            groups: (shelfGroups ?? []).filter(
              (group) => group.archiveId !== 1
            ).length,
            categories,
            recent,
          },
        };
      }
      case 'search_imported_text': {
        const query = String(args.query ?? '').trim();
        if (!query) return { error: 'query 不能为空' };
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 6));
        const results = await searchImportedText(targetBookId, query, limit);
        return results.length ? results : { message: '没有在导入的正文里找到这个短语。' };
      }
      case 'read_imported_chapter': {
        const index = Number(args.index);
        if (!Number.isFinite(index)) return { error: 'index 必须是数字' };
        const maxChars = Math.max(500, Math.min(40_000, Number(args.maxChars) || 12_000));
        const chapter = await readImportedChapter(targetBookId, index, maxChars);
        return chapter ?? { error: '没有找到这一章，或者读者还没有导入正文。' };
      }
      case 'read_book_chapter': {
        const chapterUid = Number(args.chapterUid);
        if (!Number.isFinite(chapterUid)) return { error: 'chapterUid 必须是数字' };
        const maxChars = Math.max(500, Math.min(40_000, Number(args.maxChars) || 12_000));
        const content = await this.weread.getChapter(
          targetBookId,
          chapterUid,
          targetDetail.book.readerLink
        );
        const text = content.blocks
          .map((block) => (block.type === 'img' ? '[图片]' : block.text ?? ''))
          .filter(Boolean)
          .join('\n\n')
          .slice(0, maxChars);
        return {
          bookId: targetBookId,
          chapterUid,
          title: targetDetail.chapters.find((item) => item.chapterUid === chapterUid)?.title,
          text: text || '这一章没有可读正文。',
        };
      }
      default:
        return { error: `未知工具：${name}` };
    }
  }

  private conversationHistory(history: AgentMessage[] | undefined): LlmMessage[] {
    if (!history?.length) return [];
    const picked: LlmMessage[] = [];
    let used = 0;
    for (
      let index = history.length - 1;
      index >= 0 && picked.length < HISTORY_MAX_MESSAGES;
      index -= 1
    ) {
      const message = history[index];
      if (message.pending || message.error) continue;
      if (message.role === 'assistant' && message.source === 'local') continue;
      const text = message.content.trim();
      if (!text) continue;
      const clipped =
        text.length > HISTORY_MESSAGE_CHARS
          ? `${text.slice(0, HISTORY_MESSAGE_CHARS)}…`
          : text;
      const remaining = HISTORY_MAX_CHARS - used;
      if (remaining <= 0) break;
      if (clipped.length > remaining && picked.length > 0) break;
      const content =
        clipped.length > remaining ? `${clipped.slice(0, remaining)}…` : clipped;
      picked.unshift({ role: message.role, content });
      used += content.length;
      if (used >= HISTORY_MAX_CHARS) break;
    }
    return picked;
  }

  private async runLlm(options: AgentRunInternal): Promise<AgentMessage> {
    const { bookId, detail, settings, apiKey, assistant, history, shelf, shelfGroups, onUpdate, onPhase, debug, userMessage } = options;
    let currentShelf = shelf;
    let currentGroups = shelfGroups ?? [];
    if (!apiKey) throw new Error('还没有配置模型 API key');
    const tools = this.enabledTools(settings);
    const messages: LlmMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...this.conversationHistory(history),
      { role: 'user', content: userMessage },
    ];
    const calls: AgentToolCall[] = [];
    let content = '';
    let logged = messages.length;
    let lastUsage: unknown;
    let answered = false;

    let emitTimer: ReturnType<typeof setTimeout> | null = null;
    let lastEmitAt = 0;
    const clearEmitTimer = () => {
      if (emitTimer) {
        clearTimeout(emitTimer);
        emitTimer = null;
      }
    };
    const push = (immediate = true) => {
      assistant.debug = debug;
      assistant.tools = [...calls];
      if (immediate) {
        clearEmitTimer();
        lastEmitAt = Date.now();
        onUpdate({ ...assistant });
        return;
      }
      const wait = 50 - (Date.now() - lastEmitAt);
      if (wait <= 0) {
        lastEmitAt = Date.now();
        onUpdate({ ...assistant });
      } else if (!emitTimer) {
        emitTimer = setTimeout(() => {
          emitTimer = null;
          lastEmitAt = Date.now();
          onUpdate({ ...assistant });
        }, wait);
      }
    };

    try {
      for (let step = 0; ; step += 1) {
        const stepDebug: AgentDebugStep = {
          round: step + 1,
          messages: messages.slice(logged).map((message) => this.debugMessage(message)),
          calls: [],
        };
        logged = messages.length;
        debug.steps.push(stepDebug);
        onPhase('thinking');
        const started = Date.now();
        let roundContent = '';
        let roundReasoning = '';
        let result: LlmResult;
        try {
          result = await chat(settings.llm, apiKey, messages, tools, {
            unlimitedOutput: true,
            onDelta: (delta) => {
              if (delta.reasoning) {
                roundReasoning += delta.reasoning;
                stepDebug.reasoning = roundReasoning;
              }
              if (delta.content) {
                roundContent += delta.content;
                stepDebug.response = roundContent;
                assistant.content = roundContent;
              }
              push(false);
            },
          });
        } catch (error) {
          stepDebug.durationMs = Date.now() - started;
          if (roundReasoning) stepDebug.reasoning = roundReasoning;
          stepDebug.error = capForDebug(errorMessage(error), ERROR_LIMIT).text;
          debug.error = stepDebug.error;
          debug.finishedAt = Date.now();
          assistant.debug = debug;
          onUpdate({ ...assistant });
          throw error;
        }
        stepDebug.durationMs = Date.now() - started;
        if (roundReasoning && !result.reasoning) stepDebug.reasoning = roundReasoning;
        if (result.reasoning) stepDebug.reasoning = result.reasoning;
        const response = capForDebug(result.content, RESPONSE_LIMIT);
        stepDebug.response = response.text;
        stepDebug.responseTruncated = response.truncated;
        stepDebug.usage = result.usage;
        lastUsage = result.usage;
        await options.onUsage?.(result.usage);
        content = result.content.trim();
        if (!result.toolCalls.length) {
          answered = Boolean(content);
          assistant.content = result.content;
          push(true);
          break;
        }

        assistant.content = '';
        messages.push({
          role: 'assistant',
          content: result.content,
          tool_calls: result.toolCalls,
        });

        const runs = result.toolCalls.map((call) => {
          const name = call.function.name;
          const label = this.toolLabel(name);
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>;
          } catch {
            args = {};
          }
          const argument = capForDebug(call.function.arguments ?? '', ARGUMENT_LIMIT);
          const debugCall: AgentDebugCall = {
            id: call.id,
            name,
            label,
            arguments: argument.text,
            argumentsTruncated: argument.truncated,
            status: 'running',
          };
          stepDebug.calls.push(debugCall);

          const entry: AgentToolCall = { name, label, status: 'running' };
          calls.push(entry);
          return { call, name, label, args, debugCall, entry };
        });
        if (runs.length) {
          push(true);
          onPhase('tools');
        }
        const outputs = await Promise.all(
          runs.map(async (run) => {
            const { call, name, args, debugCall, entry } = run;
            const toolStarted = Date.now();
            const timeoutMs =
              name === 'search_book_text' || name === 'find_quote'
                ? SEARCH_TOOL_TIMEOUT_MS
                : TOOL_TIMEOUT_MS;
            let output: unknown;
            try {
              output = await withTimeout(
                this.executeTool(
                  name,
                  args,
                  bookId,
                  detail,
                  currentShelf,
                  currentGroups,
                  options.actions
                ),
                timeoutMs
              );
              const outputError = toolOutputError(output);
              entry.durationMs = Date.now() - toolStarted;
              if (outputError) {
                entry.status = 'error';
                entry.detail = outputError;
                debugCall.status = 'error';
                debugCall.error = outputError;
              } else {
                entry.status = 'done';
                debugCall.status = 'done';
              }
              const serialized = JSON.stringify(output) ?? '';
              const limit =
                name === 'read_chapter_segments' ||
                name === 'get_book_digest' ||
                name === 'export_notes'
                  ? 24_000
                  : RESULT_LIMIT;
              const result = capForDebug(serialized, limit);
              debugCall.result = result.text;
              debugCall.resultChars = serialized.length;
              debugCall.resultTruncated = result.truncated;
            } catch (error) {
              let message = errorMessage(error);
              if (message === 'timeout') {
                message = `工具执行超时（${Math.round(timeoutMs / 1000)} 秒），已停止等待`;
              }
              entry.status = 'error';
              entry.detail = message;
              entry.durationMs = Date.now() - toolStarted;
              output = { error: message };
              const serialized = JSON.stringify(output) ?? '';
              const result = capForDebug(serialized, RESULT_LIMIT);
              debugCall.result = result.text;
              debugCall.resultChars = serialized.length;
              debugCall.resultTruncated = result.truncated;
              debugCall.status = 'error';
              debugCall.error = message;
            }
            debugCall.durationMs = entry.durationMs;
            push(true);
            return { call, output };
          })
        );
        for (const item of outputs) {
          messages.push({
            role: 'tool',
            tool_call_id: item.call.id,
            content: JSON.stringify(item.output).slice(0, 28_000),
          });
        }
        if (this.shelfChanged) {
          this.shelfChanged = false;
          try {
            const fresh = await this.weread.fetchShelfBest();
            currentShelf = fresh.books;
            currentGroups = fresh.groups ?? currentGroups;
          } catch {
            // Keep the previous snapshot when the refresh fails.
          }
          try {
            await options.onShelfChanged?.();
          } catch {
            // The next manual refresh can recover.
          }
        }
      }

      if (!answered) {
        onPhase('writing');
        const finalStep: AgentDebugStep = {
          round: debug.steps.length + 1,
          messages: [],
          calls: [],
        };
        debug.steps.push(finalStep);
        assistant.content = '';
        push(true);
        const started = Date.now();
        let finalContent = '';
        try {
          const result = await chat(
            settings.llm,
            apiKey,
            [
              ...messages,
              {
                role: 'user',
                content:
                  '请只根据上面的资料和工具结果，直接给出对读者当前问题的最终回答，不要再调用工具。',
              },
            ],
            [],
            {
              reasoningEffort: 'none',
              unlimitedOutput: true,
              onDelta: (delta) => {
                if (delta.reasoning) {
                  finalStep.reasoning = (finalStep.reasoning ?? '') + delta.reasoning;
                }
                if (delta.content) {
                  finalContent += delta.content;
                  finalStep.response = finalContent;
                  assistant.content = finalContent;
                }
                push(false);
              },
            }
          );
          finalStep.durationMs = Date.now() - started;
          if (!finalStep.reasoning && result.reasoning) {
            finalStep.reasoning = result.reasoning;
          }
          const response = capForDebug(result.content, RESPONSE_LIMIT);
          finalStep.response = response.text;
          finalStep.responseTruncated = response.truncated;
          finalStep.usage = result.usage;
          lastUsage = result.usage;
          await options.onUsage?.(result.usage);
          content = result.content.trim();
        } catch (error) {
          finalStep.durationMs = Date.now() - started;
          finalStep.error = capForDebug(errorMessage(error), ERROR_LIMIT).text;
          debug.error = finalStep.error;
          debug.finishedAt = Date.now();
          assistant.debug = debug;
          onUpdate({ ...assistant });
          throw error;
        }
      }

      if (!content.trim()) {
        throw new Error('模型返回了空回复');
      }
      debug.finishedAt = Date.now();
      debug.usage = lastUsage;
      assistant.content = content.trim();
      assistant.source = 'llm';
      assistant.pending = false;
      assistant.tools = [...calls];
      assistant.debug = debug;
      assistant.durationMs = Math.max(0, debug.finishedAt - debug.startedAt);
      push(true);
      return assistant;
    } finally {
      clearEmitTimer();
    }
  }

  async run(options: AgentRunOptions): Promise<AgentMessage> {
    const { question, detail, settings, apiKey, assistant, onUpdate, onPhase } = options;
    this.shelfChanged = false;
    const permission = options.clientWriteEnabled
      ? '【书架写权限】已启用，可以直接调用书架写工具。'
      : '【书架写权限】未启用，写书架前先让读者到「我的 → 书架写权限」扫码。';
    const userMessage = detail
      ? `【书籍资料】\n${this.bookContext(detail, settings)}\n\n${permission}\n\n【读者的问题】\n${question}`
      : this.generalContext(options);
    const debug = this.createDebug(settings, userMessage);
    assistant.debug = debug;
    onUpdate({ ...assistant });

    if (apiKey) {
      try {
        onPhase('thinking');
        const result = await this.runLlm({ ...options, debug, userMessage });
        if (this.shelfChanged) await options.onShelfChanged?.();
        onPhase('done');
        return result;
      } catch (error) {
        if (this.shelfChanged) await options.onShelfChanged?.();
        const message = errorMessage(error);
        debug.fallback = 'llm-error';
        debug.error = capForDebug(message, ERROR_LIMIT).text;
        debug.finishedAt = Date.now();
        const failed: AgentMessage = {
          ...assistant,
          content: `模型调用失败：${message}\n\n请检查「我的 → 模型」里的 Base URL、模型名和 API Key。`,
          source: 'local',
          pending: false,
          error: true,
          debug,
          durationMs: Math.max(0, (debug.finishedAt ?? Date.now()) - debug.startedAt),
        };
        onUpdate(failed);
        onPhase('error');
        return failed;
      }
    }

    debug.fallback = 'no-key';
    debug.finishedAt = Date.now();
    const missing: AgentMessage = {
      ...assistant,
      content: '没有配置模型 API。\n请在「我的 → 模型」填写 API Key 后重试。',
      source: 'local',
      pending: false,
      error: true,
      debug,
      durationMs: Math.max(0, (debug.finishedAt ?? Date.now()) - debug.startedAt),
    };
    onUpdate(missing);
    onPhase('error');
    return missing;
  }
}
