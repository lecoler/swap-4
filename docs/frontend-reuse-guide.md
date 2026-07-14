# 前端复用指南

更新时间：2026-07-14

本文档用于记录当前项目已经沉淀的统一组件、hooks 和工具方法。新增页面、弹层或业务流程前，应先检查本文档，优先复用既有能力，避免在页面内重复实现相同交互、状态和交易流程。

## 复用原则

- 新功能优先查阅 `src/shared/*`、`src/ecosystems/evm/components`、`src/ecosystems/evm/features/*`、`src/ecosystems/evm/domains/*`、`src/ecosystems/solana/components` 和 `src/ecosystems/solana/domains/*`。
- 同一类 UI 或逻辑第二次出现时，优先抽为共享组件、hook 或纯函数。
- 当前链上业务按生态拆分：EVM 业务闭环放在 `src/ecosystems/evm/**`，Solana 业务闭环放在 `src/ecosystems/solana/**`；跨生态复用的展示层放在 `src/shared/components/**` 和 `src/shared/components/swap/**`，EVM/Solana 只保留 adapter 与 runtime state。
- 页面文件只保留页面编排、少量状态衔接和业务入口，不再堆叠可复用的计算或交易细节。
- 通用布局、间距、卡片、字段、辅助文本和截断行为优先复用 `src/styles/primitives.css` 的 `w-*` primitives；业务类只保留业务含义和差异化视觉。
- 全局样式按 `tokens.css`、`base.css`、`primitives.css`、`components.css`、`utilities.css` 分层；新增样式前先确认应属于全局层还是 feature 私有 CSS。
- 所有 JSX `<input>` 必须显式设置 `autoComplete="off"`，避免浏览器缓存金额、地址搜索、滑点、价格区间等历史输入值；金额/搜索类输入同时保持 `autoCorrect="off"`、`autoCapitalize="off"` 和 `spellcheck={false}`。
- 新增或调整共享组件、hook、工具方法后，同步更新本文档。
- 修改前先搜 `docs/project-rules.md`、本文档和 `docs/project-status.md`，确认是否已有项目边界或全局入口；没有明确理由时不要在页面内重写调度、日志、Multicall、RPC、Handler、交易通知、历史记录或弹层基础设施。
- 首屏相关 runtime 边界必须通过 `pnpm run check:first-screen-runtime`；不要把测税、内盘 quote/trade ABI、RouteFi QuoteSource registry 静态导回 `SwapPage` 或首屏 hook。

## Src 目录边界

- `app/**` 放轻量应用壳、主题/语言、网络探测、生态分发和首屏提示态；不得静态 import `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`，只允许动态加载生态入口。
- `config/networks.ts` 放全局网络选择配置，首屏网络选择弹层和 EVM 内部网络弹层都直接使用这一份列表；这里只放展示名、图标、网络类型和 EVM `chainId`，不放 RPC、合约或 token 运行时配置。
- `ecosystems/evm/features/*` 放 EVM 页面级业务闭环，例如 swap/liquidity。
- `ecosystems/evm/domains/*` 放 EVM 业务领域能力，例如 wallet/tokens/routefi/handler/rpc。
- `ecosystems/evm/components/*` 放依赖 EVM token/address/wallet/chain 的展示组件。
- `ecosystems/solana/*` 放 Solana 独立 runtime，包括 SolanaShellEntry、SolanaShell、Swap 页面 adapter、wallet、token、balance、quote、swap、risk、wrap、K 线和 history domain；不得复用 EVM address/token/quote/wallet 类型，也不得把 Solana SDK、浏览器端 `Buffer` shim 或 muskcloud Solana endpoint 静态导入 App 首屏。
- `app/layout/*` 放轻量 AppShell、首屏探测/提示态、DApp 浏览器提示、网络未选择真实 Shell 等应用壳层；探测中先显示网络选择弹层，列表底部显示检测状态；未选择网络时只显示品牌、“请选择”网络按钮、语言入口和整卡 blur 的 Swap 预览。
- App 壳层的对外品牌展示使用 `public/favicon.ico` 和 `public/logo.png` 中的 MuskSwap 静态资源；Header 的 `.brand-mark` 必须通过共享 `BRAND_LOGO_SRC` 指向 `/logo.png`，并用 `object-fit: contain` 完整展示 logo，不要用 `cover` 裁切；PC `.topbar` 不设置固定最大宽度，在 `min-width: 861px` 下通过父容器宽度减 `16px` 与现有 `.app-shell` 内边距共同形成左右各 `24px` 的屏幕边距；PC/移动端 Header 均保持 `position: sticky`，根节点横向裁切必须使用不会创建滚动容器的 `overflow-x: clip`；移动端主路由统一复用 `MobileBottomNav` 贴底全宽导航并由各生态传入路由子集，不再维护侧栏抽屉；导航项保持图标在上、文字在下和至少 `44px` 触控高度，`.app-shell` 必须预留导航高度与 `safe-area-inset-bottom`，`.dialog-backdrop` 必须位于导航之上，防止底部 sheet 被导航覆盖；`MobileBottomNav` 必须位于 `.topbar` 外部并与其同级，不能嵌套在带 `backdrop-filter` 的 Header 中，否则 fixed 定位会相对 Header 建立的包含块计算；内部命名空间和缓存 key 继续遵循 `W` / `w`。
- `shared/*` 放无具体业务页面归属的基础设施，例如 debug/errors/scheduler/compat/i18n/theme/settings，以及跨生态可复用的基础弹层、下拉选择、网络选择、App Header、钱包弹层、代币头像、tx/history 和 Swap 展示组件。shared view 只接收链无关 view model，不 import EVM/Solana runtime、ABI、SDK 或 endpoint。
- `utils/*` 只放无业务含义的纯函数；不得把合约、报价、钱包逻辑塞入 utils。
- `ecosystems/evm/pages/*` 只做 EVM 路由入口 wrapper，复杂业务应下沉到 `ecosystems/evm/features/*/page`。
- EVM `features/*` 之间禁止互相 import；跨 feature 复用逻辑必须上移到 `ecosystems/evm/domains/*`、`shared/*` 或链无关工具。
- `tests/unit/*` 放 Vitest 单元测试；不要再把测试文件放回 `src/tests`。

## 复用红线

