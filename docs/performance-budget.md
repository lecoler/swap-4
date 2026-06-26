# W 性能预算

更新时间：2026-06-26

本文件是长期保留的性能约束文档，用于约束静态构建体积和首屏启动速度。

## 最新构建结果

执行命令：`pnpm run build`

| 产物 | gzip 体积 | 说明 |
| --- | ---: | --- |
| `dist/index.html` | 0.31KB | 静态入口 HTML |
| `assets/index-*.css` | 13.14KB | 全局样式 |
| `assets/index-*.js` | 6.45KB | 运行时能力检测与应用入口 |
| `assets/App-*.js` | 136.03KB | 主应用逻辑；minified 440.79KB，仍触发 Vite 350KB 单 chunk 警告，但 gzip 仍低于首屏预算 |
| `assets/wallet-client-*.js` | 5.40KB | 钱包 client 与 viem client 构造逻辑，提交交易时按需加载 |
| `assets/internal-public-client-*.js` | 0.10KB | 内盘 public client 轻量包装，内盘 resolver/source 需要时按需加载 |
| `assets/transactions-*.js` | 0.71KB | swap 交易提交入口 |
| `assets/TxToast-*.js` | 0.65KB | 全局链上交易提示，出现交易通知后按需加载 |
| `assets/final-quote-*.js` | 0.91KB | RouteFi Onchain `SwapExecutor` calldata 与 approve 构造，提交前或非批量授权预检时动态加载 |
| `assets/allowance-*.js` | 0.40KB | ERC20 allowance 读取，默认进入 `queueReadMulticall` |
| `assets/approval-*.js` | 0.06KB | Swap 无限授权 `uint256.max` 常量，RouteFi 和内盘 final quote builder 共用 |
| `assets/native-wrap-final-quote-*.js` | 0.52KB | Native/Wrapped Native `deposit()` / `withdraw(uint256)` 交易构造，提交时按需加载 |
| `assets/token-balances-*.js` | 0.52KB | 钱包余额缓存与批量读取调度，按需加载 |
| `assets/balances-*.js` | 0.74KB | 钱包余额链上读取，按需加载 |
| `assets/liquidity-transactions-*.js` | 0.75KB | 流动性交易提交入口，按需加载 |
| `assets/SwapChartDialog-*.js` | 3.51KB | K 线弹层，按需加载 |
| `assets/TradeHistoryDialog-*.js` | 1.02KB | 历史记录弹层，按需加载 |
| `assets/TokenSelector-*.js` | 1.96KB | 选择代币弹层，按需加载 |
| `assets/token-metadata-reader-*.js` | 0.72KB | ERC20 `name/symbol/decimals` 链上读取，不再读取 token `owner()` |
| `assets/token-metadata-*.js` | 1.16KB | 路径未知地址的 token metadata 解析，RoutePath 需要时再加载 |
| `assets/RouteFiAdvancedRouteDialog-*.js` | 1.61KB | RouteFi 高级路线详情弹层，按需加载 |
| `assets/SwapSettingsDialog-*.js` | 2.94KB | 设置弹层，按需加载 |
| `assets/TokenRiskDialog-*.js` | 1.08KB | 风险详情弹层，按需加载 |
| `assets/Tooltip-*.js` | 4.05KB | 统一轻弹层与问号图标，按需加载 |
| `assets/internal-pool-resolver-*.js` | 1.70KB | Four/OpenFour/Flap 内盘识别与募集币校正，按需加载 |
| `assets/internal-trade-plan-*.js` | 1.00KB | Four/OpenFour/Flap 内盘交易构造，按需加载 |
| `assets/fourmeme-quote-source-*.js` | 1.48KB | FourMeme 内盘询价，按需加载 |
| `assets/openfour-quote-source-*.js` | 1.53KB | OpenFour 内盘询价，按需加载 |
| `assets/openfour-contracts-*.js` | 1.58KB | OpenFour ABI 与合约地址配置，随 OpenFour resolver/source/交易构造按需加载 |
| `assets/flap-quote-source-*.js` | 1.43KB | Flap 内盘询价，按需加载 |
| `assets/ccip-*.js` | 1.36KB | viem 链上读取辅助 chunk，动态加载 |
| `assets/pancake-v2-adapter-*.js` | 0.29KB | PancakeSwap V2 adapter 入口，按需加载 |
| `assets/pancake-v3-adapter-*.js` | 0.30KB | PancakeSwap V3 adapter 入口，按需加载 |
| `assets/uniswap-v2-adapter-*.js` | 0.33KB | Uniswap V2 adapter 入口，按需加载 |
| `assets/uniswap-v3-adapter-*.js` | 0.34KB | Uniswap V3 adapter 入口，按需加载 |
| `assets/v2-adapter-base-*.js` | 1.86KB | 流动性 V2 adapter 基础逻辑，按需加载 |
| `assets/v3-adapter-base-*.js` | 2.93KB | 流动性 V3 adapter 基础逻辑，按需加载 |
| `assets/LiquidityPage-*.js` | 12.45KB | 流动性页面编排，按路由加载；撤出/领取操作卡已拆成按需 chunk，当前低于 15KB 预算线 |
| `assets/AddLiquidityPanel-*.js` | 2.57KB | 添加流动性表单与 V3 简化区间 UI，进入添加 tab 后加载 |
| `assets/RemoveLiquidityCard-*.js` | 1.05KB | 撤出流动性、领取收益和移除比例 UI，查到可管理仓位后加载 |
| `assets/v3-auto-amounts-*.js` | 0.60KB | V3 总预算/双币数量自动拆分计算，输入时按需加载 |
| `assets/ticks-*.js` | 0.95KB | V3 TickMath 与 liquidity 金额换算，协议 adapter 或 V3 自动金额需要时加载 |

