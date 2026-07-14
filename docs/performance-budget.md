# W 性能预算

更新时间：2026-07-14

本文件是长期保留的性能约束文档，用于约束静态构建体积和首屏启动速度。

## 2026-07-14 当前构建结果

以下数据来自不支持 EVM 网络恢复入口完成后的 fresh `pnpm run build`。它们是当前入口、生态壳、页面级产物及本次变更 chunk 的精确构建观察；后续“历史逐项构建基线”保留此前更大范围的分块审计，未在本次重新列出的条目不得覆盖本表当前值。

| 产物 | min 体积 | gzip 体积 | 说明 |
| --- | ---: | ---: | --- |
| `assets/index-*.css` | 59.68KB | 11.53KB | 当前全局样式，包含移动端整卡详情点击层、底部主导航、吸顶 Header、交易记录响应式、主题和可恢复网络状态操作区；仍低于 30KB 初始 CSS 硬上限 |
| `assets/index-*.js` | 18.96KB | 7.94KB | 应用入口，仍在 8KB 建议目标内 |
| `assets/App-*.js` | 19.38KB | 6.10KB | 轻量 App 壳，包含不支持 EVM 网络的 BSC/其他网络/重新探测恢复入口；略高于 6KB 建议目标但低于 8KB 硬上限，不静态包含生态 runtime 或交易记录页面实现 |
| `assets/EvmShell-*.js` | 17.84KB | 6.68KB | EVM 业务壳；交易记录页面继续通过路由级懒加载进入独立 chunk |
| `assets/SwapPage-*.js` | 64.76KB | 20.76KB | EVM Swap 二级业务页，仍低于 25KB gzip 硬上限 |
| `assets/SolanaShellEntry-*.js` | 28.41KB | 8.86KB | Solana runtime 前置入口，仍低于 10KB gzip 建议目标 |
| `assets/SolanaShell-*.js` | 254.52KB | 72.44KB | Solana 业务壳，仍低于 75KB gzip 建议目标 |
| `assets/MobileBottomNav-*.js` | 5.76KB | 2.34KB | EVM/Solana 共用的移动端主导航与路由图标展示 chunk，只随生态壳加载 |
| `assets/TransactionRecordsPage-*.js` | 9.72KB | 3.28KB | EVM/Solana 共用的 `/transactions` 页面、旧接口 client、解析、时间戳分组和格式化模型；仅进入交易记录路由后加载 |
| `assets/client-*.js` | 15.89KB | 5.16KB | 静态数据客户端与 SHA-256；新增无 `SubtleCrypto` 时的本地 fallback，继续保持按需加载、不进入 App 首屏 |
| `assets/zh-CN-app-*.js` / `assets/zh-TW-app-*.js` | 7.74KB / 7.73KB | 3.70KB / 3.72KB | App/shared 基础语言包，新增网络恢复说明与操作文案；仍只在首屏稳定/空闲后加载 |

## 历史逐项构建基线

执行命令：`pnpm run build`

下表保留 2026-07-12 逐项分块审计结果，用于追溯拆包边界；当前核心产物以本文件上方 2026-07-14 表为准。

