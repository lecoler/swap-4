# W Plans Index

更新时间：2026-07-14

## 当前计划

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `2026-07-14-transaction-record-timestamp-grouping.md` | 已执行完成 | 当前分页内相同完整时间戳已合并为单行，金额按接口完整展开序列倒序为 `−B、+B、−A、+A`，严格使用 `符号数量 币符` 并只在金额项之间换行；接口、`type=all` 和 `pageSize=10` 保持不变。`pnpm run check` 通过（190 个测试文件、1163 个测试，i18n 483 个 key），fresh records chunk 为 9.72KB min / 3.28KB gzip。Control Chrome + 临时 provider/API fixture 验收确认 PC `1440×900` 为单行 4 项、移动 `390×844` 在项间换成两行，均无页面横向溢出或控制台 warning/error；fixture 已清理，不记为真实接口数据。 |
| `2026-07-13-w-transaction-records-page.md` | 已执行完成 | `/transactions` 已接入旧项目不变的积分/交易记录接口；EVM/Solana 共用当前钱包数据层、响应式积分/排名概览和分页，原始双行金额展示已由 2026-07-14 同时间戳分组计划替代。`pnpm run check` 通过（190 个测试文件、1159 个测试，i18n 483 个 key）；Control Chrome 实测 BSC 真实已连接、BSC/Solana 未连接 CTA、14 页分页、PC/移动端、浅色/深色和简繁语言。Solana 已连接、英文及加载/空/错误重试/stale 场景由专项自动化覆盖；当前 Chrome 控制面不支持 route interception。 |
| `2026-07-12-w-static-json-data-frontend-integration.md` | 核心实施完成，待归档 | 统一 Manifest、严格数据层、EVM/Solana tokenLists、分链 tokenRankings、全局 Banner 和运行时接入均已落地；生产发布仍由部署方与后端完成。 |
| `2026-07-12-w-token-ranking-navigation-and-records.md` | 已执行完成，待归档 | 榜单、导航图标、交易记录入口、详情弹窗、快捷购买和响应式体验均已实现；原交易记录占位页已由 2026-07-13 真实接口页计划替代，榜单布局修订见计划末尾。 |
| `2026-07-13-w-token-ranking-compact-three-column-layout.md` | 已执行完成 | PC 榜单约 780px 三列、Banner/Swap 组合右栏、移动端紧凑三列和同行双操作已实现并通过全量检查与 Chrome 验收。 |
| `2026-07-13-w-token-ranking-summary-and-internal-badge.md` | 已执行完成 | PC 固定 32px 双行摘要、左上角内盘角标和多个内容寻址测试样本已实现，并通过全量检查与 PC/移动端 Chrome 验收。 |
| `2026-07-13-w-token-ranking-expand-hint.md` | 已执行完成 | PC 摘要空白归一化和超链接色“...展开”已实现，移动端短详情按钮保持不变，并通过全量检查与 Chrome 验收。 |
| `2026-07-13-w-token-ranking-detail-information-cards.md` | 已执行完成 | 详情弹层无可见标题、状态下移、统一信息框、五类 48px 图标、跳转/复制及介绍背景框均已实现，并通过全量检查与 PC/移动端 Chrome 验收。 |
| `2026-07-13-token-ranking-detail-icon-and-qq-link.md` | 已执行完成 | X、Telegram、其他链接图标的透明内边距已归一；QQ 群按桌面/移动端协议支持跳转并继续支持复制。 |
| `2026-07-13-w-token-ranking-detail-dialog-polish.md` | 已执行完成 | 状态改为弹层左上角角标；用户外跳 SVG 适配为主题色 mask 并与复制按钮并列；移动地址、分隔线和介绍框层级完成精修。 |
| `2026-07-14-w-token-ranking-detail-header-layout.md` | 已执行完成 | 头像、最多两行币符与关闭按钮进入同一标题栏；待开盘改为蓝色，分割线使用 50% 透明度，介绍标题移除。 |
| `2026-07-14-w-header-fluid-width-and-divider-opacity.md` | 已执行完成 | PC Header 移除固定 `1120px` 上限并保持左右各 `24px` 屏幕边距；榜单详情信息框分割线调整为 20% 可见度。 |

