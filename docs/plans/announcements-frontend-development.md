# 公告功能前端开发计划

更新时间：2026-07-22

状态：已确认，等待执行开发。完成实现与验证后删除本计划，并把稳定规则同步到对应项目文档。

后端对接契约：[`../backend/announcements-static-json-backend-plan.md`](../backend/announcements-static-json-backend-plan.md)

## 1. 已确认目标

- 根据 Manifest 是否存在 `resources.announcements` 判断公告功能是否启用，不根据 `schemaVersion` 分支公告加载或 UI 行为。
- 加载全局公告 JSON，并以纯文本时间线展示最多 30 条公告。
- 公告正文原样支持换行、空行和 Emoji，不解析 HTML、Markdown 或 URL。
- 先等待品牌 Loading 退出及当前初始路由主要内容完成，再进入第二级 idle 加载公告；本设备存在未读最新公告时，在屏幕中央自动弹出。
- 弹窗标题接入现有 i18n；简体中文显示 `MuskSwap 动态`，并随当前语言即时切换。
- EVM 与 Solana Header 均提供常驻铃铛入口和未读圆点，用户点击后立即加载并打开公告。
- 在 `w.userPreferences.v2` 中保存本设备已阅读的最新公告 ID。
- 复用仓库原 `/testResources` 本地测试数据进行开发和浏览器验证，但不得让测试数据进入生产构建。

## 2. 明确不做

- 不增加公告图片、附件、标题、等级、链级筛选、钱包筛选或云端阅读记录。
- 不转换公告正文语言，也不把正文传入现有 i18n。
- 不使用 `dangerouslySetInnerHTML`，不支持富文本和自动链接。
- 不让公告请求阻塞品牌 Loading、首屏路由、钱包恢复、RPC quick selection、询价或交易。
- 不新增第三方组件、图标、日期或状态管理依赖。
- 不恢复会被打包发布的 `public/testResources`。

## 3. 数据契约

```ts
interface StaticAnnouncement {
  id: string;
  content: string;
  publishedAt: string;
}

interface AnnouncementsPayload {
  schemaVersion: number;
  version: string;
  updatedAt: string;
  announcements: StaticAnnouncement[];
}
```

前端校验规则：

- Manifest 顶层仍只接受 `schemaVersion/revision/updatedAt/resources`，其中 `resources.announcements` 为可选 `StaticResourceEntry`。
- Manifest 没有 announcements entry 时表示公告尚未启用；存在 entry 且 payload 为 `announcements: []` 时表示已启用但当前没有公告。
- Manifest 与公告 payload 的 `schemaVersion` 只校验为正整数，不参与功能分支；当前后端正式结构分别为 Manifest `2`、公告 payload `1`。
- announcements entry 的 URL 必须匹配 `/data/announcements/<64位小写hash>.json`，URL、entry hash、响应字节 hash 和 payload version 必须一致。
- 每个 item 精确包含 `id/content/publishedAt`。
- `id` 必须是匹配 `^\d{13}$` 的 string，在数组内唯一，并严格从大到小排列。
- `publishedAt` 必须匹配 `YYYY/MM/DD HH:mm`，且与 ID 对应的 `Asia/Shanghai` 时间精确到分钟一致。
- `content` 必须是 string；渲染时保留其中的 LF 换行、空行和 Emoji，不额外 trim、改写或解析。
- `announcements` 最多 30 条；不在前端增加后端契约之外的正文长度或 payload 大小业务限制。网络读取仍复用现有有限字节读取机制，并采用与 Banners 相同的防御性传输上限。

日期一致性校验不得直接解析 `YYYY/MM/DD HH:mm`。应从 13 位 ID 创建时间，使用固定 `Asia/Shanghai` 的 `Intl.DateTimeFormat(...).formatToParts()` 或等价纯函数组装目标字符串后比较，避免 locale 分隔符、运行环境时区和午夜 `24:00` 差异。

## 4. 现有实现复用与文件边界

项目使用 Preact、TypeScript 和现有 CSS token，不引入 MUI、Tailwind 或新的 UI 框架。

优先复用：

