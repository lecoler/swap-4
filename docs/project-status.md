# W 项目状态总览

更新时间：2026-08-11

本文只描述当前有效状态，不记录逐任务完成流水。历史计划、阶段结果和已删除
人工清单统一从 Git 查询。

## 项目定位

- 对外品牌为 `MuskSwap`，内部代码命名空间和存储 key 保持 `W` / `w`。
- 项目是由 Vite 构建的静态 Web3 前端，支持 EVM 与 Solana Swap、EVM
  Liquidity、交易记录和链上交易反馈。
- 当前生产发布范围包含 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 和
  Solana；仓库另已完成 Robinhood（4663）接入实现。七条 EVM 链共享按 Chain ID
  参数化且按链动态加载的 EVM runtime；无历史偏好时 BSC 是默认 EVM 链。
- EVM 普通 Swap 使用 RouteFi Onchain V1，生产站点不依赖自建报价或签名
  后端；静态数据通过内容寻址 JSON 发布。
- 2026-08-04 Honeypot 风险检测已兼容 GetPairs 成功返回空数组或没有当前链
  有效 pair 的代币：保留最高流动性 pair 优先路径，无 pair 时改为携带
  `chainID` 与 `forceSimulateLiquidity=true` 调用 IsHoneypot；pair 发现请求失败
  仍保持失败隔离，不伪装成空结果。
- 2026-08-04 EVM 与 Solana K 线已统一为单代币 USD 图表：优先展示交易中
  唯一的非常用代币，两侧分类相同时展示下方输出代币；图表不再提供上下币
  切换，也不再绑定或展示当前 Swap 交易对。数据层只查询目标代币并选择
  GeckoTerminal 返回的最高成交量合法池。
- 2026-08-05 BSC `evm-v2-child` 路径继续保留中性的 `V2` 协议值、标题和
  无障碍标签，仅在视觉资产映射层复用现有 PancakeSwap V2 图标；该调整不代表
  实际 Router、报价来源或交易逻辑变更。
- Robinhood（4663）接入实现已完成 RPC、Handler 部署验收、Registry/Profile、
  Exact Input/Output、V2/V3 Liquidity、静态数据缺失回退、自动化和本地 Chrome
  只读验收。QuoteEngine V4 PoolKey 已注册，真实 V4 Route、Gas、Handler 市价/测税和
  `0.0003 ETH` funded 门禁已通过。代码实施计划已经收敛并删除；仓库尚未记录用户签名
  写入和生产发布验收证据，因此当前生产部署范围仍单独标记。

## 发布与验收结论

此前文档中保留的 Ethereum、Arbitrum One、PGP、X Layer、BSC V2 子母代币
路由、Robinhood 主网接入和公告后端计划均已实施；完成计划已从
`plans/` 删除。用户已于 2026-08-04 确认既有逐链人工验收清单完成且结果无误。
Robinhood 当前人工清单见
[`manual-verification/robinhood-mainnet.md`](manual-verification/robinhood-mainnet.md)，
只追踪尚未写入仓库的真实签名交易与生产发布证据，不再代表代码实现未完成。当前另有
[`EVM Swap 内嵌持仓收益模块计划`](plans/evm-swap-holdings-profit-module-plan.md)
初步讨论稿，尚未修改代码或生产配置。