| 能力 | 必须复用 | 不要重新实现 |
| --- | --- | --- |
| 开发调试日志 | `src/shared/debug/dev-event-log.ts` 的 `logDevEvent`，调用点放在 `if (__DEV_EVENT_LOG__)` 内 | 不要直接在业务代码写 `console.debug/log/info/warn`，不要新增第二套 logger、scope 存储 key 或 runtime no-op logger |
| 全局刷新计时器 | `src/shared/scheduler/global-refresh-scheduler.ts` 的 `globalRefreshScheduler.register()` / `runNow()` | 不要在页面内新增独立 `setInterval` / 循环 timeout 来轮询 quote、price、balance、allowance |
| 空闲预热 | 首屏链上预热使用 `requestDelayedRefreshIdleCallback()`；非首屏普通 idle 可复用 `requestRefreshIdleCallback()` | 不要直接散落 `requestIdleCallback` / `setTimeout` 预热逻辑，避免首屏阶段重复触发链上请求 |
| 普通链上读取合批 | `queueReadMulticall()` / `readMulticall()` / `executeAggregateReadPlan()` / `executeAggregateReadPlansSettled()` | 默认复用 Multicall3；RouteFi amount-refresh 是明确例外：正式 quote 与 Handler 现价各自使用独立 `aggregate3`，再由 HTTP JSON-RPC Batch 合并传输，避免共享顶层 `eth_call` Gas；节点不支持 Batch 时降级为独立 settled 调用 |
| Handler 预充值测税合批 | `valueMulticall()` | `simulateTokenTaxes` 继续复用 `aggregate3Value` 的失败隔离和 `returnData` 解码；当前 item value 为 `0`，由 Handler 合约预充值余额提供固定 `0.001 BNB` 样本 |
| ABI runtime 边界 | Handler ABI 使用 `handler-detect-abi.ts` / `handler-price-abi.ts` / `handler-tax-expected-out.ts` / `handler-tax-abi.ts`；内盘 ABI 使用 `*-init-abi.ts` / `*-quote-abi.ts` / `*-trade-abi.ts` | 不要恢复宽 ABI barrel；地址配置文件不得导出 ABI；RouteFi init 不得静态 import `handler-tax.ts` 的 simulation runtime |
| QuoteSource registry | `src/ecosystems/evm/features/swap/page/quote-registry-runtime.ts` 的 `getSwapQuoteRegistry()` | 不要在 `SwapPage` 顶层创建 `createDefaultQuoteSourceRegistry()`；fallback quote refresh 或 stale preview submit 才能按需加载 registry |
| RPC 节点选择 | `getRpcNodeConfig()` / `startRpcSelection()` / `createPublicReadClient()` | 不要在业务模块内临时 new public client、自行测速，或通过 env / `chains.ts` 分散维护链级 RPC 节点；普通 HTTP/WSS URL 节点和 NodeReal key 统一放在 `src/config/node.ts`，每个 NodeReal key 单独声明支持的 transport，`http` 表示 HTTPS JSON-RPC，钱包交易仍走钱包 provider；无已保存钱包的冷启动测速由 `AppShell` delayed idle 调度，已保存钱包恢复仍立即执行 |
| 国际化默认语言 | `src/shared/i18n` 的 `getStoredLocale()` / `initLocale()` / `loadLocaleMessages()` / `loadAppLocaleMessages()` | 不要在业务组件内自行读取 `navigator.language` 或硬编码默认中文；英文展示文案即 key，`en-US` 不维护语言包；首次启动无 `w.locale` 缓存时按 `navigator.language` 匹配 `zh-CN` / `zh-TW` / `en-US`，不支持时进入 key-only 英文显示并不加载额外语言包；非英文语言包只能通过 dynamic import 加载，首屏稳定/空闲后只加载 `app` 模块，进入 EVM/Solana/流动性模块后再加载对应模块语言包 |
| 页面缩放与输入历史 | `index.html` viewport、`src/shared/compat/browser-zoom.ts`、每个 JSX `<input>` 的 `autoComplete="off"` | 不要移除 viewport scale lock、wheel/keyboard/gesture zoom guard 或输入框 autocomplete 关闭；新增输入框后必须通过 `tests/unit/browser-ux-settings.test.ts` 的静态检查 |
| Handler 池子/价格/税 | `detectHandlerPoolTypes()`、`getHandlerTokenPrices()`、`simulateHandlerTokenTaxes()` | 不要恢复前端 owner/token0/token1/getReserves/slot0/liquidity 作为池子类型判断；普通 Swap 当前价和测税都走 Handler；Swap 自动滑点只复用当前方向测税结果，不新增独立测税轮询 |
| Swap 按钮和提交状态 | `resolveSubmitState()`、`SwapPanel` | 不要在页面内复制主按钮禁用文案、阻断原因和 preview loading 规则；未连接钱包时主按钮优先显示“请先连接钱包”并保持可点击连接 |
| 交易通知和历史 | `notifyTxSubmitted()` / `notifyTx()`、`saveTradeRecord()` | 不要每个页面单独实现 toast、hash 复制、区块浏览器跳转或本地历史存储；同一交易 receipt 确认后必须用同一 history record id 回写 `success` / `failed` |
| 弹层壳和懒加载 | `src/shared/components/BaseDialog.tsx`、`useLazyComponent()` | 不要新增不同风格的基础弹层或手写重复 lazy state 管理；视觉上不需要标题的弹层使用 `BaseDialog.hideTitle`，仍必须通过 `title` / `ariaLabel` 保留可访问名称和统一关闭行为 |
| 全局 CSS primitives | `src/styles/primitives.css` 的 `w-stack`、`w-section`、`w-row`、`w-row-between`、`w-cluster`、`w-toolbar`、`w-icon-button-row`、`w-meta-row`、`w-panel`、`w-card`、`w-card-muted`、`w-field`、`w-label`、`w-muted`、`w-hint`、`w-truncate`、`w-break` | 不要在 feature CSS 里重复写通用 `display: flex/grid`、`gap`、基础面板/卡片、字段标签、辅助文本和截断规则；确需尺寸差异时优先用 `--w-gap`、`--w-pad`、`--w-radius`、`--w-shadow` 局部覆盖 |
| 金额与单位转换 | `src/shared/amount.ts`、`safeDecimalToUnits()` | 不要手写 decimal/BigInt 转换，避免精度和小数位处理分叉 |
| 代币选择与注册表 | `TokenSelector`、`applyTokenPairSelection()`、`applySwapTokenPairSelection()`、`buildTokenRegistry()` | 通用上下币去重/反选复用 `applyTokenPairSelection()`；BSC Swap 的 RouteFi common anchor 约束只通过 `applySwapTokenPairSelection()` 叠加，不要写回通用 helper 或复制到页面分支 |
| 静态 Banner/代币数据 | `src/shared/static-data/**`、`selectActiveBanners()`、`getDefaultStaticDataClient()`、shared `SwapBanner` | baseUrl、受控 URL、字节大小、fatal UTF-8、SHA-256、严格 schema 和相互隔离的 last-known-good 缓存必须复用统一客户端；`digest.ts` 在安全上下文优先使用 Web Crypto，并在 HTTP 局域网等无 `SubtleCrypto` 环境使用等价 SHA-256 fallback，调用方不得自行绕过 hash；EVM/Solana Banner 通过动态 `banner-runtime` 共用展示组件，代币列表通过各生态 adapter 在 Token Selector 打开后刷新，不在组件内直接 fetch/parse，也不把 endpoint 或缓存 key 导入 App 首屏 |
| 代币榜单与 Swap 主栏 | `src/shared/token-ranking/**`、EVM/Solana `SwapPage` 的 `.swap-main-column`、`src/styles/components.css` | EVM 与 Solana 必须复用同一 `TokenRankingPanel` / `TokenRankingCard` 结构和 `.swap-main-column` 类名；Banner 与 Swap 只能在主栏内部纵向排列，外层 Grid 只管理“榜单 / 主栏”关系，不得恢复由榜单高度参与分配的独立 Banner/Swap 网格行；PC 与移动端榜单均保持三列，PC 摘要预览必须先把空白归一为单空格，再在固定 `32px` 内显示最多两行和右下角“...展开”，完整原文仍由详情弹窗展示；窄屏隐藏摘要、展开提示和可见“详情”文案，并把原语义化详情按钮绝对定位为整张卡片的透明点击层，购买按钮和合约复制按钮必须位于点击层上方、保持独立交互；购买按钮统一使用 `--panel` 背景、主色文字和主色描边的朴素样式；只有 `isInternal === true` 才渲染左上角“内盘”角标，`false` 或缺失不得推断为外盘；状态角标继续位于榜单卡右上角，不复制第二套榜单实例；详情弹层统一复用 `TokenRankingDetailDialog` 的信息卡行，状态固定为弹层左上角角标，“待开盘”使用 `--tech-blue`、“预售中”使用 `--warn`；头像通过 `BaseDialog.leadingAction` 与可见币符标题、关闭按钮同排，可见标题固定 `16px/20px` 且最多两行、最大 `40px` 高度，对话框 `aria-label` 继续使用“币符 + 详情”；静态图标放在 `public/assets/icons/token-ranking-detail/` 且 48px 画布内的高不透明有效内容宽高不得小于 45px；合约仅复制，QQ 通过 `buildQQGroupLink()` 按设备生成客户端协议，X/Telegram/其他链接使用安全新窗口跳转，所有可跳转行都把外跳图标与复制按钮并列放在右侧 actions 区，正文不可包裹为链接；信息行分割线使用当前 line/text 混色的 `20%` 可见版本（计算 alpha 为 `0.2`），介绍框不显示标题；外跳图标统一使用 `open-external.svg` 的 `currentColor` mask，任何复制按钮都不得嵌套进链接 |
| 积分与交易记录 | `src/shared/transaction-records/**`、`src/shared/pages/TransactionRecordsPage.tsx` | EVM 与 Solana 共用同一套旧接口 client、严格响应解析、格式化模型和页面状态机；`toTransactionRecordRows()` 返回按完整时间戳分组的行及已排序 `amounts`，同组按接口完整展开序列倒序，页面不得再次分组或改序。Shell 只传 `chainId`、当前钱包 `address` 与 `onConnectWallet`，不得在生态层复制 fetch、分页或展示逻辑。接口参数仍固定为 `type=all`、`pageSize=10`，分组不跨远端分页；账户、链和页码变化继续使用请求取消与 stale response guard，不新增持久缓存或页面轮询。浅色主题颜色继续从全局 token 混合：正文使用 `--muted` 80%、指标主色 70%、表头金色与收入成功色各 65%、支出/提示危险色 80%，调整时须保持白底文字对比度至少 `4.5:1`。 |

## 跨生态 Shared UI 模型

当前 Swap UI 采用“shared view + ecosystem adapter”模型：

- `src/shared/components/AppHeaderView.tsx`、`ThemeModeControl.tsx`、`WalletDialogView.tsx`、`WalletDetailsDialogView.tsx`、`TxToastView.tsx`、`TradeHistoryDialogView.tsx` 提供链无关壳层、主题、钱包和交易展示。
- `src/shared/components/swap/**` 提供链无关 Swap 展示层：`SwapPanelView`、`TokenAmountField`、`TokenSelectorDialogView`、`ManageTokensDialogView`、`SwapSettingsDialogView`、`SwapTradeDetailsView`、`RiskIndicatorView`、`TokenRiskComparisonDialogView`、`SwapChartDialogView`。
- `src/shared/tx/**` 使用 `txId` / `explorerUrl` 表达交易标识，不要求 EVM `0x` hash；shared 交易展示在 compact/copy 前统一通过 `normalizeTxId()` 兼容 `{ hash }`、`{ transactionHash }`、`{ txHash }`、`{ signature }` 等钱包返回形态，无法归一的值不展示为可复制交易 ID；区块浏览器图标通过可选 `explorerIconSrc` 传入，链图标继续使用 `chainIconSrc`，不要把浏览器 logo 当作链徽使用。
- `src/shared/market/**` 只放 K 线窗口、点位、价格格式化和 chart state 等链无关模型。
- EVM adapter 把 BSC/EVM `Token`、quote、GoPlus / Honeypot 风险、Handler tax、BscScan hash、RouteFi route 等映射为 shared view model。
- Solana adapter 把 Solana mint、signature、muskcloud quote/swap、Jupiter Price v3 USD 估值、RugCheck（`tokenSolanaSecurity2` 仅作为 RugCheck 请求失败时的同源 fallback）、GoPlus、JupShield、Solscan、GeckoTerminal Solana pool/OHLCV 等映射为 shared view model；自动滑点只透传 muskcloud/Jupiter 风格 `dynamicSlippage=true`，不复用 EVM Handler 测税推导；Solana 常用代币固定为 `SOL / WSOL / USDT / USDC`，常用代币必须跳过 RugCheck / GoPlus / JupShield 外部风险检测。

禁止事项：

- shared view 不得 import `src/ecosystems/evm/**`、`src/ecosystems/solana/**`、EVM ABI、`@solana/*`、muskcloud endpoint 或 GeckoTerminal 生态请求实现。
- Solana UI 不复制 EVM JSX/CSS 来做同款界面；已有 shared surface 必须通过 Solana adapter 接入。
- EVM/Solana 切网应复用已缓存的 shared view chunk，只增量加载目标生态 adapter/runtime；如构建发现 shared view 被重复打包，再用精确 manualChunks 拆分，禁止一个粗粒度 `src/shared/**` 大 chunk 进入首屏。

## 全局事件与调度入口

