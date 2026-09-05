# 生态运行时边界

更新时间：2026-09-05

## 内部依赖方向

- EVM 领域模块不得导入 `features/**` 或 `pages/**`，包括类型与动态导入；共享报价缓存、数据库连接与估算数学位于 `domains/quotes/**`，由功能层向下引用。
- BSC 的引擎选择与报价源注册在单元测试、开发和生产保持一致。历史 RouteFi/内盘测试通过测试目录中的显式 fixture 选择历史引擎，生产代码不得检查 `MODE === 'test'` 来切换交易架构。
- EVM 与 Solana 只共享纯展示、弹窗状态和无业务副作用的加载工具，不共享钱包、报价或交易状态。
- 新增按需加载能力使用 `shared/async/lazy-module.ts`，模块路径与调用时机仍由原功能边界决定；抽取 loader 不得提前执行 RPC 或加载未选中的生态。

## 启动顺序

1. `src/main.tsx` 只做浏览器能力检测和样式加载。`getBrowserSupportReport()` 不通过时仅渲染 `UnsupportedBrowser`，不会加载 App、探测模块或生态运行时。
2. 能力检测通过后动态加载 `src/app/App.tsx`。
3. `src/app/layout/AppShell.tsx` 只负责语言、主题、轻量注入网络探测、首屏 loading/提示态和生态分发。
   探测开始时可同步读取 provider 是否存在、保存的网络类型和 EVM 钱包 id，用于提前下载唯一可判断的生态入口；该提示阶段不调用 provider、不改变选择结果。随后监听 EIP-6963 公告、`ethereum#initialized`、`pageshow` 和页面恢复可见事件，并执行无授权网络探测。首次未发现钱包时显示 DApp 浏览器提示，但继续每 1500ms 轻量重试；当前进入生态的 provider 检测成功、双生态选择已确认、用户手动选择网络或 Shell 卸载后才停止轮询。仅凭已保存 EVM 钱包进入界面时仍继续等待真实 provider 注入；无 provider 且只有陈旧网络偏好时不预加载任何生态 runtime。
4. 只有确认可进入 EVM 时，才同时动态加载 `EvmShell` 与 `evm-route-bootstrap`；后者直接启动当前路由页面与当前链 Feature Profile，完成后把页面组件注入壳层缓存。生态提示阶段可只热身页面，禁止在链尚未确认时猜测 Profile。
5. 只有确认可进入 Solana 时，才动态 `import('../../ecosystems/solana/SolanaShell')`。动态导入失败时显示可重试的 Solana 界面加载失败状态，不把 chunk 加载失败误判为钱包或网络不支持。
6. `SolanaShell` 首先渲染不依赖 SDK 的 Swap core；报价 runtime 在金额 `pointerdown`、键盘 `focus` 或 350ms debounce 后加载，Token-2022 Mint owner 检测只在非常用 Mint 被选中后加载。`sdk-runtime.ts` 只在钱包恢复、余额读取或提交路径中先安装浏览器端 `Buffer` shim，再加载 Connection / `@solana/web3.js` 模块。周期刷新调度器只在用户输入金额后加载，不进入 Solana 传递静态图。

## 目录归属

- `src/app/**`：品牌壳、主题/语言、网络探测、生态选择、首屏提示态；不得静态 import `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`。
- `src/config/evm-chains.ts`：App 可静态消费的最小 EVM 链描述；`SelectableEvmChainId` 直接由七条已接入 EVM 链描述中的字面量 `chainId` 推导，不维护第二份链 ID 联合类型。
- `src/config/networks.ts`：从最小 EVM 链描述派生全局网络选择配置，并追加 Solana；首屏网络选择弹层与 EVM 内部网络弹层都直接使用这一份配置。
- `src/ecosystems/evm/**`：当前已实现的 EVM 业务，包括 Swap、Liquidity、钱包、RPC、token、quote、RouteFi、Handler、risk、tx、history 和 EVM-only 组件。
- `src/ecosystems/evm/assets/asset-manifest.ts`：只保存 EVM 链图与钱包图；Token 与 Pool 图标分别属于 `token-asset-manifest.ts`、`pool-asset-manifest.ts`，不得通过壳层入口或共享 barrel 回流 `EvmShell`。
- `src/ecosystems/evm/domains/rpc/public-read-client.ts` 与
  `domains/wallet/wallet-client.ts`：只在动态业务路径中以 `createClient`
  组合实际使用的 `viem/actions`。禁止恢复整套 decorated public/wallet
  actions；新增 action 前需运行 EVM runtime 实验并确认静态闭包。