| 网络 | 生产能力 | Handler | 当前结论 |
| --- | --- | --- | --- |
| BSC（56） | RouteFi、FourMeme/OpenFour/Flap、Native Wrap、`evm-v2-child`；PancakeSwap/FST/Uniswap V2/V3 Liquidity | `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48`；独立 V2 Routing Handler `0xa270A777C2E834719b3311f929eDA4160F4AA7F8` | 生产启用；既有自动化和真实钱包验收记录通过 |
| Base（8453） | RouteFi；Uniswap V2/V3 Liquidity | `0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155` | 已部署、充值并通过 funded 门禁；生产与人工验收通过 |
| Ethereum（1） | RouteFi；Uniswap V2/V3 Liquidity | `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` | 已部署、充值并通过 funded 门禁；生产与人工验收通过 |
| Arbitrum One（42161） | RouteFi；Uniswap V2/V3 Liquidity | `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` | 已部署、充值并通过 funded 门禁；生产与人工验收通过 |
| PGP（860621） | RouteFi、Type-0 legacy 钱包提交；PGPSwap V2 Liquidity | `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` | 已部署、充值并通过 funded 门禁；生产与人工验收通过 |
| X Layer（196） | RouteFi（含官方 Uniswap V3）；Uniswap V2/V3、PotatoSwap/DYORSwap/XLS/OKIE V2 Liquidity | `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` | 已部署、充值并通过 funded 门禁；官方 Uniswap V3 配置与双 RPC 只读门禁通过，真实钱包写入待回归 |
| Robinhood（4663） | 已实现：RouteFi V2/V3/V4、Exact Input/Output、Uniswap V2/V3 Liquidity | `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` | 实现、部署、V4、funded 与前端只读验收通过；当前生产发布证据单独待记录 |
| Solana | 独立 Swap runtime、钱包连接、Token-2022、风险与交易记录 | 不适用 | 生产启用；既有自动化和真实钱包验收记录通过 |

同一 Handler 地址出现在多条链时仍是不同网络上的独立部署，所有配置、缓存、
RPC、余额、授权、pending action 和交易记录均按 Chain ID 隔离。部署交易、
runtime 指纹和 owner 等事实以 `ca/<chain>/deployments/`、链级 Profile 与安全
记录为准。

人工验收结论只记录“通过”，仓库不保存账户、私钥、助记词、签名、临时交易
载荷或钱包导出数据。后续新增真实写入场景仍需在执行当次重新确认链、完整目标
地址、资产、数量和费用。

## 当前功能

### 应用与钱包

- `/swap`、`/liquidity`、`/transactions` 使用同一应用壳，支持桌面与移动端、
  明暗主题、简体中文/繁体中文/英文、SPA 路由回退和全局交易通知。
- App、EVM、Solana 与 shared runtime 按生态拆分；EVM Registration、Gas、
  Token、RouteFi、Handler 和 Liquidity Profile 按链动态加载，不把其他链配置
  静态带入首屏。
- EVM 支持 EIP-6963/EIP-1193 注入钱包发现、连接恢复、切链与加链。首屏未发现
  provider 时会保留提示页并每 1500ms 继续探测，EIP-6963 公告、钱包初始化、页面
  恢复和手动重试可立即触发；当前进入生态的 provider 探测成功或双生态选择已确认后
  停止轮询，仅有已保存钱包时仍等待真实注入。Chain ID 暂不可读不会
  再把已注入的 EVM 钱包误判为普通浏览器，多 provider 中的未就绪占位也不会遮挡
  后续可用 provider。整个启动探测不请求账户、权限、签名或切链。钱包链与项目链
  不一致时统一提示并阻止交易提交，不会在同一错链上下文反复弹窗。
- EVM Swap 与 Liquidity 添加金额框会在 ERC-20 余额左侧显示当前连接钱包的
  真实 Logo；点击前校验链、地址、metadata 与公共 RPC 合约代码，再通过
  `wallet_watchAsset` 请求钱包添加代币。原生币不显示、错链时不自动切链，
  该请求不签名、不消耗 Gas，也不伪造无法可靠读取的“已添加”状态。
- 主题、语言、网络、交易设置、榜单和钱包提示统一写入版本化用户偏好；账户、
  pending 交易、历史和 RPC 健康状态使用独立生命周期记录。

### EVM Swap

- 六条当前生产 EVM 链以及已完成实现的 Robinhood 普通兑换均由前端直连 RouteFi QuoteEngine
  询价，再按固定 Route 调用 SwapExecutor；支持 Exact Input、Exact Output、固定路径
  刷新、链级 RPC 故障切换和可执行快照。