## 预算目标

| 项目 | 目标 | 当前状态 |
| --- | ---: | --- |
| 首屏核心 JS | `<= 150KB gzip` | 通过 |
| 初始 CSS | `<= 30KB gzip` | 通过 |
| 单个异步业务弹层 | `<= 10KB gzip` | 通过 |
| 完整异步业务页 | `<= 15KB gzip` | 通过，当前 `LiquidityPage` 为 12.45KB |
| 图表库 | 不引入重型图表库 | 通过 |
| UI 框架 | 不引入完整 UI 框架 | 通过 |
| 钱包 UI Kit | 不进入首屏包 | 通过 |
| 远程 Web Font | 不使用 | 通过 |
| 大图片 Base64 | 不内联进 JS/CSS | 通过 |

## 当前优化策略

- 使用静态 HTML 构建，`vite.config.ts` 的 `base` 保持 `./`，方便静态部署。
- 入口先做浏览器能力检测，不支持 `BigInt` 等 Web3 必需能力时不加载主应用。
- Token selector、设置、钱包详情、交易历史、K 线、风险详情等弹层按需加载。
- FourMeme / OpenFour / Flap 内盘 resolver、source 和交易构造使用动态 import，ABI 和内盘逻辑不进入首屏主包。
- RouteFi Onchain final quote builder 使用动态 import，`SwapExecutor` calldata、ERC20 approve 编码和 allowance 检查只在提交前或关闭“节省 Gas”的授权预检时加载；allowance 读取默认进入 `queueReadMulticall`，仍按本次所需输入判断是否需要授权；`QuoteEngine` public client 的 viem HTTP transport 也通过动态 import 拆分。
- Native/Wrapped Native 的 final quote builder 使用动态 import，WETH9 `deposit()` / `withdraw(uint256)` calldata 构造不进入初始提交路径。
- `/liquidity` 页面和 Pancake/Uniswap V2/V3 adapter 使用动态 import，流动性页面不进入 `/swap` 首屏。
- 流动性添加 tab 的 `AddLiquidityPanel` 使用动态 import，管理 tab 首次打开不加载 V3 添加表单和简化区间 UI。
- V3 总预算/双币数量自动拆分与 TickMath 拆成 `v3-auto-amounts`、`ticks` 按需 chunk，只有用户输入 V3 金额或协议 adapter 需要时加载。
- Logo、钱包图标、余额图标、历史图标等资源使用本地小文件，不把大图或 Base64 直接打入首屏 JS。
- Swap 当前 USD 价使用 Handler `getTokenPrices(PriceRequest[])` 批量 `eth_call`；K 线仍可使用 GeckoTerminal/MuskSwap 数据源；GoPlus 风险使用内存缓存，均不阻塞首屏。
- Swap 无金额输入时的现价只读取内存缓存，不请求 Handler，也不做 1200ms 现价轮询；输入金额后当前价跟随 `swap-refresh` 批次按 1200ms 间隔刷新，不单独抢跑 Handler 现价请求。
- Handler tax 检测不做后台固定轮询，也不做 TTL cache；当前在正式 RouteFi quote 稳定后，对上下币非常用 token 批量做 `0.001 BNB -> token` 测税前置 quote，成功后再通过 `aggregate3Value` 调 `simulateTokenTaxes`；常用代币买/卖默认 `1%`、转账默认 `0%`，失败只影响交易详情参考展示。
- Handler 池子类型不做 TTL cache；首屏 idle、选币或导入自定义代币后，只对上下币非常用 token 条件触发一次，常用代币不参与内盘判断，但不破坏私募币自动校正和退出内盘模式。
- Swap 的 seed 预询价保留用户输入前预热能力，并已通过 `requestIdleCallback` / timeout fallback 与 Handler pool kind、缺失 metadata、测税前置 quote 合并到 selection-prewarm；可复用测税前置 quote 的场景不再额外发 seed quote。
- 默认 gas price 通过 `requestIdleCallback` 在首屏 idle 阶段预热一次，使用统一 public read client 读取并按链缓存；gas/fee data 属于普通 RPC，不进入 Multicall3。
- 多 RPC 节点启动测速只执行一次，目标总预算约 1500ms；开发/生产环境可配置不同 HTTP/WSS endpoint，并可纳入启动时已注入且只读可用的钱包 provider；NodeReal key 通过环境变量注入，不进入首屏 JS 的静态硬编码。
- 交易明细的现价刷新进度环使用 SVG + CSS 动画，不使用定时 setState 推动进度。
- 兑换路径的协议箭头使用内联 SVG 和本地池图标；FSTSwap/OpenFour 新图标作为静态 public 资源引用，不进入 JS bundle。
- RoutePath 只有遇到路径未知地址时才动态加载 token metadata 解析逻辑，常规符号路径不拉取该 chunk。
- TxToast 在出现链上交易通知后按需加载，不进入无交易的首屏。
- RouteFi 高级路线详情弹层按需加载，`adapterData` decode 和详情 UI 不进入常规交易明细首屏路径。
- 流动性撤出/领取操作卡按可管理仓位结果懒加载，避免进入 `/liquidity` 编排 chunk。
- 询价轮询按 1200ms 间隔运行，且只在页面可见、输入有效、状态满足时启用，避免后台浪费请求；当前 quote 和 Handler 现价轮询都使用全局调度器，默认 RouteFi quote 与 Handler 当前价读取会进入普通 `aggregate3` 队列；Swap 高频当前价会等待 selection pool kind 预热或正式 quote source 确认后再带 `poolKinds` 读取，避免 source 未确定时反复触发池子类型 fallback；授权读取已默认进入 `queueReadMulticall`，approve receipt 确认后会重新构造 final quote 复查 allowance 并写回 no-approval final quote；metadata readiness 已归入 selection-prewarm；交易后 hash/receipt 已通过 `post-tx-refresh` one-shot 触发余额和非公用 token 当前价补刷。
- Swap 当前选择余额和关闭“节省 Gas”时的主动授权预检只作为 `swap-refresh` dirty 子任务执行；effect 只标记 key，不在 0ms 立即发链上请求，同一 key 在 1200ms tick 执行一次后不重复轮询。
- 普通 Multicall3 读队列保留 16ms 合批窗口；这是 RPC 合并窗口，不是业务刷新周期，用来把同一 `swap-refresh` 周期内的 RouteFi quote、Handler 当前价、allowance / balance dirty item 合并为尽量少的 `aggregate3`。

## 维护规则

- 每次新增依赖、图表、钱包 SDK、图片资源或大 ABI 后，都要重新执行 `pnpm run build`。
- 每次新增流动性协议 adapter 或交易 planner 后，都要重新执行 `pnpm run build` 并更新本表。
- 如果首屏核心 JS 接近 `150KB gzip`，优先做动态 import，而不是继续堆到 `App` 主 chunk。
- 如果 `LiquidityPage` 接近或超过 `15KB gzip`，优先继续拆分管理子流程或协议专属面板，并保持 V3 添加表单、自动金额计算和 adapter 逻辑按需加载。
- 如果 CSS 超过 `30KB gzip`，优先清理重复样式和无用状态类。
- 不把授权来源的大图原图放进生产构建路径，只保留压缩后的展示尺寸资源。
