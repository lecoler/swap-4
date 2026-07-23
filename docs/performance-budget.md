# W 性能预算

更新时间：2026-07-23

本文档只保留最近一次可复现构建基线、稳定预算和回归方法。逐次优化过程与旧 chunk 数据不再长期保存。

## 当前构建基线

2026-07-23 执行 `pnpm run build`，TypeScript、静态图片预算、Vite 构建、内部 RPC 泄漏检查与严格首屏边界检查全部通过，Vite 7.3.6 共转换 942 个模块。所有 Bundle 数据由 `scripts/report-bundle-budget.mjs` 按原始 gzip bytes 生成，KiB 使用 `bytes / 1024`；硬门禁直接比较整数 bytes。

### 首屏与生态入口

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `App-*.js` | 7,774B / 7.59KiB | App 壳在品牌 Loading 内并行协调生态 runtime、当前路由组件、当前生态语言包与 quick RPC，不包含生态业务 runtime |
| `App` 静态闭包 | 15,510B / 15.15KiB | 2 个 chunk，`<1KiB` chunk 为 0 |
| `index-*.css` | 10,015B / 9.78KiB | 低于 11.5KiB 硬门禁；榜单和公告样式均为异步 CSS |
| `token-ranking-feature-*.css` | 2.59KB | 包含榜单基础样式、刷新按钮与完整响应式覆盖，只在榜单 feature 加载后请求 |
| `SiteFooter-*.css` | 1.08KB | Footer 动态加载；桌面与移动端统一为全视口两端对齐的 32px 紧凑布局 |
| `dialog-extras-*.css` | 5.90KB | Bundle 报告原始 gzip；异步加载，低于 8KB 建议值 |
| `announcement-feature-*.js` | 4.22KB | 公告数据、控制器与弹层合并为一个后置请求，不进入首屏静态闭包 |
| `announcement-feature-*.css` | 0.82KB | 时间线及移动端中央弹层样式随公告 feature 异步加载；弹层统一限制为 60vh/60dvh，正文区无水平内边距，最新节点、日期及其到第二节点的首段轨道使用主题强调色，其余轨道、节点和日期使用低对比度主题色，长内容复用共享 body 滚动 |
| `EvmShell-*.js` | 7,962B / 7.78KiB | 进入 EVM 后共享预取并缓存当前路由组件与首张 Banner |
| `EvmShell` 静态闭包 | 26,314B / 25.70KiB | 5 个 chunk，`<1KiB` chunk 为 0 |
| `rpc-startup-runtime-*.js` | 4.46KB | RPC 配置、健康状态、选点器与启动协调器合并为一个请求；quick 最多探测2个节点，品牌 Loading 等待完成或1400ms截止 |
| `banner-feature-*.js` | 0.89KB | Banner view、静态数据 runtime 与共享预取协调器合并为一个请求，在品牌 Loading 阶段启动 |
| `evm-viem-*.js` | 70,536B / 68.88KiB | 不进入无钱包首屏，低于 90KiB 建议值 |
| `evm-crypto-*.js` | 19,154B / 18.71KiB | 由 viem 静态依赖 |
| viem + crypto 组合 | 89,690B / 87.59KiB | 2 个 vendor chunk；完整 viem 静态闭包含共享 chunk 为 97,426B / 95.14KiB |
| `SolanaShell-*.js` | 15,546B / 15.18KiB | 低于 18KiB 硬门禁 |
| `SolanaShell` 静态闭包 | 36,650B / 35.79KiB | 10 个 chunk、其中 4 个小于 1KiB，低于 36KiB 硬门禁 |
| Buffer shim 异步 runtime | 8.76KB | 仅在 Solana SDK 模块加载前安装，不进入无连接 Swap 首屏 |
| `index.browser.esm-*.js` | 53.81KB | Solana SDK 异步 runtime；仅在钱包恢复、余额或提交路径加载 |