- `src/shared/static-data/client.ts`：只复用 Manifest 合并请求、hash、独立超时和 fetch 上下文；公告 payload 的 parser、缓存和内容请求不得静态并入 Banner 正在使用的 client 主体。
- `src/shared/static-data/schema.ts`：只增加 Manifest 对 announcements entry 的轻量识别，不放入公告 payload parser。
- `src/shared/components/BaseDialog.tsx`：中央弹层、Esc、背景关闭和焦点恢复。
- `src/shared/components/AppHeaderView.tsx`：Solana Header 的共享视图。
- `src/ecosystems/evm/layout/AppHeader.tsx`：EVM Header。
- `src/shared/hooks/use-first-screen-idle-ready.ts`：扩展可选 `enabled` 参数，在真实的初始路由主要内容 ready 后才开始第二级 idle；默认行为保持不变。
- `src/shared/preferences/user-preferences.ts`：阅读记录持久化。
- 现有 `.icon-button`、主题变量、响应式断点和 dialog 样式。

新增建议目录：

```text
src/shared/announcements/
  announcement-feature.ts
  announcement-read-state.ts
  use-announcement-controller.ts
  AnnouncementBellButton.tsx
  AnnouncementDialog.tsx
  announcement.css

src/shared/static-data/
  announcement-schema.ts
  announcement-resource.ts
  announcement-runtime.ts
```

Shell 只允许静态引用轻量 controller、阅读状态纯函数和铃铛视图，并通过模块级 loader 动态导入一次 `announcement-feature.ts`。`announcement-feature.ts` 位于动态边界内，静态拥有公告 runtime、弹层和时间线 CSS，使构建结果形成一个后置 feature chunk，禁止 feature 加载后再串行动态加载 runtime/dialog/CSS 形成请求瀑布。

轻量 controller 不得通过 value import、barrel re-export 或顶层副作用引用 `announcement-feature`、`announcement-runtime`、static-data client/schema/config 或完整弹层。App 入口、Network Pending Header、品牌 Loading、EvmShell/SolanaShell 静态闭包和初始 CSS 均不得包含公告数据实现或时间线样式；Header 关键链路只增加铃铛 SVG、未读圆点和最小 props/state 编排。

## 5. 静态数据层

### 5.1 类型与 schema

修改：

- `src/shared/static-data/types.ts`
- `src/shared/static-data/schema.ts`
- `src/shared/static-data/index.ts`
- 新增 `src/shared/static-data/announcement-schema.ts`

工作项：

1. `StaticDataManifest.resources` 增加可选 `announcements?: StaticResourceEntry`。
2. Manifest parser 允许 announcements key，并把 `schemaVersion` 从字面量 `1` 放宽为正整数；不得用版本号决定是否读取公告。
3. 在 `types.ts` 新增仅类型使用的 `StaticAnnouncement` 和 `AnnouncementsPayload`；从 `index.ts` 只做 `export type`，不能通过公共 barrel 暴露公告 runtime/parser 的 value export。
4. 在独立的 `announcement-schema.ts` 实现 `parseAnnouncementsPayload()`，确保 Banner/Token List/Ranking 首屏静态闭包不会因为共享 `schema.ts` 而携带公告 parser。
5. 严格校验 item 字段集合、ID 格式/唯一性/倒序、北京时间一致性、最多 30 条及 payload version。
6. 正文始终作为纯文本数据返回，parser 不做 HTML、Markdown、URL 或 i18n 处理。

### 5.2 client、runtime 与缓存

修改：

- `src/shared/static-data/client.ts`
- 新增 `src/shared/static-data/announcement-resource.ts`
- 新增 `src/shared/static-data/announcement-runtime.ts`

新增 client 方法：

```ts
getAnnouncements(options?: {
  signal?: AbortSignal;
  revalidate?: boolean;
}): Promise<StaticDataResult<AnnouncementsPayload>>;
```

`client.ts` 中的 `getAnnouncements()` 只能是一个很小的动态委托入口：调用时才 `import('./announcement-resource')`，并向其传入当前 client 闭包内已经存在的 `loadManifest`、base URL、fetcher、storage、origin 和请求参数。`announcement-resource.ts` 承担公告 parser、内容读取、缓存和 last-known-good 逻辑。这样既复用同一个 Manifest snapshot/in-flight，又不把公告实现带入 Banner 的首屏 client chunk。

行为：

