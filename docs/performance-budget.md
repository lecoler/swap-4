# W 性能预算

更新时间：2026-07-15

本文档只保留最近一次可复现构建基线、稳定预算和回归方法。逐次优化过程与旧 chunk 数据不再长期保存。

## 当前构建基线

2026-07-15 执行 `pnpm run build`，TypeScript 与 Vite 构建通过，Vite 7.3.6 共转换 880 个模块。

### 首屏与生态入口

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `index-*.js` | 7.94KB | 入口，保持轻量 |
| `App-*.js` | 5.85KB | App 壳，不包含生态业务 runtime |
| `index-*.css` | 11.70KB | 低于 30KB 初始 CSS 预算 |
| `dialog-extras-*.css` | 5.60KB | 异步加载，低于 8KB 建议值 |
| `EvmShell-*.js` | 6.75KB | 进入 EVM 后加载 |
| `SolanaShellEntry-*.js` | 8.86KB | 进入 Solana 后加载 |
| `evm-viem-*.js` | 70.56KB | 不进入无钱包首屏，低于 90KB 建议值 |
| `SolanaShell-*.js` | 72.48KB | 低于 75KB 建议值、85KB 硬门禁 |

### 主要异步业务页

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `TransactionRecordsPage-*.js` | 3.28KB | 通过 15KB 页面预算 |
| `LiquidityPage-*.js` | 14.87KB | 接近但仍通过 15KB 页面预算 |
| `SwapPage-*.js` | 20.78KB | EVM 二级核心业务页，独立跟踪，不计入 App 首屏 |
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
- `dialog-extras.css` 只由异步 UI 入口加载；Liquidity 页面及 CSS 不进入 Swap 首屏。
- 非英文语言包按 app/evm/solana/liquidity 模块动态加载；英文不维护语言包。
- RouteFi final quote、提交、Handler tax、selection orchestrator、swap refresh、quote registry、内盘 ABI/交易构造和 native-wrap final quote 按真实调用路径动态加载。
- 无已保存钱包冷启动不做 gas 读取或 EVM/Solana 业务请求；RPC 节点测速按缓存恢复状态立即或 delayed idle 启动。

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

RouteFi 周期刷新原先把 `routefi.quote` 和 `handler.price` 分别包成 single-item `aggregate3`，再由 HTTP transport 发送 JSON-RPC Batch。BSC 只读抽样中，direct JSON-RPC Batch 在四轮中约为 `413–499ms`；single-item aggregate3 Batch 热态约为 `371–1063ms`，并使 quote/price 返回十六进制长度分别从 `2050/258` 增至 `2434/642`。节点冷态有约 5 秒离群值，说明 RPC 节点自身仍是主要抖动来源，不能只归因于前端包装。

当前实现采用以下分层：

1. 单 item plan 直接 `eth_call` 目标合约，移除无收益的 Multicall3 ABI 编解码和额外 EVM 调用层。
2. `routefi.quote` 与 `handler.price` 保持两个独立调用；HTTP 节点支持时只在 transport 层组合为 JSON-RPC Batch，保留失败隔离。
3. 同一 plan 有多个独立普通读取时继续使用 Multicall3；有依赖的 tax route 准备批次继续按 buy quote → hash → reverse quote 顺序执行。
4. Batch 全部失败时继续回退独立请求并标记当前节点不支持 Batch；价格失败不阻断 quote。

后续应以 p50/p95 而不是单次耗时验收，并分别记录 RPC endpoint、direct/aggregate、calldata/return bytes、服务端错误和 quote/price 子任务耗时。

## 首屏与 Swap 下一阶段优化方案

当前无钱包 App 首屏已经具备生态 runtime 隔离、动态语言包、异步弹层 CSS 和首屏资源门禁；优先优化“确认进入 EVM 后到 Swap 可交互”的二段加载，不回流 EVM 代码到 App chunk。

### P0：去除 EVM → Swap 加载瀑布

- EVM runtime 确认后，在 `EvmShell` 模块加载完成时立即预取当前路由对应页面；默认 `/` 或 Swap 路由优先启动 `loadSwapPage()`，避免等待 `EvmShell` 首次 render + effect 后才发起页面 chunk。
- 保持 `src/app/**` 只动态加载 `EvmShell`，不得从 App 层直接 import `SwapPage`；否则会破坏生态边界和无钱包首屏门禁。
- 验收指标：从 `mode=evm` 到 Swap 卡片可见的 p75 减少，且无钱包 profile 的 EVM 请求仍为 0。

### P1：缩小 SwapPage 首次执行与重渲染范围

- 将榜单和榜单静态数据加载移到 Swap 主卡首次可交互之后，按 `rankingVisible` + idle/viewport 条件加载；`TokenRankingPanel` 不进入 Swap 核心交互 chunk。
- 将 Banner、榜单和 Swap 核心状态分成稳定子树；周期 quote/price 状态更新不应重渲染不相关榜单和静态 Banner。只对 props 稳定、渲染成本可测的子组件使用 `memo`。
- 钱包能力、gas 档位、风险/K 线、交易详情和高级 route 继续按实际交互加载；可在按钮 hover/focus/touchstart 时预取相应弹层 chunk，提升感知速度。
- 验收指标：`SwapPage` 核心 chunk 目标从约 20KB gzip 降至 15KB 附近；1500ms 刷新时静态区域 render 次数不增长。

### P1：缩短首次可用报价

- common/common 且不是 native-wrap 的币对无需 Handler pool detect/tax route 准备，可并行启动 seed quote 与余额/metadata 读取；非常用代币仍先识别内盘，避免误走 RouteFi。
- 主报价与 USD 价格、测税准备保持失败隔离；quote 完成即更新可交易状态，不等待价格或 tax reverse route。
- 保留当前 quote/hash/reverse quote 的真实依赖顺序，不把依赖型调用伪装成一个 aggregate3。
- 验收指标：输入金额到 confirmed quote 的 p50/p95、失败率与 RPC 调用数同时记录；不能以增加重复 quote 换取表面延迟下降。

### P2：缓存与传输治理

- 为 route hash、token metadata、静态 token list 和节点测速结果维持有界缓存与版本 key；不缓存可执行 final calldata。
- 对支持 Batch 的节点保持 `batchSize=2, wait=0`；WSS/不支持 Batch 的节点使用独立并发调用，不额外等待批处理窗口。
- 在真实移动端 DApp Browser 上复测 FCP、Swap 可见、首个 confirmed quote、JS 长任务和内存；桌面 preview 数据不能替代钱包内核验收。
