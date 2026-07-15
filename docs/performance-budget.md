# W 性能预算

更新时间：2026-07-15

本文档只保留最近一次可复现构建基线、稳定预算和回归方法。逐次优化过程与旧 chunk 数据不再长期保存。

## 当前构建基线

2026-07-15 执行 `pnpm run build`，TypeScript 与 Vite 构建通过，Vite 7.3.6 共转换 881 个模块。

### 首屏与生态入口

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `index-*.js` | 7.94KB | 入口，保持轻量 |
| `App-*.js` | 5.85KB | App 壳，不包含生态业务 runtime |
| `index-*.css` | 11.70KB | 低于 30KB 初始 CSS 预算 |
| `dialog-extras-*.css` | 5.60KB | 异步加载，低于 8KB 建议值 |
| `EvmShell-*.js` | 6.81KB | 进入 EVM 后加载并立即预取当前 Swap 路由 |
| `SolanaShellEntry-*.js` | 8.90KB | 进入 Solana 后加载 |
| `evm-viem-*.js` | 70.56KB | 不进入无钱包首屏，低于 90KB 建议值 |
| `SolanaShell-*.js` | 72.53KB | 低于 75KB 建议值、85KB 硬门禁 |

### 主要异步业务页

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `TransactionRecordsPage-*.js` | 3.28KB | 通过 15KB 页面预算 |
| `LiquidityPage-*.js` | 14.89KB | 接近但仍通过 15KB 页面预算 |
| `SwapPage-*.js` | 21.26KB | EVM 二级核心业务页，独立跟踪，不计入 App 首屏；新增测税缓存/候补后仍需继续减重 |
| `TokenRankingPanel-*.js` | 2.04KB | 已从 Swap 核心交互 chunk 拆出，visible + idle 后加载 |
| `ThemeModeControl-*.js` | 4.07KB | Header/设置共享主题 view chunk |

## 预算目标

| 项目 | 目标 |
| --- | ---: |
| 无钱包首屏核心 JS | `<= 150KB gzip`，且不下载 EVM/Solana 业务 runtime |
| 初始 CSS | `<= 30KB gzip` |
| `dialog-extras` CSS | 建议 `<= 8KB gzip` |
| 单个异步弹层 | `<= 10KB gzip` |
| 普通异步业务页 | `<= 15KB gzip` |
| `evm-viem` | 建议 `<= 90KB gzip`，前提是不进入首屏 |
| `SolanaShell` | 建议 `<= 75KB gzip`，硬上限 `85KB gzip` |
| 首屏关键图片 | 建议合计 `<= 35KB` |

同时保持：不引入重型图表库、完整 UI 框架、首屏钱包 UI Kit、远程 Web Font 或打入 JS/CSS 的大图 Base64。

## 稳定加载边界

- `src/app/**` 不静态 import `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`。
- AppShell 只通过动态 import 分发 `EvmShell` / `SolanaShellEntry`；Solana SDK、Buffer shim、生态 endpoint 和 RPC 不进入 App chunk。
- Vite 保持 `onlyExplicitManualChunks`；EVM vendor 分为 `evm-viem` 和 `evm-crypto`，业务 runtime 独立异步加载。
- Token selector、设置、钱包详情、交易历史、K 线、风险、路线详情、交易详情和 Toast 按需加载。
- EvmShell 模块加载且当前路由为 Swap 时立即共享同一 `loadSwapPage()` promise，避免等待首次 render/effect；App 层仍不引用 EVM 页面。
- EVM 代币榜单组件独立分包，榜单数据只在 visible 且 Swap 主卡渲染后的 idle 阶段加载；Banner 使用稳定 memo 子树。
- `dialog-extras.css` 只由异步 UI 入口加载；Liquidity 页面及 CSS 不进入 Swap 首屏。
- 非英文语言包按 app/evm/solana/liquidity 模块动态加载；英文不维护语言包。
- RouteFi final quote、提交、Handler tax、selection orchestrator、swap refresh、quote registry、内盘 ABI/交易构造和 native-wrap final quote 按真实调用路径动态加载。
- 无已保存钱包冷启动不做 gas 读取或 EVM/Solana 业务请求；RPC 节点测速按缓存恢复状态立即或 delayed idle 启动。每个 endpoint 只做4次按链级间隔排期的单项 `eth_blockNumber`，不得发送运行时 `eth_chainId` 或能力探测 Batch。

## 首屏测量

本地使用固定 preview 与 Playwright 脚本：