| 事件 / 队列 | 统一入口 | 默认行为 | 复用要求 |
| --- | --- | --- | --- |
| `timer` dev event | `logDevEvent('timer', ...)` | 开发环境默认输出 task 注册、排期、tick、skip、runNow、idle scheduled/run/cancel | 新增调度器事件必须扩展 `DevEventScope` 或复用现有 `timer` scope，并同步 `scripts/assert-no-dev-event-log.mjs` 禁止标记 |
| `swap-refresh` dev event | `logDevEvent('swap-refresh', ...)` | 开发环境默认输出 Swap 刷新 tick start/end/error | 新增 Swap 高频读取应挂到既有 `runSwapRefresh` 或 scheduler dirty 子任务，不新增页面级轮询 |
| `swap-mode` dev event | `runSelectionOrchestrator()` | 开发环境默认输出 selection start/end/error，并带 mode、poolKinds、detectTokens | 新增选币后模式判断必须挂到 selection orchestrator，不要恢复分散的 source `supports()` 高频判断 |
| `multicall` dev event | `queueReadMulticall()` / `executeAggregateReadPlan()` 内部统一打印 `aggregate3:queue:item/start/end/error` | 队列读取默认进入 16ms 合批窗口；direct plan 会带 `source` 字段 | RouteFi quote、Handler 价格、allowance、余额 dirty 读取优先进入队列；selection、mode init、mode amount-refresh、post-tx refresh 使用 direct plan |
| `value-multicall` dev event | `valueMulticall()` 内部统一打印 `aggregate3Value:start/end/error` | Handler 测税批量执行 | 当前 Handler 测税 item value 为 `0`，仍复用该队列解码失败 item；普通读不要走这个队列 |
| `rpc-selection` dev event | `AppShell` + `startRpcSelection()` | 首次启动测速一次；无已保存钱包冷启动走 delayed idle，已保存钱包恢复立即执行；开发环境默认输出候选节点、耗时、选中节点和完整 URL | 后续多 RPC 节点能力继续扩展这里，不在业务层插入节点选择 |
| `handler-tax` dev event | `simulateHandlerTokenTaxes()` | `routefi:init` 前置 quote ready 后触发一次，内盘与常用代币按规则过滤 | 不要把 Handler 测税绑到用户输入金额；不要给内盘 token 调 Handler 测税；内盘税率走各自 source/合约读取结果 |
| `handler-price` dev event | `getHandlerTokenPrices()` | Swap 当前 USD 价由 Handler 批量获取并进入普通 Multicall3 | 不要恢复第三方价格 API 作为当前 Swap 价格来源 |
| `quote` dev event | `RouteFiOnchainQuoteSource` | RouteFi quote start/end/error 只做开发观测 | 不要为 quote timing 新增独立 logger 或额外 `quote-timing` 工具 |
| `routefi-submit` dev event | `prepareRouteFiTransaction()` | RouteFi `eth_estimateGas` 失败时使用全局 `logDevEvent(..., 'error')` 走 `console.error`，输出 method、account、to、函数 selector、value、gasPrice 和经过筛选的 Error/cause 链 | 不记录 raw calldata、RPC request body、signed tx 或 error `data`；调用点必须保留在 `if (__DEV_EVENT_LOG__)` 编译期分支内 |

开发环境 dev event 默认全部输出，不支持运行时按 scope 过滤；需要排查特定事件时直接按控制台文本或 scope 前缀筛选。生产构建必须继续通过 `__DEV_EVENT_LOG__` 静态剔除，并通过 `pnpm run check:prod-logs` 扫描。

## 新页面接入检查

| 检查项 | 处理建议 |
| --- | --- |
| 是否需要代币输入 | 优先使用 `AmountBox`、`TokenSelectButton`、`TokenSelector` |
| 是否需要弹层 | 优先使用 `BaseDialog`，再组合业务内容 |
| 是否需要按钮状态 | 优先使用 `Button`，复杂禁用原因抽成纯函数 |
| 是否需要地址复制 | 优先使用 `CopyIconButton`、`TokenAddressLine` |
| 是否需要金额换算 | 优先使用 `src/shared/amount.ts` 或 `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` |
| 是否需要钱包交易 | 优先使用 `src/ecosystems/evm/domains/wallet/transactions.ts`、`src/ecosystems/evm/features/liquidity/liquidity-transactions.ts` |
| 是否属于重业务页面 | 优先懒加载页面和协议 adapter，避免增加首屏包体积 |

## CSS Primitives

全局 CSS primitives 位于 `src/styles/primitives.css`，由 `src/styles/index.css` 统一引入。它们是低层布局能力，不替代业务语义类；组件或页面应同时保留 `.swap-*`、`.liquidity-*`、`.dialog-*` 等语义类，便于测试、排查和后续局部样式覆盖。

全局 CSS 分层规则：

- `tokens.css` 只放 `:root` 与主题变量。
- `base.css` 只放 reset、`html/body/#app`、基础排版和基础控件 reset。
- `primitives.css` 只放可跨页面复用的 `w-*` 低层布局/表面/文本能力。
- `components.css` 只放跨页面共享组件样式，例如应用壳、按钮、弹层、选择器、金额输入、代币按钮。
- `utilities.css` 只放极小的通用工具类，例如 `sr-only`、route loading。
- feature 私有样式继续放在对应 feature CSS，route-only 样式不要塞回全局入口。

| Primitive | 用途 | 典型用法 |
| --- | --- | --- |
| `w-stack` | 垂直 grid 栈 | 表单块、卡片内部纵向区块；用 `--w-gap` 调整间距 |
| `w-section` | 垂直区块栈 | 页面区块、弹层 body 中的大段内容 |
| `w-row` | 横向行布局 | 状态行、按钮组、图标 + 文案；用 `--w-gap` 调整间距 |
| `w-row-between` | 两端对齐行布局 | 金额头部、弹层标题栏、详情行 |
| `w-cluster` | 可换行横向集合 | pill 组、快捷选项组 |
| `w-toolbar` | 可换行工具栏 | 筛选器、操作按钮组；用 `--w-justify` 调整主轴对齐 |
| `w-icon-button-row` | 图标按钮行 | header 右侧 icon-only 操作区 |
| `w-meta-row` | 弱化元信息行 | 时间、来源、辅助状态标签 |
| `w-panel` | 基础面板表面 | 页面主面板、弹层内面板；用 `--w-pad`、`--w-radius`、`--w-shadow` 调整 |
| `w-card` / `w-card-muted` | 基础卡片表面 | 通用白底/弱底卡片；用 `--w-pad`、`--w-radius` 调整尺寸 |
| `w-field` / `w-label` | 字段栈和字段标签 | label + 控件组合 |
| `w-muted` / `w-hint` | 弱化文本和辅助说明 | 表单提示、非阻断说明 |
| `w-truncate` / `w-break` | 文本收敛 | 按钮文案、省略号地址、允许断行的长文本 |

使用规则：

- 同一类布局或文本行为出现 3 次以上时，优先复用 primitives。
- 业务视觉、协议图标、滑杆、K 线、复杂 responsive 布局仍放在对应 feature CSS。
- 不把 route-only 的业务样式迁回全局 CSS；全局只放跨页面复用能力。
- 新增 primitive 前先检查是否能通过 `--w-gap`、`--w-pad`、`--w-radius` 局部覆盖解决。

## Swap feature 页面模块

| 模块 | 路径 | 职责 | 备注 |
| --- | --- | --- | --- |
| `SwapPage` route wrapper | `src/ecosystems/evm/pages/swap/SwapPage.tsx` | 路由入口，仅 re-export feature 实现 | 不在 wrapper 内增加业务逻辑 |
| `SwapPage` feature implementation | `src/ecosystems/evm/features/swap/page/SwapPage.tsx` | Swap 页面编排、UI props 衔接、表单状态和弹层入口 | selection、swap-refresh、mode-init、submit 已拆成专用 hook；页面内不要重新堆叠链上调度细节 |
| 页面常量 | `src/ecosystems/evm/features/swap/page/swap-page-constants.ts` | debounce、idle 预热、post-tx refresh、RouteFi 展示偏移等页面常量 | 不放协议 ABI 或合约地址 |
| 页面类型 | `src/ecosystems/evm/features/swap/page/swap-page-types.ts` | 页面局部上下文、snapshot 和 init state 类型 | 不作为跨 feature API |
| 页面 helper 分组 | `swap-address-helpers.ts`、`swap-async-context.ts`、`swap-display-helpers.ts`、`swap-internal-mode-helpers.ts`、`swap-native-wrap-helpers.ts`、`swap-quote-status-helpers.ts`、`swap-tax-token-helpers.ts`、`swap-token-risk-helpers.ts`、`swap-selection-helpers.ts` | token 地址比较、异步上下文、quote 展示、内盘 init key、native-wrap 文案、QuoteResult 状态、Handler token 过滤、风险和选择辅助逻辑 | 新增纯逻辑按职责放入对应小文件；不要恢复 `swap-page-helpers.ts` 宽入口，相关单测继续补 `tests/unit/swap-page-helpers.test.ts` 或新增职责级测试 |
| 内盘 mode loader | `src/ecosystems/evm/features/swap/page/internal-mode-loaders.ts` | FourMeme / Flap / OpenFour mode builder 的动态加载和 promise cache | `SwapPage` 不允许再静态 import 内盘 mode builder；内盘 init / amount-refresh 进入对应模式后再加载 |
| `useSelectionOrchestratorEffect` | `src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts` | 选币后的唯一总事件，负责 native-wrap 判断、selection aggregate3、余额写入、缺失 metadata、RouteFi init seed quote 和模式状态写回 | 只承接选币/首屏 idle 总事件，不放 amount-refresh 或 submit 逻辑 |
| `useSwapRefreshEffect` | `src/ecosystems/evm/features/swap/page/use-swap-refresh-effect.ts` | `swap-refresh` scheduler 任务，负责 RouteFi / 内盘 amount-refresh aggregate3、Handler price、余额 dirty 和授权预检 dirty 子任务 | 必须保持 `globalRefreshScheduler`、skip in-flight、stale guard 和 pending run key；`approveReady`、`approvalPending`、`readyToSwap` 继续 quote/price 轮询，仅实际构造或发送交易时暂停；不要新增页面级轮询 |
| `useInternalModeInitEffect` | `src/ecosystems/evm/features/swap/page/use-internal-mode-init-effect.ts` | FourMeme / Flap / OpenFour init aggregate3、募集币校正、allowance cache 写入和 init 后补触发 amount-refresh | 内盘 init 逻辑集中维护；不要在页面内恢复内盘 mode builder 静态 import |
| `useSwapSubmit` | `src/ecosystems/evm/features/swap/page/use-swap-submit.ts` | Swap 提交链路：连接钱包、切链、提交前可执行 quote、final quote、approve/swap/EIP-5792、交易通知、交易历史和 post-tx refresh；RouteFi 额外使用同步 in-flight 锁 | 提交错误和交易通知统一在这里处理；页面只传当前状态和 setters；不得移除 RouteFi 同步锁而只依赖按钮状态 |
| `useRouteFiSubmitTracking` | `src/ecosystems/evm/features/swap/page/use-routefi-submit-tracking.ts` | 按 chain + wallet 恢复 pending RouteFi approve/batch，轮询明确终态并用同 id 回写通知和历史 | tracker 独立于当前 quote UI 上下文；RPC 错误保持 pending，不自动补发 |
| Swap runtime chunks | `swap-submit-runtime.ts`、`handler-tax-runtime.ts`、`selection-orchestrator-runtime.ts`、`swap-refresh-runtime.ts`、`quote-registry-runtime.ts` | 首屏不执行的提交、测税、选币总事件、高频刷新和默认 QuoteSource registry | hook 文件只保留轻量生命周期壳和 dynamic import promise cache；不要把这些 runtime 重新静态 import 回 `SwapPage` 或首屏模块 |
| `useTokenRisk` | `src/ecosystems/evm/features/swap/page/use-token-risk.ts` | GoPlus + Honeypot 风险读取、cache / in-flight 复用、loading 状态 | 只处理单 token 风险，不耦合 Swap 提交；入参使用 `getGoPlusClient()` / `getHoneypotClient()`，常用代币、native token、两个来源均 cache hit 都不得加载风险 client；effect 依赖必须使用稳定的 `chainId + token.address` key，不要依赖整个 token 对象，避免首屏 token 对象替换重复请求 |
| `usePostTxRefresh` | `src/ecosystems/evm/features/swap/page/use-post-tx-refresh.ts` | swap hash/receipt 后 1500ms debounce，触发余额和可选 Handler price 刷新 | 复用 `post-tx-refresh` direct aggregate3，不读 quote / allowance |

