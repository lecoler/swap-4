# W 性能预算

更新时间：2026-08-13

本文档只保留最近一次可复现构建基线、稳定预算和回归方法。逐次优化过程与旧 chunk 数据不再长期保存。

## 当前构建基线

2026-08-13 在静态 Token List、榜单和公告缓存迁移到 IndexedDB、加入 localStorage 严格白名单与
配额恢复、把 Solana 钱包目录移到首次打开弹层时加载，并加入按用户意图读取的网站发布版本后
执行生产候选构建与 Bundle 报告，Vite 7.3.6 共转换 1077 个模块。
Solana 报价仍保持核心同步依赖；选币弹层外壳同步存在以保证首次点击立即落位，
排行榜购买、交易历史、Token Selector 内容/排序及代币导入解析仍只在对应交互发生时加载。所有 Bundle 数据由
`scripts/report-bundle-budget.mjs` 按原始 gzip bytes 生成，KiB 使用
`bytes / 1024`；硬门禁直接比较整数 bytes。

### 首屏与生态入口

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `index.html` | 3,958B / 3.87KiB | 内含 ES5 启动监控、Vite 分块失败的一次性刷新恢复和默认隐藏的静态诊断页；正常启动不新增请求或进入可见布局，具体失败会取消超时计时器，只有动态资源加载失败时才至多自动刷新一次，并在连续失败时展示原始异常 |
| `App-*.js` | 8,776B / 8.57KiB | App 壳只包含七条已接入 EVM 链的最小 descriptor、同步注入提示和异步探测入口；存储启动维护与静态大数据的 IndexedDB 实现均沿动态边界加载 |
| `App` 静态闭包 | 16,626B / 16.24KiB | 3 个 chunk，`<1KiB` chunk 为 0 |
| `injected-network-monitor-*.js` | 1,787B / 1.75KiB | 首轮异步加载并承载 1500ms 注入轮询、EIP-6963 观察及无授权网络探测；不进入 App/Solana 静态闭包 |
| `index-*.css` | 11,702B / 11.43KiB | 满足 11.5KiB 硬门禁；共享弹层的固定目标、当前/最大高度变量、传统 flex、200ms linear height frame 与旧 WebKit body 滚动保留在基础 CSS，测量与手势控制器不进入首屏。选币不再携带 transform/margin 特例，`.no-flex-gap` 不再包含 dialog 几何，榜单和公告业务样式仍为异步 CSS |
| `token-ranking-feature-*.css` | 2,706B / 2.64KiB | 包含榜单基础样式、刷新按钮与完整响应式覆盖，详情信息行使用传统 flex 并按行数保留最小高度；详情 panel 不再重复限宽，只在榜单 feature 加载后请求 |
| `SiteFooter-*.js/css` | 1,594B / 1.56KiB；1,103B / 1.08KiB | EVM 主内容 ready 后 1600ms 的 delayed idle 再加载；壳层预留 80/84px 高度。版本文件只在首次节点详情意图时以 `cache: no-store` 请求，不进入首屏网络瀑布 |
| `dialog-extras-*.css` | 6,718B / 6.56KiB | 包含授权管理及图表、钱包详情等非首屏移动布局并保持异步加载；设置中的交易速度和滑点上限容器均不再绘制外层阴影，选币壳首帧几何已移到基础 CSS，整体仍低于 8KiB 建议值 |
| `announcement-feature-*.js` | 4,305B / 4.20KiB | 公告数据、控制器与弹层保持一个后置业务分组，并复用共享 IndexedDB 缓存 chunk；两者均不进入首屏静态闭包 |
| `persistent-cache-*.js` | 2,434B / 2.38KiB | Token List、榜单和公告共用的 IndexedDB 读写、旧 localStorage 迁移与按需配额恢复；只在后置静态数据路径加载 |
| `announcement-feature-*.css` | 789B / 0.77KiB | 时间线业务样式随公告 feature 异步加载；中央固定高度与淡入由 BaseDialog 统一控制，标题竖线仍使用固定物理间距，长内容复用共享 body 滚动 |
| `EvmShell-*.js` | 8,108B / 7.92KiB | 进入 EVM 后立即并行预取当前路由与当前链 Feature Profile；钱包连接状态先完成 UI 更新，再异步持久化连接提示 |
| `EvmShell` 静态闭包 | 29,283B / 28.60KiB | 6 个 chunk，`<1KiB` chunk 为 0 |
| `rpc-startup-runtime-*.js` | 4,533B / 4.43KiB | RPC 配置、健康状态、选点器与启动协调器合并为一个请求；quick 最多探测2个节点，品牌 Loading 等待完成或1400ms截止 |
| `banner-feature-*.js` | 1,300B / 1.27KiB | Banner view、轻量 Manifest/Banner client 与共享请求协调器合并为一个请求；由 Swap 核心按需加载，不进入品牌 Loading 静态图，也不携带 token list/榜单 schema |
| `token-resource-*.js` | 3,387B / 3.31KiB | Token List/榜单下载、hash、schema、内存回退与 IndexedDB 协调只在对应的后置任务或用户意图下加载；缓存读取与 Manifest 请求并行启动 |
| `Tooltip-*.js` | 2,413B / 2.36KiB | Footer 初次 hover/focus/touch 时才加载 Tooltip 组件；首次意图在组件到达后自动继续打开 |
| `tooltip-portal-*.js` | 2,651B / 2.59KiB | Tooltip 或榜单详情首次打开时才加载共享 `preact/compat` portal renderer；榜单详情先在 ranking panel 层叠上下文之外即时显示并固定本次打开的渲染目标，renderer 成功后从下一次打开起直接挂到 `document.body`，chunk 失败则保留兼容展示；两条路径的移动宽度都继承 `BaseDialog`；首屏测量仍将 Tooltip 两级 chunk 列为 forbidden resource |
| `zh-CN-evm-*.js` | 4,182B / 4.08KiB | 首屏只包含交易主流程核心文案；风险解释、详细路线与完整链上错误字典不再阻塞品牌 Loading |
| `zh-CN-evm-deferred-*.js` | 6,462B / 6.31KiB | EVM 主内容 ready 后 1600ms delayed idle 安装；切换语言时核心文案立即生效，详细文案随后补齐 |
| `evm-viem-*.js` | 42,086B / 41.10KiB | `createClient` 配合独立 action，不进入无钱包首屏 |
| `evm-crypto-*.js` | 19,154B / 18.71KiB | Noble crypto 共享 vendor；viem 与已授权 Solana SDK 路径均可能按需复用，不作为 EVM 业务 runtime 泄漏判据 |
| viem + crypto 组合 | 61,240B / 59.80KiB | 2 个 vendor chunk；完整 viem 静态闭包（含共享 chunk）为 67,767B / 66.18KiB |
| `SolanaShell-*.js` | 15,375B / 15.01KiB | 低于 18KiB 硬门禁；钱包目录移至首次打开弹层时加载，交易历史与静态大数据持久化实现仍只在对应后置路径加载 |
| `SolanaShell` 静态闭包 | 38,246B / 37.35KiB | 10 个 chunk、其中 3 个小于 1KiB，低于 38,304B 硬门禁并保留 58B 余量；缓存实现、Selector 业务内容、SDK 和全局刷新调度器均未回流 |
| Buffer shim 异步 runtime | 8,763B / 8.56KiB | 仅在 Solana SDK 模块加载前安装，不进入无连接 Swap 首屏 |
| `index.browser.esm-*.js` | 53,810B / 52.55KiB | Solana SDK 异步 runtime；仅在钱包恢复、余额或提交路径加载 |