| 产物 | gzip 体积 | 说明 |
| --- | ---: | --- |
| `dist/index.html` | 0.35KB | 静态入口 HTML，viewport 已锁定缩放 |
| `assets/index-*.css` | 8.73KB | 全局样式；入口已拆为 tokens/base/primitives/components/utilities 层，包含响应式 Swap Banner 外壳，弹层/Toast/K 线/风险/选择器细节样式拆到 async `dialog-extras` CSS，流动性页面样式仍拆到路由 CSS chunk |
| `assets/dialog-extras-*.css` | 5.61KB | 弹层、Toast、K 线、风险详情、代币选择器、交易详情和钱包详情样式；只随对应异步 UI chunk 加载，不进入无钱包首屏 |
| `assets/index-*.js` | 7.94KB | 运行时能力检测、浏览器缩放拦截与应用入口；不支持 `BigInt` 时渲染带品牌 Header 和轻量原生语言选择；仍在建议目标内 |
| `assets/App-*.js` | 5.89KB | 轻量 App 壳、主题/语言、注入网络探测、全局网络选择配置、NetworkPendingShell、App 状态页 Header、runtime M loading、Solana Shell 加载失败重试态、shared 语言选择、shared 网络选择弹层和生态分发；不静态导入 EVM/Solana 业务 runtime、Solana SDK 或 muskcloud Solana endpoint |
| `assets/EvmShell-*.js` | 6.72KB | EVM 业务壳；确认进入开放 EVM 网络后动态加载，SwapPage 已二级懒加载，语言选择组件已上移 shared |
| `assets/SwapPage-*.js` | 20.03KB | EVM Swap 页面；包含 shared Banner view/state 和 Token Selector 懒刷新编排，严格静态数据客户端仍拆到动态 runtime；进入 EVM swap 路由后由 EvmShell 二级加载，不进入无钱包首屏，低于 25KB 硬上限 |
| `assets/banner-runtime-*.js` | 0.29KB | EVM/Solana 共用的 active Banner 入口；进入任一 Swap runtime 后动态加载，不进入 App 首屏 |
| `assets/client-*.js` | 3.31KB | Manifest、Banner/token list payload 校验、SHA-256、超时与隔离的 last-known-good 缓存；由 Banner 或 Token Selector runtime 按需加载 |
| `assets/static-token-list-*.js` / `assets/static-data-*.js` | 0.48KB / 0.58KB | EVM / Solana 静态 token adapter；common metadata 优先，Selector 打开后才 revalidate |
| `assets/SolanaShellEntry-*.js` | 8.82KB | Solana runtime 前置入口；只在进入 Solana 网络后加载浏览器端 `Buffer` shim，再继续动态加载真实 SolanaShell，避免 Vite dev externalize Node builtin 导致 UI 打不开 |
| `assets/SolanaShell-*.js` | 71.66KB | Solana 业务壳；包含 shared Banner view/state 和静态 token list 懒刷新编排，其他风险、K 线、路线、设置、选择器、钱包/历史/Toast 和交易详情保持二级懒加载；低于 75KB 建议目标 |
| `assets/SolanaShell-*.css` | 0.08KB | Solana 入口极小 CSS chunk；只随 SolanaShell 加载，不进入无钱包首屏 |
| `assets/NetworkDialog-*.js` | 0.30KB | EVM 内部切网 wrapper，复用 shared `NetworkSelectionDialog`，展示开放 EVM 项和 Solana 入口 |
| `assets/evm-viem-*.js` | 70.55KB | viem / abitype / ox / isows / ws 运行时 chunk；进入 EVM 后按需加载，不进入无钱包首屏 preload 图 |
| `assets/evm-crypto-*.js` | 19.15KB | EVM 相关 `@noble` / `@scure` crypto vendor chunk；进入 EVM 后按需加载，不进入无钱包首屏 preload 图 |
| `assets/evm-runtime-*.js` | 0.46KB | EVM 钱包恢复、RPC selection、交易历史等 runtime 入口；进入 EVM 后按需加载 |
| `assets/wallet-client-*.js` | 0.18KB | 钱包 client 与 viem client 构造逻辑，提交交易时按需加载 |
| `assets/internal-public-client-*.js` | 0.10KB | 内盘 public client 轻量包装，内盘 resolver/source 需要时按需加载 |
| `assets/tx-hash-*.js` | 0.36KB | EVM 钱包交易 hash 归一化 helper，交易提交、receipt 轮询、批量状态、Toast 和历史链接按需复用，并在收到 RPC 错误对象时保留原始错误文案 |
| `assets/transactions-*.js` | 0.84KB | swap 交易提交入口；会把少数钱包返回的 `{ hash }` / `{ transactionHash }` 归一为标准 EVM tx hash，receipt 轮询前也会校验入参不是错误对象 |
| `assets/TxToast-*.js` | 0.46KB | EVM tx toast adapter，出现交易通知后按需加载并复用 shared tx view |
| `assets/TxToastView-*.js` | 0.76KB | shared tx toast view，EVM 和 Solana 通过 txId/explorerUrl view model 复用，并在展示前归一化钱包返回的包裹式交易 ID |
| `assets/trade-history-runtime-*.js` | 0.34KB | 交易历史读写 runtime，打开历史弹层、清空历史或写入交易记录时按需加载 |
| `assets/final-quote-*.js` | 1.21KB | RouteFi Onchain `SwapExecutor` calldata 与 approve 构造，提交前或非批量授权预检时动态加载 |
| `assets/native-wrap-final-quote-*.js` | 0.82KB | Native/Wrapped Native `deposit()` / `withdraw(uint256)` 交易构造，提交时按需加载 |
| `assets/swap-submit-runtime-*.js` | 2.74KB | Swap 提交编排 runtime，点击/预检提交时按需加载；提交前刷新可执行报价时会用刷新后的 preview/route/amount 写入历史记录；final quote builder 和 quote registry 已从 SwapPage 静态依赖图移出 |
| `assets/handler-tax-runtime-*.js` | 2.19KB | Handler tax effect 与 `simulateTokenTaxes` runtime，进入税费检测条件后按需加载；Handler ABI 已按 detect / price / tax / expected-out 拆分 |
| `assets/selection-orchestrator-runtime-*.js` | 2.50KB | 选币总事件 runtime，首屏 idle 或选币后按需加载 |
| `assets/swap-refresh-runtime-*.js` | 3.46KB | `swap-refresh` 高频刷新 runtime，输入金额或 dirty 子任务触发后按需加载；quote registry 仅在 fallback quote refresh 时通过 runtime getter 创建 |
| `assets/post-tx-refresh-runtime-*.js` | 1.08KB | 交易 hash / receipt 后的余额和可选当前价刷新 runtime，交易后通过 1500ms debounce 按需加载并合并执行 |
| `assets/zh-CN-app-*.js` / `assets/zh-TW-app-*.js` | 2.90KB / 2.91KB | App/shared 基础语言包，包含跨生态 Banner 无障碍文案；首屏稳定/空闲后加载 |
| `assets/zh-CN-evm-*.js` / `assets/zh-TW-evm-*.js` | 5.88KB / 5.90KB | EVM swap/runtime 语言包；进入 EVM 后加载 |
| `assets/zh-CN-solana-*.js` / `assets/zh-TW-solana-*.js` | 4.07KB / 4.07KB | Solana swap/runtime 语言包；进入 Solana 后加载 |
| `assets/zh-CN-liquidity-*.js` / `assets/zh-TW-liquidity-*.js` | 2.28KB / 2.27KB | 流动性模块语言包；进入 `/liquidity` 后加载 |
| `assets/token-balances-*.js` | 0.52KB | 钱包余额缓存与批量读取调度，按需加载 |
| `assets/balances-*.js` | 0.84KB | 钱包余额链上读取，按需加载 |
| `assets/liquidity-transactions-*.js` | 0.87KB | 流动性交易提交入口，按需加载；会把少数钱包返回的包裹式交易 hash 归一为字符串 |
| `assets/SwapChartDialog-*.js` | 2.16KB | EVM K 线 adapter，按需加载；打开后才请求 GeckoTerminal pools/OHLCV |
| `assets/SwapChartDialogView-*.js` | 1.61KB | shared K 线弹层 view，EVM/Solana adapter 复用窗口切换、token 方向切换和图表状态 |
| `assets/TradeHistoryDialog-*.js` | 0.55KB | EVM 历史弹层 adapter，按需加载并复用 shared history view |
| `assets/TradeHistoryDialogView-*.js` | 0.94KB | shared history view，EVM hash 与 Solana signature 均通过 txId/explorerUrl 展示 |
| `assets/TokenSelector-*.js` | 1.61KB | EVM 选择代币 adapter，按需加载 |
| `assets/TokenSelectorDialogView-*.js` | 1.11KB | shared token selector view，EVM/Solana adapter 复用 |
| `assets/compat.module-*.js` | 4.89KB | shared 代币头像、全局默认代币头像资产、代币选择按钮、工具图标和轻量 icon view chunk；EVM/Solana token selector、Swap 卡片工具按钮复用，仍按生态 runtime 加载 |
| `assets/token-metadata-*.js` | 1.16KB | 路径未知地址的 token metadata 解析，RoutePath 需要时再加载 |
| `assets/RouteFiAdvancedRouteDialog-*.js` | 1.74KB | RouteFi 高级路线详情弹层，按需加载 |
| `assets/SwapSettingsDialog-*.js` | 3.43KB | 设置弹层，按需加载 |
| `assets/TokenRiskDialog-*.js` | 1.15KB | EVM 风险弹层 adapter，按需加载；把 GoPlus / Honeypot 来源归一为 shared 风险对比 view model |
| `assets/TokenRiskComparisonDialogView-*.js` | 2.15KB | shared 多来源风险对比 view，采用单框税率表 + 固定检测项 + 右侧来源结果列，EVM GoPlus / Honeypot 与 Solana RugCheck / GoPlus / JupShield 复用；有买入税/卖出税时先按检测方展示税率，再展示检测项矩阵；全部检测源都无数据的检测项隐藏；Solana `tokenSolanaSecurity2` 仅作为 RugCheck fallback，不作为独立来源列；GoPlus / Honeypot / RugCheck / JupShield 来源图标使用 `public/assets/risk/` 本地静态文件，只随风险弹层引用 |
| `assets/risk-cache-*.js` | 0.56KB | Solana 风险 TTL cache 和同 mint in-flight 去重，只有非常用 Solana token 触发风险检测或手动刷新时加载 |
| `assets/risk-*.js` | 3.93KB | Solana RugCheck、GoPlus、JupShield 风险请求与归一化逻辑；只随非常用 Solana token 风险检测或风险弹层加载 |
| `assets/goplus-*.js` | 0.39KB | GoPlus 风险客户端，只有非常用 ERC20 且风险 cache miss 时按需加载 |
| `assets/honeypot-*.js` | 0.46KB | Honeypot `IsHoneypot` 风险客户端，只有非常用 ERC20 且 Honeypot cache miss 时按需加载 |
| `assets/Tooltip-*.js` | 4.05KB | 统一轻弹层与问号图标，按需加载 |
| `assets/QuoteDetails-*.js` | 3.59KB | Swap 交易详情，用户输入金额或出现详情数据后按需加载 |
| `assets/internal-pool-resolver-*.js` | 1.06KB | Four/OpenFour/Flap 内盘识别与募集币校正，按需加载；只依赖 init ABI |
| `assets/internal-trade-plan-*.js` | 1.17KB | Four/OpenFour/Flap 内盘交易构造，按需加载；只依赖 trade ABI |
| `assets/fourmeme-quote-source-*.js` | 1.58KB | FourMeme 内盘询价，按需加载；只依赖 init / quote ABI |
| `assets/openfour-quote-source-*.js` | 1.73KB | OpenFour 内盘询价，按需加载；只依赖 init / quote ABI |
| `assets/flap-quote-source-*.js` | 1.57KB | Flap 内盘询价，按需加载；只依赖 init / quote ABI |
| `assets/quote-registry-runtime-*.js` | 2.14KB | 默认 QuoteSource registry，只有 fallback quote refresh 或提交前 stale preview 刷新需要时按需加载 |
| `assets/routefi-onchain-quote-source-*.js` | 1.84KB | RouteFi `QuoteEngine` QuoteSource，随 quote registry runtime 按需加载 |
| `assets/ccip-*.js` | 1.36KB | viem 链上读取辅助 chunk，动态加载 |
| `assets/pancake-v2-adapter-*.js` | 0.33KB | PancakeSwap V2 adapter 入口，按需加载 |
| `assets/pancake-v3-adapter-*.js` | 0.34KB | PancakeSwap V3 adapter 入口，按需加载 |
| `assets/uniswap-v2-adapter-*.js` | 0.37KB | Uniswap V2 adapter 入口，按需加载 |
| `assets/uniswap-v3-adapter-*.js` | 0.39KB | Uniswap V3 adapter 入口，按需加载 |
| `assets/v2-adapter-base-*.js` | 2.10KB | 流动性 V2 adapter 基础逻辑，按需加载；池信息和用户仓位读取已通过 direct aggregate3 合批 |
| `assets/v3-adapter-base-*.js` | 3.59KB | 流动性 V3 adapter 基础逻辑，按需加载；池信息、显式 position 和 owner scan 已通过 direct aggregate3 合批 |
| `assets/LiquidityPage-*.js` | 14.82KB | 流动性页面编排，按路由加载；表单状态、V3 range state、动作 handler 和管理面板已拆出，仍低于 15KB 预算线 |
| `assets/LiquidityPage-*.css` | 3.19KB | 流动性页面专属样式，进入 `/liquidity` 路由后再加载 |
| `assets/AddLiquidityPanel-*.js` | 3.39KB | 添加流动性表单与 V3 简化区间 UI，进入添加 tab 后加载 |
| `assets/RemoveLiquidityCard-*.js` | 1.33KB | 撤出流动性、领取收益和移除比例 UI，查到可管理仓位后加载 |
| `assets/v3-auto-amounts-*.js` | 0.90KB | V3 总预算/双币数量自动拆分计算，输入时按需加载 |
| `assets/ticks-*.js` | 0.95KB | V3 TickMath 与 liquidity 金额换算，协议 adapter 或 V3 自动金额需要时加载 |