- base URL 未配置：沿用现有 `disabled` 状态。
- Manifest 缺少 announcements：返回 `source: 'disabled'` 和合法空 payload，不请求公告 URL，也不展示旧公告缓存。
- entry 存在且 `announcements: []`：作为成功空快照处理，不映射为 disabled 或 unavailable。
- entry hash 等于缓存 hash：复用已经校验的缓存。
- hash 变化：按现有内容寻址流程读取有限字节、校验 SHA-256、解析并缓存。
- 缓存使用全局单 key `w.staticData.announcements.v1`，不按 chain、钱包或 base URL 拆分；初始化时清理旧的按 URL 拆分遗留 key。
- 请求失败且存在 last-known-good 时返回 `stale`；冷缓存失败返回 `unavailable`，不能伪装为空数组。
- Manifest 和公告内容各自获得完整 8 秒预算；复用 Manifest 60 秒内存快照、in-flight 合并和现有重试策略。
- token list、ranking、banners、announcements 同时请求时，Manifest 仍只发起一次。
- `announcement-runtime.ts` 只在 `announcement-feature` 动态边界内取得默认 client，不能进入首屏静态依赖图。
- 自动加载路径中的公告 payload 缓存只在两级首屏门禁之后读取；Header 主动点击可以提前读取。新 payload 先写入内存并返回 UI，localStorage 持久化另行安排到后续 idle，不能让同步 `JSON.stringify/setItem` 阻塞弹层首次渲染或用户输入。持久化失败或 quota exceeded 只降级为会话内存缓存。

## 6. 复用本地 `testResources` 测试数据

仓库历史中的 `public/testResources` 已迁移到 `tests/fixtures/static-data`，现有 Manifest、Token List、Token Ranking 和 Banners 测试数据仍保留在该目录。开发时复用这套数据，不从 Git 历史恢复公开目录。

### 6.1 Fixture 更新

修改：

- `tests/fixtures/static-data/manifest.json`
- 新增 `tests/fixtures/static-data/data/announcements/<sha256>.json`
- 补齐 `tests/fixtures/static-data/data/banner-images/<sha256>.<ext>` 中默认 Banner JSON 实际引用的最小图片 fixture

要求：

- Fixture Manifest 升级为 `schemaVersion=2`，完整保留当前 tokenLists、tokenRankings、banners，仅新增 announcements entry。
- 公告 fixture 至少包含 3 条严格倒序数据，覆盖普通中文、连续换行和 Emoji。
- fixture 的 `version` 与 Manifest entry 一致；文件名、entry hash 和文件实际 UTF-8 字节 SHA-256 必须一致。
- 增加一份空公告 payload fixture，供空态和 Manifest entry 保留行为测试；测试中按用例构造对应 Manifest，不要求默认 fixture 同时指向两份数据。
- 当前 Banner fixture 引用的历史图片不在 `tests/fixtures/static-data`；开发前必须把该最小图片从原 testResources 数据迁入 fixtures，或为公告专项浏览器用例生成并指向合法的空 Banners payload。不得让 `/testResources` 人工验证因无关 Banner 图片 `404` 改变首屏完成时序或污染控制台。
- fixture 只存在于 `tests/fixtures/static-data`，继续通过 `check:static-assets` 验证 `public/testResources` 不存在。

### 6.2 本地浏览器访问

在 `vite.config.ts` 增加仅 `command === 'serve'` 且显式开启 fixture 模式时生效的只读开发中间件，把 `/testResources/**` 映射到 `tests/fixtures/static-data/**`：

- 必须阻止 `..`、编码绕过和 fixture 根目录外读取。
- 只服务 `tests/fixtures/static-data` 内实际存在的 JSON 和专项验证所需最小图片，并按扩展名返回正确 Content-Type；不得影响 `vite build`，不得把 fixtures 复制到 `dist`。
- 不新增依赖，使用现有 Vite/Node 能力实现。
- 默认不开启，通过环境变量显式启用。

本地验证启动方式：

```powershell
$env:VITE_STATIC_DATA_FIXTURE_MODE='true'
$env:VITE_STATIC_DATA_BASE_URL='/testResources'
pnpm dev
```

单元测试继续沿用当前 `baseUrl: '/testResources'` 与注入 fetcher 的模式；浏览器人工验证则通过上述开发中间件读取同一套 fixture，避免维护第二份数据。

## 7. 阅读记录

修改 `src/shared/preferences/user-preferences.ts`：

```ts
ui: {
  tokenRankingVisible?: boolean;
  announcementLatestReadId?: string;
}
```

规则：

