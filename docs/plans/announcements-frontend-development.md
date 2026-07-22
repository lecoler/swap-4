# 公告功能前端开发计划

更新时间：2026-07-22

状态：已确认，等待执行开发。完成实现与验证后删除本计划，把稳定规则同步到 `project-rules.md`、`project-status.md`、`frontend-reuse-guide.md`、`ecosystem-runtime-boundary.md` 和静态数据专项文档。

后端对接契约：[`../backend/announcements-static-json-backend-plan.md`](../backend/announcements-static-json-backend-plan.md)

## 1. 目标

- 从现有 Manifest 的可选 `resources.announcements` entry 加载全局公告 JSON。
- 使用纯文本时间线展示最多 30 条公告，保留换行、空行和 Emoji，不解析 HTML/Markdown/URL。
- EVM 与 Solana 首屏完成后在空闲期加载；当前设备存在未读最新公告时，在屏幕中央自动弹出。
- EVM 与 Solana Header 均提供常驻铃铛入口和未读圆点；用户点击时绕过空闲门禁立即加载并打开。
- 在 `w.userPreferences.v2` 中记录本设备已阅读的最新公告 ID。
- 复用现有 Manifest 请求合并、SHA-256、独立超时、重试和 last-known-good 缓存机制，不新增依赖或后端接口。

## 2. 明确不做

- 不做公告内容国际化；后端 `content` 原样展示。弹层标题、关闭、空态、失败和重试等前端控件文案仍复用当前 i18n 体系。
- 不支持 HTML、Markdown、自动链接、图片、附件、标题、严重等级、链级筛选或钱包级公告。
- 不同步云端阅读记录，不按钱包、账户、网络或静态数据源 URL 拆分。
- 不让公告请求阻塞品牌 Loading、首屏路由、钱包恢复、RPC quick selection、询价或交易。
- 不在 App 入口或首屏静态依赖图中直接引入静态数据 client/config/schema。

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

约束：

- item 精确字段只允许 `id/content/publishedAt`。
- `id` 严格匹配 `^\d{13}$`，数组内唯一并按 ID 倒序。
- `publishedAt` 严格匹配 `YYYY/MM/DD HH:mm`，按 `Asia/Shanghai` 与 ID 精确到分钟一致。
- `content` 完成 CRLF/CR → LF 与 ECMAScript `String.prototype.trim()` 首尾清理后，按 Unicode code point 计数为 1–4000 个；允许换行、空行和 Emoji，不解析任何富文本语义。
- 最多 30 条，公告 JSON 最大 256 KiB。
- Manifest 和公告 payload 的 `schemaVersion` 只校验为正整数，不用于选择加载路径或 UI 行为；功能只根据 `resources.announcements` 是否存在判断。
- Manifest `schemaVersion=2` 与公告 payload `schemaVersion=1` 相互独立；顶层 `updatedAt` 保持 UTC RFC3339，只有 item `publishedAt` 使用北京时间展示格式。
- `announcements: []` 是 entry 存在时的合法空快照；Manifest 缺少 announcements 才表示功能未启用。

## 4. 静态数据层

### 4.1 类型与 schema

修改：

- `src/shared/static-data/types.ts`
- `src/shared/static-data/schema.ts`
- `src/shared/static-data/index.ts`

工作项：

1. `StaticDataManifest.resources` 增加可选 `announcements?: StaticResourceEntry`。
2. Manifest `exactKeys` 允许 announcements，entry URL 必须匹配 `/data/announcements/<hash>.json`。
3. 将 Manifest `schemaVersion` 类型放宽为正整数，保留严格顶层字段校验，不建立版本分支。
4. 新增 `StaticAnnouncement`、`AnnouncementsPayload` 和 parser。
5. 校验真实日历时间；不得使用浏览器对斜杠日期格式不一致的 `Date.parse()`。
6. 使用 `Intl.DateTimeFormat(..., { timeZone: 'Asia/Shanghai', hourCycle: 'h23', ... }).formatToParts()` 或等价纯函数，从 ID 组装固定 `YYYY/MM/DD HH:mm` 并比较；不得依赖 locale 默认分隔符或午夜 `24:00` 行为。
7. 校验 ID 唯一、严格倒序、最多 30 条及 content 规则；使用 `Array.from(content).length` 或等价实现按 Unicode code point 计数，不使用 JavaScript UTF-16 `string.length` 作为字符口径。
8. 要求 content 已符合后端规范化结果并保留内部换行；渲染层只把它作为文本节点，不在解析成功后再次改变正文。