### 静态图片、静态数据与交互预取

| 项目 | 当前结果 | 结论 |
| --- | ---: | --- |
| 公开图片总量 | 159,966B / 156.22KiB | Robinhood 链图与 USDG 图标已转为本地 WebP；总量继续通过静态资源硬门禁 |
| DEX/Pool 图标 | 27,231B / 26.59KiB | 统一按实际 16px 展示收敛到最长边 64px，相对上一基线减少 88,156B / 86.09KiB（76.40%） |
| 启动钱包探测 | 0 个非当前链图请求 | 探测弹层保留网络名称、状态和固定尺寸占位，探测完成后才恢复真实图标；最新 X Layer profile 的探测阶段因此不再提前请求 6 张非当前链图 |
| 图片尺寸门禁 | Pool 64px、Chain 96px、Token 112px | `check:static-assets` 同时约束格式、尺寸、字节、重复内容和未声明闲置资源，防止重新引入超出实际展示密度的大图 |
| 静态数据连接 | 生产运行时使用当前站点 origin | Manifest、payload 与图片保持同源，不固化部署域名；HTML 不再输出无收益的同源 `preconnect` |
| 金额输入意图 | `pointerdown` 并发预取 4 个既有异步 runtime | 在用户真正输入前并发预取 swap refresh、Handler tax effect、selection orchestrator 与 RouteFi route discovery；只加载模块、不发报价或链上请求。交易详情等待当前报价、明确失败或 12 秒保护上限后再加载，避免与首笔报价争用弱网带宽 |

### 主要异步业务页