## 统一 UI 组件

| 组件 | 路径 | 适用场景 | 当前主要使用位置 |
| --- | --- | --- | --- |
| `Button` | `src/ecosystems/evm/components/Button.tsx` | 统一按钮、加载中状态、禁用态、块级按钮 | `SwapPanel`、`LiquidityPage` |
| `AmountBox` | `src/ecosystems/evm/components/AmountBox.tsx` | 金额输入、余额展示、快捷百分比、USD 与风险提示；`tokenSelectionDisabled` 可锁定代币按钮但保留金额输入 | `SwapPanel`、`LiquidityPage` |
| `SelectControl` | `src/shared/components/SelectControl.tsx` | 小型下拉选择器、DEX/协议/语言类选项；移动端 trigger 可通过 `shortLabel` 保持精简，但展开菜单必须按完整 option 文案自适应宽度；EVM 旧路径仅 re-export，新增通用入口直接从 shared 引入 | `AppHeader`、`NetworkPendingShell`、`LiquidityPage` |
| `ThemeModeControl` | `src/shared/components/ThemeModeControl.tsx` | 明暗主题共享控制；`header` 变体是紧凑目标主题图标按钮，样式必须留在同步 `components.css`；`settings` 变体保留滑动 switch。组件不得自行持久化，必须由 Shell 传入同一 `themeMode/onChange`，EVM/Solana handler 统一写入 `w.theme` | EVM `AppHeader`、shared `AppHeaderView`、`SwapSettingsDialogView` |
| `TokenSelectButton` | `src/ecosystems/evm/components/TokenSelectButton.tsx` | 已选代币入口按钮，支持禁用态 | `AmountBox`、`LiquidityPage` |
| `TokenAvatar` | `src/ecosystems/evm/components/TokenAvatar.tsx` | 代币头像、默认头像、链徽展示；常用代币头像优先走 `public/assets/tokens/{chainId}/` 本地静态资源，来源为 TokenPocket token info 的 `icon_url` 落地缓存 | `TokenSelector`、`ManageTokensDialog`、`TokenRiskDialog`、`LiquidityPage` |
| `TokenSelector` | `src/ecosystems/evm/components/TokenSelector.tsx` | 代币搜索、常用代币、导入代币、余额排序 | `SwapPage`、`LiquidityPage` |
| `BaseDialog` | `src/shared/components/BaseDialog.tsx` | 跨生态弹层基础壳，包括标题、关闭、遮罩、Escape 和焦点恢复 | `TokenSelector`、`WalletDialog`、`NetworkSelectionDialog`、`TradeHistoryDialog` |
| Shared Swap views | `src/shared/components/swap/**` | 链无关 Swap 面板、金额框、代币选择、管理代币、设置、交易详情、风险对比和 K 线展示；风险对比统一使用固定检测项行 + 多检测源结果列，EVM adapter 传入 GoPlus / Honeypot 来源，Solana adapter 传入固定 20 项检测清单；只接收 view model | EVM/BSC `SwapPage` adapter、Solana `SolanaSwapPage` adapter |
| Shared tx views | `src/shared/components/TxToastView.tsx`、`src/shared/components/TradeHistoryDialogView.tsx`、`src/shared/tx/**` | 链无关交易通知和历史记录，支持 EVM hash 与 Solana signature | EVM `TxToast` / `TradeHistoryDialog` adapter、Solana `SolanaShell` |
| Shared wallet/header views | `src/shared/components/AppHeaderView.tsx`、`src/shared/components/ThemeModeControl.tsx`、`src/shared/components/MobileBottomNav.tsx`、`WalletDialogView.tsx`、`WalletDetailsDialogView.tsx` | 链无关 Header、主题快捷切换、移动端底部主导航、钱包选择、钱包详情字段集；Header 操作顺序固定为网络、语言、主题、钱包，主题按钮和设置弹层必须消费同一 Shell 状态；`AppHeaderView.navRoutes` 与 `MobileBottomNav.routes` 可按生态隐藏 EVM-only 入口，例如 Solana 不展示流动性；底部导航负责移动端当前路由状态和单击跳转，桌面 `.main-nav` 仍由 Header 自身渲染 | `EvmShell`、`SolanaShell` |
| `TransactionRecordsPage` | `src/shared/transaction-records/TransactionRecordsPage.tsx`；稳定懒加载出口为 `src/shared/pages/TransactionRecordsPage.tsx` | 当前钱包累计积分、排名、按时间戳分组的交易记录、分页及未连接/加载/空/失败状态；直接消费 `toTransactionRecordRows()` 的有序 `amounts`，金额仅在项间换行且单项不可拆分；通过 props 注入生态上下文，不依赖 EVM/Solana SDK | `EvmShell`、`SolanaShell` 的 `/transactions` 路由 |
| Shared token avatar | `src/shared/components/TokenAvatarView.tsx`、`src/shared/assets/asset-manifest.ts` | 链无关头像壳、全局默认代币头像 fallback 和链徽标叠加；Solana 常用代币头像同样引用 `public/assets/tokens/solana/` 本地静态资源 | EVM `TokenAvatar`、Solana `SolanaTokenAvatar` adapter、shared `TokenAmountField` |
| Shared token select button | `src/shared/components/TokenSelectButtonView.tsx` | 链无关代币选择按钮外观，Swap 按钮头像统一使用 `sm` 尺寸，保持圆角、头像、链徽、箭头一致 | EVM `TokenSelectButton`、shared `TokenAmountField` |
| `NetworkSelectionDialog` | `src/shared/components/NetworkSelectionDialog.tsx` | 链无关的全局网络选择展示组件，列表来自 `src/config/networks.ts`，移动端按底部全宽 sheet 展示，列表项不显示右侧箭头，由调用方适配选择后的生态/链行为 | `NetworkPendingShell`、EVM `NetworkDialog`；后续 Solana 内部切网继续复用 |
| `Tooltip` | `src/ecosystems/evm/components/Tooltip.tsx` / `src/shared/components/Tooltip.tsx` | 问号说明、字段解释等轻弹层；使用 body portal 避免被弹层裁剪，定位必须复用 `computeTooltipPosition()`，底部空间不足时向上显示，超高内容用 `max-height` 滚动；PC 悬浮/聚焦显示，移动端按住显示松开隐藏；字符串内容会按中文句号自动分行 | `SwapSettingsDialog`、`TokenRiskDialog` |
| `HelpCircleIcon` | `src/ecosystems/evm/components/HelpCircleIcon.tsx` | MuskSwap 风格圆形问号说明图标，使用 `currentColor` 适配主题 | `SwapSettingsDialog`、`TokenRiskDialog` |
| `ErrorBanner` | `src/ecosystems/evm/components/ErrorBanner.tsx` | 页面或面板内错误提示；普通兑换询价阻断错误由 `SwapPanel` 主按钮承载，避免重复展示 | `SwapPanel`、`LiquidityPage` |
| `LoadingInline` | `src/ecosystems/evm/components/LoadingInline.tsx` | 行内加载状态 | `Button`、`TokenSelector`、`LiquidityPage` |
| `CopyIconButton` | `src/ecosystems/evm/components/CopyIconButton.tsx` | 复制地址、hash 或文本；复制成功后在图标上方显示“已复制”轻弹层 | `TokenAddressLine`、`WalletDetailsDialog`、`TradeHistoryDialog`、`TokenRiskDialog`、`TxToast` |
| `TokenAddressLine` | `src/ecosystems/evm/components/TokenAddressLine.tsx` | 代币地址展示和复制 | `TokenSelector`、`ManageTokensDialog` |
| `NetworkDialog` | `src/ecosystems/evm/components/NetworkDialog.tsx` | EVM 内部网络选择 wrapper；复用 shared `NetworkSelectionDialog`，展示开放 EVM 项和 Solana 入口，EVM 项切链，Solana 项交回 App 层切到 Solana Swap runtime | `EvmShell` |
| `WalletDialog` | `src/ecosystems/evm/components/WalletDialog.tsx` | 钱包连接入口 | `AppShell` |
| `WalletDetailsDialog` | `src/ecosystems/evm/components/WalletDetailsDialog.tsx` | 当前钱包地址、网络和断开连接 | `AppShell` |
| `ManageTokensDialog` | `src/ecosystems/evm/components/ManageTokensDialog.tsx` | 自定义代币管理 | `SwapPage` |
| `TradeHistoryDialog` | `src/ecosystems/evm/components/TradeHistoryDialog.tsx` | 本地链上历史记录，支持 Swap、授权、流动性等记录和 hash 跳转 | `AppShell` |
| `TxToast` | `src/ecosystems/evm/components/TxToast.tsx` | 全局链上交易提示，展示状态、hash、复制和区块浏览器跳转；出现交易通知后由 `AppShell` 按需加载 | `AppShell` |
| `DexProtocolIcon`、`DexProtocolIconGroup` | `src/ecosystems/evm/components/DexProtocolIcon.tsx` | DEX 类型图标展示，复用 `getPoolAsset`，支持多跳 label 拆分、FSTSwap/OpenFour 特定图标和非 DEX 文案回退 | `RoutePath`、`TradeHistoryDialog`、`TxToast` |
| `SwapPanel` | `src/ecosystems/evm/features/swap/components/SwapPanel.tsx` | 兑换主面板组合；支持 `quoteBlockingMessage`，询价失败时把阻断文案显示到禁用主按钮并隐藏重复 `ErrorBanner`；属于 Swap feature 私有组合组件，不放入全局 `components/` | `SwapPage` |
| `SwapSettingsDialog` | `src/ecosystems/evm/components/SwapSettingsDialog.tsx` | 主题、节省 Gas、默认交易速度、滑点等完整交易设置；手动滑点预设统一为 `0.5% / 1% / 5% / 自定义`；只有宿主页传入 `onAutoSlippageChange` 时才显示 `Auto`，用于 Swap 自动滑点，Liquidity 不传该回调所以不显示；`autoSlippageEnabled=true` 且 `autoSlippageActive=false` 时保持 Auto 选中并提示测税暂不可用 | `SwapPage`、`LiquidityPage` |
| `SolanaSettingsDialog`、`SolanaTradeDetails`、`SolanaRouteDetailsDialog` | `src/ecosystems/solana/components/**` | Solana Swap 对 shared settings/details view 的生态 adapter；价格影响先压缩为短百分比，优先费说明通过 shared tooltip 展示，档位只允许 muskcloud/Jupiter 支持的 `Auto / Medium / High / Very high`，不要传 `low`；交易明细路径只用无底框的代币符号和 SVG 箭头，币符间隔 4px 且路径值靠右端水平对齐，隐藏池子类型与合约地址；高级路线弹层 token 流向同样使用对齐的代币符号和 SVG 箭头，并只展示服务端返回的 AMM、金额、手续费、占比等可用字段 | `SolanaSwapPage` |
| `SolanaSwapPage` quote/balance 调度 | `src/ecosystems/solana/pages/SolanaSwapPage.tsx` | Solana quote 先 350ms debounce，再通过 `globalRefreshScheduler` 的 `solana-swap-quote-refresh` 任务按 1500ms 可见页周期刷新；同请求 key 用 in-flight ref 去重。首屏余额读取依赖 token mint/decimals/program key，同钱包的自定义代币先恢复再读余额，恢复内容未变化时不重设 token 列表；同 connection/wallet/token set 的余额读取有 1500ms 去重缓存；Solana 交易 submitted 和 success 后用 `force` 余额读取绕过该短缓存，避免签名/确认后仍展示交易前余额；提交开始阶段不发 `submitting` 链上提示，主按钮使用 loading/disabled 状态并配合 ref guard 防重复提交；SPL token account 默认只扫标准 Token Program，只有 Token2022 token 存在时才额外扫 Token2022 Program，避免重复 `getBalance` / token account 扫描 | `SolanaShell` |
| `QuoteDetails` | `src/ecosystems/evm/components/QuoteDetails.tsx` | 价格、滑点、手续费、路径等交易明细；`slippageAuto` 为 true 时在滑点值后显示 `(Auto)`；当 route path 已带每跳协议时隐藏独立 DEX 类型行；RouteFi route 有 `legs[]` 时显示放大镜高级详情入口；可展示买/卖/转三段 Handler 测税参考标签，内盘税率也复用同款标签样式 | `SwapPage` 通过 `useLazyComponent(showSwapDetails, loadQuoteDetails)` 按需加载，首屏无金额时不进入主包 |
| `RoutePath` | `src/ecosystems/evm/components/RoutePath.tsx` | 兑换路径展示，支持每跳协议图标 badge 和内联 SVG 箭头；16px DEX 图标无底色浮在箭头左上方，箭头与币符同线对齐，完整协议名保留在 `title` / `aria-label` 中；FSTSwap、本地 OpenFour 特定 token 图标、FourMeme、OpenFour 默认图标和 Flap 均复用 `DexProtocolIcon` | `QuoteDetails` |
| `RouteFiAdvancedRouteDialog` | `src/ecosystems/evm/components/RouteFiAdvancedRouteDialog.tsx` | RouteFi 高级路线详情弹层，按需加载；按 `route.legs[]` 展示 venue、tokenIn/tokenOut、pool/poolId、fee、adapter、hooks、tickSpacing、quoteEnabled/swapEnabled 和 route hash，并复用 `CopyIconButton` | `SwapPage` |
| `TokenRiskDialog` | `src/ecosystems/evm/components/TokenRiskDialog.tsx` | EVM GoPlus / Honeypot 风险详情 adapter，实际展示复用 shared 风险对比表；风险检查项说明统一复用 `Tooltip`，Honeypot 图标引用 `public/assets/risk/honeypot.png` | `SwapPage` |
| `SwapChartDialog` | `src/ecosystems/evm/components/SwapChartDialog.tsx` | K 线弹层，点击打开后才加载；数据读取复用 `useKlineData`，未找到池子显示“暂未找到该交易对池子” | `SwapPage` |
| `LiquidityPairSelector` | `src/ecosystems/evm/features/liquidity/components/LiquidityPairSelector.tsx` | 流动性页面代币 A/B 选择组合，V3 追加已有仓位时可整体禁用以锁定 NFT token pair | `LiquidityPage` |
| `V3SimpleRangeSelector` | `src/ecosystems/evm/features/liquidity/components/V3SimpleRangeSelector.tsx` | V3 添加流动性的简化区间选择，展示 `10% / 20% / 50% / 全区间 / 自定义(0,100]百分比输入 / 手动设置`；新池初始价格按两行比例输入展示，`初始价格` 子标题旁提供无边框“汇率分母”图标，“使用市价”按钮与子标题两端对齐；未输入初始价格时全部范围入口不可点，手动设置才露出价格和 Tick | `AddLiquidityPanel` 按需 chunk |
| `AddLiquidityPanel` | `src/ecosystems/evm/features/liquidity/components/AddLiquidityPanel.tsx` | 流动性添加 tab 的输入、V3 `mint / increase` 模式切换、追加已有 V3 仓位只读信息、V3 简化价格区间、内嵌市价初始化、`输入金额` 区、价格可靠时带 `$` 前缀的总投入金额自动拆分、无可靠价格时隐藏总投入金额模块、价格预览、提交状态和错误展示；追加已有仓位时只允许改金额和仓位下拉，不允许改 token pair / fee / tick | `LiquidityPage` 进入添加 tab 后按需加载 |
| `RemoveLiquidityCard` | `src/ecosystems/evm/features/liquidity/components/RemoveLiquidityCard.tsx` | 流动性撤出、V3 领取收益、V3 “继续添加流动性”快捷入口、撤出比例和操作状态展示；查到可管理仓位后按需加载，避免进入流动性页编排 chunk | `LiquidityPage` |

