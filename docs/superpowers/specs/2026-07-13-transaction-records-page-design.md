# MuskSwap 交易记录页面设计

更新时间：2026-07-14

状态：已完成实施，并通过浏览器与自动化联合验收；实施与验证记录见 `docs/plans/archive/completed/2026-07-13-w-transaction-records-page.md`。

## 1. 背景与目标

当前项目已在 EVM 与 Solana 导航中提供共用的“交易记录”入口，但 `src/shared/pages/TransactionRecordsPage.tsx` 仍是占位页。本期参考旧项目 `D:\items\.tmp\musk-swap3.0` 的 `/record` 页面，在当前项目的 `/transactions` 页面接入真实积分、排名和交易记录数据。

旧项目接口地址、查询参数和响应数据结构保持不变；页面实现改为符合当前项目 Preact、TypeScript、shared feature、主题、国际化、懒加载和测试体系的结构。移动端以用户提供的参考图为主要布局依据，PC 端采用已确认的“横向概览 + 全宽记录”布局。

## 2. 已确认范围

### 2.1 本期实现

- 保留当前项目主路由 `/transactions`，不新增 `/record` 别名，也不修改导航地址。
- EVM 与 Solana 继续共用同一个交易记录页面和同一套 API/数据模型。
- 页面只查询当前已连接钱包，不保留旧页的钱包地址搜索能力。
- 查询时间范围固定为全部历史，接口参数固定使用 `type=all`。
- 展示累计积分、当前排名、积分更新时间提示、交易日期、交易金额和分页。
- 未连接钱包时展示连接引导和连接按钮，不自动打开钱包弹窗。
- PC 端使用横向积分/排名概览和全宽记录表；移动端折叠为参考图所示单列布局。
- 支持加载、成功、空数据、失败、重试、分页边界、账户/链切换和请求取消。
- 支持浅色、深色、简体中文、繁体中文和英文 key-only 模式。

### 2.2 明确不实现

- 不展示旧页的“总买入”和“总卖出”统计。
- 不保留日期筛选器、钱包地址搜索框、交易哈希列或序号列。
- 不修改接口、后端数据结构、分页大小或积分业务规则。
- 不新增 React Query、styled-components、UI 组件库或其他依赖。
- 不修改 Swap、Liquidity、RouteFi、Handler、钱包连接协议或交易提交逻辑。
- 不增加 `/record` 路由兼容或重定向。

## 3. 既有约束

- 当前项目是 Vite 7 + Preact 10 + TypeScript 5.9 的静态前端，交易记录页面保持路由级懒加载。
- shared 层不得直接依赖 EVM 或 Solana SDK；生态 Shell 只向 shared 页面传入链 id、钱包地址和连接钱包回调。
- 内部命名继续使用 `W` / `w`，对外品牌继续显示 `MuskSwap`。
- 样式优先复用 `src/styles/tokens.css`、`src/styles/primitives.css` 和现有全局 CSS 体系。
- 英文展示文案即 i18n key；`en-US` 不维护语言包，简中和繁中补充 app 模块文案。
- 工作区当前存在与本需求无关的未提交改动，实施和提交必须按文件精确暂存，不覆盖或带入这些改动。

## 4. 方案选择

### 4.1 已选组件方案

采用 shared feature 目录拆分 API 客户端、数据类型/解析、格式化和页面组件。该方案保留一套跨生态实现，同时避免把请求、解析、状态和视图全部堆入现有占位页。

未采用的方案：

- 直接扩写 `TransactionRecordsPage.tsx`：文件少，但会把远端数据解析、异步状态和 UI 混在同一文件。
- EVM、Solana 分别实现页面：适配直观，但会重复接口、样式、状态和测试。

### 4.2 已选 PC 布局

采用“横向概览 + 全宽记录”：累计积分与当前排名在顶部同一概览卡片中左右排列，更新时间提示位于其下，记录表占满下方内容宽度。未采用居中窄单列和左侧概览/右侧记录两栏方案。