## 已完成 / 废弃归档计划

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `archive/completed/2026-07-12-auto-slippage-unavailable-suspension.md` | 已执行完成 | EVM 自动滑点已拆分持久化偏好与当前运行态；测税 `unavailable` 时保留 Auto 偏好、临时使用手动滑点并显示说明，税率恢复后自动恢复，暂停过程不污染两个滑点缓存。 |
| `archive/deprecated/2026-06-30-w-json-token-list.md` | 已废弃归档 | 旧 EVM-only、同源和 token-list 子 Manifest 方案，已由 `2026-07-12-w-static-json-data-frontend-integration.md` 取代，不得执行。 |
| `archive/completed/2026-07-12-handler-tax-multileg-reverse-route.md` | 已执行完成 | Handler 测税已从单 leg 扩展为 1–4 条连续 V2/V3 单池 legs：卖出路线按买入完整池序列逆序逐腿反转，不回退独立卖出选优；KELL V3+V2 两腿、LUCiC 单腿与 USDT 零税均通过 BSC `eth_call` 回归，无需修改或部署 Handler。 |
| `archive/completed/2026-07-12-handler-tax-same-pool-reverse-route.md` | 已执行完成，范围已扩展 | 首期建立买入 quote → 反向 hashRoute → 指定反向 quote 的同池测税链路；其中单 leg 限制已由多腿反向计划取代，不得作为当前能力边界。 |
| `archive/completed/2026-07-12-w-routefi-common-token-anchor-selection.md` | 已执行完成 | RouteFi base/feeMode 已统一跟随 `common-tokens.ts`；BSC Swap 双非常用选币会保留新选币并把另一侧设为 BNB，非法缓存回退 BNB/USDT，render 不再抛 feeMode 业务异常；单元、构建、E2E 和 Chrome no-tx 验收通过。 |
| `archive/completed/2026-06-30-w-homepage-seo-baseline.md` | 已执行完成 | MuskSwap 首页已加入域名无关的英文 title、description 和允许抓取的 robots；同一静态产物不绑定 `SITE_URL`，不生成 canonical、sitemap、URL 型社交卡片或 JSON-LD，并由单元测试和生产产物扫描守住边界。 |
| `archive/completed/2026-07-10-w-routefi-submit-precheck-uniswap-venues.md` | 已执行完成 | RouteFi-only 提交升级已完成：正式 Uniswap V2/V3 venue、每次提交 fresh quote、所有非批量 RouteFi swap/approve 使用钱包 provider static call、真实 gas 预估与 120% gasLimit，并冻结设置档位 gasPrice；只有 EIP-5792 原子批量由钱包管理整批 gas。FST Exact Input submit-only 额外 1000 bps，以及 approve/batch 同 id 持久跟踪均已落地；BSC 地址完成 no-tx fresh quote/单次钱包确认观察，未签名或发交易。 |
| `archive/completed/2026-07-11-w-remove-fast-mode-handler-routed-tax.md` | 已执行完成 | RouteFi 极速模式已从 UI、状态、持久化、ABI 和执行分支完整移除，用户交易只保留固定 Route；Handler 支持调用方 Route 与内部询价自动选择及 owner 全额提款。修复版 `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` 已通过 deployed 门禁并完成前端激活、全量检查与 Chrome no-tx 验收。 |
| `archive/completed/2026-07-09-w-tooltip-logo-v3-position-route-checks.md` | 已执行完成 | 已修复全局 tooltip 底部遮挡、Header logo 裁切和 V3 同 pair + fee 多仓位选择列表收缩；新增 `scripts/verify-routefi-token-routes.mjs` 与 `docs/routefi-token-route-checks.md`，只读核对指定 BSC token 当前 RouteFi 买卖 quote。 |
| `archive/completed/2026-07-08-w-routefi-v1-pure-onchain-upgrade.md` | 已执行完成 | RouteFi V1 Pure Onchain 新合约前端接入与 `contracts/Handler.sol` 同步升级已完成；BSC `QuoteEngine` / `SwapExecutor` / approval spender、`protocolType=5` Native Bridge 和新版 Handler `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` 已接入并验证。 |
| `archive/completed/2026-07-03-w-first-screen-resource-boundary-and-ecosystem-loading.md` | 已执行完成 | 首屏资源级边界已覆盖 `dist/index.html`、入口 chunk、App chunk 和 Playwright 本地资源请求；`onlyExplicitManualChunks` 与 EVM vendor 拆分已移除无钱包首屏 `evm-viem` / `evm-runtime` preload，`forbiddenLocal=0`；EVM/Solana 入口体积预算已记录到 `docs/performance-budget.md`。 |
| `archive/completed/2026-07-03-w-solana-wallet-compatibility.md` | 已执行完成 | Solana 钱包兼容扩展已覆盖 3.0 支持的 Solflare、Phantom、TokenPocket、Trust Wallet、Coinbase Wallet、Bitget，并保留 4.0 的 Backpack 和 generic injected；最新官方 provider 依据、logo 来源和 Wallet Standard 兼容口径见 `docs/solana-wallet-provider-compatibility.md`。 |
| `archive/completed/2026-07-01-w-solana-swap-integration.md` | 已执行完成 | Solana Swap v1 已接入真实 SolanaShell；Solana 钱包、代币选择、余额、muskcloud quote/swap、SOL/wSOL wrap/unwrap、RugCheck 风险检测（`tokenSolanaSecurity2` 仅作为 RugCheck fallback）、GeckoTerminal K 线、交易通知和历史记录已落地；EVM/BSC Swap 相关 UI 抽到 shared view 并由 EVM/Solana adapter 复用，首屏 App chunk 仍不包含 Solana SDK 与 Solana endpoint。 |
| `archive/completed/2026-07-02-w-network-selection-real-shell.md` | 已执行完成 | 网络选择首屏已改为极简 Header（品牌、“请选择”、语言）+ Swap 整卡高斯模糊；shared `NetworkSelectionDialog` 已供 App pending 与 EVM 内部切网复用，弹层默认显示、可关闭并可通过 Header 网络按钮重新打开。 |
| `archive/completed/2026-06-30-w-geckoterminal-kline-rework.md` | 已执行完成 | Swap K 线保持弹层按需加载，数据源改为 GeckoTerminal-only；池子仅由当前选择的两个 token 地址发现，OHLCV 使用 GeckoTerminal，未找到池子时显示“暂未找到该交易对池子”，并移除旧 K 线代理与后端配置。 |
| `archive/completed/2026-06-30-w-first-screen-final-trim.md` | 已执行完成 | 已将交易历史读写、交易后余额/价格刷新和 gas-speed GWEI/WEI 转换从首屏静态依赖中移出；新增 runtime 边界扫描项，`App` chunk 降至 114.17KB gzip，首屏 500ms 内 BSC RPC 继续为 0。 |
| `archive/completed/2026-06-29-w-first-screen-abi-runtime-trim.md` | 已执行完成 | 已新增并 strict 化首屏 runtime 边界扫描；Handler / FourMeme / OpenFour / Flap ABI 按 detect/price/tax/init/quote/trade 等调用路径拆分；默认 QuoteSource registry 改为 runtime getter；删除 Swap 宽 helper 入口，App chunk 降至 116.32KB gzip，runtime-only / diagnostic symbol 均不在 App chunk。 |
| `archive/completed/2026-06-29-w-performance-rpc-structure-follow-up.md` | 已执行完成 | 已继续收敛 Swap 首屏静态依赖，final quote 与 token list 进入 runtime；Liquidity V2/V3 池信息、仓位和 V3 owner scan 读取改为 direct aggregate3；`LiquidityPage` 拆出表单状态、V3 range state、action handlers 和管理面板；全局 CSS 拆为 tokens/base/primitives/components/utilities 层并补充 primitives；主动源码中的旧兼容误导性注释已清理。 |
| `archive/completed/2026-06-28-w-auto-slippage-from-tax.md` | 已执行完成 | Swap 设置弹窗已新增“自动”滑点模式，手动预设调整为 `0.5% / 1% / 5%`；自动模式使用当前方向测税结果 + 1% 作为有效滑点，自动值不写入手动滑点缓存，Liquidity 页面不显示自动。 |
| `archive/completed/2026-06-28-w-css-primitives-reuse.md` | 已执行完成 | 已新增 `src/styles/primitives.css` 并接入全局样式入口，沉淀 `w-*` 布局/卡片/字段/文本 primitives；共享弹层、按钮、金额框、下拉和流动性低风险结构已复用 primitives，清理对应重复 CSS，并同步 `docs/frontend-reuse-guide.md` / `docs/performance-budget.md` / `docs/project-status.md`。自动化检查通过；浏览器工具仅暴露 `about:blank`，未能连接用户既有项目标签页做钱包环境验收。 |
| `archive/completed/2026-06-27-w-swap-first-screen-runtime-code-splitting.md` | 已执行完成 | 已将 Swap 提交、Handler tax effect、selection orchestrator runtime、swap-refresh runtime 和 helper 依赖岛拆成按需 chunk；`App` chunk 从 141.95KB gzip 降至 121.83KB gzip，首屏 500ms 内 BSC RPC 继续为 0。 |
| `archive/completed/2026-06-27-w-i18n-english-key-lazy-locale.md` | 已执行完成 | 已移除 `en-US` 语言包，改为英文展示文案即 key；`zh-CN` / `zh-TW` 语言包通过 dynamic import 在首屏稳定/空闲后加载，首次启动无缓存仍读取 `navigator.language`，不支持语言不加载额外语言包。 |
| `archive/completed/2026-06-27-w-wallet-rpc-binance-dapp-boundary.md` | 已执行完成 | 已分离钱包 provider 与内置 RPC：普通读取走统一内置 RPC runtime，钱包 provider 只负责连接、账号/链状态、gas、切链、签名、发交易和能力读取；Binance App DApp Browser 使用官方 `window.binancew3w.ethereum`，不保留旧 namespace。 |
| `archive/completed/2026-06-27-w-first-screen-load-follow-up-optimization.md` | 已执行完成 | 已新增首屏测量脚本，新增 delayed idle scheduler，延后当时的 gas preload、selection orchestrator 和无已保存钱包冷启动的 rpc-selection；FourMeme/Flap/OpenFour mode builder、QuoteDetails 和 GoPlus client 已按需加载；`SwapPage` 已按职责拆出 selection orchestrator、swap-refresh、internal mode init 和 submit hooks。该阶段 `App` chunk 为 141.95KB gzip，首屏 500ms 内 BSC RPC 为 0；最新体积以本索引上方 runtime code splitting 计划和 `docs/performance-budget.md` 为准。 |
| `archive/completed/2026-06-27-w-src-structure-cleanup.md` | 已执行完成 | 已将 `src` 整理为 `app / components / config / domains / features / hooks / pages / shared / styles` 等分层，Swap/Liquidity 进入 feature 边界，`tests/unit` 承接单元测试并继续被 TypeScript/Vitest 覆盖；`SwapPage` 已抽出常量、类型、纯 helper、token risk、post-tx refresh、selection orchestrator、swap-refresh、internal mode init 和 submit hooks。 |
| `archive/completed/2026-06-26-w-v3-increase-existing-position.md` | 已执行完成 | 已实现“继续添加到已有 V3 仓位”：管理 tab 可从已有 V3 position 进入添加 tab，添加 tab 支持 `新建仓位 / 追加已有仓位` 模式；追加模式读取已有 positionId，锁定 NFT token pair、fee 与 tick 区间，复用金额输入和 V3 自动金额联动，并通过 V3 adapter 调用 `NonfungiblePositionManager.increaseLiquidity`，不重新 `mint` 新 NFT。 |
| `archive/completed/2026-06-26-w-swap-refresh-single-aggregate3.md` | 已执行完成 | 已落地 Swap `selection-orchestrator`、direct aggregate read plan、RouteFi init/amount-refresh、FourMeme/Flap/OpenFour init 与 amount-refresh、allowance readiness cache、approve 后 allowance 乐观缓存、post-tx 1500ms debounce 合并刷新，以及 dev event 日志。页面高频路径和测试均走 direct aggregate3 模型以减少 RPC。2026-06-27 已用 Chrome 验收 BNB -> USDT RouteFi 输入金额场景，观察到 `selection:start/end`、`swap-refresh tick` 与每 tick 一次 `aggregate3`。 |
| `archive/completed/2026-06-26-dev-event-logging.md` | 已执行 | 已新增开发环境事件日志系统：通过 Vite `define` 注入 `__DEV_EVENT_LOG__`，所有日志调用点使用编译期分支包裹；开发环境默认打印全部 dev event，不支持运行时按 scope 过滤，并可打印完整 RPC endpoint / NodeReal URL / key、观察 `timer`、`aggregate3`、`aggregate3Value` 事件；生产构建通过 tree-shaking 和 `check:prod-logs` 扫描确认日志代码与调试字符串不进包。 |
| `archive/completed/2026-06-25-w-swap-refresh-performance.md` | 已执行完成 | 已落地全局调度器、SwapPage `swap-refresh` quote/price 单任务、RouteFi/Handler 普通读取 `aggregate3` 队列、Handler `aggregate3Value` 批量测税、主题适配 tax UI、Handler 池子类型/测税去 TTL、selection 非常用 token pool kind、seed 预询价、缺失 metadata 和测税前置 quote 同 idle 入口预热、Swap 高频当前价 pool kind ready gating、多 RPC 启动测速、统一 public read client、gas/fee idle 预热、Swap 余额批量刷新、approve 后 allowance 复查、交易后 `post-tx-refresh` one-shot 和授权读取 Multicall3 队列；swap 后旧 quote allowance / 内盘税率补刷已按过时项清理。 |
| `archive/completed/2026-06-24-w-handler-frontend-integration.md` | 已执行 | 已将 BSC `Handler` 合约接入 Swap 前端：Swap 当前 USD 现价改为 Handler `getTokenPrices`，FourMeme / OpenFour / Flap 池子类型改为 Handler `detectTokenPoolTypes` 唯一判断来源，交易详情新增 Handler `simulateTokenTaxes` 的 `eth_call/staticCall` tax 参考检测；K 线历史数据源本阶段未替换。 |
| `archive/completed/2026-06-23-w-routefi-price-handler-contract.md` | 已执行 | 已在根目录新增 `contracts/Handler.sol`、`contracts/README.md` 和验证脚本；BSC 主网已部署并验证地址 `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`；合约提供 `detectTokenPoolTypes` 池子类型批量检测、`getTokenPrices` USD X18 参考价批量查询，以及仅供 `staticCall/eth_call` 使用的 `simulateTokenTaxes` 测税入口；`getTokenPrices` 因 RouteFi QuoteEngine 不兼容 EVM `STATICCALL`，是供 `eth_call` 使用的 nonpayable 入口；当前部署口径为 Solidity `0.8.34`、optimizer runs `200`、`viaIR=true`，RouteFi 参考价由 QuoteEngine route + 池子状态 + Chainlink BNB/USD 计算 spot；预充值测税样本额固定为 `0.001 BNB`。 |
| `archive/completed/2026-06-22-w-quote-error-submit-block.md` | 已执行 | 已在询价失败时把阻断错误显示到禁用的主交易按钮上，例如“暂无可用流动性。”，同时清空可执行 quote/finalQuote，并隐藏按钮下方重复错误；提交后错误仍保留下方错误或 toast。 |
| `archive/completed/2026-06-22-w-routefi-fast-swap-mode.md` | 历史功能，已由 2026-07-11 主计划完整移除 | 仅保留当时的实现记录，不再描述当前能力，也不得作为恢复该提交模型的依据。 |
| `archive/completed/2026-06-19-w-routefi-onchain-ca-migration.md` | 已执行 | 已移除旧 Java API 询价/签名/代币列表依赖，普通兑换改为 `QuoteEngine` static call 和 `SwapExecutor` 钱包交易；ERC20 allowance 仍按本次所需输入判断，不足时授权 `uint256.max`，并保留现有 `QuoteSource`、交易历史、gas 档位和 EIP-5792 复用路径。 |
| `archive/completed/2026-06-19-w-route-path-protocol-arrows.md` | 已执行 | 已将 RouteFi / FourMeme / OpenFour / Flap 的 DEX 协议信息从独立“DEX 类型”行整合进“兑换路径”的 SVG 箭头段，每跳只显示浮在箭头左上方的 16px 无底色 DEX 图标；FSTSwap 和 OpenFour 特定 token 图标已接入。 |
| `archive/completed/2026-06-20-w-native-wrap-unwrap.md` | 已执行 | 已将原生主币与 wrapped native 的直接互转从 RouteFi 中抽离，按链级 `wrappedNative` 配置走 `native-wrap` QuoteSource 和标准 WETH9 `deposit()` / `withdraw(uint256)` 单笔交易；BSC 支持 BNB/WBNB，Ethereum/Base 按配置支持 ETH/WETH，提交按钮固定显示 `Swap`。 |
| `archive/completed/2026-06-20-w-routefi-advanced-route-details.md` | 已执行 | 已实现 RouteFi 高级路线详情：主路径仍只显示 DEX 图标，交易明细提供放大镜详情入口；按 `route.legs[]` 展示真实 venue、FSTSwap、V2/V3 池地址、Infinity/UniV4 `poolId`、fee、hooks、adapter 和 route hash，详情弹层按需加载。 |
| `archive/completed/2026-06-17-w-simple-v3-liquidity-add.md` | 已执行 | 已完成 V3 添加流动性的简化流程：`10% / 20% / 50% / 全区间 / 自定义(0,100]百分比输入 / 手动设置` 价格范围入口、`输入金额` 区、价格可靠时带 `$` 前缀的总投入金额主输入、无可靠价格时隐藏总投入金额模块、单币数量联动、V3 新池两行初始价格比例输入、无边框汇率分母图标和桌面两栏布局；未输入初始价格时全部范围入口不可点。 |
| `archive/deprecated/2026-06-18-w-v4-position-auto-discovery.md` | 已废弃归档 | 历史记录仅用于说明曾经实现过 V4 / Pancake Infinity 流动性仓位发现；当前已决定放弃 V4 流动性管理，相关代码、测试、配置和 TODO 已移除，不作为有效开发计划。 |
| `archive/completed/2026-06-16-w-openfour-internal-swap.md` | 已执行 | OpenFour 已作为第三个内盘 lazy `QuoteSource` 接入：BSC OpenFour 检测、quoteAsset 自动校正、买入 exactIn/exactOut、卖出 exactIn、交易构造、授权复用、明细、本地图标和测试已落地。 |
| `archive/completed/2026-06-10-w-v3-liquidity-auto-amounts.md` | 已执行 | 已完成 V3 添加流动性的“使用市价”初始化价格，以及价格可靠时的总金额/tokenA/tokenB 三方联动自动拆分。 |
| `archive/completed/2026-06-10-w-v3-liquidity-price-range-ui.md` | 已执行 | 已完成 V3 添加流动性价格区间编辑器：基于 currentTick 展示当前价，隐藏主流程 Tick，并提供价格区间和快捷比例；K 线图不进入主流程。 |
| `archive/completed/2026-06-10-w-chain-tx-feedback-and-history.md` | 已执行 | 已完成链上交易成功后的流动性数据刷新、全局交易提示层，以及将交易历史升级为覆盖所有链上请求的历史记录。 |
| `archive/completed/2026-06-10-w-gas-saving-batch-setting.md` | 已执行 | 已完成设置弹层新增“节省 Gas”全局开关，按钱包 atomic batch 能力控制 Swap 和流动性批量交易。 |
| `archive/completed/2026-06-09-w-gas-speed-settings.md` | 已执行 | 已完成设置弹层新增 gas 档位、流动性页面复用设置入口，并统一作用于 Swap、EIP-5792 和流动性链上交易。 |
| `archive/completed/2026-06-05-w-four-flap-full-trade.md` | 已完成 | Four/Flap 主计划已完成。核心报价、募集币自动校正、FourMeme exactIn/exactOut、Flap exactIn、交易明细、交易提交、授权与基础回归已完成；早期前端 owner 检测已被 Handler `detectTokenPoolTypes` 取代；Flap exactOut 明确不开发且接收输入框只读。 |
| `archive/completed/2026-06-05-w-liquidity-pair-management.md` | 已完成 | 流动性长期计划已完成到当前范围：V2/V3 查询、添加、撤出、领取和部分空仓位清理已落地；计划中的 V4 / Pancake Infinity 流动性部分已废弃并从代码移除。 |
| `archive/completed/2026-06-08-w-liquidity-tabs-add-manage.md` | 已执行 | 已完成 `管理流动性 / 添加流动性` 双 tab 重构、共享选择状态、添加 tab 后台查池、管理 tab 查询仓位，以及 100% 撤出后的空仓位清理尝试。 |