- 只接受 `^\d{13}$`；非法缓存值视为没有阅读记录。
- 最新公告固定为数组第一项。
- `latest.id > announcementLatestReadId` 时存在未读；13 位定长字符串可以直接比较。
- 当前最新 ID 小于已读 ID 时，不把管理员删除后留下的旧公告重新判为未读。
- 只有弹窗成功渲染包含当前最新公告的时间线后，才写入最新 ID；仅下载完成不能标记已读。
- localStorage 不可用时使用当前页面会话内存状态，不能阻止公告加载或弹窗展示。

## 8. 时间线弹窗 UI

### 8.1 弹层

使用 `BaseDialog`，标题通过 `t('MuskSwap Updates')` 接入现有 i18n：

- 标准居中显示，不另建 backdrop、Esc、背景关闭或焦点恢复逻辑。
- 桌面端建议宽度约 `520–560px`；移动端使用视口安全边距，body 独立纵向滚动。
- 最大高度受 visual viewport 约束，不能被移动端底部导航或软键盘遮挡。
- loading、空数据、加载失败/重试、stale 缓存和正常时间线均在同一弹层中表达。
- 标题翻译固定为：`en-US = MuskSwap Updates`、`zh-CN = MuskSwap 动态`、`zh-TW = MuskSwap 動態`。英文使用现有 key 回退，简体和繁体分别补充到 `src/shared/i18n/locales/zh-CN-app.ts` 与 `zh-TW-app.ts`。
- 公告正文仍不进入 i18n；关闭、重试、空态和错误等通用控件文案继续使用现有 i18n。

### 8.2 时间线视觉

时间线按后端数组顺序渲染，视觉参考用户提供的图片：左侧竖向主题色轨道、圆形节点、浅主题色日期胶囊和右侧正文卡片。

```text
●── [2026.07.22 10:30]
│      新增支持 ETH 公链
│
●── [2026.07.20 09:00]
       📢 第二条公告正文
```

具体规则：

- 整体使用有轻边框和圆角的时间线卡片；多条公告纵向排列，轨道在首个与末个节点之间连续。
- 轨道、节点和日期胶囊全部跟随当前主题色，禁止硬编码参考图中的青绿色。日期胶囊建议使用 `background: var(--accent-soft)`、`border-color: var(--accent)`、`color: var(--accent-strong)`；轨道和节点使用 `var(--accent)`，需要混色时先提供基于现有 token 的兼容声明，再使用 `color-mix()` 增强。
- 用户切换浅色/暗色主题时，日期胶囊、轨道和节点必须通过 CSS 变量立即同步变化，不重新请求公告数据，也不要求关闭弹层后再生效。
- 日期胶囊展示完整发布时间，把后端 `YYYY/MM/DD HH:mm` 仅做视觉分隔符转换为 `YYYY.MM.DD HH:mm`，不重新解析或改变时区。
- 正文位于日期胶囊下方并与其左边缘对齐，使用普通文本节点、`white-space: pre-wrap`、`overflow-wrap: anywhere` 和舒适行高。
- 长正文不能撑宽弹层；多条公告时只滚动 dialog body，Header 标题和关闭按钮保持可见。
- 第一条、最后一条及单条公告要正确处理轨道端点，不能让竖线穿出卡片。
- 节点和轨道为装饰元素并设置 `aria-hidden`；每条公告使用语义列表结构，屏幕阅读器可读完整 `publishedAt + content`。
- 不增加无意义动画；保留现有弹层过渡和 `prefers-reduced-motion` 行为。

建议时间线 CSS 独立放入 `src/shared/announcements/announcement.css`，随公告弹层异步加载；铃铛按钮只复用首屏已有 Header/icon-button 样式。

## 9. Header 铃铛

修改：

- `src/shared/components/AppHeaderView.tsx`（Solana）
- `src/ecosystems/evm/layout/AppHeader.tsx`（EVM）
- `src/ecosystems/solana/SolanaShell.tsx`
- `src/ecosystems/evm/EvmShell.tsx`
- 对应 Header 单元测试

规则：