## 5. 目录与组件边界

计划新增 shared 交易记录功能目录，职责如下：

```text
src/shared/transaction-records/
  client.ts                 旧接口 URL 构造、请求和响应解析
  model.ts                  远端交易到两条展示行的映射、分页与数字格式化
  types.ts                  远端响应和页面展示模型类型
  TransactionRecordsPage.tsx 页面异步状态、分页和视图
```

现有 `src/shared/pages/TransactionRecordsPage.tsx` 可改为稳定的薄导出入口，继续满足 EVM/Solana Shell 当前动态 import 路径，避免扩大 Shell 和首屏运行时变更。若实施时确认直接移动动态 import 更清晰，也必须保证两个 Shell 仍指向同一个 shared 页面 chunk，且对应运行时边界测试同步更新；默认采用薄导出入口方案。

`TransactionRecordsPage` 接收：

```ts
interface TransactionRecordsPageProps {
  chainId: number;
  walletAddress?: string;
  onConnectWallet: () => void;
}
```

- EVM Shell 传入 `wallet?.account` 和现有打开钱包选择弹层的回调。
- Solana Shell 传入 `wallet?.address` 和现有 `openWallet` 回调。
- 页面组件不读取生态全局变量，不识别钱包 provider，也不依赖 EVM/Solana 类型。

## 6. 接口契约

接口 host 保持：

```text
https://swapdata.muskcloud.club
```

统计接口：

```text
GET /swap/getAddressStatistics
  ?chainId=<chainId>
  &address=<walletAddress>
  &type=all
```

列表接口：

```text
GET /swap/getAddressSwapData
  ?chainId=<chainId>
  &address=<walletAddress>
  &type=all
  &pageNum=<page>
  &pageSize=10
```

URL 必须使用 `URL` / `URLSearchParams` 生成，钱包地址不得通过字符串拼接绕过编码。两类响应都只在 HTTP 成功、JSON 可解析且业务 `code === 200` 时视为成功。

统计响应继续消费旧结构中的：

```text
result.data.ranking.quantity
result.data.ranking.rank
```

列表响应继续消费：

```text
result.total
result.rows[].hash
result.rows[].time
result.rows[].outSymbol
result.rows[].outQuantity
result.rows[].inSymbol
result.rows[].inQuantity
```

旧结构中的其他字段允许存在但不进入页面模型。解析入口接收 `unknown`，逐层检查对象、数组、字符串、数字和布尔值，不在远端边界使用 `any`。业务错误优先读取 `msg` / `error` 供开发诊断，页面只显示国际化后的稳定错误文案。

## 7. 数据映射与格式化

每条远端 swap 记录按旧页面行为展开为两条展示行，并保持顺序：

1. `outQuantity + outSymbol`：方向为 `in`，显示绿色 `+`；
2. `inQuantity + inSymbol`：方向为 `out`，显示红色 `−`。

展示行使用 `hash + direction + 原始索引` 形成稳定 key；哈希不在界面展示，但可用于避免同页重复键。日期文本保持接口返回值，不在前端推测时区或重新解释时间。

数字格式规则：

- 非有限值或不可解析值显示 `--`，不抛出渲染异常；
- 绝对值达到 `1_000 / 1_000_000 / 1_000_000_000` 时分别使用确定性的 `K / M / B`；
- 普通数量最多保留 6 位小数并去除无意义尾零；
- 积分最多保留 6 位小数，排名按整数式文本展示；
- 不输出科学计数法；
- 正负方向由模型字段决定，不信任数量字符串自身的符号重复表达。

总页数使用 `Math.max(1, Math.ceil(total / 10))`。非法、缺失或负数 `total` 按 0 处理；当前页始终限制在 `1..maxPage` 内。

## 8. 异步状态与数据流

### 8.1 初次加载

