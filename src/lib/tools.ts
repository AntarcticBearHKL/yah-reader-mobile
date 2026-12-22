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
    name: 'get_shelf_groups',
    label: '书架分组',
    description:
      '读取微信读书书架的分组/文件夹（archive）。不带 archiveId 时返回所有分组和每组书数；带 archiveId 时返回该组书籍列表（分页）。archiveId=1 是系统「归档」分组。建组、移书、删组请直接调用对应的书架写工具。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        archiveId: {
          type: 'number',
          description: '分组 ID；省略时只返回分组列表',
        },
        offset: { type: 'number', description: '组内书籍从第几本开始，默认 0' },
        limit: { type: 'number', description: '组内最多返回多少本，默认 40，最多 100' },
      },
    },
  },
  {
    name: 'get_shelf_categories',
    label: '书架分类统计',
    description:
      '按微信读书分类统计书架：总书数、已分组/未分组数量、每个分类的书数和代表书名。用于回答书架构成、制定分组方案；需要建组、移书或从书架删除书时直接调用对应的书架写工具。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多返回多少个分类，默认 30，最多 80' },
        samples: {
          type: 'number',
          description: '每个分类返回几本代表书，默认 3，最多 6',
        },
      },
    },
  },
  {
    name: 'create_shelf_group',
    label: '新建书架分组',
    description:
      '在微信读书书架创建一个空分组。name 必填，不能与现有分组重名，不能叫「归档」。创建成功后会刷新书架。需要客户端写权限；失败会返回具体原因。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '新分组名称' },
      },
      required: ['name'],
    },
  },
  {
    name: 'move_books_to_group',
    label: '移动书籍到分组',
    description:
      '把一批书移动到指定微信读书书架分组。用 archiveId 或 groupName 指定目标组；bookIds 最多 40 本。createIfMissing=true 时目标组不存在会先创建。只移动书，不删除书；只移动已在书架里的书，不在书架的书会跳过并在结果里列出。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        archiveId: { type: 'number', description: '目标分组 ID；与 groupName 二选一' },
        groupName: { type: 'string', description: '目标分组名称；与 archiveId 二选一' },
        bookIds: {
          type: 'array',
          items: { type: 'string' },
          description: '要移动的 bookId 列表，最多 40 本',
        },
        createIfMissing: {
          type: 'boolean',
          description: '目标分组不存在时是否先创建，默认 false',
        },
      },
      required: ['bookIds'],
    },
  },
  {
    name: 'add_shelf_books',
    label: '添加书籍到书架',
    description:
      '把一本或多本书加入读者的微信读书书架。可以先用 search_weread_books 在微信读书全站搜索书名找到 bookId，不确定是否下架时先用 check_book_availability 检查，再调用本工具；已经在书架里的书会自动跳过。传 bookIds，一次最多 40 本。搜索结果里 soldout=true 或 check_book_availability 返回 status=soldout 表示该书已售罄/下架，无法加入书架，不要尝试。添加结果会分别返回成功加入（added）和不可用/未加入（unavailable/missing）的书，添加成功后会刷新书架。需要已启用客户端写权限。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookIds: {
          type: 'array',
          items: { type: 'string' },
          description: '要加入书架的 bookId 列表，最多 40 本',
        },
        bookId: {
          type: 'string',
          description: '只添加一本书时可直接传单个 bookId',
        },
      },
      required: ['bookIds'],
    },
  },
  {
    name: 'delete_books',
    label: '删除书籍并清理记录',
    description:
      '删除书籍：把一本或多本书从读者微信读书书架移除，并自动清理它们在账号里的所有关联记录：划线与笔记、书签、想法/书评、阅读记录/在读与读完状态、浏览记录，同时清理本机缓存。传 bookIds，一次最多 40 本。用户明确要求删除/移除书籍时直接调用，不要让用户手动逐项删除记录。导入书的上传源文件可能仍由微信读书服务端保留。删除前先用 list_shelf_books 或 search_library 确认书名和 bookId。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookIds: {
          type: 'array',
          items: { type: 'string' },
          description: '要删除并清理全部关联记录的 bookId 列表，最多 40 本',
        },
        bookId: {
          type: 'string',
          description: '只删除一本书时可直接传单个 bookId',
        },
      },
      required: ['bookIds'],
    },
  },
  {
    name: 'delete_shelf_group',
    label: '删除书架分组',
    description:
      '删除微信读书书架分组。removeBooks 固定为 0，书会保留在书架、只解除分组。非空分组必须传 force=true；archiveId=1 的系统「归档」不能删除。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        archiveId: { type: 'number', description: '要删除的分组 ID；与 groupName 二选一' },
        groupName: { type: 'string', description: '要删除的分组名称；与 archiveId 二选一' },
        force: {
          type: 'boolean',
          description: '分组非空时确认删除，书会保留在书架',
        },
      },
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
      '在微信读书全站搜索电子书，返回 bookId、书名、作者、评分、分类、简介、价格、soldout（是否已售罄/下架）和 available（是否可用）。用于找书，不要求书已经在读者书架里。soldout=true 的书无法加入书架、下载或生成摘要，不要选它，改推荐其他可用版本。不确定某本是否下架时用 check_book_availability 检查；拿到 bookId 后可用 get_book_info / get_chapters / read_chapter_segments 继续查看。',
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
    name: 'check_book_availability',
    label: '检查书籍是否下架',
    description:
      '检查一本或多本微信读书电子书是否已售罄/下架（soldout），也可以按书名/作者查询候选书的可售状态。传 bookIds（最多 20 本）可检查指定书；传 query 可搜索候选书并标出每本是 available 还是 soldout。返回每本书的 status（available/soldout/unknown）、available、soldout、是否已在书架 onShelf、来源 source、原因 reason，以及同书名可用版本 alternatives（当原书已下架时）。推荐书单、把书加入书架、下载或生成摘要前，如果不确定是否下架，先用本工具检查；status=soldout 的书不要尝试加入书架、下载或摘要。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookIds: {
          type: 'array',
          items: { type: 'string' },
          description: '要检查的 bookId 列表，最多 20 本',
        },
        bookId: {
          type: 'string',
          description: '只检查一本书时可直接传单个 bookId',
        },
        query: {
          type: 'string',
          description: '可选：按书名、作者或关键词搜索候选书并检查可售状态',
        },
        title: {
          type: 'string',
          description: '可选：bookId 对应的书名提示，用于在详情缺少 soldout 时辅助检索',
        },
        limit: {
          type: 'number',
          description: '传 query 时最多检查多少本候选书，默认 8，最多 20',
        },
      },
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
    name: 'get_reading_overview',
    label: '分析页总览',
    description:
      '一次返回首页「分析」页需要的结构化数据：阅读统计（本月/本周/本年/总计时长、天数、日均、最久阅读书、偏好分类/作者、近期每日时长）和书架构成（藏书总数、在读、读完、分组、分类分布、最近阅读）。回答阅读趋势、习惯分析、下一步读什么时优先调用。',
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
  {
    name: 'search_book_text',
    label: '书内搜索',
    description:
      '在书里搜索关键词或句子，返回命中的章节、blockId、命中片段和大致位置。优先搜索已下载章节；scope=all 时会并行按需拉取未缓存章节，速度较慢（最长约 60 秒）。适合回答“书里哪里提到 X”。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        query: { type: 'string', description: '要搜索的关键词或句子' },
        scope: {
          type: 'string',
          enum: ['downloaded', 'all'],
          description: 'downloaded 只搜已缓存章节；all 按需拉取全书，默认 downloaded',
        },
        limit: { type: 'number', description: '最多返回多少条命中，默认 8，最多 20' },
        maxChapters: {
          type: 'number',
          description: '最多扫描多少章，默认 80，最多 200',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'find_quote',
    label: '查找引用',
    description:
      '验证一句话是不是书里的原文，返回精确的章节、blockId 和原文；也会检查读者的划线。scope=all 时会并行按需拉取未缓存章节（最长约 60 秒）。找不到就明确返回未找到，避免编造引用。',
    group: '检索',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        query: { type: 'string', description: '要验证的句子或片段' },
        scope: {
          type: 'string',
          enum: ['downloaded', 'all'],
          description: '默认 downloaded',
        },
        limit: { type: 'number', description: '最多返回多少条，默认 5' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_chapter_context',
    label: '段落上下文',
    description:
      '取某一章中某个段落前后的几段，返回前后文、段总结、章概要和图片。先用 search_book_text 或 read_chapter_segments 拿到 blockId/index。比重新拉整章更省 token。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        chapterUid: { type: 'number', description: '章节 UID' },
        blockId: { type: 'string', description: '目标段落 blockId，例如 b0012' },
        index: { type: 'number', description: '没有 blockId 时按段落序号定位' },
        before: { type: 'number', description: '向前取几段，默认 2，最多 8' },
        after: { type: 'number', description: '向后取几段，默认 2，最多 8' },
      },
      required: ['chapterUid'],
    },
  },
  {
    name: 'download_book',
    label: '下载全书到本机',
    description:
      '提交下载任务，把指定书籍的全部章节下载并缓存到本机，供离线阅读和后续摘要使用。调用后会立即返回（正在下载或排队中），不会等待整本下载完成；用 get_download_status 查看实时进度。如果已在下载会复用现有任务；bookId 可以来自书架或 search_weread_books。已售罄/下架（soldout=true）的书无法下载。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '要下载的 bookId；省略时使用当前书' },
      },
    },
  },
  {
    name: 'get_download_status',
    label: '查看下载进度',
    description:
      '查看本机书籍下载的实时进度：排队/下载中/已完成/失败、已完成章节 done、总章节 total、百分比 percent；指定 bookId 时还会返回该书已缓存章节数和总章节数。不会启动下载。不传 bookId 可查看所有下载任务和当前活动任务。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '要查看进度的 bookId；省略时返回所有下载任务' },
      },
    },
  },
  {
    name: 'summarize_book',
    label: '生成全书摘要',
    description:
      '提交 AI 全书摘要任务：生成段总结、章概要和书内摘要并写回书籍（不是只在聊天里回答），调用后立即返回，不等待全部完成。可以连续为多本书提交，摘要会按队列顺序执行。如果章节尚未下载会先提交下载并自动在下载完成后开始摘要；需要已配置模型 API Key。已售罄/下架（soldout=true）的书无法摘要。默认跳过已生成且未变化的段落，regenerate=true 会重新生成覆盖旧摘要。用 get_summary_status 查看实时进度，用 get_download_status 查看前置下载进度。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '要生成摘要的 bookId；省略时使用当前书' },
        regenerate: {
          type: 'boolean',
          description: '是否重新生成已有摘要，默认 false',
        },
      },
    },
  },
  {
    name: 'get_summary_status',
    label: '总结覆盖与进度',
    description:
      '查看摘要进度和覆盖情况：整本书哪些章需要摘要且已有总结（无需摘要的短章不计入进度统计），或指定章节有多少段达到总结长度、多少段已有总结、哪些段还缺总结、章概要是否存在；同时返回当前后台摘要任务的实时进度（只统计需要摘要的章节和段落：running、doneChapters/totalChapters、doneBlocks/totalBlocks、百分比和错误）。适合回答“摘要进度怎么样”“哪些段落没总结”。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        chapterUid: { type: 'number', description: '章节 UID；省略时返回整本书的覆盖情况' },
      },
    },
  },
  {
    name: 'get_book_digest',
    label: '全书素材',
    description:
      '汇总一本书的章概要、我的划线和想法，作为写全书复盘/读后感的素材。scope=read 只取读到当前章，scope=all 取全书；不会自己生成文章，由模型根据返回内容组织回答。',
    group: '阅读',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        scope: {
          type: 'string',
          enum: ['read', 'all'],
          description: 'read 只到当前阅读章节；all 取全书，默认 read',
        },
        limitChapters: {
          type: 'number',
          description: '最多汇总多少章，默认 30，最多 100',
        },
        includeNotes: {
          type: 'boolean',
          description: '是否包含划线和想法，默认 true',
        },
      },
    },
  },
  {
    name: 'get_notes_overview',
    label: '笔记总览',
    description:
      '读取读者微信读书账号的笔记总览：有笔记的书籍数量、划线/想法/书签总条数，以及笔记最多的书目。用于首页「笔记」页和回答“我有多少笔记”“哪本书笔记最多”。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多返回多少本笔记最多的书，默认 20，最多 50' },
      },
    },
  },
  {
    name: 'list_notebooks',
    label: '笔记书目列表',
    description:
      '分页列出读者有笔记的书籍（笔记本）：返回 bookId、书名、作者、划线条数 noteCount、想法条数 reviewCount、书签数 bookmarks、阅读进度。可按书名/作者关键词筛选，适合按书查看或定位笔记。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '可选：按书名或作者筛选' },
        offset: { type: 'number', description: '从第几本开始，默认 0' },
        limit: { type: 'number', description: '每页返回多少本，默认 20，最多 80' },
      },
    },
  },
  {
    name: 'list_notes',
    label: '查看书籍笔记',
    description:
      '读取某本书里属于读者本人的划线和想法，可按关键词和类型筛选；会按需拉取该书完整笔记。拿到 bookId 后可查看并整理具体笔记，跨书缓存搜索用 search_all_notes。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        keyword: { type: 'string', description: '可选：按划线文本或想法内容筛选' },
        type: {
          type: 'string',
          enum: ['all', 'highlights', 'thoughts'],
          description: '筛选类型，默认 all',
        },
        limit: { type: 'number', description: '每类最多返回多少条，默认 40，最多 120' },
      },
    },
  },
  {
    name: 'search_notes',
    label: '搜索笔记',
    description:
      '按关键词搜索读者的划线和想法。不传 bookId 时搜索本机已缓存详情的书（也可以先用 list_notebooks 找到 bookId 再传 bookId 拉取该书完整笔记搜索）；返回书名、章节、原文和想法。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '要搜索的关键词' },
        bookId: {
          type: 'string',
          description: '可选：只在这本书里搜索，会拉取该书完整笔记',
        },
        scope: {
          type: 'string',
          enum: ['highlights', 'thoughts', 'both'],
          description: '搜索划线、想法或两者，默认 both',
        },
        limit: { type: 'number', description: '最多返回多少条，默认 10，最多 40' },
      },
      required: ['query'],
    },
  },
  {
    name: 'search_all_notes',
    label: '跨书找笔记',
    description:
      '按关键词搜索本机已缓存书籍的划线和想法，返回书名、章节和原文。只覆盖已打开并缓存过详情的书；找不到时会明确说明。适合回答“我在别的书里也划过类似的话吗”。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '要搜索的关键词' },
        limit: { type: 'number', description: '最多返回多少条，默认 10，最多 40' },
        scope: {
          type: 'string',
          enum: ['highlights', 'thoughts', 'both'],
          description: '搜索划线、想法或两者，默认 both',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'compare_highlights',
    label: '划线对比',
    description:
      '比较读者自己的划线和热门划线：共同关注、只有热门划线、只有自己划线。可限定章节。适合回答“我和大多数读者关注点有什么不同”。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        chapterUid: { type: 'number', description: '只比较某一章；省略时比较整本书' },
        limit: { type: 'number', description: '每组最多返回多少条，默认 8' },
      },
    },
  },
  {
    name: 'export_notes',
    label: '导出笔记',
    description:
      '把一本书的划线和想法按章节整理成 Markdown 或纯文本，返回可直接复制的文本。不会写入文件，也不会修改微信读书。',
    group: '笔记',
    defaultEnabled: true,
    parameters: {
      type: 'object',
      properties: {
        bookId: { type: 'string', description: '书籍 ID；省略时使用当前书' },
        format: {
          type: 'string',
          enum: ['markdown', 'text'],
          description: '默认 markdown',
        },
        limit: { type: 'number', description: '最多导出多少条，默认 80' },
      },
    },
  },
];

export const DEFAULT_TOOLS: Record<string, boolean> = Object.fromEntries(
  TOOL_META.map((tool) => [tool.name, tool.defaultEnabled])
);