- `src/ecosystems/evm/config/chain-registry.ts`：只在 EVM feature 明确请求时按 `chainId` 动态加载 BSC/Base/Ethereum/Arbitrum/PGP/X Layer/Robinhood Registration；Registry 对 selectable EVM chain 编译期穷尽，未知链直接失败。Registration 求值阶段只包含 Core Profile、最小 capability 与动态 feature loader，不得静态导入 viem、ABI、client、RPC endpoint、common token 全表或 Liquidity 全量配置。Selection 必须按 capability 分流：BSC 才加载 Handler pool detection 与通用池编排，其余六条链共用轻量 RouteFi-only 余额/metadata 路径。
- `src/ecosystems/evm/config/chain-feature-profiles.ts` 与 `config/profiles/{bsc,base,ethereum,arbitrum,pgp,xlayer,robinhood}/**`：按当前链、当前路由加载并缓存 Gas、Token、RouteFi、Handler、Liquidity Profile。Vite 只把同一条链的轻量 Profile 合并为七个独立 `evm-profile-*` 链级 chunk，Registration 与策略 runtime 仍保持独立，避免 RouteFi-only 链回流 BSC pool detection；严格首屏门禁要求七个链级 chunk 同时存在，防止配置文件重新碎片化。加载 Feature Profile 时 Registration 与同链 Profile chunk 必须同步起步，正式 Registration loader 仍负责安装和错误传播；不得用预取吞掉正式失败。Swap 请求 `tokens/gas/routeFi/handlerProfile`，Liquidity 请求 `tokens/gas/liquidity`，交易记录不加载 Feature Profile；`evm-route-bootstrap` 与 `EvmShell` 同时启动页面/Profile，提示性预加载只取页面且不得按默认链抢跑 Profile。Feature、hook、通用 domain 与共享 Adapter 不得用裸 Chain ID 分支决定策略。
- `src/ecosystems/solana/**`：Solana 生态运行时，包括 SolanaShell、SDK runtime loader、Solana Swap UI adapter、钱包、RPC connection、token/mint、余额、muskcloud quote/swap、SOL/wSOL wrap、风险、目标代币的 GeckoTerminal USD K 线和 history；不得 import EVM 生态 runtime。
- `src/shared/**`：真正链无关的基础设施，例如 i18n、theme、format、scheduler、browser compat，以及 shared `BaseDialog` / `NetworkSelectionDialog` / wallet / tx / swap views。`shared/market/kline.ts` 只依据调用方提供的 common-token 判断选择唯一图表目标并提供纯展示模型；EVM/Solana 各自在自己的 market runtime 中发现目标代币最高成交量的合法池并请求 USD OHLCV。shared 不得 import EVM/Solana 生态 runtime、SDK、ABI 或 endpoint。
- `src/shared/i18n/locale-loader.ts`：app/evm/solana/liquidity 核心语言模块直接按 locale 动态导入；不得恢复先下载 loader module、再下载目标语言包的串行瀑布。`evm-deferred-locale-loader.ts` 只在 EVM 主内容 ready 后 1600ms delayed idle 安装风险解释、详细路线和完整链上错误字典；英文继续使用源码默认文案，不生成语言包请求。
- `src/shared/static-data/**`：链无关的静态 JSON 校验与缓存基础设施；只能由生态动态 runtime 或明确的异步 feature 入口调用。EVM/Solana 通过 `banner-feature` 共用 Banner view/runtime，榜单通过 `token-ranking-feature` 共用 view/runtime，公告通过 `announcement-feature` 共用 parser/resource/dialog/CSS；Token List、榜单和公告共用后置 IndexedDB `w.staticDataCache.v1/resources` 与 client 内存热层，IDB 不可用时只降级到当前会话内存和网络。首屏完成后的首个静态数据模块负责加载 Manifest，同一 client 的后续模块共享该结果。EVM Token Selector 打开和关闭必须使用已解析 entry 比较当前链 token-list 缓存 hash，仅在 hash 变化或无缓存时请求内容 JSON。配置、Manifest URL、缓存 key、payload parser、IDB 打开实现和测试资源路径不得进入 App 首屏 chunk。
- `src/shared/announcements/**`：公告铃铛、控制器、阅读记录与时间线弹层。Header 只允许静态引用轻量铃铛；生态 Shell 只动态加载 controller host，完整数据和 UI 必须留在单一后置 feature chunk。

