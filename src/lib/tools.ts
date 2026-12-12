import type { ToolMeta } from '@/types';

export const TOOL_META: ToolMeta[] = [
  {
    name: 'get_book_info',
    label: '书籍信息',
    description:
      '读取指定书的书名、作者、译者、出版社、出版时间、ISBN、字数、评分、分类和简介。bookId 可以来自书架、微信读书搜索结果或当前书；省略时使用当前书。',
    group: '书籍',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
      },
    },
  },
  {
    name: 'get_chapters',
    label: '章节目录',
    description:
      '读取指定书的完整章节目录，包含章节 UID、标题、层级、字数和付费状态。回答结构、章节定位、阅读计划时使用；拿到 chapterUid 后可用 read_chapter_segments 逐段查看。',
    group: '书籍',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
      },
    },
  },
  {
    name: 'get_progress',
    label: '阅读进度',
    description:
      '读取当前书的阅读进度、当前章节、累计阅读时长和最后阅读时间。回答“我读到哪了”时使用。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
      },
    },
  },
  {
    name: 'get_my_notes',
    label: '我的划线',
    description:
      '读取当前书里属于读者本人的划线和想法，按章节组织。回答“我划了什么”“帮我整理笔记”“我的关注点”时使用。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        limit: { type: 'number', description: '最多返回多少条，默认 40，最多 120' },
      },
    },
  },
  {
    name: 'get_popular_highlights',
    label: '热门划线',
    description:
      '读取当前书最热门的划线和划线人数。用于了解大多数读者在意什么，不要把它当成读者本人的笔记。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
      },
    },
  },
  {
    name: 'get_public_reviews',
    label: '公开书评',
    description:
      '读取当前书的公开点评，包含评分、短评、章节名和读者昵称。用于了解外界评价，不要当成读者本人的想法。',
    group: '书籍',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        limit: { type: 'number', description: '最多返回多少条，默认 8，最多 20' },
      },
    },
  },
  {
    name: 'search_library',
    label: '搜索书架',
    description:
      '在读者的微信读书书架里按书名或作者搜索，返回 bookId、书名、作者、进度和笔记数。用于找书或换书。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '书名或作者关键词' },
        limit: { type: 'number', description: '最多返回多少本，默认 8' },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'list_shelf_books',
    label: '书架列表',
    description:
      '分页列出读者微信读书书架上的书，返回总数、偏移量和每本书的 bookId、书名、作者、进度、阅读时长、笔记数。想系统浏览书架或判断某本书是否在书架里时使用，不要一次拉取全部。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        offset: { type: 'number', description: '从第几本开始，默认 0' },
        limit: { type: 'number', description: '每页返回多少本，默认 20，最多 50' },
      },
    },
  },
  {
    name: 'search_weread_books',
    label: '微信读书搜书',
    description:
      '在微信读书全站搜索电子书，返回 bookId、书名、作者、评分、分类和简介。用于找书，不要求书已经在读者书架里。拿到 bookId 后可用 get_book_info / get_chapters / read_chapter_segments 继续查看。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '书名、作者或关键词' },
        limit: { type: 'number', description: '最多返回多少本，默认 10，最多 20' },
      },
      required: ['query'],
    },
  },
  {
    name: 'web_search',
    label: '联网搜索',
    description:
      '用 DuckDuckGo 免费网页搜索互联网（不可达时自动切到 Bing RSS），返回标题、链接和摘要。适合查作者背景、概念解释、书评和外部资料；不要用它替代书里的原文。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词' },
        limit: { type: 'number', description: '最多返回多少条，默认 6，最多 10' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_reading_stats',
    label: '阅读统计',
    description:
      '读取读者的微信读书阅读统计：本周/本月/本年/总计的时长、天数、读得最多的书、偏好分类。用于回答阅读习惯和阶段复盘。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['weekly', 'monthly', 'annually', 'overall'],
          description: '统计周期，默认 monthly',
        },
      },
    },
  },
  {
    name: 'search_imported_text',
    label: '搜索导入正文',
    description:
      '在读者导入到本机的 EPUB/TXT 正文里搜索关键词，返回章节和原文段落。只有读者导入过正文时才可用。引用原文优先用这个工具。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        query: { type: 'string', description: '要搜索的词或短语' },
        limit: { type: 'number', description: '最多返回多少段，默认 6' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_imported_chapter',
    label: '读取导入章节',
    description:
      '读取读者导入的 EPUB/TXT 中某一章的正文。章节序号从 0 开始。只有读者导入过正文时才可用。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        index: { type: 'number', description: '章节序号，从 0 开始' },
        maxChars: { type: 'number', description: '最多返回多少字符，默认 12000' },
      },
      required: ['index'],
    },
  },
  {
    name: 'read_book_chapter',
    label: '读取正文',
    description:
      '读取当前书某一章的正文，使用章节 UID 指定。读者账号必须对这本书有阅读权限。返回按段落整理的文本，用于概括、解释或引用原文。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        chapterUid: { type: 'number', description: '章节 UID，从 get_chapters 获取' },
        maxChars: { type: 'number', description: '最多返回多少字符，默认 12000' },
      },
      required: ['chapterUid'],
    },
  },
  {
    name: 'read_chapter_segments',
    label: '章节分段',
    description:
      '按阅读器分段读取一章：返回每段的 blockId、类型、原文、是否达到总结长度、是否已有 AI 总结、总结内容，以及图片地址。用于逐段分析、检查总结覆盖、定位原文。先用 get_chapters 获取 chapterUid。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        chapterUid: { type: 'number', description: '章节 UID，从 get_chapters 获取' },
        offset: { type: 'number', description: '从第几段开始，默认 0' },
        limit: { type: 'number', description: '最多返回多少段，默认 40，最多 120' },
        includeSummaries: {
          type: 'boolean',
          description: '是否读取已有段总结，默认 true',
        },
      },
      required: ['chapterUid'],
    },
  },
];

export const DEFAULT_TOOLS: Record<string, boolean> = Object.fromEntries(
  TOOL_META.map((tool) => [tool.name, tool.defaultEnabled])
);
