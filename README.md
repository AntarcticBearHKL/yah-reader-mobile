# YAH 共读 · Android

微信读书共读应用的纯手机端。界面与桌面版保持同一套 YAH 设计语言，数据直接走微信读书接口，不用后台 H5 截取。

## 运行

```bash
npm install
npx expo prebuild --platform android
npx expo run:android --device <adb-device-id>
```

开发调试：

```bash
npx expo start --localhost
adb reverse tcp:8081 tcp:8081
```

本机 Android SDK 位于 `C:\Programs\AndroidSDK`。

### Windows 长路径

React Native 的 codegen 会生成超过 Windows 260 字符限制的对象路径。当前工作区把 `node_modules` 放在短路径，再用目录联接挂回项目：

```powershell
Move-Item .\node_modules D:\y\node_modules
cmd /c mklink /J .\node_modules D:\y\node_modules
```

如果仍然失败，把项目临时移动到 `D:\z` 这类短路径下构建，构建完成后再移回。

### 独立 APK

交付包是内置 JS 的 release APK，不依赖 Metro。

构建：

```powershell
cd android
.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

产物：`android/app/build/outputs/apk/release/app-release.apk`，复制到 `release/WeRead-Android.apk`。release 当前使用 `android/app/debug.keystore` 签名，可直接覆盖安装并保留登录数据。

如果要让新安装的包内置 OpenCode 模型 key，构建前设置 `EXPO_PUBLIC_LLM_API_KEY`。该 key 会被打进 APK，**不要把 APK 提交到仓库**（`.gitignore` 已排除 `release/`、`*.apk` 和构建目录）。

`MainApplication.kt` 中设置 `useDevSupport = false`，让 release 包加载内置 bundle。要恢复 Metro 热更新，把它改回 `true` 并使用 debug 包。

## 结构

| 路径 | 作用 |
| --- | --- |
| `src/app` | Expo Router 页面：书架、在读、笔记、我的、书籍详情、阅读器 |
| `src/components` | 书架、详情、阅读器、Agent 全屏页与运行详情、登录磨砂层 |
| `src/lib/weread.ts` | 书架、书籍、笔记、统计、章节正文 |
| `src/lib/chapter.ts` | 章节 ID、校验、解码、正文分块 |
| `src/lib/agent.ts` | 共读 Agent 与工具调用 |
| `src/lib/import.ts` | EPUB / TXT 正文导入 |
| `src/lib/llm.ts` | OpenAI 兼容模型接口 |
| `src/components/WebViewHost.tsx` | 隐藏 WebView：登录二维码、Cookie、网页接口桥 |

## 登录

登录页打开微信读书网页登录，只提取页面里的登录二维码，不截取正文。二维码可以保存到相册，用另一台手机或同一台手机的微信「扫一扫 → 相册」完成登录。

登录后：

- `wrk-` API Key 存入 `expo-secure-store`。
- Cookie 留在 WebView 的 CookieManager 中。
- 书架、详情、笔记、统计优先走官方 Agent Gateway。
- 章节正文直接请求网页阅读接口，失败时自动刷新网页 session，再失败可重新扫码或打开官方阅读器。

## 阅读

- 默认上下滚动，正文衬线字体。
- 字体、字号、行距、上下左右四边边距、背景色均可调。
- 章节缓存到 SQLite，离线可读；导入的 EPUB / TXT 在章节接口失败时作为兜底。
- 保留官方阅读器 WebView 作为最终 fallback。

### 阅读时长

- 每本书的累计时长读取 `/book/getprogress` 的 `book.readingTime`（秒），`recordReadingTime` 在当前接口里恒为 0，不能拿它做累计值。
- 阅读器前台显示正文时计时，每 30 秒通过网页阅读心跳 `/web/book/read` 上报一次 `rt` 增量。
- 心跳必须带位置字段；这里每次上报前重新读取服务端当前进度并原样回显，只让 `rt` 增加，不改动阅读位置。
- 打开设置、目录、Agent 页、官方阅读器或切到后台时暂停计时；失败的时间会留在内存里，下一次继续上报。
- 入口开关：`我的 → 阅读时长`。

## 字体库

入口：`我的 → 字体库`，或阅读设置里的「字体库」。

- 拉取 Google Fonts 元数据，只保留带中文子集的 29 个中文字体家族。
- 支持全部 / 已下载筛选和搜索。
- 选中后在 WebView 里实时预览中文样张，不预先下载。
- 下载按需把 TTF 存入 `files/fonts`，用 `expo-font` 加载，可直接应用到阅读器。
- 已下载字体可删除；删除当前字体时自动回到宋体。
- 微信客户端自带的字体是系统/私有资源，不能直接导出；这里使用 Google Fonts 的开源字体库作为替代。

## 首页与书籍详情

- 首页底部工具栏只保留「书架」「我的」，Agent 入口已移除。
- 首页只展示最近阅读/更新的 10 本；下拉打开搜索后才显示完整书架。
- 点书进入详情页：封面、标题、作者、简介、目录，以及章节数、总字数、平均章节字数、中位章节字数和阅读进度/时长。
- 详情页不再有顶部栏（返回、Agent、更多菜单已移除），底部只保留「阅读」；「目录 / 划线 / 想法」切换菜单也已删除，章节列表直接展示。
- 详情页的「下载」「摘要」是普通按钮：未完成显示「下载」「摘要」，完成后显示「下载完」「摘要完」；不再显示按钮内进度填充或单独的进度条。
- 「下载」支持断点续传：已下载的章节直接跳过，只补齐剩余章节；全部完成后才能开始摘要。
- 阅读器章节切换只靠点击：章节开头点「回到上一章」，章节末尾点「进入下一章」；不再用下拉、上滑或拖动手势翻章。
- 阅读器底部工具栏只保留「目录」和「字体设置」；返回、Agent、AI 总结、官方阅读/分享、下载按钮都已移除。
- 下一章固定从顶部开始，上一章固定停在末尾；目录打开时自动把当前章节滚到中间，只给当前章标「读到」，不再显示「读过」。
- 详情页显示本书 AI 成本：摘要和聊天分开统计，按 DeepSeek 官方 deepseek-flash 峰谷价估算（从本版起记录用量）。
- 详情页同时显示「摘要覆盖 X/59 章」，没有可总结短段落的章节也计入已摘要。
- 计价口径：缓存命中 ¥0.02/¥0.04、缓存未命中 ¥1/¥2、输出 ¥4/¥8 每百万 tokens（空闲/高峰）；高峰为北京时间工作日 9:00–12:00、14:00–18:00。

## AI 总结阅读

- 先选范围：从当前章开始连续 1–10 章，可再限制最多总结 100/200/500/不限段；也可以直接从「摘要全书」一次覆盖整本。
- 摘要任务最多 4 路并发；章节内按 4 段一批调用模型，同一章的多个批次也会并行，失败批次继续拆分重试。
- 只有点「开始总结」才会调用模型；一个自然段只保留一条总结，重新生成会覆盖。
- 少于 60 字的短段落（标题、短句）不生成总结，阅读器直接显示原文；整章都没有可总结段落时，目录仍记为「已摘要」，避免拉低整书统计。
- 旧书首次打开目录会自动补记这些短章节，不需要重新调用模型。
- 摘要直接排进正文，和原文用同一字体、字号和版式；摘要段落左侧有一条细线标记，便于区分。
- 点摘要段落可换成原文，再点回摘要；章概要作为正文开头的一段。
- 阅读器顶部不再有 AI 模式工具栏；总结进行中只在状态栏下方显示一条细进度线。
- 总结模式和原文模式可随时切换；范围外的章节显示原文并提示不在总结范围。
- 总结结果按书目/章节/段落缓存，段总结和章总结分开保存。

## Agent

入口是独立的 `/agent` 全屏页，默认按当前书工作。

- 有模型 key 时走 OpenAI 兼容模型，并调用书籍、目录、笔记、热门划线、公开书评、阅读统计、章节正文等工具。
- 没有 key 时不再返回本地模板，直接在回答里提示「没有配置模型 API」。
- 每条回答下方有来源（模型回答 / 未配置 / 模型失败）和「运行详情」；运行详情里能看到完整系统提示词、用户消息、工具清单，以及每一轮的模型返回、工具参数、结果、耗时、token 用量和错误。
- 运行详情只在本次启动内存里保留；重启后旧消息只保留回答。
- 共读页标题下显示本书聊天累计花费；与 AI 摘要用量分开统计。
- 设置入口：`我的 → 模型`。默认模型为 `deepseek-v4.1-flash`，Base URL 为 `https://opencode.ai/inference/go/openai/v1`；如果使用其他服务商，两者和 key 一起改。