- 在语言选择与主题按钮之间增加常驻铃铛按钮，EVM/Solana 位置、尺寸和视觉一致。
- 使用内联 SVG 或项目现有图标方式，不增加图片和图标依赖。
- 复用 `.icon-button` 的背景、焦点环、hover/active 和主题行为。
- 未读时在铃铛右上角显示小圆点；同时更新 `aria-label/title`，不能只靠颜色表达未读。
- 未完成首次加载时不提前显示未读圆点；disabled、unavailable 和 empty 均不显示圆点，但按钮仍可点击以加载、查看空态或重试。
- Network Pending/品牌 Loading Header 不挂载铃铛或公告 runtime。
- 铃铛组件不得 import 公告 feature/runtime/dialog/CSS；静态新增内容仅限内联 SVG、按钮 props、未读圆点和 i18n aria 文案，并继续满足 Shell 与初始 CSS 的现有 gzip 预算。
- 验证 320、390、480、640、860 和桌面宽度，不能挤压钱包按钮、网络 pill 或造成横向滚动。

## 10. Controller、空闲加载与弹出规则

新增共享 `useAnnouncementController()`，由当前活动的 EVM 或 Solana Shell 各挂载一次：

```ts
interface UseAnnouncementControllerOptions {
  firstScreenContentReady: boolean;
  blockingModalOpen: boolean;
}

interface AnnouncementController {
  open: boolean;
  unread: boolean;
  loading: boolean;
  openFromHeader(): void;
  close(): void;
  retry(): void;
}
```

职责：

- 把 `useFirstScreenIdleReady()` 扩展为可选 `enabled` 参数，默认行为保持不变；只有 `firstScreenContentReady=true` 后才开始计算 800ms 最短延迟并注册 idle callback，确保这是“主要内容完成后的第二级 idle”，而不是从 Shell 挂载时间开始计时。
- `firstScreenContentReady` 必须来自真实页面信号：EVM Swap 复用现有 Banner `onSettled → primaryStaticContentReady`，EVM 非 Swap 使用路由组件 ready；Solana Swap 增加同等的 Banner 成功/失败/无 Banner 完成信号并设置 8 秒兜底，Solana transactions 使用路由组件 ready。
- 公告 feature import、公告 JSON、缓存读取和自动弹出均不得加入 AppShell 的生态 Shell/quick RPC/locale 启动 `Promise.all`，也不得成为品牌 Loading 的完成条件。自动路径只有在两级门禁通过后才可读取公告缓存或发请求；Header 主动点击是唯一可以提前执行的入口。
- Header 点击属于明确用户意图，立即加载并打开，不等待空闲门禁。
- 使用模块级 Promise 合并同一页面会话的 feature 下载和公告请求；失败后清理 Promise，允许重试。feature loader 只执行一次动态 import，不能形成 feature → runtime/dialog/CSS 的嵌套加载瀑布。
- 每次请求使用 `AbortController` 和递增 generation；Shell 卸载、生态切换或新请求取代旧请求时中止旧请求并忽略迟到结果，不能对已卸载 controller 写状态。
- 获取非空有效时间线后比较最新 ID，仅未读时自动弹出一次。
- 自动弹出前检查 `blockingModalOpen`；该值必须合并 Shell 管理的钱包/网络/历史弹层和活动页面管理的设置、选币、管理代币、风险、图表、路线详情等弹层。EVM/Solana 页面通过轻量 callback/prop 向 Shell 上报汇总 boolean，不引入新的全局状态库，也不能通过 DOM 查询猜测弹层状态。
- 存在其他弹层时等待其关闭，不能抢焦点或叠加 backdrop；等待期间不重复请求。
- 模块级会话状态记录已经为某个最新 ID 自动调度或展示，跨 EVM/Solana controller 共享。同一页面会话中同一最新 ID 只自动弹出一次；用户手动点击铃铛始终可以再次查看。
- EVM/Solana 切换时复用全局公告缓存和阅读记录，不按 chain 重复存储。
- 弹层成功渲染时间线后标记当前最新 ID 已读并立即移除未读圆点。
- Shell 只负责传递 Header props、`firstScreenContentReady`、`blockingModalOpen` 和挂载 lazy dialog，不复制 schema、缓存、阅读状态或时间线逻辑。

## 11. 测试计划

### 11.1 schema、client 与 fixture