## 流动性 hooks

| Hook | 路径 | 复用场景 | 当前主要使用位置 |
| --- | --- | --- | --- |
| `useLiquidityDexSelection` | `src/ecosystems/evm/features/liquidity/use-liquidity-dex-selection.ts` | 根据链和配置维护 DEX、版本和费率选择；当前只保留并暴露 V2/V3 配置，BSC 包含 Pancake V2/V3、FST、Uniswap V2/V3；FST 实际 dexType 为 `fstswap-v2`，选择项可见标签显示 `FST` | `LiquidityPage` |
| `useLiquidityTokenRegistry` | `src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts` | 合并内置、自定义和当前池代币，并提供代币解析 | `LiquidityPage` |
| `useLiquidityPoolLookup` | `src/ecosystems/evm/features/liquidity/use-liquidity-pool-lookup.ts` | 按 DEX、版本、代币和费率查询池地址与池状态，并支持交易成功后手动刷新 | `LiquidityPage` |
| `useLiquidityPositionLookup` | `src/ecosystems/evm/features/liquidity/use-liquidity-position-lookup.ts` | 查询钱包在 V2/V3 下的仓位、余额和可管理状态；V3 添加页可显式 `enabled` 读取 positionId 供追加模式使用；V3 先 owner scan 获取当前 pair + fee 的全部 `positionIds`，选中单仓位刷新详情时必须继续保留已发现的全部 ID，避免下拉列表收缩；支持交易成功后手动刷新 | `LiquidityPage` |
| `useLiquidityTokenBalances` | `src/ecosystems/evm/features/liquidity/use-liquidity-token-balances.ts` | 读取流动性代币 A/B 的钱包余额，并复用钱包层缓存、Multicall、回退逻辑和手动刷新 | `LiquidityPage` |
| `useLiquiditySubmit` | `src/ecosystems/evm/features/liquidity/use-liquidity-submit.ts` | 统一维护流动性提交状态、hash、错误格式化和提交中状态 | `LiquidityPage` |

## 市场数据 hooks

| Hook | 路径 | 复用场景 | 当前主要使用位置 |
| --- | --- | --- | --- |
| `useKlineData` | `src/ecosystems/evm/domains/market/use-kline-data.ts` | GeckoTerminal-only K 线读取；仅依赖当前选择的两个 token 地址，状态包含 `not-found`，内置 abort 防止过期请求覆盖新交易对 | `SwapChartDialog` |

## 流动性工具方法