钱包已连接时，统计与第 1 页列表并行请求。两项状态相互独立：统计失败时概览显示失败/重试状态，列表仍可展示；列表失败时概览仍保留成功数据。页面级“重试”可重新请求当前缺失部分，避免一个接口失败抹掉另一个接口的成功结果。

钱包未连接时不创建请求，页面直接显示连接引导。连接成功后 Shell 更新 props，页面自动进入加载状态。

### 8.2 分页

- 翻页只请求列表，不重复请求统计。
- 请求期间禁用翻页按钮，显示记录区骨架，避免连续点击产生并发页码竞争。
- 上一页在第 1 页禁用；下一页在最后一页禁用。
- 钱包地址或 `chainId` 变化时立即重置为第 1 页，清空旧展示并重新请求统计与列表。

### 8.3 取消与竞态

统计和列表各自持有 `AbortController`。账户、链、页码变化或组件卸载时取消相应请求；取消错误不显示为失败。即使 fetcher 不完全遵守取消信号，也通过 effect 生命周期标记避免旧响应覆盖新账户、新链或新页码状态。

本期不增加持久化缓存、后台轮询或自动刷新。用户重新进入页面时重新获取当前数据；这符合功能规模，也避免积分更新时间与本地缓存失效规则不一致。

## 9. 页面状态与交互

### 9.1 未连接

显示“连接钱包后查看积分与交易记录”的紧凑空状态和“连接钱包”按钮。按钮调用 Shell 提供的回调，不自动弹窗、不模拟数据。

### 9.2 加载

概览和记录区使用与最终内容尺寸接近的主题骨架。骨架保留页面结构，避免 Header 下方明显布局跳动。

### 9.3 成功与空数据

概览展示累计积分和当前排名。记录为空时保留表格卡片和表头，在内容区显示“暂无交易记录”；分页显示 `1 / 1` 且两侧按钮禁用。

### 9.4 失败与重试

失败区域使用 `role="status"` 或适当 live region，显示稳定的国际化错误文案和真实重试按钮。不得把原始服务端错误、完整 URL 或堆栈直接渲染给用户。

## 10. 响应式视觉设计

页面内容宽度与现有 Header 最大内容宽度协调，使用当前 CSS tokens 和 primitives，不引入 feature 私有主题系统。

### 10.1 PC

- 积分与排名位于同一概览面板的两列，中间使用轻量分隔线。
- 数值使用高对比强调色和等宽数字特性，标题使用次级文本色。
- 更新时间提示位于概览与表格之间，使用危险/提醒色但保持低视觉权重。
- 表格为 `Date Time` 与 `Amount` 两列，全宽展示；金额列保留足够宽度避免币种换行。
- 分页位于表格底部居中。

### 10.2 移动端

- 页面沿用现有移动 Header，不复制或重新实现 Header。
- 概览两列折叠为上下两项，与参考图一致；中间用横向分隔线。
- 记录表继续保持日期/金额两列，不显示哈希和序号。
- 行高、左右内边距和字号在窄屏缩减，但不通过水平滚动承载核心信息。
- 分页使用上一页、紧凑页码、下一页；按钮满足现有移动触控尺寸规则。

### 10.3 主题

背景、面板、边框、正文、次级文字、成功、危险和焦点状态分别复用 `--bg`、`--panel`、`--line`、`--text`、`--muted`、`--accent` / `--success`、`--danger` 和现有 focus ring。不得写死只适合浅色主题的白底或绿色。

## 11. 语义、可访问性与国际化

- 页面保留可访问的一级标题或区域名称，即使视觉上不额外显示旧版大标题。
- 数据区域使用语义化 `<table>`、`<thead>`、`<tbody>`；空状态可使用跨两列单元格。
- 正负方向同时使用 `+ / −` 和颜色表达，不能只依赖颜色。
- 连接、重试、上一页、下一页均使用 `<button>`，提供可访问名称、焦点状态和正确 `disabled`。
- 加载状态提供可访问名称，不让每个骨架块重复播报。
- 新文案以英文展示文本作为 key，补充 `zh-CN-app.ts` 和 `zh-TW-app.ts`；英文不新增语言包。
- 时间范围固定为全部，不在界面保留不可操作的筛选提示。