## 已实现功能汇总

| 模块 | 已实现内容 |
| --- | --- |
| RouteFi Onchain Swap | 基础 swap 表单、`QuoteEngine` static call 询价、询价 loading/错误门禁、`protocolType` 每跳 DEX 标签解析、兑换路径图标展示、固定 Route `SwapExecutor` calldata 构造、授权/交易、EIP-5792 批量提交、提交后输入复位和余额刷新已实现；旧 RouteFi Java API 代码已移除，最新普通兑换接入标准见 `docs/routefi-onchain-integration.md`，route leg 的 venue 和池详情展示规则见 `docs/routefi-protocol-pool-display.md`。 |
| LVSwap/Transit 体验 | 本地估算、输入后不清空旧值、交易明细、价格影响、滑点设置、默认交易速度设置、移动端适配。 |
| App Shell | Header、移动端导航、语言切换、主题切换、钱包详情弹层。 |
| 选择代币 | Pancake 风格弹层、常用代币、导入代币、管理代币、自定义代币、复制地址、移动端底部弹层。 |
| 代币头像 | 统一 `TokenAvatar`，默认头像、链徽、移动端尺寸适配。 |
| 余额读取 | multicall 批量读取、余额排序、余额 loading。 |
| 代币元数据 | 统一 metadata resolver，优先内置/自定义缓存，缺失时只读取 ERC20 `name/symbol/decimals` 并缓存；前端不再为了内盘判断读取 token `owner()`。 |
| 风险检测 | GoPlus 风险检测、输入框内风险入口、风险详情弹层、常用代币过滤。 |
| 交易历史 | 历史记录弹层、交易 hash 跳转区块浏览器、复制功能，覆盖 Swap、授权、批量交易和流动性链上请求。 |
| EIP-5792 | 支持钱包能力判断；“节省 Gas”开启且钱包支持时批量授权交易，不支持或关闭时拆分授权/交易按钮。 |
| 浏览器兼容 | BigInt 等 Web3 运行时能力检测，旧内核显示升级提示。 |
| K线 | K线弹层、输入/输出代币切换、GeckoTerminal-only 数据 hook、池子未找到状态。 |
| 询价架构 | dev/build 的 Swap 高频路径已由 `selection-orchestrator` + mode init/amount-refresh direct aggregate3 编排；`QuoteSource` registry 保留给测试模式、native-wrap 本地 quote 和提交前 stale preview 兜底。RouteFi source 已按最新 CA 文档迁移为链上 `QuoteEngine` static call，并从 route leg 为每跳输出 DEX 标签。 |
| 现价轮询 | Swap 当前 USD 现价由 Handler 批量 `eth_call` 提供，当前随 swap-refresh 按 1500ms 间隔刷新且失败静默；K 线不参与 swap-refresh，仅在弹层打开后请求 GeckoTerminal。 |
| Four/OpenFour/Flap 内盘 | 池子类型统一由 selection orchestrator 中的 Handler `detectTokenPoolTypes` 判断；Handler 命中后，各 mode init aggregate3 读取 FourMeme `_tokenInfos`、OpenFour `tokens()` / `tokenPhase()` / snapshot 或 Flap `getTokenV7` 做募集币校正和 allowance cache 写入；FourMeme/OpenFour sell exactOut 均按 `lastPrice` 反推并支持提交，Flap exactOut 仍只读禁用。 |
| 流动性页面 | `/liquidity` 懒加载、管理/添加双 tab、共享 DEX/费率/代币选择、添加 tab 后台查池、V3 简化添加流动性流程、市价初始化、汇率分母显示切换、价格可靠时总金额/tokenA/tokenB 三方联动、无可靠价格时隐藏总投入金额入口、管理 tab 查询仓位；BSC 池子类型选择显示 Pancake V2/V3、FST、Uniswap V2/V3；已有 V3 仓位可点击“继续添加流动性”进入添加 tab 的追加模式，锁定该 NFT 的 token pair、fee 与 tick 区间并继续复用金额输入。V4 / Pancake Infinity 流动性管理已废弃并移除，V3 新池未输入初始价格前会禁用全部范围入口。 |
| 流动性 adapter | 当前保留 Pancake/Uniswap V2、V3 adapter，并新增 FSTSwap V2 adapter 复用标准 V2 流程；FST 在池子类型选择里显示 `FST`，实际 dexType 为 `fstswap-v2`；V3 adapter 支持 `mint` 新仓位、`increaseLiquidity` 追加已有 NFT、撤出、领取收益和空仓位销毁；V4 / Pancake Infinity 流动性 adapter、配置、Bin 自动发现和 V4 NFT 扫描器已移除。 |