## 首屏保护

- 首次探测或用户手动重试期间渲染 `NetworkPendingShell`，在选择网络弹层列表底部显示“正在检测钱包环境”与 loading 组件；探测完成前弹层不可关闭、网络项不可点击，不再使用 `SwapLoadingPreview` 的高斯模糊 loading 卡片。首次未发现钱包后显示“请用 DApp 浏览器访问”和“重试”入口，后台仍每 1500ms 探测一次，成功后自动恢复并停止轮询。
- 同时检测到 EVM 与 Solana 且没有缓存网络偏好时，渲染 `NetworkPendingShell`：Header 只保留品牌、“请选择”网络按钮，以及复用 shared `SelectControl` / `ThemeModeControl` 的语言和主题入口；Swap 卡片整卡低强度高斯模糊且禁用，“选择网络”弹层默认打开并可从 Header 重新打开。生态 runtime 加载时继续使用同一 Header，主题修改立即写入统一用户偏好。
- 品牌 M Loading 使用固定视口覆盖层相对屏幕水平、垂直居中；进入 EVM 时必须在同一轮事件循环并行发起 EvmShell、当前初始路由页面、当前链/路由 Feature Profile、当前语言包和 quick RPC，全部就绪后一次切换到真实页面。预加载页面通过 `primeInitialEvmRoute()` 成为 lazy hook 初始组件，不得在品牌 Loading 退出后再短暂显示路由级纯文本 `Loading`。
- Banner feature、Manifest、公告与远端 Banner payload 都不是品牌 Loading、当前路由预加载或 quick RPC 的完成条件。EVM Swap 核心挂载后动态加载 Banner feature 并读取 last-known-good 缓存；Solana 还要等 Banner 接近视口。缓存图片加载成功、失败或确认无缓存 Banner 后发布 settled 信号；当前活动 Shell 收到主要内容就绪后，Banner 远端 revalidate 与公告分别等待至少 2000ms 的第二级 delayed idle，再各自自动加载一次。EVM 对主要内容就绪信号设 8 秒容错兜底；用户点击 Header 铃铛或 Banner 错误重试可主动绕过对应自动加载门禁；其他阻塞弹层存在时公告自动展示延后，不能叠加。
- 每次进入 EVM 或切换 EVM 网络都必须立即执行 quick RPC selection，并与目标链 Shell/Profile 加载并行；不得沿用上一条链的 active endpoint。EVM Swap 的后台启动窗口固定错开：token list revalidate 800ms、RouteFi Seed 1200ms、榜单 1600ms、Banner 远端 revalidate/公告 2000ms、余额列表预取 2400ms、full RPC probe 2800ms，均从主要静态内容 ready 后调度。打开或关闭选择器、展开/手动刷新榜单、点击公告或产生有效交互金额时必须绕过对应后台等待；Banner 与 token list 复用当前 Manifest entry，并只在无有效缓存或 entry hash 变化时请求内容 JSON，榜单手动刷新仍显式重取当前 token-ranking JSON。full RPC 必须等目标链主要内容与缓存 Banner settled 后进入 idle，未收到 settled 信号时只允许原有 8 秒兜底。
- EVM Footer、节点状态订阅与 deferred EVM 文案在主内容 ready 后 1600ms delayed idle 加载；Solana Footer 复用主内容 ready 后的 2000ms 公告 idle 信号。两条壳层的 `.site-footer-slot` 都必须预留桌面 80px、移动 84px，避免次要资源到达时改变主内容几何。Footer 首次 hover/focus/touch 再加载 Tooltip 组件，Tooltip 真正打开时再加载 portal renderer。
- EVM 提交 runtime 只在钱包已连接、当前 quote key 存在且 executable preview 仍 fresh 时预取，不得与首笔报价竞争。预取必须并发加载控制器和共享入口，并按当前来源只加载 RouteFi 或 standard 执行 runtime；正式点击仍保留动态加载兜底。
- EVM 金额输入的 pointer down 与键盘 focus 都会幂等预热 Handler tax effect、Swap refresh、selection orchestrator 和 Route discovery 模块，但不得因此发报价或链上请求。`swap-refresh-runtime` 的正常报价静态闭包不得包含完整 RouteFi 或内盘聚合错误解释；错误模块只在失败分支动态加载，失败模块自身不可用时回退通用错误文案。
- 固定的 Handler V2、Router V2、Handler tax 路径和 V4 adapter 参数使用 TypeScript 静态 ABI 常量，禁止恢复浏览器运行时 `parseAbi` / `parseAbiParameters`。其 selector、tuple 字段顺序、mutability 与真实 decode 样本必须有单元测试保护。
- Liquidity 浏览、选币、查询和 position 状态不加载写入 runtime。添加、移除、领取或销毁提交时才动态加载授权、交易提交、通知与历史写入；V3 缺池初始化编码只在对应分支加载，完整链上错误字典只在失败路径加载。
- 无已保存 EVM 钱包且暂未发现注入 provider 时，渲染“请用 DApp 浏览器访问”，但该状态不是永久判定；定时探测、EIP-6963 公告、钱包初始化、页面恢复或用户重试均可自动恢复。已发现 EVM provider 但暂时读不到 Chain ID 时仍进入 EVM，使用现有默认/保存链作为项目链并由钱包 runtime 后续同步，不能因钱包桥接响应慢而拦截。
- Solana 注入只读取 provider 公开属性，不连接、不请求账户；识别顺序先看 `window.solana.name` / Wallet Standard 名称，再看官方或既有兼容 namespace：`window.phantom?.solana`、`window.backpack`、`window.solflare`、`window.trustwallet?.solana`、`window.coinbaseSolana`、`window.bitkeep?.solana`、`window.solana`。TokenPocket 按官方 Wallet Standard `name: "TokenPocket"` / `"TP Wallet"` 或旧 `isTokenPocket` 标记优先识别，再处理 Phantom 兼容标记，避免 TokenPocket 的 Phantom-compatible provider 被展示成 Phantom。上述钱包发现、连接、账号切换、签名/拒签及小额交易已由用户于 2026-07-21 确认完成人工验证。
- EVM 注入同时支持既有 namespace、`window.ethereum` 与 EIP-6963 公告；多 provider 环境优先使用已公开可读 Chain ID 的 provider，其余候选并行执行有 180ms 上限的无授权 `eth_chainId`，单个未就绪或异常 provider 不得遮挡其他可用 provider。探测不请求账户、权限、签名或切链。
- 网络选择项的 hover、focus 和 pointer down 只预加载目标生态 chunk；click 才改变当前生态。预加载 promise 与实际加载复用同一单例，失败后允许重试。
- 当前仓库的全局网络选择配置开放 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer、Robinhood 和 Solana；七条 EVM 链共享同一个按 chainId 参数化的 EVM runtime，跨生态只动态切换 EvmShell/SolanaShell。Robinhood 的 V4 PoolKey、Route、Gas、Handler 只读联调和 funded 门禁已通过，接入实现已经完成；真实签名交易与线上发布仍按 `project-status.md` 的独立验收状态记录。App 层只能动态加载生态 Shell，不得静态导入 `@solana/web3.js`、muskcloud Solana endpoint、EVM RPC、RouteFi 合约或常用代币；项目不再直接依赖 `@solana/spl-token`，只允许 Solana runtime 使用本地最小 SPL token helper。`Buffer` shim 由 `sdk-runtime.ts` 在 SDK 动态模块求值前安装，不能回流 Solana core。检测到受支持的 EVM 钱包链时采用该链；无历史偏好时 BSC 仍是默认 EVM 链。启动探测不请求账户或切换钱包网络，进入后由既有权限恢复流程清理钱包插件撤销授权留下的 `w:last-wallet-id`，授权钱包位于其他 EVM 链时由 Header 的“网络不一致”状态提示。只有同时检测到 EVM 与 Solana、且没有历史偏好和 EVM 钱包缓存时才停留在网络选择态。