- RouteFi Exact Output 对 fresh `trusted-exact` 正方向税率采用全 EVM 共享兼容执行：
  当前方向逐项消费 Handler 已完成的 BUY/SELL 证据，不会因无关的后续阶段失败而
  丢弃有效税率；观测税率向上取整到 bps。用户仍输入固定接收量，报价先向上补税并
  仅叠加市场滑点，再把 `maxAmountIn` 冻结为固定 Exact Input，用户原始接收量作为硬
  `amountOutMin`。零税继续使用原生 Exact Output；税率、市场滑点和目标数量全部绑定
  executable key，旧税率快照不可提交。
- EVM 切币会保留用户主动输入，并按新代币精度截断金额；被动估算清空后自动按
  新币对重新询价。金额校验失败会显示明确的不可报价状态，不再停留在寻路状态。
- RouteFi 报价与 Handler 当前价是两个独立 direct `eth_call` 调度任务。提交前
  统一校验余额、allowance、Gas、钱包能力、当前链和报价身份；普通授权、需要
  reset 的授权、EIP-5792 原子批量和 receipt 后复查共享同一 readiness 模型。
  独立授权成功后会以最新调度上下文刷新 executable quote，并等待新的 allowance
  decision 一并完成；期间显示“准备交易中”，失败可重试，不再回落或卡在旧的
  “检查授权中”状态。
- BSC 保留 FourMeme、OpenFour、Flap 内盘直连模式；募集币、方向税率和可交易
  状态以链上合约为事实源。Native 与 wrapped native 使用 WETH9 直连。
- BSC `evm-v2-child` 已完整启用：Token List `v2Routing` 提供 Router 与母币
  metadata，独立 V2 Routing Handler 负责寻路、固定路径刷新和 Token/USD 展示
  价格，钱包直接向同一 Router 授权与提交。该模式与 RouteFi 分包、缓存、报价、
  allowance 和错误状态相互隔离。路径中的中性 `V2` 协议当前仅在视觉层临时复用
  PancakeSwap V2 图标，协议无障碍标签与实际 Router 语义仍保持中性。
- EVM 代币选择支持常用、远程、自定义和榜单来源，地址展示使用 EIP-55；
  历史币对、余额、metadata、风险、K 线和交易缓存均按链及完整上下文隔离。
- X Layer 常用代币固定为 OKB、WOKB、USDT 与 USD₮0，默认币对为
  `OKB -> USDT`；USDC 与 WETH 不再作为该链 common token。
- 自动滑点、手动滑点、交易速度、精准/无限授权、Gas Saving、自定义接收地址、
  网络不一致、余额不足、钱包拒签和确定性 revert 均已接入统一交互与错误处理；
  有效滑点超过 10% 或价格影响达到 10% 时，可执行交易 CTA 复用同一 warning 背景，
  并按单一/组合原因显示“滑点较高，继续交易”“价格影响较高，继续交易”或
  “交易风险较高，继续交易”，仅增强风险提示而不改变报价、授权和提交门禁；余额不足、
  授权检查、准备和提交等高优先级状态仍保持原文案。

### Liquidity

- 只保留 V2/V3 管理，不提供 V4 或 Pancake Infinity 流动性管理。
- BSC 开放 PancakeSwap V2/V3、FSTSwap V2、Uniswap V2/V3。
- Base、Ethereum、Arbitrum One 只开放 Uniswap V2/V3；Robinhood 同样只开放
  Uniswap V2/V3，并使用 `0.01% / 0.05% / 0.3% / 1%` 四档 V3 fee。
- PGP 只开放 PGPSwap V2。
- X Layer 开放 Uniswap V2/V3，以及 PotatoSwap、DYORSwap、XLS、OKIE V2；
  官方 Uniswap V3 使用 `0.01% / 0.05% / 0.3% / 1%` 四档 fee，QuickSwap
  Algebra V3 仍只作为 RouteFi Swap venue。
- 已实现 pair/pool/position 查询、添加、移除、授权、V3 increase/decrease、
  collect、空仓位 burn、Gas 预估和链级 pending 状态隔离。
- 新增或追加流动性的最终交易确认成功后，会自动回到“管理流动性”页签并刷新
  当前币对的池、仓位和余额；授权阶段、待确认或失败交易不会触发切换。

### Solana、静态数据与交易反馈