## 尚未完成或后续单独计划

| 模块 | 待做内容 |
| --- | --- |
| 多链网络选择恢复 | 当前全局网络选择只开放 BSC EVM 与 Solana 入口；恢复 Ethereum/Base/XLayer 等 EVM 入口前，需要先确认对应链普通兑换 source、native-wrap、余额读取和交易提交流程可用。 |
| V3 高级仓位索引 | 已支持在当前交易对范围内追加已有 V3 仓位；更高级的全局 NFT 资产页、跨池索引器或批量聚合能力后续再单独规划。 |
| 默认交易速度链级配置 | 当前计划先落统一 fallback 档位，后续补不同链的最低/标准/快速/即时建议值。 |

## 已清理的过时计划

以下计划已被实现、拆分或被当前主计划替代，文件已删除：

- `2026-05-30-routefi-swap-v1.md`
- `2026-05-30-routefi-swap-v1-lvswap-style.md`
- `2026-06-01-frontend-quote-performance.md`
- `2026-06-01-w-v1-1-app-shell-ui.md`
- `2026-06-01-w-v1-2-optimistic-quote.md`
- `2026-06-02-w-code-modularization-browser-compat.md`
- `2026-06-02-w-token-balance-multicall-loading.md`
- `2026-06-02-w-token-selector-list-upgrade.md`
- `2026-06-02-w-token-selector-pancake-style.md`
- `2026-06-02-w-token-selector-polish-v1-3-3.md`
- `2026-06-02-w-ui-fix-pass-transit-reference.md`
- `2026-06-02-w-ui-polish-muskswap-inspired.md`
- `2026-06-02-w-v1-5-risk-history-dialog.md`
- `2026-06-03-eip5792-batch-approval-swap.md`
- `2026-06-04-w-quote-source-four-flap.md`
- `2026-06-04-w-quote-price-polling.md`
- `2026-06-04-w-token-metadata-unification.md`
- `2026-06-04-w-token-risk-indicator-dialog.md`
- `2026-06-05-w-balance-refresh-and-startup-check.md`
- `2026-06-22-w-internal-onchain-usd-price.md`（已由 `archive/completed/2026-06-23-w-routefi-price-handler-contract.md` 统一承接）