### 4.2 client 与缓存

修改：

- `src/shared/static-data/client.ts`
- 新增 `src/shared/static-data/announcement-runtime.ts`

新增：

```ts
getAnnouncements(options?: {
  signal?: AbortSignal;
  revalidate?: boolean;
}): Promise<StaticDataResult<AnnouncementsPayload>>;
```

行为：

- Manifest 没有 announcements：返回 `source: 'disabled'` 与合法空 payload，不请求公告 URL，也不展示旧缓存。
- Manifest 有 announcements 且 payload 为 `announcements: []`：作为成功的 fresh/cached/stale 空快照处理，不得映射为 disabled 或 unavailable。
- entry hash 等于缓存 hash：返回已校验缓存。
- hash 变化：下载最多 256 KiB，校验原始字节 SHA-256 后解析。
- 新数据成功后写入全局单 key `w.staticData.announcements.v1`。
- 请求失败时，有 last-known-good 返回 `stale`；冷缓存返回 `unavailable`，不得伪装成合法空数组。
- Manifest 与公告内容分别保留完整 8 秒预算；复用现有 Manifest 60 秒快照、in-flight 合并和 1/3/10 秒限次重试。
- token list、ranking、banner、announcements 同时请求时，Manifest 仍只请求一次。
- 默认 client test reset 继续清理模块级共享状态。

## 5. 阅读记录

修改 `src/shared/preferences/user-preferences.ts`：

```ts
ui: {
  tokenRankingVisible?: boolean;
  announcementLatestReadId?: string;
}
```

新增纯函数负责读取、校验和写入：

- 只接受 `^\d{13}$`；非法缓存视为未读。
- 最新公告为数组第一个 item。
- `latest.id > announcementLatestReadId` 时存在未读；13 位定长字符串可以直接字典序比较。
- 当前最新 ID 小于已读 ID，说明后端删除或回滚了较新公告，不得把旧公告重新判为未读。
- 弹窗已经成功渲染包含最新公告的时间线后才写入最新 ID；仅完成网络下载不得标记已读。
- localStorage 不可用时使用当前页面会话内存状态，不能阻止公告弹窗使用。

## 6. 公告 Feature 与弹层

新增建议目录：

```text
src/shared/announcements/
  announcement-feature.ts
  AnnouncementDialog.tsx
  AnnouncementBellButton.tsx
  announcement-read-state.ts
  announcement.css
```

### 6.1 异步边界

- `announcement-feature.ts` 动态导入数据 runtime、弹层和 feature CSS。
- EVM/Solana Shell 可以静态引用轻量铃铛 view 与控制 hook，但不得静态引用 static-data client/schema/config。
- 使用模块级 Promise 合并同一页面会话的 feature 下载和公告请求；失败必须清理 Promise，允许铃铛重试。
- 用户点击铃铛属于明确意图，应立即动态加载并打开，不等待空闲期。

### 6.2 中央弹窗

复用 `src/shared/components/BaseDialog.tsx`：

- 使用标准居中 backdrop/dialog，不实现第二套弹层焦点、Esc、背景关闭或焦点恢复。
- Header 标题使用现有 i18n 的“公告”；公告 `content` 不进入翻译函数。
- 时间线按后端既有顺序展示，每项包含时间节点、`publishedAt` 和正文。
- 正文必须作为普通文本节点渲染，禁止 `dangerouslySetInnerHTML`。
- CSS 使用 `white-space: pre-wrap` 与 `overflow-wrap: anywhere` 保留换行、空行和 Emoji。
- 固定合理桌面宽度；移动端限制为 visual viewport 内可见高度，时间线 body 独立滚动，不覆盖移动底部导航。
- 空数组显示空态；`unavailable` 显示失败和重试；`stale` 可以正常展示缓存内容。

### 6.3 自动弹出

- 在 EVM/Solana Shell 首屏正式内容挂载后调用现有 `useFirstScreenIdleReady()`。
- hook ready 后才动态加载 feature 和公告数据。
- 获得有效非空时间线后比较最新 ID；仅未读时自动打开一次。
- 自动打开不得在钱包弹层、网络弹层或其他 modal 已经开启时抢占；若当时有其他 modal，等待其关闭后再打开本次未读公告，不重复创建请求。
- 同一页面会话中即使刷新数据也不得为同一最新 ID重复自动打开。
- 用户手动打开不受已读状态限制。

## 7. Header 铃铛

修改：

- `src/shared/components/AppHeaderView.tsx`
- `src/ecosystems/evm/layout/AppHeader.tsx`
- EVM/Solana Shell 对应 props 与状态编排