- Solana 使用独立按需 runtime，支持注入钱包、代币与余额、报价和提交、
  SOL/WSOL、Token-2022、自定义 Mint、风险、K 线和本地历史。
- 静态数据已接入 Manifest、Token List、Token Ranking、Banner、Announcements、
  SHA-256 校验、last-known-good 缓存、内容寻址发布和回滚。公告当前由统一静态
  JSON 契约维护，不再存在待实施后端增量。生产客户端以当前部署站点 origin
  读取 `/manifest.json` 与 `/data/**`，同一份构建产物不再固化静态数据域名；
  远端失败但缓存非空时直接展示缓存正文，只有缓存为空时显示加载失败。
- 品牌 Loading 不预取 Banner feature、Manifest 或远端 Banner JSON。EVM Swap
  页面挂载后加载 Banner feature 并恢复 last-known-good 缓存；Solana 还需等待
  Banner 接近视口。远端 Manifest/payload 在主要内容就绪后至少 2000ms 的
  delayed idle 中校验，显式重试可绕过自动门禁。
- EVM 与 Solana 共用全局交易 toast、区块浏览器入口和本地交易历史；每条
  toast 在创建或状态更新后显示 5 秒，悬停/聚焦时暂停，自动关闭只隐藏 UI。
  EVM 隐藏后的 submitted 交易收到 success/failed 更新会重新显示，不影响
  receipt 跟踪或 `/transactions` 按当前钱包和网络加载的真实记录。

## 技术与质量状态

- 技术栈：Preact 10、TypeScript 5、Vite 7、viem 2、Solana Web3.js 1、
  Vitest 4、Playwright 1；包管理器为 `pnpm@11.9.0`。
- 完整代码门禁为 `pnpm run check`，覆盖 ESLint、单元/组件测试、RPC 配置、
  i18n、TypeScript、静态资源、CSS 兼容、生产构建、内部 RPC 泄漏、生产日志和
  首屏 runtime 边界；发布前使用 `pnpm run check:full` 追加 E2E。
- 全站 15 份 CSS 已移除 `color-mix()`、`aspect-ratio`、`inset` 简写、逻辑方向
  属性与 `overflow-wrap: anywhere` 等超出 Chrome/WebView 80、Safari 14 基线的
  写法；浅色/深色混合色集中为静态 `--legacy-mix-*` 令牌，透明色使用传统
  `rgba()`，避免旧 WebView 将未识别颜色回退为黑色或 `currentColor`。
- Header Logo、Header 主题按钮和兑换币种切换按钮继续使用静态主题令牌；
  appearance WebKit 配对、基础键盘焦点、物理方向长属性和响应式 Banner 尺寸已
  纳入统一兼容门禁。
- flex `gap` 使用运行时布局能力检测；不支持的内核添加 `.no-flex-gap` 并按需加载
  公共 fallback 样式恢复行/列间距，不占用现代浏览器首屏 CSS；Chrome/WebView 83
  仍依赖该文件，不能删除。其移动弹层规则现直接限制 body 最大高度并保留自然
  flex/height，不再强制 panel 满高或把 body 高度归零，从而同时保证长内容内部滚动和
  短内容后不出现空白占位。所有 flex 间距及媒体查询覆盖必须同步兼容变量，门禁同时
  核对能力检测入口、选择器登记和间距轴。
- 启动能力检测失败页保留升级与缺失能力提示，并本地展示 12px 的系统、
  浏览器/WebView、语言、时区、屏幕和原始 User-Agent 诊断信息；识别结果不上传，
  也不参与支持判断。模块入口之前现另有 ES5 经典启动监控和静态诊断页：不支持
  ES Modules、入口语法/资源失败、App 动态导入失败或 12 秒启动超时均会直接显示
  原有升级提示及本机信息，不再因 `Unexpected token '='` 留下空白 `#app`。此前
  `Application module failed to load` 会吞掉 App 分块的原始异常；现已区分动态导入
  与首次渲染失败并显示异常名称和消息，显示具体原因时会立即取消超时计时器，不会
  稍后改写成 `Application entry timeout`。旧 HTML 引用已删除 hash 分块或临时网络失败
  时，同一标签页会自动刷新一次；成功后清除标记，连续失败则停留在诊断页而不循环。
  正常页面完成渲染后监控即卸载。