### 主要异步业务页

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `TransactionRecordsPage-*.js` | 3.28KB | 通过 15KB 页面预算 |
| `TransactionRecordsPage-*.css` | 1.29KB | 仅进入交易记录路由时加载，不占用 Swap 首屏 CSS |
| `LiquidityPage-*.js` | 15,275B / 14.92KiB | 管理仓位面板按 Tab 意图加载，受 15KiB 构建硬门禁保护 |
| `SwapPage-*.js` | 21,041B / 20.55KiB | 低于 `20KiB + 1152B` 硬门禁，剩余 591B；BSC 内盘募集币表不再进入其静态图 |
| `SwapPage` 静态闭包 | 58,848B / 57.47KiB | 17 个 chunk、其中 7 个小于 1KiB；不包含 viem/Multicall 或链专属模块 |
| `token-ranking-feature-*.js` | 2.99KB | 组件与数据 runtime 合并为一个后置请求，2.59KB gzip 样式同样从 Swap 核心拆出；标题栏刷新复用页面重载入口，图片接近视口后赋值且最多并发2张 |
| `ThemeModeControl-*.js` | 1.79KB | Header/设置共享主题 view chunk；图标路径已等价精简 |

## 预算目标

| 项目 | 目标 |
| --- | ---: |
| 无钱包首屏核心 JS | `<= 150KB gzip`，且不下载 EVM/Solana 业务 runtime |
| 初始 CSS | 硬上限 `11.5KB gzip` |
| `dialog-extras` CSS | 建议 `<= 8KB gzip` |
| 单个异步弹层 | `<= 10KB gzip` |
| 普通异步业务页 | `<= 15KiB gzip`；`LiquidityPage` 已纳入硬门禁 |
| `SwapPage` 核心入口 | `20KB + 1152B gzip` 严格上限；新增容量仅容纳专家模式 recipient 状态、模式切换清理与 calldata/readiness 失效协调，地址校验、MAX 计算继续保持独立异步 chunk，禁止静态引入 viem/Multicall 聚合读取 |
| `evm-viem` | 建议 `<= 90KiB gzip`，前提是不进入首屏 |
| viem + crypto 组合 | 当前基线 `87.59KiB gzip`；后续优化目标 `<= 75KiB` |
| `SolanaShell` 核心入口 | 硬上限 `18KB gzip`，静态图禁止 Solana SDK、余额和提交 runtime |
| `SolanaShell` 传递静态图 | 硬上限 `36KB gzip`，包含统一用户偏好基础设施，禁止全局刷新调度器回流 |
| Solana SDK 异步 runtime | 建议 `<= 60KB gzip`，前提是不进入无连接 Swap 首屏 |
| 首屏关键图片 | 建议合计 `<= 35KB` |
| Solana 常用代币图 | 硬上限合计 `24KB`；最大展示 48px，源图按 2x 像素密度收敛 |

同时保持：不引入重型图表库、完整 UI 框架、首屏钱包 UI Kit、远程 Web Font 或打入 JS/CSS 的大图 Base64。

## 稳定加载边界