规则：

- 在语言控件与主题按钮之间增加常驻图标按钮，保持 Header 异步加载前后布局不跳动。
- 铃铛复用现有 header icon button 的尺寸、背景、焦点环、hover/active 和主题 token，不引入图片资源。
- 使用内联 SVG 或项目现有图标写法；不得新增图标依赖。
- 未读圆点只在存在未读最新公告时显示，并提供非颜色形式的 aria-label/title。
- `disabled/unavailable/empty` 都不显示未读圆点，但铃铛仍可点击查看空态或重试。
- EVM 与 Solana Header 行为和视觉一致；Network pending/品牌 Loading Header 不加载公告。
- 重点验证 320、390、480、640、860 和桌面宽度，不能挤压钱包按钮、破坏网络 pill 或产生横向滚动。

## 8. 控制器与状态编排

新增轻量共享 controller hook，供当前激活的 EVM 或 Solana Shell 各挂载一次：

```ts
interface AnnouncementController {
  open: boolean;
  unread: boolean;
  loading: boolean;
  openFromHeader(): void;
  close(): void;
  retry(): void;
}
```

controller 负责：

- 空闲启动、用户意图抢先、请求去重和失败重试。
- fresh/cached/stale/disabled/unavailable 状态映射。
- 最新公告未读判断、单会话自动打开去重和已读写回。
- 网络生态切换时复用全局公告请求与阅读状态，不按 chain 重载同一份内容。
- Shell 只传 Header view props 并渲染 lazy dialog，不复制 schema、缓存或时间线逻辑。

## 9. 测试计划

### 9.1 schema 与数据层

- Manifest 有/无 announcements 均解析；schemaVersion 不参与功能分支。
- entry URL/hash、payload version 和内容 hash 严格一致。
- ID 非 string、非 13 位、重复、乱序均拒绝。
- `publishedAt` 格式错误、非法日期、非北京时间或与 ID 不一致均拒绝。
- content 空白、非规范化换行/首尾空白、Unicode code point 4000/4001 边界、组合 Emoji、空行及类似 HTML/URL 的普通文本覆盖。
- 30 条成功、31 条失败、256 KiB 边界覆盖。
- announcements entry 缺失与 entry 指向合法空数组的状态必须分别覆盖。
- missing entry 不请求内容、不读取旧公告缓存。
- fresh/cached/stale/disabled/unavailable、独立超时和 Manifest 四类资源并发去重覆盖。

### 9.2 阅读状态与控制器

- 无阅读记录时最新公告未读。
- 相同 ID 已读，更大 ID 未读，更小 ID不重新未读。
- 非法 localStorage 值安全回退。
- 下载完成不标记已读；时间线渲染后才写入。
- 空闲期只自动打开一次；已读不自动打开；Header 点击始终可打开。
- 其他 modal 开启时延迟自动弹窗，关闭后只打开一次。
- 请求失败可重试，失败 Promise 不永久缓存。

### 9.3 UI、可访问性与响应式

- EVM/Solana Header 均显示铃铛，未读圆点和 aria 文案正确。
- 弹层居中、Esc/背景/关闭按钮/焦点恢复符合 BaseDialog 契约。
- 时间线严格倒序，换行、空行、Emoji 与 `<b>` 等普通文本不被当作 HTML。
- loading、空、失败、stale 和正常状态覆盖。
- 320–桌面宽度无横向溢出，移动端时间线可滚动且不被底部导航遮挡。

## 10. 验证命令与人工检查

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

使用 Control Chrome 进行：

- 冷缓存首次访问自动弹窗。
- 关闭并刷新后不再自动弹出，铃铛仍可查看。
- 后端发布更大 ID 后重新出现未读圆点并自动弹出。
- 断网时 last-known-good 展示；冷缓存断网显示失败并可重试。
- EVM/Solana 切换、浅色/暗色、桌面/移动端、键盘操作和控制台无错误验证。
- 生产 bundle 确认 announcement data runtime 未进入 App 首屏 preload/entry 图。

## 11. 完成后的文档收口

- 把公告最终契约合并进 `docs/backend/static-json-data-backend-integration.md`。
- 将公告固定行为从 `project-rules.md` 的“已确认但待实现”移入固定规则。
- 更新 `project-status.md`、`frontend-reuse-guide.md` 和 `ecosystem-runtime-boundary.md`。
- 更新静态数据 fixtures 与后端交付 README。
- 删除本计划文件；历史实施过程由 Git 保留，不另建完成流水。