| 方法或分组 | 路径 | 复用场景 | 当前主要使用位置 |
| --- | --- | --- | --- |
| `isNativeToken` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 判断原生币地址 | `LiquidityPage`、流动性交易流程 |
| `toPercentBps`、`normalizePercentValue`、`formatPercentValue`、`percentOf` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 百分比输入、显示和移除流动性比例计算 | `LiquidityPage` |
| `parseTick` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | V3 tick 输入解析 | `LiquidityPage` |
| `getAmountsForLiquidity` | `src/ecosystems/evm/features/liquidity/math/ticks.ts` | 按当前价格、tick 区间和 liquidity 估算 V3 仓位可撤出的 token0/token1 全量 | V3 流动性 adapter、预计获得展示 |
| `getFullRangeTicks`、`priceToUsableTick`、`tickToHumanPrice` | `src/ecosystems/evm/features/liquidity/math/tick-price.ts` | 轻量 tick 范围、价格输入转 tick、当前 tick 转用户可读 `1 token0 = ? token1` 价格 | `LiquidityPage` V3 价格区间编辑器、`v3-simple-add-flow` |
| `calculateV3AutoAmounts`、`calculateV3AutoAmountsFromUsdBudget` | `src/ecosystems/evm/features/liquidity/math/v3-auto-amounts.ts` | 按 V3 当前 tick 和价格区间联动总预算/token0/token1；总预算模式需要双币 USD 价格，单边代币数量模式可在无 USD 价格的新池中计算另一边；页面输入时动态加载，避免拖慢流动性页首个 chunk | `LiquidityPage` V3 添加流动性三方联动输入 |
| `V3_RECOMMENDED_RANGE_PERCENT`、`V3_RANGE_PRESET_PERCENTS`、`getDefaultV3RangeMode`、`shouldUseCompactV3AddFlow` | `src/ecosystems/evm/features/liquidity/v3-simple-add-flow.ts` | V3 简化加池默认策略、固定快捷比例和模式判断；当前池价可用时默认 50%，自定义百分比限制在 `(0,100]` 并复用推荐区间计算，否则回退全区间 | `LiquidityPage`、`V3SimpleRangeSelector` |
| `safeDecimalToUnits`、`isPositiveUnits` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 金额安全转换和正数判断 | `LiquidityPage`、流动性交易流程 |
| `matchesPoolAddress`、`getPoolToken` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 池地址、池代币匹配 | `LiquidityPage` |
| `formatRawTokenAmount`、`formatTokenAmount`、`formatPercentTokenAmount` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 链上原始数量格式化 | `LiquidityPage` |
| `getPoolReserveForToken`、`calculateV2CounterAmount`、`calculateInitialPrice` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | V2 反向数量估算、初始价格计算 | `LiquidityPage` |
| `trySortV3Tokens` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 按 V3 协议规则排序代币 | `LiquidityPage`、流动性交易流程 |
| `getFeeTierValue`、`getDexVersionLabel` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 协议配置解析和展示；FSTSwap V2 在池子类型选择里显示 `FST`，其他 V2/V3 继续显示版本号 | `LiquidityPage` |
| `uniqueApprovalSymbols` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 授权代币文案去重 | `LiquidityPage` |
| `getLiquidityActionFlags`、`getAddLiquidityButtonState`、`getRemoveLiquidityState` | `src/ecosystems/evm/features/liquidity/liquidity-page-helpers.ts` | 流动性操作状态、添加/移除按钮禁用原因、V3 increase 模式 positionId 校验、管理卡片和添加快捷入口显示状态 | `LiquidityPage` |

## 市场数据工具

| 方法或分组 | 路径 | 复用场景 | 当前主要使用位置 |
| --- | --- | --- | --- |
| `fetchGeckoKlineData`、`findGeckoPoolForPair`、`fetchSolanaGeckoKlineData`、`findSolanaGeckoPoolForPair`、`KLINE_WINDOWS`、`KlineTokenRef` | `src/ecosystems/evm/domains/market/kline.ts`、`src/ecosystems/solana/domains/market/kline.ts` | GeckoTerminal 池搜索、OHLCV 读取、原生币 wrapped 映射、429 冷却和周期配置；不依赖 RouteFi preview 或 MuskSwap K 线接口；Solana mint 地址大小写敏感，请求 GeckoTerminal 时必须保留原始 mint 大小写，仅在本地比较/去重时使用小写 key | `useKlineData`、`useSolanaKlineData`、K 线相关组件 |
| `HandlerTokenPriceClient`、`getHandlerTokenPrices` | `src/ecosystems/evm/domains/handler/handler-token-price-client.ts`、`src/ecosystems/evm/domains/handler/handler-prices.ts` | BSC 当前 USD 现价来源；先复用 Handler 池子类型检测，再用 `getTokenPrices(PriceRequest[])` 批量读取 USD X18 参考价；默认路径通过 `queueReadMulticall` 进入普通 Multicall3 `aggregate3` 队列 | `useTokenPricePolling`、`useSwapRefreshEffect`、`LiquidityPage` |
| `fetchSolanaPrices`、`fetchSolanaPricesCached`、`normalizeSolanaPriceMint` | `src/ecosystems/solana/domains/price.ts` | Solana 上下币 USD 估值来源；请求 Jupiter Price v3 `ids` 批量 mint，native `SOL` 在 API 边界归一为 WSOL，使用 15s TTL cache 与同 key in-flight 去重；仅用于金额框 USD 展示，失败不阻塞 `solQuote` / `solSwap` | `SolanaSwapPage` |
| `simulateHandlerTokenTaxes`、`valueMulticall` | `src/ecosystems/evm/domains/handler/handler-tax.ts`、`src/ecosystems/evm/domains/rpc/value-multicall.ts` | BSC 非 base token 的买税、卖税、转账税参考检测；RouteFi selection init 用 `feeMode=0` 预取 `0.001 BNB -> token` 买入 Route，再按买入 `amountOut` 用 `feeMode=1` 预取 `token -> BNB` 卖出 Route。两条 Route 完整时批量调用 `simulateTokenTaxesWithRoutes`，否则同一批次内按 token 自动改用 Handler 内部询价的 `simulateTokenTaxes`；调用开始后的阶段失败不重试另一入口。前端传 `msg.value=0`，由 Handler 预充值余额提供固定样本，解码失败 item 的 `TaxSimulationResult` custom error；只对 `statusBits` 成功阶段计算税率，失败阶段保持 `null`/`--`；常用代币默认 `0%`；不做 TTL cache，只展示不阻断交易 | `SwapPage`、`QuoteDetails` |
| `risk-cache` / `honeypot-cache` | `src/ecosystems/evm/domains/risk/risk-cache.ts`、`src/ecosystems/evm/domains/risk/honeypot-cache.ts` | GoPlus / Honeypot 风险 payload TTL cache 和同 key in-flight 请求复用 | 所有 EVM 风险读取必须复用对应 `loadCachedRisk()` / `loadCachedHoneypotRisk()`；不要在 hook 或组件内直接对同一 token 地址启动第二个并发请求 |
| `queueReadMulticall`、`readMulticall`、`executeAggregateReadPlan`、`executeAggregateReadPlansSettled` | `src/ecosystems/evm/domains/rpc/read-multicall.ts`、`src/ecosystems/evm/domains/rpc/aggregate-read-plan.ts`、`src/ecosystems/evm/domains/rpc/aggregate-read-batch.ts` | 普通合约读取/模拟读取的 Multicall3 `aggregate3` 能力；队列路径合并同一事件循环窗口，direct plan 路径带 `source` 日志并要求 item id 唯一；`executeAggregateReadPlansSettled` 让多个独立 aggregate3 优先共享一次 HTTP JSON-RPC Batch，整批传输失败且独立请求可用时缓存禁用 Batch 并降级；严格 item 失败通过 `AggregateReadItemError` 保留 item id、target 和原始回滚数据 | `RouteFiOnchainQuoteSource`、`getHandlerTokenPrices`、`selection-orchestrator`、RouteFi amount-refresh、各内盘 mode、`post-tx-refresh` |
| `selection-orchestrator` | `src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator.ts`、`src/ecosystems/evm/features/swap/orchestration/selection-read-items.ts`、`src/ecosystems/evm/domains/handler/handler-pool-types.ts`、`src/ecosystems/evm/domains/wallet/balance-read-items.ts`、`src/ecosystems/evm/domains/wallet/token-metadata-reader.ts` | 选币后的唯一总事件；先判定 native-wrap，再用一次 direct aggregate3 读取必要 Handler 池类型、余额和缺失 metadata；常用代币通过 `isCommonToken()` 过滤并默认 RouteFi，selection 不读 allowance；底层 ABI 编解码复用 handler/wallet 领域模块 | `useSelectionOrchestratorEffect` |
| RouteFi mode aggregate | `src/ecosystems/evm/features/swap/modes/routefi/routefi-mode-init.ts`、`src/ecosystems/evm/features/swap/modes/routefi/routefi-amount-refresh.ts` | RouteFi init 先用一次 aggregate3 读取 seed quote 与测税买入 Route，再以买入 `amountOut` 触发一次 follow-up aggregate3 批量准备卖出 Route；准备完成后触发 Handler 测税。金额刷新把 `routefi.quote` 与 `handler.price` 拆成两个各含单 item 的独立 aggregate3，支持时用一次 HTTP JSON-RPC Batch 传输，不支持时 `Promise.allSettled`；Handler 价格失败不阻断正式 quote | `useSelectionOrchestratorEffect`、`useSwapRefreshEffect` |
| 内盘 mode aggregate | `src/ecosystems/evm/features/swap/modes/fourmeme/fourmeme-mode.ts`、`src/ecosystems/evm/features/swap/modes/flap/flap-mode.ts`、`src/ecosystems/evm/features/swap/modes/openfour/openfour-mode.ts`、`src/ecosystems/evm/domains/quotes/internal/internal-quote-math.ts` | FourMeme/Flap/OpenFour init 与 amount-refresh 的 direct aggregate3 构建和 QuoteResult 解码；init 可包含 optional allowance，amount-refresh 不读 allowance；slippage 与 sell exactOut 价格反推共用内盘报价数学工具，QuoteSource 独立报价路径也复用同一公式 | `useInternalModeInitEffect`、`useSwapRefreshEffect` |
| `allowance-readiness` | `src/ecosystems/evm/domains/wallet/allowance-readiness.ts`、`src/ecosystems/evm/domains/wallet/allowance.ts` | ERC20 `allowance(owner, spender)` readiness cache；missing/failed/stale 时立即触发一次按 key 去重的 fallback 读取，approve receipt 成功后乐观写入 `uint256.max`；领域层统一维护，不允许 `domains/*` 反向 import `features/*` | `buildRouteFiOnchainFinalQuote`、`buildInternalFinalQuote`、内盘 init aggregate |
| `post-tx-refresh` | `src/ecosystems/evm/features/swap/orchestration/post-tx-refresh.ts` | swap hash/receipt 后 1500ms debounce 合并，使用一次 direct aggregate3 读取余额和可选 Handler price，不读 quote/allowance | `usePostTxRefresh`、`useSwapSubmit` |
| `getRpcNodeConfig`、`createPublicReadClient`、`createPublicReadBatchClient`、`startRpcSelection` | `src/config/node.ts`、`src/ecosystems/evm/domains/rpc/public-read-client.ts`、`src/ecosystems/evm/domains/rpc/rpc-selector.ts`、`src/ecosystems/evm/runtime/rpc-selection-runtime.ts` | 统一读取型 public client；HTTP 节点启动探测同时记录 JSON-RPC Batch 能力，Batch 不支持但单请求可用的节点仍参与选择；WSS 探测收到有效响应后只发起一次正常关闭并等待 clean close 才判成功，超时会主动关闭 socket，禁止使用无法取消的 `Promise.race` 遗留连接；Batch client 只服务公共只读 `eth_call`，WSS/不支持节点走独立 settled 请求，钱包交易仍走钱包 provider | `AppShell`、Handler/RouteFi 读取路径 |