- `src/app/**` 不静态 import `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`。
- AppShell 只通过动态 import 分发 `EvmShell` / `SolanaShell`；Solana SDK、Buffer shim、生态 endpoint 和 RPC 不进入 App chunk。
- Vite 保持 `onlyExplicitManualChunks`；EVM vendor 分为 `evm-viem` 和 `evm-crypto`，业务 runtime 独立异步加载。
- Token selector、设置、钱包详情、交易历史、K 线、风险、路线详情、交易详情和 Toast 按需加载。
- AppShell 加载 EvmShell 时同步要求其预加载当前路由，并把缓存的组件作为 lazy hook 初始值；首次 render 不再出现只有文本的二次 `Loading`，App 层仍不静态引用 EVM 页面。
- 生态 runtime 下载期间继续挂载与最终 Swap 主卡同尺寸的骨架，M loader 使用 fixed viewport 层相对可视屏幕居中，Header 保持在上层并复用正式 Header 的语言和主题控件。EVM 品牌 Loading 并行等待 EvmShell、当前路由、当前生态语言包与 quick RPC 完成或1400ms截止；Solana 等待真实 runtime 和当前生态语言包，不设置固定最短展示时间。`prefers-reduced-motion` 下品牌跑线、Banner 流光、节目单刷新旋转和数据骨架脉冲等功能性 Loading 仍保留原动画。
- EVM/Solana Footer 从壳层动态加载；EVM 节点圆点只订阅现有 RPC 健康状态和最近一次成功 RouteFi endpoint，不新增网络探测。当前严格预算口径为 SwapPage 21,173B/20.68KiB、LiquidityPage 15,293B/14.93KiB、SolanaShell 15,558B/15.19KiB、Solana 静态闭包 36,743B/35.88KiB、初始 CSS 9.78KiB gzip。提交入口、RouteFi 执行与 standard 执行均保持独立按需 chunk。
- AppShell 可根据同步注入环境和已保存钱包做生态 chunk 预加载，但不得请求 provider；无 provider 时不能仅凭陈旧网络偏好预加载生态 runtime。
- 网络选择项和选币按钮在 hover、focus、pointer down 时预加载目标 chunk，实际状态切换仍由 click 完成。
- EVM/Solana 的首张 Banner feature 与静态数据在品牌 Loading 阶段预取，Swap 主卡挂载后复用同一个进行中/已完成请求，活动图片使用 eager/high 优先级；榜单、静态 token list 和 RouteFi 提交跟踪仍在主卡就绪后的 delayed idle 阶段启动。榜单图片统一使用币符占位、固定尺寸、接近真实视口后赋值、异步解码和最多2并发；Solana 的 Banner 展示与榜单 runtime/data 仍受接近视口门禁保护。
- EVM token list 完成首批本地恢复后，在 secondary delayed idle 之后再次通过低优先级 idle 动态加载余额预取 runtime；若用户先打开选择器则立即触发。当前交易对、common token、导入币和榜单币优先，其余列表按 40 个 ERC-20 一批串行读取。选择器只订阅内存余额快照，打开弹层不重复发起整表请求；60 秒 fresh 缓存和 in-flight 去重用于吸收列表刷新与交互重入，成交确认后的交易对强制刷新不受缓存限制。
- Swap Banner 的 Preact view 与数据 runtime 归入独立 `banner-feature`，由生态壳在品牌 Loading 阶段预取，首屏仍使用独立轻量占位结构；业务组件直接导入所需 shared view，避免 shared swap barrel 把 Banner/K 线回流到核心图。
- 公告只在主要内容 ready 后的第二级 idle 动态加载；EVM 使用8秒 ready 信号容错，Solana等待 Banner settled，Header 主动点击可直接触发。公告 schema、资源读取、缓存、控制器、弹层和时间线 CSS 合并进唯一 `announcement-feature` 后置分组，不参与品牌 Loading 或首屏就绪判定。
- EVM 内盘初始化只有在识别出真实内盘模式后，才并行加载模式实现、聚合读取和 allowance runtime；默认普通 Swap 静态依赖图不包含 `evm-viem`、`read-multicall` 或 `aggregate-read-plan`。
- RouteFi allowance 预载在动态 import 前检查钱包账户、RouteFi 模式、当前链启用状态、ERC-20 输入和 selection readiness；Native 输入直接标记 allowance ready，BSC/Base 默认 Native 币对不得请求 `allowance-preload-runtime` 或 allowance RPC。ERC-20 仍按 `chainId + owner + token + spender` 读取一次并跨金额复用，链或账户变化会废弃旧 readiness key。
- App 只静态消费 `src/config/evm-chains.ts` 的最小链描述；Typed EVM Registry 通过逐链动态 import 返回当前 Registration，未知链直接失败。Selection 在 Banner settled 后的下一层 idle 加载当前链 Registration/capability；主动选币会立即预加载并调度。Base capability 不静态依赖 BSC Handler detect、内盘或 raised token，测量脚本将这些 chunk 作为 Base 冷启动 forbidden resource。
- 常用代币不加载第三方风险归纳 runtime；非常用代币开始风险查询时再异步加载。风险类型与标签保留在轻量 `token-risk-model.ts`。
- Solana Shell 使用纯 Base58 地址校验和直接领域 import；不得从 `domains/tokens.ts` barrel 回流 `token-program` / Solana SDK。
- Solana Connection、余额读取、价格请求、wrap/swap 构造和签名确认只在钱包恢复、输入金额或提交路径加载。`sdk-runtime.ts` 在这些 SDK 模块求值前共享加载并安装 Buffer，失败后允许重试；无钱包首屏和打开选币弹层都不加载 Buffer / SDK。
- Solana 周期报价与价格刷新在用户输入金额后才动态加载全局刷新调度器；首屏 delayed-idle hook 保持独立轻量实现，避免把完整调度器带入静态图。
- RouteFi 提交跟踪实现独立异步分包，不再把 allowance/批量交易 runtime 静态带入 `SwapPage`。
- `dialog-extras.css` 和交易记录 CSS 只由对应异步 UI/路由入口加载；Liquidity 页面及 CSS 不进入 Swap 首屏。
- 非英文语言包按 app/evm/solana/liquidity 模块动态加载；英文不维护语言包。
- RouteFi final quote、提交、Handler tax、selection orchestrator、swap refresh、quote registry、内盘 ABI/交易构造和 native-wrap final quote 按真实调用路径动态加载。Selection 的 display rate、RouteFi seed 和 Handler tax/reverse route 分包；Base/BSC 只加载当前链 selection capability。
- 无已保存钱包冷启动不做 gas 读取；EVM quick selection 只验证健康顺序前2个 endpoint，并与 EvmShell 下载并行，品牌 Loading 同时等待两者且最多等待1400ms。Swap 的完整测速等待活动 Banner 加载/失败/确认不存在后进入后台 idle，异常时8秒兜底；每个 endpoint 只做4次按链级间隔排期的单项 `eth_blockNumber`，不得发送运行时 `eth_chainId` 或能力探测 Batch。