| 资源 | gzip | 预算/结论 |
| --- | ---: | --- |
| `TransactionRecordsPage-*.js` | 3,296B / 3.22KiB | 通过 15KiB 页面预算 |
| `TransactionRecordsPage-*.css` | 1,419B / 1.39KiB | 仅进入交易记录路由时加载，不占用 Swap 首屏 CSS |
| `LiquidityPage-*.js` | 12,622B / 12.33KiB | 页面静态入口不再携带授权、交易提交、通知与历史写入实现；七条可选 EVM 链继续复用通用 V2/V3 Adapter，并受 15KiB 构建硬门禁保护 |
| `liquidity-action-runtime-*.js` | 3,401B / 3.32KiB | 仅在添加、移除、领取或销毁提交时加载；新增/追加成功后的 receipt 确认与管理页签刷新保留在该按需 runtime，V3 新池初始化编码和完整链上错误字典继续保持更深一层按需 |
| `liquidity-onchain-error-*.js` | 914B / 0.89KiB | 只在流动性写入失败时加载，不进入页面浏览与查询路径 |
| `SwapPage-*.js` | 23,891B / 23.33KiB | 增量为 BSC 账户实际到账的 eligibility/readiness、seed/effective 滑点分离和提交保护接线；Q/A 计算、ABI、RPC、allowance runtime 与详情继续异步，不含 viem/Multicall |
| `SwapPage` 静态闭包 | 72,687B / 70.98KiB | 25 个 chunk、其中 13 个小于 1KiB；当前链 Gas/Token/RouteFi/Handler Profile 继续按 Registration 动态加载，账户模拟独立为后置 chunk，不包含 viem/Multicall、授权管理扫描/撤销 runtime、BSC 内盘初始化实现或其他链策略模块 |
| `TokenSelector-*.js` | 3,323B / 3.25KiB | 选择器内容仍在首次打开后异步加载；导入操作等待显式持久化结果，失败时保留弹层并展示原因 |
| `ManageTokensDialog-*.js` | 690B / 0.67KiB | 管理内容保持异步，并在选择器 ready 后预取；选择/管理切换复用同一个 panel/body DOM，不触发第二次入场动画或滚动锁交接 |
| `ApprovalManagementDialog-*.js` | 4,336B / 4.23KiB | 只在设置页点击“授权管理”后加载，低于单弹层 10KiB 建议值 |
| `approval-management-runtime-*.js` | 2,656B / 2.59KiB | 代币增量加载、spender 校验与 allowance Multicall 扫描均留在弹层交互路径 |
| `approval-revoke-runtime-*.js` | 2,104B / 2.05KiB | 只在撤销确认路径加载，包含提交前安全复核、pending 恢复和 receipt 后 allowance 复查 |
| `evm-profile-xlayer-*.js` | 2,036B / 1.99KiB | X Layer Token/Gas/RouteFi/Handler/Liquidity 六类配置（含官方 UniV3 地址、费率档位与流动性入口）合并为单一按链异步 chunk；不进入 App 或其他链冷启动闭包 |
| `evm-profile-robinhood-*.js` | 1,256B / 1.23KiB | Robinhood Token/Gas/RouteFi/Handler/Liquidity 配置保持单一按链异步 chunk；不进入 App 或其他链冷启动闭包 |
| `token-ranking-feature-*.js` | 4,959B / 4.84KiB | 组件、数据 runtime 与榜单详情的 BaseDialog 拖拽扩展派生层合并为一个后置请求，2.64KiB gzip 样式同样从 Swap 核心拆出；详情完成既有入场后只测量一次内容上限，保持初始高度不做二次动画，向上拖动才逐帧写高度，并以 `min(600px, visualViewport.height - 8px)` 封顶；详情 portal renderer 仍仅在首次打开时另行加载 |

## 预算目标

| 项目 | 目标 |
| --- | ---: |
| 无钱包首屏核心 JS | `<= 150KB gzip`，且不下载 EVM/Solana 业务 runtime |
| 初始 CSS | 硬上限 `11.5KB gzip` |
| `dialog-extras` CSS | 建议 `<= 8KB gzip` |
| 单个异步弹层 | `<= 10KB gzip` |
| 普通异步业务页 | `<= 15KiB gzip`；`LiquidityPage` 已纳入硬门禁 |
| `SwapPage` 核心入口 | `24,320B`（`20KiB + 3840B`）严格上限；当前 23,891B，余量 429B。新增静态预算只承载账户模拟的轻量触发/readiness/来源状态，实际 Q/A 计算与 `eth_call` 为独立后置 chunk；CTA 完整状态文案、风险原因文案、Handler 测税、ABI、RPC 和提交构造仍在异步 chunk。接收地址校验、MAX 计算继续保持独立异步 chunk，禁止静态引入 viem/Multicall 聚合读取 |
| `evm-viem` | 建议 `<= 90KiB gzip`，前提是不进入首屏 |
| viem + crypto 组合 | 当前基线 `59.80KiB gzip`，受 `<= 75KiB` 构建硬门禁保护 |
| `SolanaShell` 核心入口 | 硬上限 `18KB gzip`，静态图禁止 Solana SDK、余额和提交 runtime |
| `SolanaShell` 传递静态图 | 硬上限 `38,304B gzip`；当前 38,246B，保留 58B 余量，仍禁止缓存实现、Selector 业务内容、SDK 或全局刷新调度器回流 |
| Solana SDK 异步 runtime | 建议 `<= 60KB gzip`，前提是不进入无连接 Swap 首屏 |
| 首屏关键图片 | 建议合计 `<= 35KB` |
| Solana 常用代币图 | 硬上限合计 `24KB`；最大展示 48px，源图按 2x 像素密度收敛 |

同时保持：不引入重型图表库、完整 UI 框架、首屏钱包 UI Kit、远程 Web Font 或打入 JS/CSS 的大图 Base64。

### EVM client 与分包实验

`pnpm run report:evm-runtime-experiments` 通过 Vite programmatic build 比较
`unified`、`auto`、`codec-client` 三种策略，并报告 Swap Core、Seed Quote、
余额、allowance、提交路径的静态闭包。独立 action 相对 decorated client：

- viem+crypto 从 89,690B 降至 61,184B，减少 28,506B / 31.78%；
- 首次 Seed Quote 闭包从 174,402B 降至 146,019B；
- 首次余额从 126,277B 降至 97,871B；
- allowance 从 132,177B 降至 103,778B；
- 提交从 188,483B 降至 160,158B；
- 所有实验重复模块数均为 0。

独立 action 下，`auto` 为 67,500B/12 个 vendor 请求，
`codec-client` 为 62,305B/3 个 vendor 请求，均高于统一方案的
61,184B/2 请求；`codec-client` 还把 codec 分组带入 Swap 静态图。
三种方案各运行 3 次 Fast 4G + 4× CPU，自动/codec 分组没有跨
BSC/Base 的一致 LCP 改善，因此生产继续使用统一 `evm-viem`，并保留
Vite 动态依赖 preload。