- Chrome/WebView 83 访问局域网 Vite 开发地址时的 `Unexpected token '='` 已定位为
  开发服务器默认 `esnext` 原样输出业务模块中的 `??=`；开发源码转换、依赖预构建与
  生产构建现统一使用 ES2020 目标。该调整不改变现有生产目标，也不新增运行时兼容包。
- 旧移动 WebView 的共享弹层现统一在首帧绘制前跟随 `visualViewport` 的宽、高和横纵偏移，
  后续视口事件按动画帧合并并跳过未变化值：bottom sheet 使用百分比宽度贴合可视底边并
  默认只让首次挂载的 panel 从下方 20px 短距离进入。稳定选币壳采用渐进路径：现代浏览器
  从已同步的可视视口高度执行一次 transform 入场；命中 `.no-flex-gap` 的旧移动内核改用纵向
  flex 主轴贴底，panel 禁用 transform，等待两帧预绘制后才把负 `margin-bottom` 过渡到 0，
  避开复杂子层的错位合成。内部选择/管理切换不重播；公告显式保持中央定位，设置软键盘适配仅在聚焦输入框实际越界时滚动；
  结构 panel 的程序化焦点统一移除 UA outline，触摸/鼠标控件焦点通过输入方式状态
  移除不跟随圆角的矩形描边，真实交互控件的键盘焦点提示保持不变。
- EVM 与 Solana 的选择/管理代币流程现共用一个同步 `TokenDialogShell`；该组件是现有
  `BaseDialog` 的生命周期壳，不是另写的弹层基础。首次点击先稳定挂载 header、有限高度的
  可滚动 body 与加载反馈，Selector 和管理内容继续异步加载；宽度和 padding 等首帧几何已从
  `dialog-extras` 提前到基础 CSS，生产异步样式到达时不再二次改写 panel。两种视图以
  单一语义状态原子切换并复用同一个 panel/body DOM，切换时重置 body `scrollTop`，不再卸载
  弹层、重置旧内核的两帧准备状态、重播入场动画或短暂释放根滚动锁。`BaseDialog` 的滚动锁
  按 owner 计数，其他并存弹层尚未关闭时不会误移除 `dialog-open`。
- 旧设备回归已补齐公告标题固定 8px 物理间距、Header 钱包地址固定展示后三位省略号与
  末四位、榜单详情 portal 降级/延迟成功连续性和 sticky Header。榜单详情一次打开期间
  固定渲染目标，renderer 到达后只供下一次打开直接挂到 `document.body`，不再卸载重建并
  重播动画；首次就地降级继续复用 `BaseDialog`，但已移到 `.token-ranking-panel` 的同级，
  不再受该 panel 的 `z-index: 1` 层叠上下文限制或被移动底部导航覆盖。详情 panel 同时删除了业务 CSS
  重复的 `calc(100vw - 32px)` 宽度限制：桌面继承 `BaseDialog` 的 520px 上限，移动首次就地与后续 portal 均铺满可视视口宽度。榜单移动整卡命中层现使用明确的
  100% 宽高、传统物理定位及触摸行为，避免旧内核把空按钮计算成不可点击区域。
  Chrome/WebView 80–83 的长 bottom sheet 通过 body 可视最大高度保持标题固定，短弹层
  保留自然高度；品牌 M loader 已成为
  pending shell 同级 fixed 层，并以 `left/top: 50%` 与传统 transform 相对视口定位，
  不再嵌在带 filter 的壳层中，也不依赖旧内核的 fixed stretch + flex 计算。
- 首屏、首次报价、Bundle、RPC、各链 Handler 与静态资源均有独立脚本门禁；
  当前预算和测量方法见 [`performance-budget.md`](performance-budget.md)。