```bash
pnpm run build
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

结果写入 `.tmp/first-screen-load-latest.json`，只用于本地对比，不提交 Git。测量时至少检查：

- Shell visible、FCP、load 时间；
- 500ms/3s 内 BSC RPC 数量；
- 是否下载 `EvmShell`、`evm-viem`、`evm-runtime`、`SolanaShellEntry`、`SolanaShell`；
- forbidden local resource 和页面横向溢出。

最近一次浏览器首屏数据为 2026-07-12：desktop FCP 132ms、mobile FCP 76ms，两个 profile 的 500ms/3s BSC RPC 均为 0、无横向溢出。该结果未在本次文档整理中重测，后续 UI/runtime 变更后应覆盖为最新一次数据。

2026-07-15 RPC 健康改造后的生产构建为 883 modules：index 7.94KB gzip、App 5.85KB、EvmShell 6.95KB、独立 rpc-selector 3.49KB、SwapPage 21.26KB。相对上一基线 EvmShell 增加约 0.14KB gzip，RPC 健康逻辑仍位于进入 EVM 后的异步边界，不进入 index/App 首屏核心 chunk。

## 回归门禁

- 日常合并：`pnpm run check`。
- 发布前：`pnpm run check:full`。
- 依赖或 SDK 变化：额外执行 `pnpm audit --audit-level moderate`。
- manualChunks、dynamic import、App/ecosystem import 或异步 CSS 变化：执行 build、`check:first-screen-runtime` 和首屏测量。
- 国际化 key/module 变化：执行 `pnpm run check:i18n`，确认只加载当前需要的模块语言包。

## 超预算处理顺序

1. 先检查是否有生态 runtime、SDK、ABI、语言包或弹层被静态带入首屏。
2. 按真实用户路径拆分动态 import，不建立粗粒度的 shared 大 chunk。
3. 清理重复 CSS、未使用资源和宽 ABI/barrel export。
4. `LiquidityPage` 超过 15KB 时优先拆管理子流程或协议面板；`SolanaShell` 超过 75KB 时优先二级懒加载风险、K 线、钱包详情、历史、路线和设置。
5. 只有在资源仍接近硬上限时再调整 manualChunks，避免为数字好看制造额外网络请求。

## 2026-07-15 查询链路结论

RouteFi 周期刷新原先把 `routefi.quote` 和 `handler.price` 分别包成 single-item `aggregate3`，再由 HTTP transport 发送 JSON-RPC Batch。BSC 只读抽样中，direct JSON-RPC Batch 在四轮中约为 `413–499ms`；single-item aggregate3 Batch 热态约为 `371–1063ms`，并使 quote/price 返回十六进制长度分别从 `2050/258` 增至 `2434/642`。节点冷态有约 5 秒离群值，说明 RPC 节点自身仍是主要抖动来源，不能只归因于前端包装。应用层改成单 item direct plan 后，viem 公共客户端的 `batch.multicall` 仍会在底层重新包装，因此 direct 分支和 Handler price 适配器还必须逐调用显式传入 `batch: false`。

当前实现采用以下分层：

1. 单 item plan 直接 `eth_call` 目标合约并显式设置 viem `batch: false`，移除无收益的 Multicall3 ABI 编解码和额外 EVM 调用层。
2. `routefi.quote` 与 `handler.price` 使用两个独立调度任务和两个独立 HTTP `eth_call`，两者都设置 `batch: false`，不再由 viem Multicall 或 transport 合并。两者可以并发发出、先返回者先更新 UI，慢现价不阻塞 quote。
3. 同一 plan 有多个独立普通读取时继续使用 Multicall3；有依赖的 tax route 准备批次继续按 buy quote → hash → reverse quote 顺序执行。
4. 有有效输入金额时 quote 与现价都保持 1500ms 周期并启用 in-flight 防重入；金额编辑只在 200ms debounce 后立即刷新 quote，不重置现价计时。无有效金额时两类请求都不启动，价格失败继续保留缓存值且不阻断 quote。

2026-07-15 对 representative RouteFi `quoteBestExactInput` direct `eth_call` 做了重叠请求抽样：第二请求延后 250ms 时 12 轮全部重叠，后发请求有 5 轮先完成，但并发期间两条请求都出现 `2.2–5.1s` 长尾，不能据此启用高频竞速；第二请求延后 1500ms 时共 30 轮只有 1 轮真实重叠，该轮先发请求仍早约 905ms 完成，其余 29 轮首请求均在 1500ms 内结束。当前继续保留 in-flight 防重入和完成后重新排期，不为追求固定频率发送重复 quote；更换专用 RPC 后应在同样口径下重新抽样，再决定是否引入受控竞速。

后续应以 p50/p95 而不是单次耗时验收，并分别记录 RPC endpoint、direct/aggregate、calldata/return bytes、服务端错误和 quote/price 子任务耗时。

## 2026-07-15 首屏与 Swap 已落地优化

- `EvmShell` 模块确认当前为 Swap 路由后立即启动并复用 Swap 页面动态 import promise，消除等待 `useLazyComponent` effect 才下载页面的二段瀑布；App/生态边界没有改变。
- `TokenRankingPanel` 已从 `SwapPage` 核心 chunk 拆出，榜单数据改为 `rankingVisible` + delayed idle 后加载；关闭榜单时不启动组件和数据请求。
- Banner 作为稳定 memo 子树，周期 quote/price 更新不会因父组件每次更新而无条件重渲染 Banner。
- selection seed quote 与 tax buy route 准备拆为前后两个阶段；seed quote 先进入页面，tax route/hash/reverse quote 的失败或等待不阻塞主报价。兼容的 base -> token seed route 会被复用，金额不同时只按固定测税样本重新 quote 同一路线；纯 V2/V3 的 token -> base seed route 也会复用为 sell route，并反转、链上 hash 后按固定样本补齐 buy quote。
- 生产构建新增独立 `TokenRankingPanel` 2.04KB gzip；`SwapPage` 因同时增加路径缓存、risk tax 归一化和复用编排，当前为 21.26KB gzip，尚未达到 15KB 长期目标，后续应优先拆分风险/测税状态派生与静态页面编排，而不是把它们回流到 App 首屏。

继续验收时以真实移动端 DApp Browser 的 EVM -> Swap 可见、输入到 confirmed quote p50/p95、长任务、RPC 调用数和内存为准；桌面 preview 数据不能替代钱包内核验收。