## 12. 测试策略

### 12.1 API 与模型单元测试

- 两个接口的 host、path、`chainId`、地址、`type=all`、页码和 `pageSize=10`。
- 地址使用 URL 编码，fetch 收到 `AbortSignal`。
- HTTP 失败、非法 JSON、`code !== 200`、缺失 ranking、非法 rows/total。
- 一条 swap 展开为输出正向和输入负向两行，字段与顺序不变。
- `K / M / B`、普通小数、零、非法值、积分和排名格式。
- 总页数、非法 total 和页码夹取。

### 12.2 页面组件测试

- 未连接时不调用 fetcher，连接按钮触发回调。
- 统计与列表加载、成功、独立失败、空数据和重试。
- 翻页仅重取列表，边界按钮禁用，请求中禁止重复翻页。
- 钱包/链变化重置第 1 页并取消旧请求。
- 被取消或过期的旧响应不能覆盖当前状态。
- 表格语义、方向符号和可访问名称正确。

### 12.3 Shell 与路由测试

- EVM Shell 向 shared 页面传入 `chainId`、`wallet.account` 和连接回调。
- Solana Shell 向 shared 页面传入 `-1`、`wallet.address` 和连接回调。
- `/transactions`、浏览器前进后退、导航高亮和懒加载行为保持不变。
- EVM 与 Solana 仍只引用同一个 shared 交易记录入口。

### 12.4 自动化门槛

```text
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm run check:first-screen-runtime
pnpm run check
```

### 12.5 浏览器验收

优先使用 Control Chrome，对 `/transactions` 完成以下只读验收：

- BSC 与 Solana 已连接钱包均使用正确 `chainId` 和地址请求；
- 未连接引导、连接按钮、加载、成功、空数据、失败与重试；
- PC 横向概览/全宽记录布局；
- 移动端单列概览/双列表格布局；
- 分页边界与页面切换；
- 浅色/深色及简中/繁中/英文；
- 不出现签名、授权或交易广播请求。

真实接口只做只读冒烟；可重复的自动化测试使用 mock，避免外部服务状态导致测试不稳定。

## 13. 文档与提交边界

实施完成后同步更新：

- `docs/project-status.md`：把交易记录从占位页更新为真实接口页面；
- `docs/frontend-reuse-guide.md`：登记 shared 交易记录 API、模型和页面复用入口；
- `docs/plans/README.md`：登记实施计划状态；
- 原 `2026-07-12-token-ranking-navigation-and-records-design.md`：只追加交易记录占位已由本设计替换的状态说明，不改写当时历史结论。

提交必须按任务拆分并精确暂存本需求文件，不能包含工作区既有的榜单数据、图标、样式或其他未提交改动。

## 14. 验收标准

- `/transactions` 不再显示占位文案。
- 未连接钱包不请求接口，连接按钮可打开对应生态的钱包选择入口。
- 已连接钱包按当前 `chainId + address + type=all` 获取积分、排名和全部历史。
- 接口地址、参数名称、响应结构和 `pageSize=10` 与旧项目保持一致。
- 每条远端 swap 正确展示一条绿色输出行和一条红色输入行。
- PC、移动端、主题、国际化、分页、错误和竞态行为符合本设计。
- EVM 与 Solana 共用一套 shared 实现，当前路由和首屏懒加载边界不回退。
- 所有相关单元测试、i18n 检查、构建和运行时边界检查通过。

## 15. 2026-07-14 浅色主题颜色补充

根据当前 UI 反馈，浅色主题不再直接沿用偏暗的默认文字混色。正文、积分/排名、表头和收支金额分别提高主题色占比，使页面更明亮、信息层级更清楚；所有正文级颜色继续以白色面板为基准维持至少 `4.5:1` 的文字对比度。深色主题和接口、分页、排序、分组逻辑不变。