- CSS/交互兼容门禁现同时解析经典启动脚本并拒绝箭头函数、现代声明、默认参数、
  可选链、模板字符串、BigInt 字面量等旧 WebView 无法解析的语法，同时固定 Vite
  开发源码、开发依赖预构建和生产构建的 ES2020 目标及静态白屏降级标记。
- `.env` 与所有秘密文件不得被读取或输出；生产构建同时扫描内部 RPC 与调试
  标记。详细安全边界见 [`project-rules.md`](project-rules.md)。

### 2026-08-11 仓库验证快照

- `pnpm run check:full` 通过：265 个测试文件、1876 个单元/组件测试全部通过；
  lint、RPC 配置、i18n、TypeScript、静态资源、CSS 兼容、生产构建、内部 RPC
  泄漏、生产日志和首屏 runtime 边界门禁均通过，生产构建转换 1049 个模块。
- `pnpm run test:e2e` 通过：46 个 Chromium 用例全部通过；旧设备专项 14 项覆盖
  360×568、360×740、390×844、768×900 与 1280×900，并验证 bottom sheet
  底边、旧 flex 内核自然 panel/body 最大高度与无尾部空白、公告居中/标题间距、
  代币长列表滚动、Selector/管理内容分块受控延迟时外壳即时可见且 panel/body 节点连续、
  切换后滚动归零与根锁持续、sticky Header、正常动效首帧视口变量、延迟 portal 成功时节点连续性、
  整卡物理坐标点击与 portal 加载失败降级、
  遮罩覆盖及圆角触摸焦点；入口语法错误专项会注入
  `Unexpected token '='` 并确认静态诊断页可见且不会被超时原因覆盖，App 分块专项
  还会核对原始语法错误及首个 hash 分块 404 后的一次性自动恢复。另以 Control Chrome 在 390×844
  本地生产预览中核对设置弹层为 390×639、底边 844，四项 `visualViewport` 变量在可见时均已
  精确写入；同一弹层动态切换到 360×568 后为 360×482.8、底边 568，视口变量、body 最大高度和
  根滚动锁同步更新，关闭后弹层计数归零且滚动锁释放。正常动效连续性由未启用 reduced motion 的
  Chromium 回归单独保护。正常入口仍已确认移除隐藏 fallback，且 App 完整挂载。局域网
  开发入口还确认 AppShell 源码响应不再包含 `??=`，正常 App 壳可见、诊断页未显示且
  控制台无错误。本轮通过 Control Chrome 在 360×568 本地入口复核：Header 地址精确显示
  `...0eda`；公告中心横纵偏差均小于 0.01px 且不存在缓存来源提示；代币弹层 body 为
  381/3101px、风险弹层 body 为 385/676px，均由 `overflow-y: auto` 提供独立滚动且面板
  最终贴合 568px 可视底边。本轮又在 390×844 局域网开发入口确认节目单详情命中层与
  卡片宽高仅相差 2px 边框且点击后详情立即可见；选币弹层 body 为 615/3101px，panel
  尾部 19px 只包含既有 18px padding 与边框，panel outline 为 `none`，无应用来源控制台
  错误。慢报价回归还在 390×844 下确认金额标签加载环由真实 14×14px `border-box`
  元素绘制、2px 圆环边框正常且没有伪元素；Control Chrome 在同视口的本地入口复核
  得到相同尺寸和 `spin` 动画，未发现应用来源控制台错误。上述慢报价验证期间未切换网络，
  也未触发签名、交易或链上写入。本次选币修复另以 Control Chrome 在 430×932 的本地生产
  预览复核：BSC 长列表 panel 顶/底为 140.8125/933px（底部 1px 为边框舍入），搜索框位于
  222.8125–270.8125px 且完整在屏内；body 为 690/21332px、`overflow-y: auto`，真实滚轮操作
  可滚到 620px。切到管理代币及返回选择器期间始终只有一个 dialog，根滚动锁持续存在，
  body 均归零且搜索框恢复可见；关闭后 dialog 计数归零、滚动锁释放。本次只切换本地预览的
  显示网络，未连接钱包、签名、提交交易或执行链上写入；正常动效由显式 `no-preference` 的
  Playwright 用例验证，避免受本机 reduced-motion 设置影响。