阶段 6 继续比较了通用 Button/ErrorBanner/RiskIndicator/BannerPlaceholder/
number/visibility 合并、Handler context 合并和逐链 Profile 合并。通用 UI
与 Handler context 手工分组都会增加入口静态请求或总字节，因此保持 Vite
自动拆分；每条链的轻量 Profile 在 Swap/Liquidity 首次进入时总是成组读取，
保留 `evm-profile-bsc` / `evm-profile-base` / `evm-profile-ethereum` /
`evm-profile-arbitrum` / `evm-profile-pgp` / `evm-profile-xlayer` /
`evm-profile-robinhood` 七个链级配置 chunk。相对独立 Profile 文件，Ethereum 冷启动 Core JS 从
87.40KiB 降至 86.83KiB，未授权请求中位数从39降至30、已授权从35降至30；
BSC/Base 请求中位数保持38/35。Registration 和 selection capability 继续
独立，避免 Base/Ethereum 回流 BSC pool detection。

阶段 8 消除了两个串行等待：当前链 Registration 与同链 Profile chunk 在
同一轮事件循环内并发请求，正式 loader 继续负责安装与错误校验；非英文
runtime 语言包由 `locale-loader` 直接动态导入，不再先下载
`locale-module-loaders` 中间模块。交易记录路由不会触发 Profile 预取，
其他链 Profile 也不会交叉加载。三轮 Fast 4G + 4× CPU 复测中，Ethereum
未授权/已授权 Core Ready 中位数分别由约 2144/2137ms 降至
2011/2021ms，Core JS 由 86.83KiB 降至 86.35KiB；耗时仅作为本机观测，
稳定门禁仍以请求依赖图、传输字节和 forbidden resource 为准。

## 稳定加载边界

- Vite 开发源码转换、开发依赖预构建和生产构建目标统一为 ES2020；生产 `build.target` 继续覆盖顶层开发转换设置，现有生产语法基线和业务加载边界不变。旧设备通过局域网开发地址联调时，不再收到开发服务器原样输出的 `??=`。
- `index.html` 的经典启动脚本不参与 Vite 转译，只允许 ES5 可解析语法；静态失败页、原始异常格式化及 `vite:preloadError` 一次性刷新恢复均保留在 HTML 内，不能拆到可能自身加载或解析失败的异步 chunk。自动刷新使用标签页级标记防止循环，具体启动失败会立即取消超时计时器，正常 App 挂载后立即清除。
- `src/app/**` 不静态 import `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`。
- AppShell 只通过动态 import 分发 `EvmShell` / `SolanaShell`；Solana SDK、Buffer shim、生态 endpoint 和 RPC 不进入 App chunk。
- Vite 保持 `onlyExplicitManualChunks`；EVM vendor 分为 `evm-viem` 和
  `evm-crypto`，业务 runtime 独立异步加载。`createPublicClient` /
  `createWalletClient` 已替换为 `createClient` 配合实际使用的
  `viem/actions`，保留原 transport、batch、fallback 和类型接口。