## 防回流检查

- `pnpm run check:first-screen-runtime` 会扫描生产构建中的 `dist/index.html`、入口 `index-*.js` 和 `App-*.js`，禁止 `EvmShell`、`SwapPage`、`evm-viem`、`evm-runtime`、`SolanaShellEntry`、`SolanaShell`、Solana SDK / endpoint、七条可选 EVM 链的 RPC、RouteFi/Handler 合约、链级常用 token 地址、静态数据配置/Manifest/cache/banner 路径、viem client 创建和交易历史等运行时标记进入首屏 preload / entry 图。
- 同一检查会拒绝 `dist/index.html` 中的 `./` 相对资源路径，保证根路径部署及尾斜杠 SPA 路由统一从 `/assets/**` 加载静态资源。
- 同一脚本会把 `SwapPage-*.js` 限制在 25KiB（25,600B）gzip；新增静态预算只允许承载税币 Exact Output、账户实际到账保护和 BSC Unified V7 链级门禁的轻量身份/readiness 接线。脚本继续沿静态 import 图禁止 `evm-viem`、`read-multicall`、`public-read-client`、`aggregate-read-plan` 和 BSC 内盘初始化 effect；内盘初始化 host 只在 selection 确认内盘模式后动态挂载，地址校验仍保持异步加载。
- 同一脚本要求 `swap-refresh-runtime-*.js` 存在，并沿其静态 import 图禁止 `errors-*` 与 `bsc-internal-aggregator-errors-*`；错误解释只能作为失败路径的动态依赖。
- 同一脚本要求生产构建恰好生成 `evm-viem` 与 `evm-crypto` 两个 vendor
  chunk，组合 gzip 不超过 75KiB。