- 本轮通过 ADB 在用户提供的 vivo V2156FA（Android 11、TokenPocket 2.24.0、System WebView
  83.0.4103.106）访问局域网 3000 端口复现并逐帧核对：固定视口距离的 panel transform 虽然
  计算值正确，复杂子层仍会提前按错误或最终坐标绘制，因此出现“从中部飞起再落底”的视觉错位。
  修复后该设备由既有能力检测命中 `.no-flex-gap`，选币 panel 不再执行 transform，遮罩按纵向
  flex 主轴贴底，并在完整预绘制两帧后以 `margin-bottom` 从屏幕底边之外进入。200ms ADB 录屏
  逐帧确认 panel 与子内容始终同向从底部移动；选择器切到管理视图时继续复用同一贴底容器，
  不重新播放入场。现代 Chromium 的显式 `no-preference` 回归仍确认 transform 起点等于可视视口
  高度且不小于 panel 高度；测试期间未连接钱包、签名、提交交易或执行链上写入。榜单 portal
  延迟场景继续确认首次详情位于 ranking panel 层叠上下文之外、底部导航不是遮罩区域的最上层命中节点。
- 本轮以 Control Chrome 在 390×844 本地生产预览确认共享移动 panel 的边界为
  `left=0 / right=390 / width=390`；生产 E2E 在榜单 portal 延迟场景进一步确认首次就地详情和下次
  `document.body` portal 详情均为 390px 全宽，榜单专属异步 CSS 不再覆盖 `BaseDialog` 的响应式几何。
- 本轮 Control Chrome 继续以真实 BSC `USDT -> 自定义代币` 报价复核 CTA：价格影响约
  `-21.4%` 时，按钮保持可交易、命中 `swap-cta-warning` 并显示“价格影响较高，继续交易”；
  临时把手动滑点调整为 `12.5%` 后显示“交易风险较高，继续交易”，恢复自动滑点后重新
  回到价格影响单项文案。余额不足时仍优先显示并禁用为“余额不足”；未发现应用来源控制台
  错误，也未点击交易或触发钱包请求。
- 零输入币余额已加入独立 E2E 回归：余额解析完成为 `0` 时 CTA 必须显示并禁用为
  “余额不足”，同时由提交前门禁保证不进入交易构造或钱包请求；该问题属于全设备业务
  状态缺陷，不再误归类为旧 WebView 样式问题。
- Native Wrap、Native Unwrap、Exact Output 提交和“提交后写入交易历史”
  四个历史失败已修复：BSC E2E RPC 补齐 `eth_estimateGas`，RouteFi 原生币输入
  独立等待后台 Gas Price readiness，钱包连接启用默认 Gas 刷新时立即重启共享
  调度任务。这些用例使用记录交易请求并返回固定哈希的 mock 钱包，不执行真实
  钱包签名或链上广播。

## 当前事实源

| 事实 | 来源 |
| --- | --- |
| 产品、交易与安全边界 | [`project-rules.md`](project-rules.md) |
| EVM 网络与生产入口 | `src/ecosystems/evm/config/chains.ts`、`chain-registry.ts`、`registrations/` |
| 链级地址与能力 | `src/ecosystems/evm/config/profiles/<chain>/` |
| Handler 部署事实 | `ca/<chain>/deployments/` 与对应 `ca/<chain>/README.md` |
| 前端复用与运行时 | [`frontend-reuse-guide.md`](frontend-reuse-guide.md)、[`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md) |
| RouteFi 行为 | [`routefi-onchain-integration.md`](routefi-onchain-integration.md)、[`routefi-protocol-pool-display.md`](routefi-protocol-pool-display.md) |
| 静态数据发布 | [`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md)、[`backend/token-list-v2-routing.md`](backend/token-list-v2-routing.md) |
| 人工验收状态 | [`manual-verification/README.md`](manual-verification/README.md) |

新增需求出现时，应直接更新当前状态和对应专项规范；不要恢复已完成计划或把
历史清单重新当作待办。