- Token selector 的稳定外壳随 Swap 核心同步加载，保证首次交互即时挂载；Selector/管理代币业务内容、设置、钱包详情、交易历史、K 线、风险、路线详情、交易详情和 Toast 继续按需加载。Selector ready 后只预取极小的管理内容，不发起业务请求。
- AppShell 加载 EvmShell 时同步要求其预加载当前路由和该路由所需的当前链 Feature Profile，并把缓存的组件与配置作为首次 render 输入；Registration 与同链 Profile chunk 并发下载，避免多一个网络往返。首次 render 不再出现只有文本的二次 `Loading`，App 层仍不静态引用 EVM 页面或链配置。
- 生态 runtime 下载期间继续挂载与最终 Swap 主卡同尺寸的骨架，M loader 作为 pending shell 的直接子层使用 fixed + flex 相对可视屏幕居中，不嵌套在主卡 grid 中；Header 保持在上层并复用正式 Header 的语言和主题控件。EVM 品牌 Loading 并行等待 EvmShell、当前路由、当前生态语言包与 quick RPC 完成或1400ms截止；Solana 等待真实 runtime 和当前生态语言包，不设置固定最短展示时间。`prefers-reduced-motion` 下品牌跑线、Banner 流光、节目单刷新旋转和数据骨架脉冲等功能性 Loading 仍保留原动画。
- EVM Footer 与节点状态 runtime 在主内容 ready 后 1600ms delayed idle 加载，壳层以固定高度 slot 保持布局；Solana 继续沿用既有 Footer 调度。EVM 节点圆点只订阅现有 RPC 健康状态和最近一次成功 RouteFi endpoint，不新增网络探测。共享 Tooltip 组件、portal renderer 与 `/version.json` 均在首次用户意图时才加载或请求。当前严格预算口径为 SwapPage 23,891B/23.33KiB、SwapPage 静态闭包 72,687B/70.98KiB、LiquidityPage 12,622B/12.33KiB、SolanaShell 15,369B/15.01KiB、Solana 静态闭包 38,236B/37.34KiB、初始 CSS 11,702B/11.43KiB gzip。账户实际到账的 Q/A、ABI、RPC 与 allowance runtime 保持后置，SwapPage 静态闭包未回流 viem/Multicall。首屏注入监视器与 localStorage 启动维护保持独立异步 chunk，X Layer 与 Robinhood 均未向共享核心回流业务 runtime。提交入口、RouteFi 执行与 standard 执行均保持独立按需 chunk。
- AppShell 可根据同步注入环境和已保存钱包做生态 chunk 预加载，该提示阶段不得请求 provider；无 provider 时不能仅凭陈旧网络偏好预加载生态 runtime。随后首屏探测只允许公开 `chainId`/无授权 `eth_chainId`，未发现 provider 时每 1500ms 读取一次轻量注入状态，不发账户、权限、签名、RPC 或静态数据请求；当前进入生态的 provider 探测成功、双生态选择已确认、用户手动选网或 Shell 卸载后立即停止，仅有已保存钱包不视为探测成功。
- 生产静态数据 base 固定为根相对 `/`，运行时结合当前 `location.origin` 解析；同一份产物部署到不同根域名时必须请求各自站点的 Manifest 与 payload。HTML 不为同源静态数据生成 `preconnect`，也不得把 Manifest、Banner JSON 或图片本身改成无条件 preload 或增加第二份静态数据客户端。
- 网络选择项和选币按钮在 hover、focus、pointer down 时预加载目标 chunk，实际状态切换仍由 click 完成；钱包环境探测期间的禁用网络列表只渲染固定尺寸图标占位，不提前下载全部链图。
- 品牌 Loading 不预取 Banner feature、Manifest 或远端 payload。EVM Swap 主卡挂载后动态加载 feature 并读取 last-known-good 缓存，Solana 还要等 Banner 接近视口；缓存 settled 与主内容 ready 后至少 2000ms 的 delayed idle 才执行远端 revalidate，活动图片使用 eager/high 优先级。EVM 主内容 ready 后依次把 token list revalidate、RouteFi Seed、榜单、Banner 远端 revalidate/公告、余额列表预取和 full RPC probe 分散到 800/1200/1600/2000/2400/2800ms 的 delayed-idle 窗口。存在首笔报价关键窗口时，榜单、公告、余额预取和 full RPC probe 延后至窗口结束后重新排期；用户打开选择器、展开榜单或点击公告仍立即提升对应 runtime 优先级。榜单图片统一使用币符占位、固定尺寸、接近真实视口后赋值、异步解码和最多2并发；Solana 的 Banner 展示与榜单 runtime/data 仍受接近视口门禁保护。
- EVM token list 完成首批本地恢复后，在 secondary delayed idle 之后再次通过低优先级 idle 动态加载余额预取 runtime；若用户先打开选择器则立即触发。当前交易对、common token、导入币和榜单币优先，其余列表按 40 个 ERC-20 一批串行读取。选择器只订阅内存余额快照，打开弹层不重复发起整表请求；60 秒 fresh 缓存和 in-flight 去重用于吸收列表刷新与交互重入，成交确认后的交易对强制刷新不受缓存限制。
- Swap Banner 的 Preact view 与轻量 Manifest/Banner client 归入独立 `banner-feature`，由 Swap 核心动态加载并使用独立轻量占位结构；Token List/榜单 parser、内存缓存与资源读取留在后置 `token-resource`，并与公告复用 `persistent-cache` IndexedDB chunk，同时继续复用同一份 60 秒 Manifest Promise/快照。业务组件直接导入所需 shared view，避免 shared swap barrel 把 Banner/K 线回流到核心图。
- Banner 占位、空缓存和远端活动图统一保持 `43/12` 固定槽位；空状态使用不可见占位而非移除节点，避免缓存确认无 Banner 后主卡上移、远端回填后再次下移。该稳定性规则由 EVM/Solana 共用组件和单元测试共同保护。
- 公告只在主要内容 ready 后至少 2000ms 的第二级 idle 动态加载；EVM 使用8秒 ready 信号容错，Solana等待 Banner settled，Header 主动点击可直接触发。公告 schema、资源读取、控制器、弹层和时间线 CSS 合并进唯一 `announcement-feature` 后置业务分组，持久化复用共享 `persistent-cache` chunk，均不参与品牌 Loading 或首屏就绪判定。
- EVM 内盘初始化只有在识别出真实内盘模式后，才并行加载模式实现、聚合读取和 allowance runtime；默认普通 Swap 静态依赖图不包含 `evm-viem`、`read-multicall` 或 `aggregate-read-plan`。
- EVM 金额框在 `pointerdown` 意图阶段并发预取 swap refresh、Handler tax effect、selection orchestrator 与 RouteFi route discovery；`QuoteDetails` 不参与金额意图预取，仅在报价关键窗口结束后加载。预取函数只能提升已有动态 import 优先级，不得在空金额或无效金额下发报价请求，也不得重启已完成的 Handler 测税。Handler tax effect 在有效金额或 selection 测税路线就绪时挂载，继续支持无金额 RouteFi 初始化测税；RouteFi pending 提交跟踪只在钱包恢复后异步挂载，开发期询价时序记录通过编译期分支动态加载，不进入生产 Swap 静态闭包。
- RouteFi allowance 预载在动态 import 前检查钱包账户、RouteFi 模式、当前链启用状态、ERC-20 输入和 selection readiness；Native 输入直接标记 ready，默认 Native 币对不得请求 `allowance-preload-runtime` 或 allowance RPC。ERC-20 snapshot 按完整 `chainId + owner + token + spender + revision` 隔离，后台预载用于 CTA 准备；每个 SubmitAttempt 构造前再强制复查，管理扫描和撤销 runtime 不得静态进入 Swap 核心。
- App 只静态消费 `src/config/evm-chains.ts` 的最小链描述；Typed EVM Registry 通过逐链动态 import 返回当前 Registration，未知链直接失败。Selection 在 Banner settled 后的下一层 idle 加载当前链 Registration/capability；主动选币会立即预加载并调度。Base capability 不静态依赖 BSC Handler detect、内盘或 raised token，测量脚本将这些 chunk 作为 Base 冷启动 forbidden resource。
- 常用代币不加载第三方风险归纳 runtime；非常用代币开始风险查询时再异步加载。风险类型与标签保留在轻量 `token-risk-model.ts`。
- Solana Shell 使用纯 Base58 地址校验和直接领域 import；不得新增 `domains/tokens.ts` barrel 或让轻量入口回流 `token-program` / Solana SDK。
- Solana Connection、余额读取、价格请求、wrap/swap 构造和签名确认只在钱包恢复、输入金额或提交路径加载。`sdk-runtime.ts` 在这些 SDK 模块求值前共享加载并安装 Buffer，失败后允许重试；无钱包首屏和打开选币弹层都不加载 Buffer / SDK。
- Solana 周期报价与价格刷新在用户输入金额后才动态加载全局刷新调度器；首屏 delayed-idle hook 保持独立轻量实现，避免把完整调度器带入静态图。
- RouteFi 提交跟踪实现独立异步分包，不再把 allowance/批量交易 runtime 静态带入 `SwapPage`。
- `dialog-extras.css` 和交易记录 CSS 只由对应异步 UI/路由入口加载；Liquidity 页面及 CSS 不进入 Swap 首屏。
- 非英文语言包按 app/evm/solana/liquidity 模块直接动态加载，不经过二级 loader 请求；英文不维护语言包。EVM 再分为品牌阶段必需的核心文案和主内容 ready 后 delayed idle 安装的 deferred 文案；首个 `/liquidity` 路由仍在品牌阶段并行加载 Liquidity 补充包。严格构建门禁禁止重新生成 `locale-module-loaders` 碎片 chunk。
- RouteFi final quote、提交、Handler tax、selection orchestrator、swap refresh、quote registry、内盘 ABI/交易构造和 native-wrap final quote 按真实调用路径动态加载。Base/Ethereum/Arbitrum/Robinhood 使用独立 RouteFi-only selection，只读取交易对余额和缺失 metadata，不加载 BSC pool capability；BSC 才加载通用 pool selection 与内盘 capability。成功 Seed Quote 使用轻量 bytes32 reason 解码，不把完整 Solidity/custom-error 字典带入后台预热；完整错误解析只在失败或提交路径加载。
- 无已保存钱包冷启动不做 gas 读取；EVM quick selection 只验证健康顺序前2个 endpoint，并与 EvmShell 下载并行，品牌 Loading 同时等待两者且最多等待1400ms。Swap 的完整测速等待活动 Banner 加载/失败/确认不存在后至少 2800ms 再进入后台 idle，Banner 未 settled 时仍由8秒兜底；若此时存在报价关键窗口则等待窗口结束后重新计算 2800ms 最小延迟。每个 endpoint 只做4次按链级间隔排期的单项 `eth_blockNumber`，不得发送运行时 `eth_chainId` 或能力探测 Batch。