- Manifest `schemaVersion=1` 且无 announcements、`schemaVersion=2` 且有 announcements 均可解析；功能只按 entry 是否存在判断。
- announcements entry URL/hash、响应字节 hash 和 payload version 一致性覆盖。
- ID 非 string、非 13 位、重复或乱序时拒绝。
- `publishedAt` 格式错误、非法日期、与 ID 北京时间不一致时拒绝。
- 正文中的普通中文、连续换行、Emoji、`<b>` 和 URL 均作为普通文本保留。
- 30 条成功、31 条失败；不增加 4000 字符或 256 KiB 等后端契约不存在的 schema 限制。
- missing entry、合法空数组、fresh/cached/stale/disabled/unavailable 分别覆盖。
- missing entry 不请求公告 URL，也不读取旧公告缓存。
- 四类静态资源并发时 Manifest 请求仍保持 in-flight 合并。
- 默认 fixture Manifest、公告 fixture 文件名与实际 SHA-256 一致。
- 新 payload 返回 UI 后才调度 localStorage 持久化；大 payload、quota exceeded 和 storage 异常都不能阻塞渲染或把成功请求改判为失败。

### 11.2 阅读状态与 controller

- 无阅读记录时最新公告未读；相同 ID 已读；更大 ID 未读；更小 ID 不重新未读。
- 非法 localStorage 值安全回退，localStorage 不可用时使用会话内存状态。
- 下载完成不标记已读；时间线实际渲染后才写入。
- 空闲阶段只自动打开一次；已读不自动打开；Header 点击始终可打开。
- 其他 modal 开启时延迟自动弹出，关闭后只打开一次。
- 请求失败可重试，失败 Promise 不永久缓存。
- EVM/Solana Shell 和各自活动页面管理的弹层都进入 `blockingModalOpen`；设置、选币、风险或图表弹层打开时不能叠加公告。
- Shell 卸载或生态切换会 abort 请求并忽略迟到结果；跨生态切换仍共享同一最新 ID 的自动调度/展示记录，不重复弹出。

### 11.3 UI、可访问性与响应式

- 弹窗标题使用 `t('MuskSwap Updates')`；英语、简体中文和繁体中文分别显示 `MuskSwap Updates`、`MuskSwap 动态`、`MuskSwap 動態`，切换语言后即时更新。
- EVM/Solana Header 均显示铃铛，未读圆点及 aria 文案正确。
- 时间线有连续左侧轨道、圆形节点、日期胶囊和缩进正文，单条/首条/末条端点正确。
- 时间胶囊显示 `YYYY.MM.DD HH:mm`，正文换行、空行、Emoji 和类似 HTML 字符不会被解析。
- 弹层居中，Esc、背景、关闭按钮和焦点恢复符合 BaseDialog 现有行为。
- loading、空、失败、stale 和正常状态覆盖。
- 320–桌面宽度无横向溢出，移动端 body 可滚动且不被底部导航遮挡。
- 日期胶囊、轨道和节点使用 `--accent/--accent-strong/--accent-soft` 跟随当前主题；弹层打开期间切换浅色/暗色主题也应即时更新，且高对比情况下正文及焦点态清晰可见。

### 11.4 首屏性能与构建边界

- 在 `vite.config.ts` 的 `manualChunks` 增加 `announcementFeatureModules`，把 `announcement-feature`、`AnnouncementDialog`、`announcement-runtime`、`announcement-resource`、`announcement-schema` 和时间线 CSS 归入一个 `announcement-feature` 后置 chunk；禁止生成独立的 dialog/runtime/resource 碎片 chunk。
- 强制更新 `scripts/assert-first-screen-runtime-boundary.mjs`，不能再使用“必要时更新”的表述：
  - `REQUIRED_GROUPED_RUNTIME_CHUNKS` 必须包含 `announcement-feature-*.js`。
  - `FORBIDDEN_FRAGMENTED_RUNTIME_CHUNKS` 必须覆盖 `AnnouncementDialog-*`、`announcement-runtime-*`、`announcement-resource-*` 和 `announcement-schema-*`。
  - App、entry、HTML preload、EvmShell 静态闭包、SwapPage 静态闭包和 SolanaShell 静态闭包都不得包含公告 data runtime、payload parser、dialog 或时间线 CSS。
  - 初始 CSS 不得合并 `announcement.css`，并继续满足现有 gzip 上限。