## 首屏测量

本地使用固定 preview 与 Playwright 脚本：

```bash
pnpm run build
pnpm run report:bundle
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

Bundle 模块归属、模块 rendered bytes、入口 chunk、小于 1KiB chunk、viem vendor 闭包及 BSC/Base 专属模块静态引用写入 `.tmp/bundle-report-latest.json`；首屏结果写入 `.tmp/first-screen-load-latest.json`。两者只用于本地对比，不提交 Git。首屏脚本固定覆盖桌面/移动无钱包、BSC/Base 未授权与已授权、BSC→Base/Base→BSC 热切链和 Solana 场景，并按 cold start 与 warm chain switch 分组。正式基线使用：

```powershell
$env:FIRST_SCREEN_RUNS='3'
pnpm run measure:first-screen
```

脚本为每个场景保留独立样本并输出中位数，检查：

- Shell visible、FCP、LCP、Swap core ready、CLS、long task 和 load 时间；
- Core Ready 前、Core Ready 至 LCP、LCP 后三个阶段的 JS 请求数与传输体积；
- `evm-viem + evm-crypto` 是否在 LCP 前出现；
- BSC/Base 冷启动 RPC 数量及双向热切链新增资源；
- 是否下载 `EvmShell`、`evm-viem`、`evm-runtime`、`SolanaShell`，以及已废弃的 `SolanaShellEntry` 是否意外回流；
- forbidden local resource 和页面横向溢出。
- BSC/Base 默认 Native 输入不得下载 `allowance-preload-runtime`。

2026-07-23 在 Fast 4G + 4× CPU、每场景 3 次新 Browser Context 下得到以下中位数：

| 场景 | Core Ready | Core JS | Core 请求 | Core→LCP JS | LCP 后 JS | LCP 前 viem/crypto |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| BSC 未授权 | 1960ms | 88,308B / 86.24KiB | 25 | 137,291B / 134.07KiB | 4,217B / 4.12KiB | 2 |
| BSC 已授权 | 1970ms | 88,308B / 86.24KiB | 25 | 108,565B / 106.02KiB | 50,916B / 49.72KiB | 2 |
| Base 未授权 | 1950ms | 88,308B / 86.24KiB | 25 | 130,631B / 127.57KiB | 10,877B / 10.62KiB | 2 |
| Base 已授权 | 1987ms | 88,308B / 86.24KiB | 25 | 108,565B / 106.02KiB | 38,656B / 37.75KiB | 2 |

双向热切链的新增脚本中位数均为 39,537B / 38.61KiB、23 个请求。BSC/Base 的 Core 资源完全一致，证明继续共用 EVM 页面和业务引擎是正确方向；当前主要问题是 Core 后 viem/crypto 与 Banner/LCP 的竞争，且 BSC 未授权样本存在明显调度波动，后续阶段以中位数和完整阶段明细判断，不使用单次 LCP 结论。

当前 logo 已由 1176×1176、25.2KB 的源图收敛为满足 36px 展示所需的 128×128、6.5KB PNG；首屏品牌图显式提供尺寸、异步解码和高优先级提示。

`public/testResources` 已从公开目录移除，最小静态数据样本只保留在 `tests/fixtures/static-data`；榜单测试生成物改写入 `.tmp`。Footer CertiK、链、池、风险和代币等前端自有图片已按实际展示尺寸压缩，并由 `check:static-assets` 同时限制字节与像素尺寸，避免测试资源或超大原图回流生产包。

Solana 常用代币图中，SOL/WSOL 从 256×256 收敛为 96×96，USDC 从 2048×2048 收敛为 96×96；USDT 原图 200×200、6.0KB 已更小且继续保留。四张图合计由 182.5KB 降至 23.0KB，默认 SOL/USDT 首屏币对由 20.3KB 降至 9.4KB，并由 `check:first-screen-runtime` 的 24KB 硬门禁保护。

浏览器测量结果只保存在 `.tmp/first-screen-load-latest.json`，文档不保留会随机器、浏览器和本地服务状态变化的旧 FCP/耗时快照。涉及 UI/runtime 加载边界的改动应重新运行测量并以本地产物判定。

## 回归门禁

- 日常合并：`pnpm run check`；其中 `build` 已包含严格首屏 runtime 边界检查。
- 发布前：`pnpm run check:full`。
- 依赖或 SDK 变化：额外执行 `pnpm audit --audit-level moderate`。
- manualChunks、dynamic import、App/ecosystem import 或异步 CSS 变化：执行 build、`check:first-screen-runtime` 和首屏测量。
- `check:first-screen-runtime` 同时对 `SwapPage` 执行 `20KiB + 1152B` gzip 硬门禁、对 `LiquidityPage` 执行 15KiB 硬门禁，并检查 Swap 静态 import 是否回流 viem/Multicall；recipient 地址校验和原生币 MAX 计算必须保持独立异步 chunk。
- EVM 余额预取实现必须保持动态边界；`SwapPage` 静态图不得因为预取能力回流 `token-balances`、`balances`、viem 或 Multicall。构建产物应保留独立的 `token-list-balance-prefetch-runtime` 异步 chunk。
- 同一门禁把 `SolanaShell` 限制在 18KB gzip、其传递静态图限制在 36KB gzip（包含统一用户偏好基础设施），并禁止 Solana SDK、余额、价格、提交 runtime 和全局刷新调度器回流；初始 CSS 同时受 11.5KB gzip 硬门禁保护。
- 同一门禁要求公告只生成一个 `announcement-feature-*.js` 后置分组，拒绝 dialog/runtime/resource/schema 碎片 chunk，并禁止公告数据 runtime、缓存 key、正文和时间线 CSS 回流 App、entry、EvmShell、SwapPage、SolanaShell 静态闭包或初始 CSS。
- Solana 常用代币图片合计受 24KB 硬门禁保护，避免高分辨率源图再次进入默认币对或选币弹层。
- `check:static-assets` 禁止 `public/testResources` 并检查关键前端 PNG/JPEG 的字节和尺寸预算；新增或替换公开图片时必须先通过该门禁。
- 国际化 key/module 变化：执行 `pnpm run check:i18n`，确认只加载当前需要的模块语言包。

## 超预算处理顺序

1. 先检查是否有生态 runtime、SDK、ABI、语言包或弹层被静态带入首屏。
2. 按真实用户路径拆分动态 import，不建立粗粒度的 shared 大 chunk。
3. 清理重复 CSS、未使用资源和宽 ABI/barrel export。
4. `LiquidityPage` 超过 15KB 时优先拆管理子流程或协议面板；`SolanaShell` 超过 18KB 时先检查 SDK、token barrel、Connection、余额和提交 runtime 是否静态回流。
5. 只有在资源仍接近硬上限时再调整 manualChunks，避免为数字好看制造额外网络请求。