## 生态包加载预算

本节用于约束 EVM / Solana 重包在不同入口的加载时机。`App-*.js` 不包含运行时代码只代表源码边界干净，仍必须检查 `dist/index.html`、`dist/assets/index-*.js` 和 `.tmp/first-screen-load-latest.json`，避免 `modulepreload` 或共享 helper 把重包提前下载。

| 场景 / 产物 | 建议目标 | 硬上限 | 当前观察 | 验证口径 |
| --- | ---: | ---: | ---: | --- |
| 无钱包首屏下载的 EVM 业务 JS | `0KB` | `0KB` | 0KB，`forbiddenLocal=0` | `.tmp/first-screen-load-latest.json` 不应出现 `EvmShell` / `evm-viem` / `evm-runtime` / `SwapPage` |
| 无钱包首屏下载的 Solana 业务 JS | `0KB` | `0KB` | 0KB，`forbiddenLocal=0` | `.tmp/first-screen-load-latest.json` 不应出现 `SolanaShellEntry` / `SolanaShell` / `@solana` runtime chunk |
| `assets/index-*.js` | `<= 8KB gzip` | `<= 10KB gzip` | 7.94KB | `pnpm run build` |
| `assets/App-*.js` | `<= 6KB gzip` | `<= 8KB gzip` | 6.10KB；恢复操作使其略高于建议目标，仍低于硬上限且无生态 runtime 泄漏 | `pnpm run build` + `check:first-screen-runtime` |
| 初始全局 CSS | `<= 12KB gzip` | `<= 30KB gzip` | 11.53KB | `pnpm run build` |
| 异步弹层 CSS `dialog-extras-*.css` | 只随异步 UI 加载 | `<= 8KB gzip` | 5.60KB | 不应出现在无钱包首屏资源 Top |
| EVM 入口 `EvmShell-*.js` | `<= 25KB gzip` | `<= 30KB gzip` | 6.68KB | 只允许进入 EVM 后加载 |
| EVM Swap 页面 `SwapPage-*.js` | `<= 18KB gzip` | `<= 25KB gzip` | 20.76KB；超过建议目标但仍低于硬上限 | 只允许进入 EVM swap 后加载 |
| EVM vendor `evm-viem-*.js` | 只在进入 EVM 后加载；不建议硬拆 | `<= 90KB gzip` | 70.56KB | 首屏禁载，进入 EVM 后允许 |
| EVM crypto vendor `evm-crypto-*.js` | 只在进入 EVM 后加载 | `<= 25KB gzip` | 19.15KB | 首屏禁载，进入 EVM 后允许 |
| EVM runtime helper chunk | 只在进入 EVM 后加载 | `<= 6KB gzip` | 0.46KB | 首屏禁载，进入 EVM 后允许 |
| Solana 前置入口 `SolanaShellEntry-*.js` | `<= 10KB gzip` | `<= 12KB gzip` | 8.86KB | 只允许进入 Solana 后加载 |
| Solana 业务壳 `SolanaShell-*.js` | `<= 75KB gzip` | `<= 85KB gzip` | 72.44KB，仍在建议目标内 | 只允许进入 Solana 后加载；超过硬上限时优先做二级懒加载 |
| 交易记录页 `TransactionRecordsPage-*.js` | `<= 5KB gzip` | `<= 10KB gzip` | 3.28KB（min 9.72KB） | 只允许进入 `/transactions` 后加载，EVM/Solana 共用同一 chunk |
| 首屏关键本地图片 | `<= 35KB encoded` | `<= 50KB encoded` | 27.62KB；`logo.png` 25.83KB、`bnb.png` 1.16KB、`sol.svg` 0.42KB、`balance.png` 0.21KB | `.tmp/first-screen-load-latest.json` top assets |