- Banner 首屏路径只允许增加 Manifest 对 announcements entry 的少量字段识别以及 `getAnnouncements()` 的动态 import 桩；构建产物中的 Banner/static client 静态闭包不得包含公告 payload parser、缓存 key、时间线正文或公告 URL 请求实现。
- 单元测试使用可控的 `firstScreenContentReady` 和 idle callback，证明 ready 前不 import feature、不读取公告缓存、不请求公告 URL；ready 后仍需等第二级 idle。Header 点击测试则证明可主动绕过门禁。
- 构建前后记录 App、EvmShell、SwapPage、SolanaShell、初始 CSS 和 banner/static client 的 gzip 大小；现有硬预算必须全部通过，新增静态铃铛代码出现异常增长时必须回退拆分，不能通过放宽预算掩盖公告实现泄漏。

## 12. 实施顺序

1. 先扩展首屏构建守卫和 `manualChunks` 规则，建立公告 feature 必须后置、单 chunk 且不得进入关键闭包的失败门禁。
2. 对共享 static-data client 只增加 Manifest entry 识别和动态委托桩，在独立 announcement schema/resource/runtime 中实现数据层并补齐测试。
3. 扩展 `tests/fixtures/static-data`，计算真实 hash，补齐默认 Banner 图片或空 Banner 专项 fixture，以及开发专用 `/testResources` 只读映射。
4. 实现两级首屏 ready/idle 门禁、阅读状态纯函数、AbortController、跨生态会话去重和 controller 测试。
5. 实现轻量铃铛按钮并接入 EVM/Solana Header，确认不产生公告 runtime 静态依赖。
6. 补充 `MuskSwap Updates` 的简体/繁体翻译，实现标题国际化的 BaseDialog 时间线弹层及跟随主题 token 的响应式样式。
7. 接入页面级 `blockingModalOpen` 上报、未读自动弹出及缓存后置持久化。
8. 执行单元测试、lint、构建、严格首屏边界检查、生产泄漏检查和 Control Chrome 人工验证。
9. 验证通过后更新项目文档、删除本计划并提交实现改动。

## 13. 验证命令与人工检查

实现后至少执行：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm run check:prod-logs
```

发布前执行：

```bash
pnpm run check:full
```

使用 Control Chrome 和 `/testResources` fixture 验证：

- 冷缓存首次访问在首屏空闲后自动弹出；切换英语、简体中文和繁体中文时，标题分别显示 `MuskSwap Updates`、`MuskSwap 动态` 和 `MuskSwap 動態`。
- Performance/Network 面板确认品牌 Loading、初始路由主要内容和 Banner 完成前没有请求 announcement feature chunk 或 `/data/announcements/*.json`；主要内容完成后仍经过第二级 idle 才开始加载。
- 时间线外观与参考图一致，多条公告的轨道连续，日期胶囊和正文对齐。
- 弹层保持打开时切换浅色/暗色主题，日期胶囊、轨道和节点立即跟随当前主题色更新。
- 关闭并刷新后不再自动弹出，铃铛仍可打开时间线。
- fixture 更新为更大 ID/hash 后重新出现未读圆点并自动弹出。
- 空公告 fixture 显示空态，Manifest 缺少 entry 时功能保持 disabled。
- 断网时 last-known-good 展示；冷缓存断网显示失败并可重试。
- EVM/Solana 切换、浅色/暗色、桌面/移动端和键盘操作均正常，控制台无错误。
- 打开设置、选币、风险、图表、钱包或网络弹层时，公告自动弹出会等待且不会叠加；关闭后至多弹出一次。
- 快速切换 EVM/Solana 或在公告请求中离开当前 Shell，不产生卸载后状态写入、重复请求或重复自动弹出。
- `/testResources` 默认验证不出现缺失 Banner 图片等无关 `404`，避免干扰首屏时序判断。
- `dist` 中不存在 `testResources`、fixture JSON 或公告测试正文。
- `scripts/assert-first-screen-runtime-boundary.mjs --strict` 强制确认 announcement data runtime/dialog/CSS 未进入 App、entry、EvmShell、SwapPage、SolanaShell 或初始 CSS，并确认 feature 只形成一个后置分组 chunk。

## 14. 完成后的文档收口

- 把公告最终契约合并进 `docs/backend/static-json-data-backend-integration.md`。
- 将公告固定行为从 `project-rules.md` 的“已确认但待实现”移入固定规则。
- 更新 `project-status.md`、`frontend-reuse-guide.md`、`ecosystem-runtime-boundary.md` 和静态数据专项文档。
- 保留 `tests/fixtures/static-data` 中最小公告 fixture，继续禁止公开构建携带测试数据。
- 删除本计划文件；历史实施过程由 Git 保留，不另建完成流水。