- `pnpm run report:evm-runtime-experiments` 用 programmatic Vite build 比较
  统一、自动和 codec/client 分包，并报告 Seed、余额、allowance、提交路径
  的 gzip 静态闭包、请求数和重复模块。生产默认保持统一 vendor；实验策略
  只由 `W_EVM_CHUNK_STRATEGY` 在本地构建时选择，不关闭 module preload。
- 同一脚本会把 `SolanaShell-*.js` 限制在 18KB gzip，并沿其静态 import 图禁止 Solana SDK、`evm-crypto`、余额、钱包交易和 wrap/swap runtime。
- 同一脚本要求公告实现形成唯一 `announcement-feature-*.js` 后置分组，禁止 AnnouncementDialog、announcement runtime/resource/schema 碎片化；App、entry、EvmShell、SwapPage、SolanaShell 的静态闭包及初始 CSS 都不得出现公告数据 runtime、缓存 key、时间线正文或时间线样式。
- 同一脚本禁止生成 `locale-module-loaders-*.js`，避免非英文 EVM/Solana/Liquidity 语言包恢复二段串行请求。
- 同一脚本还会扫描 `src/app/**`，禁止静态导入 `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`；仅允许动态加载生态入口。
- 同一脚本禁止 `@solana/web3.js`、`@solana/spl-token`、`node.muskcloud.club/sol`、`solQuote`、`solSwap`、`getSolanaToken`、Token2022 program id 和 `networks/solana` 进入 `App-*.js`。
- 同一脚本会扫描源码，禁止 `src/ecosystems/solana/**` import `src/ecosystems/evm/**`，并禁止 `src/shared/components/**`、`src/shared/tx/**`、`src/shared/market/**` import 任一 ecosystem runtime。
- `tests/unit/evm-chain-registry.test.ts` 递归解析 Registration、当前链 Feature Profile 和 selection capability 的运行时静态 import 图，阻止 Base/Ethereum/Arbitrum/PGP/X Layer/Robinhood 带入 BSC Handler detect、内盘、Pancake/FSTSwap，阻止 BSC 带入其他链锚定价格/市场策略，并阻止 Profile 求值带入 viem、client、ABI 实现或跨链重型配置。
- `tests/unit/evm-chain-feature-profiles.test.ts` 校验每条 selectable EVM 链的 Core/Profile/capability/loader 一致性、地址 checksum、decimals、默认币对和 DEX 配置，并使用仅存在于测试的“RouteFi + 标准 V2/V3”虚拟链证明页面与状态机不需要按链复制。
- `scripts/measure-first-screen.mjs` 在无钱包环境下接受网络选择/探测状态、DApp 浏览器提示、Solana 界面加载失败或真实 Swap 作为首屏可见状态，并输出 `localDetails` 与 `forbiddenLocalResources`，用于确认首屏实际请求中没有意外提前加载的 EVM / Solana runtime chunk。
- 同一测量脚本以 Fast 4G + 4× CPU 模拟覆盖七条可选 EVM 链未授权/已授权、EVM 链间热切换和 Solana，记录 `swap-core-ready` 之前的关键资源、FCP/LCP/CLS/long task 及具体 layout-shift source，并检查各场景必需与禁止的生态 chunk；Base/Ethereum/Arbitrum/PGP/X Layer/Robinhood 冷启动额外禁止 BSC selection capability、Handler pool detect、内盘 mode 和 raised token chunk，所有首屏场景在没有 Tooltip 用户意图时禁止 `Tooltip` 与 `tooltip-portal`。外部 RPC HTTP 失败继续进入失败请求明细，但浏览器为外部 URL 自动生成的无业务堆栈资源错误不计入应用 console gate。
- `pnpm run measure:first-quote` 复用该脚本，在金额意图后才允许用户意图 chunk，按当前 quote key 识别首笔可用报价并记录 CTA 稳定时间；输入至报价/CTA 以及报价后/Post-LCP 请求窗口会分别统计，后台公告、Banner、Footer、榜单、余额预取和完整 RPC 探测与报价关键窗的重叠会显式标记。页面只提供稳定的 `data-swap-mode`、`data-swap-status`、`data-selection-ready`、`data-quote-current` 与 `data-quote-source` 语义状态，不把测量代码或开发日志加入生产运行时。
- EVM 有效金额至当前 quote key 报价成功、明确失败或 12 秒保护上限之间为共享报价关键窗口。窗口内暂停公告自动加载、Footer/deferred locale、榜单后台加载、整表余额预取、完整 RPC 测速和 `QuoteDetails` runtime；交易详情在窗口结束后一次性展示当前稳定状态。用户主动打开公告、榜单或选择器仍可提升对应能力。刷新调度器对 in-flight 期间的显式 `runNow()` 只合并一次完成后补跑，注销任务不得复活；普通周期 tick 仍直接跳过，避免链上请求堆积。
- 品牌 Loading 的静态图不得依赖 Banner feature、Manifest/Banner schema 或静态数据 client；Banner 只能由 Swap 核心通过动态 feature 入口加载。feature 内仅保留 Manifest/Banner schema 与轻量 client，token list/榜单 schema、hash、内容读取和 IndexedDB 缓存必须留在后置静态数据边界，并继续复用同一个 client 的 Manifest in-flight 与 60 秒快照。Banner/token list 的刷新必须先比较持久化 entry hash，hash 相同直接复用，变化后才请求 Manifest entry 指向的内容 JSON，并完整执行字节、SHA-256、schema 校验及缓存覆盖；榜单手动刷新可使用 `refreshPayload`，但不得刷新 Manifest。Footer 只在 delayed idle 后保留轻量 intent trigger；共享 Tooltip 组件与 `preact/compat` portal renderer 必须经两级动态加载在首次 hover/focus/touch 意图后请求，避免扩大壳层静态闭包。
- `pnpm run check` 必须同时执行 lint、unit、i18n、build、`check:prod-logs` 和 `check:first-screen-runtime`；发布或合并前执行 `pnpm run check:full`，在完整 check 后追加 Playwright E2E。