### 2026-07-03 资源级审计结果

- `pnpm run check:first-screen-runtime` 现在同时扫描 `dist/index.html`、入口 `index-*.js`、`App-*.js` 和源码静态 import 边界；strict 模式禁止 `EvmShell`、`SwapPage`、`evm-viem`、`evm-runtime`、`SolanaShellEntry`、`SolanaShell`、Solana SDK 和 muskcloud Solana endpoint 进入首屏 preload / entry 图。
- `vite.config.ts` 已启用 Rollup `onlyExplicitManualChunks`，并把 `viem/abitype/ox/isows/ws`、`@noble/@scure` 与 EVM runtime 分开，避免手动 chunk 反向吸收 shared app 依赖。
- `EvmShell` 已将 `SwapPage` 二级懒加载，EVM 入口从 28.44KB gzip 降到 6.72KB gzip；无钱包首屏不请求 EVM / Solana 业务 JS。
- `SolanaShell` 已将风险 runtime、风险详情、RugCheck/GoPlus/JupShield 展示、K 线、路线详情、代币选择、设置、管理代币、钱包详情、历史和 Toast 二级懒加载；Jupiter Price v3 价格域为轻量逻辑并留在 Solana 业务壳内，业务壳当前 71.31KB gzip，低于 75KB 建议目标。
- `index-*.css` 已将弹层/Toast/K 线/风险/选择器细节样式拆到 async `dialog-extras-*.css`，全局 CSS 当前 8.67KB gzip；`dialog-extras` 当前 5.61KB gzip，只随异步 UI chunk 加载；移动端链上交易提示的定位规则必须保留在 `dialog-extras.css` 内，避免异步 CSS 加载顺序覆盖全局移动端兜底。
- `zh-CN` / `zh-TW` 语言包已按 `app`、`evm`、`solana`、`liquidity` 模块拆分；无钱包首屏只在 idle 后加载约 3.12KB gzip 的 app 语言包，进入对应生态或流动性模块后再加载增量语言包。
- Solana 链图标当前使用本地 `sol.svg`，体积 0.42KB encoded；Solscan logo 仅作为 Solana 区块浏览器图标保留在本地 `solscan-logo.png`，体积 3.13KB encoded，随交易历史/链上提示中的 explorer 链接按需展示，不作为链图标进入首屏。Header 品牌图使用 `/logo.png` + 文本 wordmark，不再请求两张 `nav-title-*.png`。首屏关键图片合计 27.62KB，低于 35KB 建议目标。
- Solana runtime 已移除直接依赖 `@solana/spl-token`，只在 `src/ecosystems/solana/domains/spl-token-lite.ts` 保留 Token Program / Token2022 / ATA 常量、ATA PDA、SyncNative 和 CloseAccount 指令构造；`pnpm audit --audit-level moderate` 当前无漏洞。`jayson>uuid` 通过 workspace `overrides` 固定到 `^11.1.1`，避免 `@solana/web3.js` 传递依赖回退到有审计告警的 `uuid@8.x`。
- `pnpm run check` 已串入 `check:prod-logs`；发布或合并前使用 `pnpm run check:full`，在完整 check 后追加 Playwright E2E。