## 首屏测量

本地使用固定 preview 与 Playwright 脚本：

```bash
pnpm run build
pnpm run report:bundle
pnpm run report:evm-runtime-experiments
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

Bundle 模块归属、模块 rendered bytes、入口 chunk、小于 1KiB chunk、viem vendor 闭包及七条可选 EVM 链专属模块静态引用写入 `.tmp/bundle-report-latest.json`；首屏结果写入 `.tmp/first-screen-load-latest.json`。两者只用于本地对比，不提交 Git。首屏脚本固定覆盖 63 类场景：桌面/移动无钱包，七条 EVM 链未授权与已授权冷启动，EVM 链间热切换，Solana 未授权/已授权冷启动，以及 Solana↔Ethereum/Arbitrum/PGP/X Layer/Robinhood 生态切换；结果按 cold start 与 warm network switch 分组。正式基线使用：

```powershell
$env:FIRST_SCREEN_RUNS='3'
pnpm run measure:first-screen
```

定位单个场景时可额外设置 `$env:FIRST_SCREEN_PROFILE='mobile-arbitrum-authorized-fast4g'`；正式全量基线不得设置该过滤变量。

脚本为每个场景保留独立样本并输出中位数，检查：

- Shell visible、FCP、LCP、Swap core ready、CLS、long task 和 load 时间；
- Core Ready 前、Core Ready 至 LCP、LCP 后三个阶段的 JS 请求数与传输体积；
- `evm-viem + evm-crypto` 是否在 LCP 前出现；已授权 Solana SDK 允许复用 Noble `evm-crypto` 共享 vendor，但仍禁止 `EvmShell`、`SwapPage`、`evm-viem` 与 `evm-runtime`；
- 七条可选 EVM 链冷启动 RPC 数量及 EVM/生态双向热切换新增资源；
- 是否下载 `EvmShell`、`evm-viem`、`evm-runtime`、`SolanaShell`，以及已废弃的 `SolanaShellEntry` 是否意外回流；
- forbidden local resource（含未发生 Tooltip 意图时的 `Tooltip` 与 `tooltip-portal`）和页面横向溢出。
- 七条可选 EVM 链默认 Native 输入不得下载 `allowance-preload-runtime`。
- Core Ready 后任意 100ms 窗口不得同时启动多个 gzip 大于 20KiB 的脚本 runtime。

### 首笔可用报价与 Post-LCP 测量

同一脚本的 `--first-quote` 模式在生产 preview 中等待 Swap core ready，输入固定金额，并以页面暴露的当前上下文语义状态判断“报价已显示”和“CTA 已稳定”，不依赖开发日志、固定等待或某段文案。正式基线使用：

```powershell
$env:FIRST_QUOTE_RUNS='3'
pnpm run measure:first-quote
```

可用 `$env:FIRST_QUOTE_PROFILE='mobile-bsc-unconnected-first-quote-slow4g'` 定位单个场景；结果写入 `.tmp/first-quote-load-latest.json`，只作本地诊断。当前覆盖 BSC 未连接 Fast/Slow 4G、BSC 已连接 Slow 4G 与 Base 未连接 Slow 4G，Slow 4G 采用 300ms RTT、800Kbps 下行、300Kbps 上行和 6× CPU 限速。报告记录金额输入至首个本地脚本、首个 RPC、当前报价显示和 CTA 稳定的耗时，并分别汇总输入→报价、输入→CTA、报价后及 Post-LCP 请求窗口；公告、Banner、Footer、榜单、余额预取和完整 RPC 探测若与报价关键窗重叠，会以功能标签列出。

2026-07-28 每类场景执行 3 次，完成调度补跑和报价关键窗口优化后的中位数如下：

| 场景 | 优化前报价 | 优化后报价 | CTA 稳定 | 输入→报价 JS | 输入→报价 RPC |
| --- | ---: | ---: | ---: | ---: | ---: |
| BSC 未连接 Fast 4G + 4× CPU | 3462ms | 1659ms | 1666ms | 122.62KiB | 2 |
| BSC 未连接 Slow 4G + 6× CPU | 5213ms | 3276ms | 3298ms | 119.69KiB | 2 |
| BSC 已连接 Slow 4G + 6× CPU | 5669ms | 3538ms | 3549ms | 146.52KiB | 3 |
| Base 未连接 Slow 4G + 6× CPU | 10626ms | 3294ms | 3339ms | 119.24KiB | 2 |

路径发现或模式变化在已有刷新任务执行期间触发的显式 `runNow()` 现在合并为一次“当前任务结束后立即补跑”，不会再丢失并等待 BSC `1500ms` 或 Base `6666ms` 的下一周期；普通周期 tick 仍保持 skip-if-in-flight，不堆积慢 RPC。有效金额至当前报价成功、明确失败或 12 秒保护上限之间为报价关键窗口，公告自动加载、Footer/deferred locale、榜单后台加载、整表余额预取、完整 RPC 测速和交易详情 runtime 暂缓；公告、榜单和选择器的用户主动入口仍可绕过自动门禁。交易详情延后实验相对同机上一版慢网基线把 BSC 未连接报价从 `3754ms` 降至 `3276ms`、Base 从 `3766ms` 降至 `3294ms`，均约 `12.7%`，对应 CLS 中位数从约 `0.064` 降至 `0.039`；四类最终场景均通过必需/禁止资源、应用控制台错误和横向溢出门禁。

2026-07-24 使用 Vite preview、Fast 4G + 4× CPU 对 Arbitrum 三类关键路径各执行 3 次定向复测：未授权冷启动 Core Ready/LCP 中位数为 `2025/2900ms`，已授权冷启动为 `2045/2936ms`，Base→Arbitrum 热切换为 `2038/2948ms`；Core JS 约 `87.2KiB`，三类场景的 forbidden resource、应用 console error、横向溢出、LCP 前 viem/crypto 和 Core 后大 runtime 同窗启动均为零。热切换后仍有约 `121.27KiB/43` 个脚本请求，后续只允许在实测减少字节或 RTT 的前提下合并稳定共载小模块，不以牺牲用户意图分包或跨生态隔离换取表面请求数；详细时序继续只保存在本地 `.tmp/first-screen-load-latest.json`。

2026-07-25 对 `mobile-xlayer-authorized-fast4g` 执行 3 次定向冷启动复测：Core Ready/LCP 中位数为 `1995/2864ms`，Core JS 为 `81.69KiB/30` 请求，Core→LCP JS 为 `4.58KiB`；相对优化前 Core JS `87.72KiB` 减少 `6.03KiB`，Core→LCP JS 从 `7.85KiB` 减少 `3.27KiB`。三次 CLS 均为 `0.0007`，此前稳定约为 `0.0715`；forbidden resource、应用 console error、横向溢出、LCP 前 viem/crypto 和 Core 后大 runtime 同窗启动均为零。

2026-07-28 对 BSC 未授权、已授权冷启动和 Base→BSC 热切换各执行 3 次 Fast 4G + 4× CPU 定向复测。请求瀑布未发现值得牺牲按需边界合并的稳定共载模块，但定位到空 Banner 缓存与远端回填造成两次等量位移：修复前冷启动 CLS 三次均约 `0.3565`，修复后未授权/已授权三次均为 `0.0007`，热切换三次均为 `0.0019`。修复后 Core JS 中位数分别为 `77.93KiB/35`、`77.93KiB/32`，热切换首段为 `77.32KiB/28`；所有样本仍无 forbidden resource、应用 console error、横向溢出、LCP 前 viem/crypto 或 Core 后大 runtime 同窗启动。

当前 logo 已由 1176×1176、25.2KB 的源图收敛为满足 36px 展示所需的 128×128、5.4KB WebP；首屏品牌图显式提供尺寸、异步解码和高优先级提示。

`public/testResources` 已从公开目录移除，最小静态数据样本只保留在 `tests/fixtures/static-data`；榜单测试生成物改写入 `.tmp`。Footer CertiK、链、池、风险和代币等前端自有图片已按实际展示尺寸压缩，并由 `check:static-assets` 同时限制字节与像素尺寸，避免测试资源或超大原图回流生产包。

Solana 常用代币图中，SOL/WSOL 共用 96×96 的 lossless WebP，USDC 共用 96×96 的 lossless WebP，USDT 与 EVM 链共用 200×200 PNG；四个运行时引用只加载三份、合计 14.0KB 的共享资源，并由 `check:first-screen-runtime` 的 24KB 硬门禁保护。

浏览器测量明细只保存在 `.tmp/first-screen-load-latest.json` 与 `.tmp/first-quote-load-latest.json`。文档中的基线只用于同机同配置的阶段对比，不作为跨机器 SLA；涉及 UI/runtime 加载边界的改动应重新运行测量并以本地产物判定。

## 回归门禁

- 日常合并：`pnpm run check`；其中 `build` 已包含严格首屏 runtime 边界检查。
- 发布前：`pnpm run check:full`。
- 依赖或 SDK 变化：额外执行 `pnpm audit --audit-level moderate`。
- manualChunks、dynamic import、App/ecosystem import 或异步 CSS 变化：执行 build、`report:evm-runtime-experiments`、`check:first-screen-runtime` 和首屏测量。
- `check:first-screen-runtime` 同时对 `SwapPage` 执行 `20KiB + 3840B` gzip 硬门禁、对 `LiquidityPage` 执行 15KiB 硬门禁，并检查 Swap 静态 import 是否回流 viem/Multicall；新增预算只允许承载税币 Exact Output 与账户实际到账的轻量身份/readiness 接线，Q/A 计算、ABI、RPC、allowance、recipient 地址校验和原生币 MAX 必须保持独立异步 chunk。
- 同一门禁要求生产构建恰好保留 `evm-viem`、`evm-crypto` 两个 vendor
  chunk，组合 gzip 不超过 75KiB，阻止完整 decorated actions 或实验分包
  进入生产配置。
- EVM 余额预取实现必须保持动态边界；`SwapPage` 静态图不得因为预取能力回流 `token-balances`、`balances`、viem 或 Multicall。构建产物应保留独立的 `token-list-balance-prefetch-runtime` 异步 chunk。
- 同一门禁把 `SolanaShell` 限制在 18KB gzip、其传递静态图限制在 38,304B gzip；最后 10B 仅用于 Handler V2、EVM 榜单快捷购买及 BSC RouteFi 缓存身份更新引起的 chunk 文件名压缩波动，原有稳定选币外壳、语义状态和共享弹层锁边界保持不变，仍禁止缓存实现、Selector 业务内容、Solana SDK、余额、价格、提交 runtime 和全局刷新调度器回流；初始 CSS 同时受 11.5KB gzip 硬门禁保护。
- 同一门禁要求公告只生成一个 `announcement-feature-*.js` 后置业务分组，允许复用一个 `persistent-cache-*.js` 静态数据持久化 chunk，但拒绝 dialog/runtime/resource/schema 的额外碎片 chunk，并禁止公告数据 runtime、缓存 key、正文和时间线 CSS 回流 App、entry、EvmShell、SwapPage、SolanaShell 静态闭包或初始 CSS。
- Solana 常用代币图片合计受 24KB 硬门禁保护，避免高分辨率源图再次进入默认币对或选币弹层。
- `check:static-assets` 禁止 `public/testResources`，校验 PNG/JPEG/WebP/AVIF 的扩展名与文件签名、字节和尺寸预算，同时拒绝完全重复文件、缺失运行时引用及未声明的闲置图片；新增或替换公开图片时必须先通过该门禁。
- 国际化 key/module 变化：执行 `pnpm run check:i18n`，确认只加载当前需要的模块语言包。

## 超预算处理顺序

1. 先检查是否有生态 runtime、SDK、ABI、语言包或弹层被静态带入首屏。
2. 按真实用户路径拆分动态 import，不建立粗粒度的 shared 大 chunk。
3. 清理重复 CSS、未使用资源和宽 ABI/barrel export。
4. `LiquidityPage` 超过 15KB 时优先拆管理子流程或协议面板；`SolanaShell` 超过 18KB 时先检查 SDK、token barrel、Connection、余额和提交 runtime 是否静态回流。
5. 只有在资源仍接近硬上限时再调整 manualChunks，避免为数字好看制造额外网络请求。