## 交易、钱包、代币与金额工具

| 方法或分组 | 路径 | 复用场景 | 当前主要使用位置 |
| --- | --- | --- | --- |
| `normalizeDecimalInput`、`decimalToUnits`、`unitsToDecimal`、`limitDecimalPlaces`、`percentDecimalAmount`、`trimDecimal` | `src/shared/amount.ts` | 兑换和流动性中的金额输入、单位转换、百分比金额 | `SwapPage`、`LiquidityPage` |
| `isSameToken`、`applyTokenPairSelection` | `src/ecosystems/evm/domains/tokens/token-pair-selection.ts` | 链无关的双代币选择去重、反选和替换逻辑 | `swap-token-pair-policy`、`LiquidityPage` |
| `applySwapTokenPairSelection`、`isAllowedStoredSwapPair` | `src/ecosystems/evm/features/swap/core/swap-token-pair-policy.ts` | 在通用选币结果上叠加 BSC RouteFi common anchor：双非常用时保留新选币并将另一侧设为 BNB；非法持久化币对回退 `BNB -> USDT`；RouteFi disabled 链不受限 | `SwapPage`、`token-selection` |
| `getCommonTokens`、`isCommonTokenAddress` | `src/ecosystems/evm/domains/tokens/common-tokens.ts` | EVM 常用代币与 RouteFi common/base token 的唯一来源；当前 BSC 集合为 `BNB / WBNB / USDT / USDC / USD1 / FIST`，feeMode、选币策略、风险和测税过滤不得另建名单 | `TokenSelector`、`fee-mode`、`swap-token-pair-policy`、风险/测税过滤 |
| `buildTokenRegistry`、`findTokenInRegistry` | `src/ecosystems/evm/domains/tokens/token-registry.ts` | 构建代币索引、按地址查找代币 | `SwapPage`、`LiquidityPage` |
| `readTokenBalance`、`readTokenBalanceInfo`、`readTokenBalancesInfoMulticall`、`buildTokenBalanceReadItems` | `src/ecosystems/evm/domains/wallet/balances.ts`、`src/ecosystems/evm/domains/wallet/balance-read-items.ts` | 原生币/ERC20 余额读取和批量读取；direct aggregate3 / queued multicall 的余额 item 共用同一套 `balanceOf/getEthBalance` 编解码 | `SwapPage`、`LiquidityPage`、`selection-orchestrator`、`post-tx-refresh` |
| `getGasSpeedOptions`、`getStoredGasSpeedKey`、`storeGasSpeedKey` | `src/ecosystems/evm/domains/wallet/gas-speed.ts` | 默认交易速度档位、按链持久化、GWEI/wei 转换；也是非批量 RouteFi gasPrice 的唯一档位定义 | `SwapPage`、`LiquidityPage`；RouteFi precheck 不得重复定义档位 |
| `resolveAutoSlippageState`、`resolveAutoSlippageBps`、`getStoredAutoSlippageEnabled`、`storeAutoSlippageEnabled` | `src/ecosystems/evm/features/swap/page/auto-slippage.ts` | Swap 专属自动滑点；只保存 `w:swap-auto-slippage:v1` 偏好，不把自动计算值写入 `w:slippage-bps:v1`；优先使用 Handler 当前方向 `buyTaxBps + 1%`，缺失时可用内盘 `taxRateText + 1%`。当前结果明确为 `unavailable` 时压过旧缓存并返回 `available=false`，页面临时使用手动滑点；无当前结果时才可复用同币对缓存避免轮询闪烁；结果必须经过 `clampSlippageBps()` | `SwapPage` |
| `SELECTABLE_NETWORKS`、`getSelectableNetworks`、`getSelectableEvmChainIds` | `src/config/networks.ts` | 全局网络选择列表；当前开放 BSC EVM 和 Solana 类型入口，EVM 内部 `getSelectableChains()` 只从这里派生可选 EVM 链 | `NetworkPendingShell`、`NetworkSelectionDialog`、`NetworkDialog` |
| `resolveStoredSolanaTokenSelection`、`storeSolanaTokenSelection` | `src/ecosystems/solana/domains/token-selection.ts` | Solana Swap 最近选择币对持久化；优先按钱包/链恢复，缺失或缓存损坏时回退默认 `SOL / USDT`，避免把不存在于当前 token list 的自定义币带回界面 | `SolanaSwapPage` |
| `buildQuoteRate`、`estimateAmountIn`、`estimateAmountOut` | `src/ecosystems/evm/features/swap/quote/quote-estimate.ts` | 已确认报价的 UI-only 本地估算；`QuoteRate.quoteSource` 用于区分 RouteFi / native-wrap / 内盘，RouteFi 展示层再按方向应用 0.8% 偏移 | `SwapPage` |
| `resolveSubmitState` | `src/ecosystems/evm/features/swap/tx/submit-state.ts` | 统一计算 Swap 主按钮文案、禁用态和阻断原因；基础校验优先于 quote 状态，`previewLoading` 且另一侧预估为空或 0 时才显示“正在寻找最优交易路径”并禁用按钮，已有非 0 本地估算时保持可提交状态；`quoteBlockingMessage` 用于把询价失败短文案放到禁用按钮上 | `SwapPanel` |
| `useGasSpeedSettings` | `src/ecosystems/evm/domains/wallet/use-gas-speed-settings.ts` | 从当前钱包节点查询默认 gas price，并维护用户选择 | `SwapPage`、`LiquidityPage` |
| `getStoredGasSavingBatchEnabled`、`storeGasSavingBatchEnabled` | `src/ecosystems/evm/domains/wallet/batch-settings.ts` | 全局“节省 Gas”批量交易偏好，默认关闭并持久化 | `SwapPage`、`LiquidityPage` |
| `useBatchSettings` | `src/ecosystems/evm/domains/wallet/use-batch-settings.ts` | 检测当前钱包 atomic batch 能力，并维护“节省 Gas”开关可用态和有效值 | `SwapPage`、`LiquidityPage` |
| `resolveGasSpeedOverrides`、`applyGasOverridesToTx` | `src/ecosystems/evm/domains/wallet/gas-overrides.ts` | 将交易速度选择转换为交易 gas 参数，并清理冲突 fee 字段；非批量 RouteFi 必须冻结同一 gasPrice 给 estimate、资金检查和 send | `SwapPage`、`LiquidityPage`、交易工具；RouteFi EIP-5792 calls 明确不使用 gas override |
| `submitApproveTx`、`submitSwapTx`、`submitBatchedFinalQuote`、`waitForSubmittedTxReceipt` | `src/ecosystems/evm/domains/wallet/transactions.ts`、`src/ecosystems/evm/domains/wallet/tx-hash.ts`、`src/ecosystems/evm/domains/wallet/tx-gas.ts` | 普通兑换授权、提交、receipt 轮询和 EIP-5792 批量交易，支持 gas overrides；钱包返回的交易结果与 receipt 轮询入参必须先通过 `normalizeEvmTxHash()` 收敛为标准 `0x` hash，兼容少数钱包返回 `{ hash }` / `{ transactionHash }` 的形态，并在收到 RPC 错误对象时先抛出其错误文案，不再把对象传入 `eth_getTransactionReceipt`；带 calldata 的交易若 payload 误带 `21000` gas/gasLimit，会丢弃该 gas limit 交给钱包估算，避免 UniV4/SwapExecutor 等合约调用按普通转账 gas 提交；批量路径由“节省 Gas”开关控制 | `SwapPage` |
| `getWrappedNative`、`getNativeWrapPair` | `src/ecosystems/evm/domains/tokens/wrapped-native.ts` | 按链级 `wrappedNative` 配置识别 `native <-> wrappedNative`，不按 symbol 猜测 BNB/WBNB 或 ETH/WETH | `NativeWrapQuoteSource`、`SwapPage` |
| `NativeWrapQuoteSource` | `src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-quote-source.ts` | 原生主币与 wrapped native 直接互转的 1:1 本地报价源，优先级高于 RouteFi / 内盘，不展示 DEX 协议路径 | `SwapPage` 的默认 `QuoteSource` registry |
| `buildNativeWrapFinalQuote` | `src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-final-quote.ts` | 构造标准 WETH9 `deposit()` / `withdraw(uint256)` 单笔交易，不需要 approve，不进入 `SwapExecutor`；提交时按需动态加载 | `SwapPage` |
| `FourMemeQuoteSource` | `src/ecosystems/evm/domains/quotes/internal/fourmeme-quote-source.ts`、`src/ecosystems/evm/features/swap/modes/fourmeme/fourmeme-mode.ts` | BSC FourMeme 内盘报价；页面高频路径由 `fourmeme:init` / `fourmeme:amount-refresh` direct aggregate3 驱动，QuoteSource 只作为报价抽象的独立实现和提交前按需刷新入口。支持买入/卖出 exactIn 和 exactOut；卖出 exactOut 按 `_tokenInfos.lastPrice` 本地反推，`lastPrice <= 0` 按 0 | `SwapPage` |
| `FlapQuoteSource` | `src/ecosystems/evm/domains/quotes/internal/flap-quote-source.ts`、`src/ecosystems/evm/features/swap/modes/flap/flap-mode.ts` | BSC Flap 内盘报价；页面高频路径由 `flap:init` / `flap:amount-refresh` direct aggregate3 驱动，QuoteSource 只作为报价抽象的独立实现和提交前按需刷新入口。仅支持 exactIn；exactOut 明确拒绝且页面会把接收输入框设为只读；`quoteExactInput` 使用 init 缓存的 `quoteTokenAddress` | `SwapPage` |
| `OpenFourQuoteSource` | `src/ecosystems/evm/domains/quotes/internal/openfour-quote-source.ts`、`src/ecosystems/evm/features/swap/modes/openfour/openfour-mode.ts` | BSC OpenFour 内盘报价；页面高频路径由 `openfour:init` / `openfour:amount-refresh` direct aggregate3 驱动，QuoteSource 只作为报价抽象的独立实现和提交前按需刷新入口。支持买入 exactIn/exactOut、卖出 exactIn；卖出 exactOut 按 snapshot `lastPrice` 本地反推，`lastPrice <= 0` 按 0，最终交易构造 `sell(...)` | `SwapPage` |
| `resolveInternalPool` | `src/ecosystems/evm/domains/quotes/internal/internal-pool-resolver.ts` | 内盘池子类型只信任 Handler `detectTokenPoolTypes`；页面选币判断由 `selection-orchestrator` 负责，募集币校正由内盘 init aggregate3 结果负责；该 resolver 仅服务内盘 QuoteSource 的独立报价实现 | 内盘 QuoteSource |
| `buildInternalFinalQuote` | `src/ecosystems/evm/domains/quotes/internal/internal-trade-plan.ts` | FourMeme / OpenFour / Flap 内盘交易构造和 ERC20 approve 检查；allowance 先查 readiness cache，缺失/failed/stale 时再按 key 去重补读，按本次所需输入判断，不足时对内盘合约授权 `uint256.max`；OpenFour sell exactOut 已支持 `sell(mainToken, maxInputAmount, minOutputAmount, ...)` | `SwapPage` 提交前动态加载 |
| `RouteFiOnchainQuoteSource` | `src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source.ts` | BSC 普通兑换 RouteFi CA 询价源，使用 `QuoteEngine` static call，并把 `{ params, quote, config }` raw 数据交给 final quote builder；按 route leg 的 `protocolType` 输出具体 DEX 标签 | `SwapPage` 的默认 `QuoteSource` registry |
| RouteFi token route check | `scripts/verify-routefi-token-routes.mjs`、`docs/routefi-token-route-checks.md` | 只读核对指定 BSC token 的 bytecode、symbol/decimals 和 RouteFi exact input 买卖 quote；仅做 `eth_call`，不连接钱包、不签名、不提交交易；用于排查“当前 RouteFi 无可用报价”与 token/route 状态 | 人工排查 |
| `ProtocolType`、`routeFiVenueKey`、`buildRouteFiRouteLabel`、`buildRouteFiProtocolLabels` | `src/ecosystems/evm/domains/routefi/onchain/protocol-label.ts` | RouteFi Onchain route leg 协议和 venue 映射；正式 `UNISWAP_V2/UNISWAP_V3` 分别在通用 `protocolType=0/1` 下展示，`UNIV2/UNIV3` 不作为 alias；`protocolType=5` 固定标记 Native Bridge | `RouteFiOnchainQuoteSource`、`RoutePath`、`RouteFiAdvancedRouteDialog` |
| `decodeRouteFiAdapterData`、`buildRouteFiAdvancedRouteDetails` | `src/ecosystems/evm/domains/routefi/onchain/adapter-data.ts`、`src/ecosystems/evm/domains/routefi/onchain/route-details.ts` | RouteFi 高级路线详情解析工具；对 Infinity / UniV4 decode `adapterData` 读取 `poolId`、hooks、tickSpacing 等，V2/V3 保留 `leg.pool`，Native Bridge 不展示池地址且不 decode `adapterData` | `RouteFiAdvancedRouteDialog` |
| `buildRouteFiOnchainFinalQuote` | `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts` | 将 RouteFi Onchain quote 转成 `SwapExecutor` 固定路线 calldata，并按 allowance readiness cache 生成可选 approve tx；Exact Input 使用 `swapExactInputWithRoute`，Exact Output 使用 `swapExactOutputWithRoute`；关闭“节省 Gas”时，`SwapPage` 会在报价确认后预检授权并主动展示授权按钮 | `SwapPage` 提交前或非批量授权预检时动态加载 |
| RouteFi submit policy | `src/ecosystems/evm/domains/routefi/onchain/submit-policy.ts` | 正式 `FST_SWAP` Exact Input 的 submit-only 额外 1000 bps、Exact Output 原始 maxAmountIn、所有非批量 RouteFi swap/approve 真实 estimate 的 120% 向上取整 | 不按 symbol/地址猜 FST，不改变 UI 滑点或 Exact Output 输入边界 |
| RouteFi submit precheck | `src/ecosystems/evm/domains/routefi/onchain/submit-precheck.ts` | 使用当前钱包 provider fresh 检查 balance/allowance 并 static call；固定路线、极速 Exact Input 和 approve 均强制执行 estimateGas、gas 资金检查并返回冻结 gasPrice 与 120% gas，不保留跳过估算的非批量策略 | 任一适用门禁失败禁止发送；`eth_call` 不传 gas/fee，estimate 不预传 gasLimit；非批量 RouteFi 全部复用设置弹层 Gas 档位，只有 EIP-5792 原子批量由钱包管理整批 gas |
| RouteFi atomic batch | `src/ecosystems/evm/domains/routefi/onchain/batch-submit.ts` | fresh capability 后提交 wallet-managed `[approve, swap]` 并严格解释 EIP-5792 status/atomic/receipts | calls 只保留 `to/data/value`，不接收设置弹层 gas 档位，不自动 fallback |
| RouteFi submit tracking | `src/ecosystems/evm/domains/routefi/onchain/submit-tracking.ts` | 持久化 approval hash / batch id 与提交快照，按 chain + wallet 隔离、最多 20 条、24 小时过期 | 过期或 RPC 错误不伪造 failed；history 保持 submitted unknown |
| `MAX_UINT256_APPROVAL` | `src/ecosystems/evm/domains/wallet/approval.ts` | Swap 授权统一使用的 `uint256.max` 常量；RouteFi 和内盘 final quote builder 共用，避免按实际交易数量重复授权 | `buildRouteFiOnchainFinalQuote`、`buildInternalFinalQuote` |
| `submitAtomicBatchIfAvailable` | `src/ecosystems/evm/domains/wallet/tx-batch.ts` | 钱包支持且“节省 Gas”开启时提交原子批量交易，支持 gas overrides | `SwapPage`、流动性交易流程 |
| `notifyTxSubmitted`、`notifyTx`、`useTxNotifications` | `src/ecosystems/evm/domains/tx/tx-notifications.ts`、`src/ecosystems/evm/domains/tx/use-tx-notifications.ts` | 全局链上交易提示 store 和订阅 hook | `SwapPage`、`LiquidityPage`、`TxToast` |
| `readTradeHistory`、`saveTradeRecord`、`clearTradeHistory` | `src/ecosystems/evm/domains/history/trade-history.ts` | 本地链上历史记录存储，按 `w:tx-history:{chainId}:{wallet}` 保存当前交易、授权、批量和流动性动作；`saveTradeRecord()` 以 `id` 去重覆盖，Swap receipt 成功/失败时用提交时的同一 `id` 回写状态 | `AppShell`、`SwapPage`、`LiquidityPage` |
| `submitLiquidityTx`、`submitLiquidityTxAndWait` | `src/ecosystems/evm/features/liquidity/liquidity-transactions.ts` | 单笔流动性交易提交和等待确认，支持 gas overrides，并复用 `tx-gas` 的 calldata 交易 gas limit 防护 | `LiquidityPage` |
| `resolveLiquidityApprovalTxs`、`submitLiquidityApprovalTxs` | `src/ecosystems/evm/features/liquidity/liquidity-transactions.ts` | 流动性授权交易解析和提交，提交阶段支持 gas overrides | `LiquidityPage` |
| `submitLiquidityTxWithApprovals`、`submitLiquidityTxWithApprovalsAndWait` | `src/ecosystems/evm/features/liquidity/liquidity-transactions.ts` | 授权加主交易的完整流动性提交流程，支持 gas overrides | `LiquidityPage` |
| `V3LiquidityAdapter.buildIncreaseLiquidityTx` | `src/ecosystems/evm/features/liquidity/adapters/v3/v3-adapter-base.ts` | 继续添加到已有 V3 NFT 仓位；提交前校验 `ownerOf`、pair 和 fee，构造 `NonfungiblePositionManager.increaseLiquidity`，不传 tick、不初始化新池 | `LiquidityPage` V3 increase 模式 |

## 后续优先抽取候选

| 候选项 | 建议落点 | 原因 |
| --- | --- | --- |
| `ManageLiquidityPanel` | `src/ecosystems/evm/features/liquidity/components/ManageLiquidityPanel.tsx` | 管理 tab 面板包含查询结果、移除、V3 领取收益和空仓位销毁，后续应从页面编排中拆出 |

V3 添加流动性简化流程已落地；FST 池子类型实际 dexType 为 `fstswap-v2`，复用标准 V2 流动性 adapter，配置里的 `wrappedNative` 必须使用该 Router `WETH()` 返回的 FST WBNB 地址而不是 BSC 标准 WBNB；V4 / Pancake Infinity 流动性管理已废弃并从代码移除，后续不要把废弃 V4 adapter 或 Bin 输入重新作为复用候选。

## 文档维护规则

- 新增共享 UI 组件时，更新“统一 UI 组件”表。
- 新增领域 hook 或 helper 时，更新对应业务表。
- 已有页面改用共享能力后，更新“当前主要使用位置”。
- 某个候选项完成抽取后，从“后续优先抽取候选”移动到已实现表。
- 新增链上交易入口时，优先接入 `resolveGasSpeedOverrides`，不要在页面内重复拼 gas 参数。