## 首屏测量方法

本地首屏回归使用固定 preview + Playwright 脚本测量：

```bash
pnpm run build
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

脚本输出 `.tmp/first-screen-load-latest.json`，该文件只用于本地对比，不提交到 git。

## 最近一次首屏测量结果（2026-07-12，本次未重测）

执行命令：`pnpm run measure:first-screen`

| Profile | Shell visible | FCP | Load | 3 秒内 BSC RPC | 500ms 内 BSC RPC | Forbidden local | 横向溢出 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| desktop | 120ms | 132ms | 122ms | 0 | 0 | 0 | 否 |
| mobile | 77ms | 76ms | 78ms | 0 | 0 | 0 | 否 |

RPC 明细：

- desktop：无 RPC 请求。
- mobile：无 RPC 请求。

首屏资源 Top 观察：

| 资源 | encoded/gzip 体积 | 说明 |
| --- | ---: | --- |
| `assets/index-*.css` | 8.67KB | 全局 CSS；弹层细节样式已移入 async `dialog-extras` |
| `assets/index-*.js` | 7.94KB | 入口 JS，仍在建议目标内 |
| `assets/App-*.js` | 5.89KB | 轻量 App 壳，不包含生态 runtime |
| `assets/zh-CN-app-*.js` | 3.12KB | idle 后 App/shared 基础语言包请求，不阻塞 FCP |
| `assets/chains/bnb.png` | 1.16KB | BSC 链图标 |
| `assets/chains/sol.svg` | 0.42KB | Solana 链图标 |
| `logo.png` | 25.83KB | Header 品牌图标；标题使用文本 wordmark |
| `assets/icons/balance.png` | 0.21KB | CSS 余额图标 |

结论：无已保存钱包且无可读注入网络时，首屏停在轻量探测/DApp 浏览器提示，500ms 内 BSC RPC 为 0，`forbiddenLocal=0`。当前源码边界和资源级首屏均不下载 `EvmShell`、`evm-viem`、`evm-runtime`、`SolanaShellEntry` 或 `SolanaShell`。

## 预算目标

| 项目 | 目标 | 当前状态 |
| --- | ---: | --- |
| 首屏核心 JS | `<= 150KB gzip` | 通过；`index-*.js` 7.94KB gzip、`App-*.js` 6.10KB gzip，资源级首屏 EVM/Solana 业务 JS 为 0KB |
| 初始 CSS | `<= 30KB gzip` | 通过；当前 `index-*.css` 11.53KB gzip；`dialog-extras` 5.60KB gzip 只随异步 UI 加载 |
| 单个异步业务弹层 | `<= 10KB gzip` | 通过 |
| 完整异步业务页 | `<= 15KB gzip` | `TransactionRecordsPage` 当前 3.28KB gzip、`LiquidityPage` 当前 14.88KB gzip；`SwapPage` 当前 20.76KB gzip 属于 EVM 进入后的二级业务页，单独按 EVM 预算跟踪；SolanaShell 属于独立生态 runtime，按 Solana 网络动态加载 |
| 图表库 | 不引入重型图表库 | 通过 |
| UI 框架 | 不引入完整 UI 框架 | 通过 |
| 钱包 UI Kit | 不进入首屏包 | 通过 |
| 远程 Web Font | 不使用 | 通过 |
| 大图片 Base64 | 不内联进 JS/CSS | 通过 |

## 当前优化策略

- 使用静态 HTML 构建，`vite.config.ts` 的 `base` 保持 `./`，方便静态部署。
- 2026-07-03 资源级边界已修复：`vite.config.ts` 使用 `onlyExplicitManualChunks`，EVM vendor 拆为 `evm-viem` 与 `evm-crypto`，EVM runtime 保持独立异步 chunk；`dist/index.html`、入口 `index-*.js` 和无钱包首屏请求均不再下载 EVM/Solana 业务 JS。
- 2026-07-02 已将 EVM 业务迁入 `src/ecosystems/evm/**`，`src/app/**` 只保留轻量探测、网络未选择真实 Shell 和生态分发；`pnpm run check:first-screen-runtime` 会同时扫描 `App` chunk、`dist/index.html`、入口 `index-*.js` 和 `src/app/**` 静态 ecosystem import 边界。
- 2026-07-02 已将 Solana Swap 业务接入 `src/ecosystems/solana/**`，`AppShell` 仅通过动态 import 加载 `SolanaShellEntry`，由该入口安装浏览器端 `Buffer` shim 后再加载 `SolanaShell`；Solana SDK、muskcloud `solQuote/solSwap/getSolanaToken`、Jupiter Price v3、Solana RPC URL 和 GeckoTerminal Solana K 线请求不得进入 App chunk。2026-07-03 起不再直接依赖 `@solana/spl-token`，Solana runtime 只保留本地最小 SPL token helper。
- 2026-07-03 Solana 钱包兼容扩展继续使用自研 injected provider registry，不引入 `@jup-ag/wallet-adapter` 或 `@solana/wallet-adapter-wallets`，因此不增加 App 首屏依赖；新增检测只在 App 层读取公开注入对象，真实连接仍在 Solana runtime 内执行。
- Swap 展示层按 shared view + ecosystem adapter 复用：shared app/core/dialog/tx/chart view 由 EVM 和 Solana adapter 共用，切换网络时复用已缓存的 shared view chunk，只增量加载目标生态 adapter/runtime。
- Handler ABI 必须按调用路径维护：`handler-detect-abi.ts`、`handler-price-abi.ts`、`handler-tax-expected-out.ts`、`handler-tax-abi.ts`。RouteFi init 只能导入 expected-out 与 tax rules，不能静态导入 `simulateTokenTaxes` runtime。
- 全局 CSS 入口已拆成 `tokens.css`、`base.css`、`primitives.css`、`components.css`、`utilities.css`；布局、间距、面板、卡片、字段、辅助文本等重复样式优先复用 `src/styles/primitives.css`，route-only 业务样式继续留在对应路由 CSS chunk。
- 弹层、Toast、K 线、风险详情、代币选择器、交易详情和钱包详情样式保留在 `src/styles/dialog-extras.css`，只能由对应异步 UI chunk import，不得重新并回全局 `index.css`。
- 入口先做浏览器能力检测，不支持 `BigInt` 等 Web3 必需能力时不加载主应用，显示带品牌 Header 和语言选择的升级提示；通过后先运行轻量注入网络探测，探测中直接显示极简 Header（品牌、“请选择”、shared 语言选择）和 shared 网络选择弹层，弹层列表底部显示“正在检测钱包环境”与 loading 组件，探测完成前禁止关闭弹层和点击网络项，不再显示高斯模糊 Swap loading preview；进入 EVM/Solana runtime chunk 的等待态使用主题化 M 字母 SVG loading，并保留 reduced-motion 静态兜底；同时检测到 EVM 与 Solana 且没有缓存网络偏好时，继续停留在该网络选择态，并在上方默认打开 shared 网络选择弹层。
- 无已保存钱包且无可读注入网络时，首屏显示“请用 DApp 浏览器访问”；探测到未在 `src/config/networks.ts` 开放的 EVM 链时显示可恢复的“暂不支持该 EVM 网络”，初始状态不加载 EVM runtime、不启动 BSC RPC。该状态仅复用 App 层网络配置与 shared `NetworkSelectionDialog`：用户明确进入 BSC 后才加载 EVM runtime，也可切到 Solana，或在钱包切链后重新执行轻量注入探测；恢复过程不主动请求账户或钱包切链。
- Token selector、设置、钱包详情、交易历史、K 线、风险详情、交易详情等弹层按需加载；K 线数据层不进入 `App` chunk。
- 国际化使用英文展示文案即 key；`en-US` 不维护语言包，`zh-CN` / `zh-TW` 语言包按 `app`、`evm`、`solana`、`liquidity` 模块 dynamic import：首屏稳定/空闲后只加载 App/shared 基础语言包，进入对应生态或流动性模块后再加载增量语言包。
- FourMeme / OpenFour / Flap 内盘 resolver、source、mode builder 和交易构造使用动态 import，ABI 按 init / quote / trade 拆分；地址配置文件不得再导出宽 ABI，避免被首屏地址读取误带入 quote/trade ABI。
- Swap 交易详情 `QuoteDetails` 在有金额或有详情数据时才按需加载，不进入无金额首屏主包。
- Swap 提交、Handler tax effect、selection orchestrator runtime、swap-refresh runtime 和 quote registry runtime 已拆为按需 chunk；首屏 hook 只保留轻量生命周期壳，不静态拉入提交、测税、高频刷新和默认 QuoteSource registry。
- 交易历史读写只在打开历史弹层、清空历史或写入交易记录时加载；交易后的余额/价格刷新只在 hash/receipt 后加载 `post-tx-refresh` runtime；gas speed 的 GWEI/WEI 转换使用本地轻量 helper，不再把 `viem` 数值格式化工具带入首屏。
- 钱包 provider 发现、EIP-6963 刷新、连接恢复和 RPC 节点测速入口已拆为 App runtime chunk；无保存钱包冷启动不在 AppShell 初始化阶段静态拉入钱包/RPC 重逻辑。
- GoPlus / Honeypot 风险客户端不在模块初始化时创建；只有非常用 ERC20 且对应风险 cache miss 时才动态加载 `goplus` / `honeypot` chunk。
- RouteFi Onchain final quote builder 使用动态 import，`SwapExecutor` calldata、ERC20 approve 编码和 allowance 检查只在提交前或关闭“节省 Gas”的授权预检时加载；allowance 读取默认进入 `queueReadMulticall`，仍按本次所需输入判断是否需要授权；`QuoteEngine` public client 的 viem HTTP transport 也通过动态 import 拆分。
- Native/Wrapped Native 的 final quote builder 使用动态 import，WETH9 `deposit()` / `withdraw(uint256)` calldata 构造不进入初始提交路径。
- `/liquidity` 页面、页面专属 CSS 和 Pancake/Uniswap V2/V3 adapter 使用动态 import，流动性页面不进入 `/swap` 首屏。
- 流动性添加 tab 的 `AddLiquidityPanel` 使用动态 import，管理 tab 首次打开不加载 V3 添加表单和简化区间 UI。
- V3 总预算/双币数量自动拆分与 TickMath 拆成 `v3-auto-amounts`、`ticks` 按需 chunk，只有用户输入 V3 金额或协议 adapter 需要时加载。
- Logo、钱包图标、余额图标、历史图标等资源使用本地小文件，不把大图或 Base64 直接打入首屏 JS；Header 品牌使用 `/logo.png` + 文本 wordmark，不得回退到 `nav-title-*.png` 作为首屏资源。
- EVM Swap 当前 USD 价使用 Handler `getTokenPrices(PriceRequest[])` 批量 `eth_call`；Solana Swap 输入有效金额后使用 Jupiter Price v3 批量读取上下币 USD 估值，15s TTL cache 和同 key in-flight 去重，失败只隐藏 USD 文案；K 线仅在弹层打开后使用 GeckoTerminal pools/OHLCV，不参与首屏和 swap-refresh；GoPlus / Honeypot 风险使用内存缓存，均不阻塞首屏。
- Swap 无金额输入时的现价只读取内存缓存，不请求 Handler，也不做 1500ms 现价轮询；输入金额后当前价跟随 `swap-refresh` 批次按 1500ms 间隔刷新，不单独抢跑 Handler 现价请求；`approveReady`、`approvalPending`、`readyToSwap` 期间继续刷新 quote 与当前价，避免等待用户或链上授权时展示过期数据。
- Handler tax 检测不做后台固定轮询，也不做 TTL cache；RouteFi mode init 通过 `routefi:init` 合并 seed quote 与上下币非常用 token 的 `0.001 BNB -> token` 测税前置 quote，前置 quote ready 后立即通过 `aggregate3Value` 调 `simulateTokenTaxes`，前端传 `msg.value=0` 并使用 Handler 预充值余额，不等待用户输入金额或依赖用户钱包 BNB 余额；转账税探针必须显式使用非 dead 的普通地址，避免销毁地址免税导致低估；常用代币买/卖/转账默认 `0%`，失败只影响交易详情参考展示。
- Handler 池子类型不做 TTL cache；首屏 idle、选币或导入自定义代币后，只对上下币非常用 token 条件触发一次，常用代币不参与内盘判断，但不破坏私募币自动校正和退出内盘模式。
- Swap 的选币总事件已统一为 `selection-orchestrator`，在 `requestIdleCallback` / timeout fallback 中一次性读取 Handler pool kind、余额和缺失 metadata；RouteFi 模式确认后再由 `routefi:init` 合并 seed quote 与测税前置 quote，测税模拟优先消费该前置结果，不随金额输入或自动滑点变化反复重跑。
- 默认 gas price 只在 active wallet provider 上下文中读取，用于钱包交易 gas overrides；无已连接钱包的冷启动不做 gas 预热。普通区块高度和链状态读取继续走内置 RPC，gas/fee data 不进入 Multicall3。
- 多 RPC 节点启动测速只执行一次；无已保存钱包的冷启动通过 delayed idle 延后到首屏稳定后，已保存钱包恢复时仍立即执行。读取型普通 HTTP/WSS URL 节点和 NodeReal key 全部统一在 `src/config/node.ts` 按 `chainId` 配置；每个 NodeReal key 必须单独声明支持的 `http` / `wss` transport，其中 `http` 表示 HTTPS JSON-RPC endpoint。钱包 provider 不作为普通读取 RPC endpoint 参与测速或 fallback。
- 交易明细的现价刷新进度环使用 SVG + CSS 动画，不使用定时 setState 推动进度。
- 兑换路径的协议箭头使用内联 SVG 和本地池图标；FSTSwap/OpenFour 新图标作为静态 public 资源引用，不进入 JS bundle。
- RoutePath 只有遇到路径未知地址时才动态加载 token metadata 解析逻辑，常规符号路径不拉取该 chunk。
- TxToast 在出现链上交易通知后按需加载，不进入无交易的首屏。
- RouteFi 高级路线详情弹层按需加载，`adapterData` decode 和详情 UI 不进入常规交易明细首屏路径。
- 流动性 V2/V3 池信息、用户仓位和 V3 owner scan 读取已改为 direct aggregate3 read plan，减少进入流动性页后的独立 `eth_call` 次数；撤出/领取操作卡按可管理仓位结果懒加载，避免进入 `/liquidity` 编排 chunk。
- `LiquidityPage` 已拆出表单状态、V3 range state、链上 action handlers 和 `ManageLiquidityPanel`，页面文件只保留主要编排；下一步若继续压缩可优先抽离 V3 价格/区间派生 view-model。
- 询价轮询按 1500ms 间隔运行，且只在页面可见、输入有效、状态满足时启用，避免后台浪费请求；等待授权、授权 pending 和等待兑换不是正在提交，不暂停轮询，只有 final quote 构造、授权发送、批量发送或 swap 发送阶段暂停 quote。当前 dev/build 高频路径由 mode direct aggregate3 编排，RouteFi amount-refresh 将 Handler 当前价与 RouteFi quote 拆成两个独立单 item `aggregate3`，HTTP RPC 支持时通过一次 JSON-RPC Batch 发送，否则使用 `Promise.allSettled`；授权读取使用 allowance readiness cache，approve receipt 确认后乐观写入 max allowance；交易后 hash/receipt 通过 1500ms debounce 合并为一次 `post-tx-refresh` aggregate3。
- Swap 当前选择余额和关闭“节省 Gas”时的主动授权预检只作为 `swap-refresh` dirty 子任务执行；effect 只标记 key，不在 0ms 立即发链上请求，同一 key 在 1500ms tick 执行一次后不重复轮询。
- 普通 Multicall3 读队列保留 16ms 合批窗口；这是 RPC 合并窗口，不是业务刷新周期。RouteFi 高频 quote 与 Handler 当前价使用各自独立的 single-item `aggregate3`，只在 RPC 传输层尝试 JSON-RPC Batch；allowance / balance dirty item 继续按各自计划执行。
- `SwapPage` 大文件已按职责拆出 `useSelectionOrchestratorEffect()`、`useSwapRefreshEffect()`、`useInternalModeInitEffect()` 和 `useSwapSubmit()`；本项是可维护性拆分，不作为首屏体积硬收益，后续继续压缩 App chunk 时仍优先动态 import 或移出非首屏依赖。
- 旧版 `useQuotePolling` hook 已移除；询价刷新统一走 `swap-refresh` / mode direct aggregate3 runtime，不再保留历史轮询兼容入口。
- RouteFi `protocolType = 2` 统一展示为 `Pancake Infinity CL`，`protocolType = 5` 统一展示为 `Native Bridge` 且不加载额外 DEX 图标；旧 `PancakeSwap V4` / `pancakev4` 资源命名不再作为活跃代码路径保留。

## 维护规则

- 每次新增依赖、图表、钱包 SDK、图片资源或大 ABI 后，都要重新执行 `pnpm run build`。
- 每次新增或调整依赖、workspace `overrides`、Solana/EVM SDK 后，都要执行 `pnpm audit --audit-level moderate`；发布前执行 `pnpm run check:full`。
- 每次调整 `vite.config.ts` 的 `manualChunks`、dynamic import 入口或 shared runtime 依赖后，都要检查 `dist/index.html` 和 `.tmp/first-screen-load-latest.json`，确认无钱包首屏没有下载 `EvmShell`、`evm-viem`、`evm-runtime`、`SolanaShellEntry`、`SolanaShell` 或 Solana SDK runtime chunk。
- 每次调整 `src/styles/dialog-extras.css` 或异步 UI CSS import 后，都要确认 `dialog-extras-*.css` 不进入无钱包首屏资源 Top，且 gzip 保持 `<= 8KB`。
- 每次新增或移动国际化 key 后，都要维护对应模块语言包，执行 `pnpm run check:i18n`，并确认首屏只加载 `*-app` 语言包，生态和流动性语言包只在对应模块加载。
- 每次新增流动性协议 adapter 或交易 planner 后，都要重新执行 `pnpm run build` 并更新本表。
- 如果首屏核心 JS 接近 `150KB gzip`，优先做动态 import，而不是继续堆到 `App` 主 chunk。
- 如果 `evm-viem-*.js` 低于 `90KB gzip` 且不进入首屏，默认不硬拆；只有首屏泄漏、明显超过硬上限或能按真实调用路径拆出收益明确的小入口时再处理。
- 如果 `SolanaShell-*.js` 超过 `75KB gzip`，优先二级懒加载钱包详情、历史、Toast、设置、风险、K 线、路线或交易详情；超过 `85KB gzip` 必须拆分后才能合并。
- 如果 `LiquidityPage` 接近或超过 `15KB gzip`，优先继续拆分管理子流程或协议专属面板，并保持 V3 添加表单、自动金额计算和 adapter 逻辑按需加载。
- 如果 CSS 超过 `30KB gzip`，优先清理重复样式和无用状态类。
- 不把授权来源的大图原图放进生产构建路径，只保留压缩后的展示尺寸资源。
