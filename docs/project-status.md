# W 项目状态总览

更新时间：2026-07-14

## 当前定位

W 当前是静态构建的 Web3 Swap 前端，核心目标是：

- `W` 是固定内部命名空间；当前网站标题、favicon、Header Logo 和对外展示名称为 `MuskSwap`，但代码、localStorage key、计划文档和测试样例默认继续使用 `W` / `w`，且不为旧 `momo` / `momoswap` 数据做兼容迁移。
- 首屏打开快。
- 普通兑换当前走 RouteFi Onchain V1 Pure Onchain，由前端直连新 `QuoteEngine` 询价、新 `SwapExecutor` 提交交易；`native <-> wrappedNative` 直连交易由 `native-wrap` 本地报价和 WETH9 wrapper 单笔交易处理；旧 RouteFi Java API 询价/签名/token list 代码和旧 token list 缓存兼容已移除。
- Solana Swap v1 已接入独立 Solana runtime，进入 Solana 网络后动态加载 `SolanaShellEntry`，再加载 `SolanaShell`、`@solana/web3.js`、本地最小 SPL token helper、muskcloud Solana quote/swap/token 接口和 Jupiter Price v3 USD 估值；Solana liquidity 未实现。
- FourMeme / OpenFour / Flap 内盘报价由前端直连合约处理。
- BSC-only `Handler` 合约已接入前端，用于批量池子类型检测、USD X18 当前参考价查询和 `eth_call/staticCall` 测税模拟。
- UI 体验参考 LVSwap、TransitSwap、MuskSwap，并保持自有视觉风格。
- 支持简体中文、繁体中文、英文。
- 项目范围仅包含前端和 `contracts/Handler.sol` 合约；不规划生产后端部署，不在前端实现多源最优报价竞价。

## 已实现模块

| 模块 | 当前状态 |
| --- | --- |
| App Shell | 已实现 Header、移动端导航、语言切换、设置弹层、钱包详情弹层；Header 使用 `public/logo.png` + 文本 `MuskSwap` wordmark，不再请求明暗主题标题图；`.brand-mark` 使用 `object-fit: contain`，保证左上角 logo 完整显示；PC Header 已移除固定 `1120px` 上限并随视口伸缩，左右屏幕边距固定为 `24px`；Header 在 PC 与移动端均随页面滚动吸附于顶部，根滚动容器使用 `overflow-x: clip`，避免横向裁切破坏 `position: sticky`；移动端不再使用内容稀疏的侧栏抽屉，EVM 的交易/流动性/交易记录与 Solana 的交易/交易记录统一复用贴底全宽主导航，三项等分、图标在上文字在下，当前路由使用圆角浅色背景、主题色和 `aria-current` 同时标识；应用壳在移动端统一预留导航高度与安全区，所有共享弹层遮罩层级高于导航，底部 sheet 打开时不会被导航盖住；`MobileBottomNav` 必须渲染为 `.topbar` 的同级元素，避免 Header 的 `backdrop-filter` 将 fixed 导航限制在 Header 坐标系内而移出可视区域 |
| 首页 SEO | `index.html` 已使用 `MuskSwap` title 和固定英文 description，`public/robots.txt` 允许全站抓取；同一份静态构建不绑定 `SITE_URL`，不生成 canonical、sitemap、URL 型社交卡片或 JSON-LD，并由 `tests/unit/seo-metadata.test.ts`、`tests/unit/seo-static-assets.test.ts` 和生产产物扫描守住域名无关边界；完成记录见 `docs/plans/archive/completed/2026-06-30-w-homepage-seo-baseline.md` |
| 前端样式复用 | 全局 CSS 已拆为 `tokens/base/primitives/components/utilities` 层；`src/styles/primitives.css` 沉淀 `w-stack`、`w-section`、`w-row`、`w-row-between`、`w-cluster`、`w-toolbar`、`w-icon-button-row`、`w-meta-row`、`w-panel`、`w-card`、`w-card-muted`、`w-field`、`w-label`、`w-muted`、`w-hint`、`w-truncate`、`w-break` 等全局 primitives；全局 `Tooltip` 使用 body portal 和 `computeTooltipPosition()`，底部空间不足时会向上显示；后续布局、间距、面板、卡片、字段和辅助文本应优先复用 primitives，不再在 feature CSS 里重复写通用声明 |
| 代币榜单 | EVM 与 Solana Swap 共用静态榜单数据、`TokenRankingPanel`、紧凑 `TokenRankingCard` 和详情弹窗；PC 端榜单约 `780px` 并保持三列，Banner 与 Swap 通过 `.swap-main-column` 组成 `430px` 右栏并与榜单顶端对齐；PC 详情摘要会把显式换行和连续空白归一为单空格，固定 `32px`、最多显示两行，并以超链接色“...展开”替代箭头；移动端仍保持三列，但不再显示“详情”按钮，卡片内保留覆盖整项的语义化详情按钮，点击卡片空白/信息区域即可打开详情；复制合约与购买按钮位于覆盖层上方，继续独立响应且不会误开详情。购买按钮在 PC/移动端统一使用白色/面板背景、主色文字的朴素样式，不再使用主色实心背景；榜单卡状态显示在右上角，只有 `isInternal === true` 时左上角显示“内盘”，`false` 或缺失不显示；详情弹层状态固定为左上角角标，“待开盘”使用蓝色、“预售中”使用警告色；头像与可见币符标题、关闭按钮位于同一 Header，币符使用 `16px/20px` 并最多两行、最大 `40px` 高度，dialog accessible name 仍为“币符 + 详情”；合约、X、Telegram、QQ 与其他链接统一进入紧凑信息框，每行均可复制；HTTPS 外链安全新窗口跳转，QQ 按 user agent 生成桌面 `tencent://` 或移动 `mqqapi://` 客户端协议且不新开空白页；所有外跳操作使用用户提供的外链 SVG 并与复制按钮并列置于信息行右侧，正文不再承担跳转；移动端合约字号为 `10px` 且完整显示，信息框分割线在既有混色上使用 `20%` 可见度（计算 alpha 为 `0.2`）；介绍框保留 accent/panel 层级但移除“代币介绍”标题；五类 48px 图标的有效内容尺寸已归一；榜单显示偏好、按链加载、失败隔离和快捷购买行为保持不变；静态数据 SHA-256 已兼容 HTTP 局域网非安全上下文，在缺少 `SubtleCrypto` 时仍执行本地 hash 校验，不再把合法榜单降级为空数据，生产环境仍要求 HTTPS |
| 交易记录页面 | `/transactions` 已由占位页升级为 EVM/Solana 共用的真实接口页面，只读取当前连接钱包并固定使用 `type=all`、`pageSize=10`；顶部展示累计积分和当前排名，当前分页内相同完整时间戳精确合并为一个表格行，金额按接口完整展开序列倒序：接口为 `A、B` 时显示 `−B、+B、−A、+A`。每项严格使用 `符号数量 币符`（如 `−0.002 USDT`），符号与数量之间无空格；金额列表只在项间换行，单项不可拆分，病理超长单项仅在金额单元格内部横向滚动，不产生页面级横滚。浅色主题已提高页面正文、积分/排名、表头和收支金额的色彩亮度与饱和度，并保持白底 WCAG AA 对比度；页面继续支持加载、空、失败重试、请求取消和分页；Shell 仅传 `chainId`、当前钱包地址和连接回调，未连接时不请求接口并显示连接入口。本次增量使用 Control Chrome + 临时 provider/API 验收 fixture：PC `1440×900` 下 A/B 为 1 行、4 个有序金额项，移动端 `390×844` 下只在第 2/3 项之间换行；两个视口均无页面横向溢出且控制台无 warning/error。fixture 验收后已清理，不记为真实 BSC 接口数据。原始页面的真实接口验收、BSC/Solana 未连接 CTA、分页、主题和语言覆盖继续有效；Solana 已连接、英文、加载/空/失败重试和 stale response 隔离由专项自动化覆盖。 |
| 国际化 | 已改为英文展示文案即 key；`en-US` 不维护语言包，`zh-CN` / `zh-TW` 按 `app`、`evm`、`solana`、`liquidity` 模块拆分并通过 dynamic import 加载；首屏稳定/空闲后只加载 App/shared 基础语言包，进入对应生态或流动性模块后再加载增量语言包；首次启动无 `w.locale` 缓存时读取 `navigator.language`，不支持的语言进入 key-only 英文显示并不加载额外语言包 |
| 主题 | 已实现白天/暗夜切换，默认白天，不跟随系统 |
| 钱包连接 | 已实现注入钱包连接、刷新恢复、断开钱包、网络切换；当前仅 BSC 会同步为项目链，钱包在其他已配置链时显示网络不一致；钱包发现按 EIP-6963 / EIP-1193 和官方 namespace 接入，Binance App DApp Browser 使用 `window.binancew3w.ethereum`，不保留官方文档无法证明的旧 namespace |
| 网络选择 | 已将首屏网络选择改为极简真实 Header（品牌、“请选择”网络按钮、shared `SelectControl` 语言入口）+ 低强度整卡高斯模糊的 Swap 预览；“选择网络”弹层默认打开、可关闭，并可通过 Header 网络按钮重新打开；探测中不再显示 `SwapLoadingPreview` 高斯模糊 loading 卡片，改为先进入选择网络弹层，在列表底部显示“正在检测钱包环境”与 loading 组件，探测完成前弹层不可关闭、网络项不可点；shared `NetworkSelectionDialog` 同时服务 App pending、EVM 内部切网和 Solana 内部切网，移动端为底部全宽 sheet，列表项不显示右侧箭头；全局网络选择配置位于 `src/config/networks.ts`，当前展示 BSC EVM 与 Solana 类型入口，EVM 内部弹层可切到 Solana Swap，Solana Header 也可切回 BSC/EVM；检测到 EVM 历史偏好、EVM 钱包缓存或仅有 EVM 注入环境时，应用网络默认进入 BSC，不再显示阻断式“不支持 EVM 网络”页面，也不会自动请求账户或切换钱包网络；钱包授权失效时由既有权限恢复流程清理 `w:last-wallet-id` 并显示“连接钱包”，授权仍有效但钱包位于其他 EVM 链时 Header 显示“网络不一致”，交易提交前仍由用户确认切链；同时检测到 EVM 与 Solana、没有历史偏好且没有 EVM 钱包缓存时继续要求用户选择网络；“请用 DApp 浏览器访问”和 Solana 加载失败等 App 状态页统一显示品牌 Header 与语言入口，runtime 交易界面加载态改为无外框的主题化 M 字母 SVG loading，不再显示正文标题；其他已配置 EVM 网络保留在运行时链详情中但不进入全局选择配置，后续恢复见 `docs/todo.md` |
| 选择代币 | 已实现 Pancake 风格弹层、常用代币、搜索、导入、管理代币；BSC RouteFi 用户选币统一经过 Swap 专用 pair policy，始终保留一侧当前常用代币，双非常用时保留用户新选代币并把另一侧改为 BNB，历史非法缓存回退 `BNB -> USDT`；内盘识别后的实际募集币校正优先，Liquidity 和 RouteFi 未启用链继续使用通用选币逻辑 |
| 代币头像 | 已实现统一 `TokenAvatar`，支持默认头像和链徽；EVM 与 Solana 常用代币头像已通过 TokenPocket token info `icon_url` 缓存到 `public/assets/tokens/` 本地静态资源，并由资产 manifest / Solana token list 固定引用 |
| 余额读取 | 已实现 native/ERC20 余额读取、Multicall3 批量读取、余额排序 |
| 代币元数据 | 已实现统一 resolver，优先内置/自定义缓存，缺失时上链查询；兑换路径只有遇到未知地址时才懒加载 metadata 解析逻辑 |
| RouteFi 询价 | 已切换为 RouteFi Onchain V1，BSC 普通兑换通过 `QuoteEngine` static call 获取真实 quote；RouteFi common/base token 与 feeMode 直接复用 `common-tokens.ts` 唯一集合，当前为 `BNB / WBNB / USDT / USDC / USD1 / FIST`，后续增删常用代币无需维护第二份 RouteFi 配置；非法双非常用状态会受控停止询价并清理旧 quote，不再在 render/useMemo 抛出 `TOKEN_TO_TOKEN_NOT_ALLOWED`；seed 预询价保留用户输入前预热能力，但通过浏览器 idle 调度避免抢首屏；询价预估未返回且另一侧预估为空或 0 时，主交易按钮禁用并显示“正在寻找最优交易路径”，已有非 0 本地估算时保持正常提交流程；询价失败会清空可执行 quote/finalQuote，并把短错误文案显示到禁用的主交易按钮上，下方错误区不再重复展示；指定 token 可用 `scripts/verify-routefi-token-routes.mjs` 只读核对当前 RouteFi 买卖 quote，结果记录见 `docs/routefi-token-route-checks.md`；详见 `docs/routefi-onchain-integration.md`；route leg 的具体 venue、池地址和 V4 `poolId` 展示规则见 `docs/routefi-protocol-pool-display.md` |
| RouteFi Handler 合约 | `contracts/Handler.sol` 提供内部询价与调用方固定 Route 两个测税入口，并提供 owner-only `withdrawAllBNB()`。当前前端 selection init 先以 `feeMode=0` 取得买入 Route，再把 1–4 条连续 V2/V3 单池 legs 按逆序逐腿反转、调用 `hashRoute` 和 `quoteRouteExactInput` 准备 `feeMode=1` 卖出 Route；只有正反 Route 完整且逐腿互配时才调用 `simulateTokenTaxesWithRoutes`，准备失败直接显示 `unavailable`，不回退 Handler 内部独立选优。卖出 Route 会在 Handler 内按实际 token 余额重新询价，失败阶段只按 `TaxSimulationResult.statusBits` 解释。修复版 BSC Handler `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` 无需因多腿反向支持重新部署；LUCiC 单腿、KELL V3+V2 两腿和 USDT 零税均已通过只读回归。 |
| 本地估算 | 已实现输入时使用已确认报价做 UI-only 估算；RouteFi 界面预估展示值按方向做 0.8% 偏移，下方接收预估上浮、上方支付预估下调，不影响 quote、滑点保护和交易 calldata |
| 交易明细 | 已实现价格、滑点、手续费、最小接收/最大支付、兑换路径；Swap 自动滑点当前可用时，滑点值后显示“（自动）”，测税 `unavailable` 临时使用手动滑点时不显示该标识；RouteFi 多跳和 FourMeme / OpenFour / Flap 内盘协议已嵌入路径箭头，仅显示 DEX 图标；FSTSwap 和 OpenFour 已接入本地池图标，OpenFour 可按相邻 token 名称命中特定图标，未命中时回退 `fourmemev2.jpeg`；历史记录和链上交易 toast 中的 DEX 类型也复用同一图标展示；RouteFi route 有 `legs[]` 时可通过放大镜入口打开高级路线详情弹层查看 venue、pool/poolId、fee、hooks、adapter 和 route hash；BSC 非 base token 会显示 Handler `eth_call` 测税参考，不参与交易阻断 |
| 交易设置 | 已实现滑点上限、自定义输入、节省 Gas、默认交易速度（GWEI）、active wallet provider 默认 gas 查询、持久化和快捷编辑；Swap 页面滑点选项为 `自动 / 0.5% / 1% / 5% / 自定义`，自动模式使用当前方向测税结果 + 1% 作为实际滑点，只保存自动偏好，不覆盖手动滑点缓存；测税明确为 `unavailable` 时保留自动选中状态并提示临时使用手动滑点，税率恢复后自动恢复，无需用户重开开关；未连接钱包时 Swap 主按钮优先显示“请先连接钱包”并保持可点击连接；Liquidity 页面只显示 `0.5% / 1% / 5% / 自定义`；无已连接钱包冷启动不做 gas 预热 |
| 风险检测 | 已实现 GoPlus + Honeypot EVM 风险入口、盾牌状态、详情弹层、常用代币过滤；EVM 与 Solana 常用代币均不触发外部风险检测；风险弹层已统一为“单框税率表 + 固定检测项 + 右侧多检测源结果列”的对比表，有买入税/卖出税时先把所有检测方放在同一个税率框展示，再展示检测项矩阵；全部检测源都无数据的检测项会隐藏；EVM 展示 GoPlus 与 Honeypot，Honeypot 通过 `IsHoneypot` 映射 summary risk、honeypot result、模拟买卖税、转账税、开源/代理合约、holder sell failure / siphoned / high-tax wallets 等检测项；Solana 展示 RugCheck、GoPlus 与 JupShield，其中 `tokenSolanaSecurity2` 仅作为 RugCheck 请求失败时的同源 fallback，不作为独立检测源列；RugCheck full report 会映射 token 初始化、可转账、冻结权限、mint 权限、metadata mutable、transfer fee、permanent delegate、`risks[]` 描述和 `score_normalised`，JupShield 映射官方 `warning.type` 全量风险项，Solana 固定检测项已移除 RugCheck / GoPlus / JupShield 无数据来源的 tax、interest、external program、fee authority、balance mutable、revoke authority 等项目，并保留 20 项有来源检测清单，所有固定检测项均带问号 tooltip 解释；EVM 风险请求按 `chainId + token.address` 分别使用 GoPlus / Honeypot TTL cache 和同 key in-flight 去重，避免首屏 token 对象替换造成重复 API 调用 |
| 交易提交 | 普通兑换本地构造 `SwapExecutor` calldata；RouteFi Exact Input 固定使用 fresh quote 的 `swapExactInputWithRoute`，Exact Output 固定使用 `swapExactOutputWithRoute`。ERC20 allowance 不足时授权 `uint256.max`；approve receipt success 后废弃旧 payload 并 fresh quote，reverted 不写 allowance cache。`native <-> wrappedNative` 继续使用标准 WETH9 单笔交易。Swap 提交后按 hash/receipt 两阶段刷新余额并更新统一通知和历史；带 calldata 的 payload 若误带 `21000` gas 会丢弃该值重新估算；继续复用 gas 档位、区块浏览器、全局链上提示和 EIP-5792 批量路径 |
| RouteFi 提交门禁 | 每次提交无条件 fresh quote；final payload 使用当前钱包 provider fresh 检查 balance/allowance，并执行不带 gas/fee 的 `eth_call`。所有非批量 RouteFi swap 与 approve 使用设置弹层冻结 gasPrice、不预传 gasLimit 执行 `eth_estimateGas`，最终 gasLimit 为真实 estimate 的 120% 向上取整并检查 gas 资金；失败禁止发送。EIP-5792 原子批量仍由钱包管理整批 gas。RouteFi 使用同步 in-flight 锁。正式 `FST_SWAP` 仅 Exact Input 在最终 `userMinOut` 上把用户滑点额外增加 1000 bps且不展示到 UI；Exact Output 保留 fresh QuoteEngine 原始 `maxAmountIn`。 |
| 交易历史 | 已实现本地历史弹层，覆盖 Swap、授权、批量交易、流动性添加/撤出/领取/清理等链上请求和 hash 跳转；可识别的 DEX 类型显示为图标，非 DEX 文案回退文本 |
| EIP-5792 | 通用内盘/流动性批量行为保持不变；RouteFi allowance 不足分支在真正提交前 fresh 读取 atomic capability，只有 `supported/ready` 才发送 `[approve, swap]`。RouteFi calls 只含 `to/data/value`，不注入设置弹层 gas 档位或前端 120% gasLimit，整批 gas 由钱包管理；只有 `200 + atomic=true + 非空 receipts 全成功` 才记为 success。approve/batch 使用同一通知和历史 id，pending 按 chain + wallet 持久化并由独立 tracker 恢复，RPC 错误保持 pending，24 小时未知终态不伪造 failed，batch success 用终态 txHash 触发 post-tx refresh |
| RouteFi Handler 影响评估 | Handler 新源码只使用普通固定路线：内部询价入口调用 `quoteBestExactInput` 发现 Route 后执行 `swapExactInputWithRoute`；调用方 Route 入口买入使用预取 Route，卖出按实际余额对同一路线重新询价。Route 首尾校验把原生 `ZERO_ADDRESS` 与 WBNB 归一化后比较，相邻 legs 仍严格连续。Uniswap V2/V3 继续复用 `protocolType=0/1` 读取能力；用户交易 precheck/gas/EIP-5792/FST 边界不由 Handler 处理。 |
| RouteFi 提交验证 | 固定路线 mock E2E 已断言 `estimateGas=200000 -> gas=240000`、设置档位 gasPrice 和 EIP-5792 wallet-managed gas。首个新 ABI 候选 `0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10` 因 BNB/WBNB Route 边界误判未激活；修复版 `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` 已通过部署硬门禁并完成前端激活。Control Chrome 使用已连接 TokenPocket 的 BSC 标签页确认设置弹层无极速入口、Gas 档位与节省 Gas 保留、RouteFi 报价/路线详情/Handler 税率正常；提交经 fresh quote 与 gas 预检到达一次钱包确认后停止，未签名、未广播、未产生 hash。 |
| RouteFi common anchor 验证 | 2026-07-12 定向测试 `8 files / 136 tests`、全量检查 `174 files / 969 tests`、生产构建/日志/首屏资源门禁和 Playwright `21 tests` 全部通过。Control Chrome 在用户已连接钱包的 BSC 标签页验证：`USDT -> POWER` 把支付侧改为 BabyNeiro 后得到 `BabyNeiro -> BNB`；`BabyNeiro -> USDT` 把接收侧改为 POWER 后得到 `BNB -> POWER`；`USD1 -> FIST` 保持双 common token；控制台无 `TOKEN_TO_TOKEN_NOT_ALLOWED` 或其他 error。全程未点击提交或钱包确认，结束后恢复 `BNB -> USDT`。 |
| K 线 | 已实现 K 线弹层、输入/输出代币切换、坐标和价格展示；弹层点击后按需加载，数据源仅 GeckoTerminal，池子只由当前选择的两个 token 地址发现；未找到池子显示“暂未找到该交易对池子” |
| Solana Swap | 已实现 Solana 独立 runtime：Solana 注入钱包探测与连接/断开已覆盖 Phantom、Backpack、Solflare、TokenPocket、Trust Wallet、Coinbase Wallet、Bitget 和 generic injected fallback，检测优先使用 Wallet Standard/provider `name`（含 TokenPocket / TP Wallet / Bitget Wallet / Coinbase Wallet 等），再使用官方或既有兼容 namespace 与 flag，避免 TokenPocket 的 Phantom-compatible provider 被误展示为 Phantom；连接弹窗固定展示支持清单、钱包 logo 和简述，未检测钱包显示为不可点击；连接成功后 Header 钱包按钮和钱包详情均展示对应钱包 logo；支持刷新后 trusted wallet 自动恢复、钱包详情、显式断开后抑制 provider `connect` / `accountChanged` 事件回弹、Wallet Standard `accounts[]` 连接结果、`Uint8Array`/数组签名与 signed transaction bytes 归一化、`SOL / WSOL / USDT / USDC` 常用代币、自定义代币、按钱包/链记住最近选择的兑换币对并在缺失时回退 SOL/USDT、默认代币列表占位、base58 mint metadata 导入、native/SPL/Token2022 余额读取、muskcloud `solQuote` / `solSwap`、Jupiter Price v3 上下币 USD 估值、非 Token2022 `platformFeeBps=100` 与静态 feeAccount、Token2022 去平台费分支、SOL/wSOL wrap/unwrap、RugCheck / GoPlus / JupShield Solana 风险对比，`tokenSolanaSecurity2` 仅作为 RugCheck fallback、GeckoTerminal Solana K 线、routePlan 详情、Solscan 交易通知和按钱包隔离的 Solana 历史记录，Solscan logo 仅作为区块浏览器链接图标，Solana 链图标继续使用 `assets/chains/sol.svg`；WSOL -> SOL 解包当前通过关闭 WSOL ATA 完成，属于全额兑换动作，UI 会自动填入并锁定当前 WSOL 余额，同时显示全额兑换提示；自动滑点通过 muskcloud quote/swap 请求透传 `dynamicSlippage=true`，由服务侧返回/构造交易，不复用 EVM Handler 测税；Solana 上下币金额框 USD 估值来自 Jupiter Price v3，native SOL 在 API 边界按 WSOL 请求，15s TTL cache 和同 key in-flight 去重，失败时只隐藏 USD 文案并继续使用 quote `swapUsdValue` 兜底接收侧展示；Solana 价格影响已压缩到短百分比展示，优先费设置带说明 tooltip，提交时只传 muskcloud/Jupiter 支持的 `auto`、`medium`、`high`、`veryHigh` 优先费形态，交易明细路径只展示无底框、4px 间隔、靠右端水平对齐的代币符号和 SVG 箭头，不展示池子类型或合约地址；询价刷新时在接收输入框标签右侧 12px 处显示 shared `LoadingInline` 全局 loading；高级路线弹层中 token 流向同样使用对齐的代币符号和 SVG 箭头，并按可用字段展示 AMM、金额、手续费和占比；输入有效金额后 Solana quote 先 350ms debounce 首次询价，再通过全局刷新调度器按 1500ms 可见页周期自动刷新，且同 key in-flight 不叠加；首屏同钱包的自定义代币先恢复再读余额，恢复内容未变化时不重复触发余额 RPC，同 connection/wallet/token set 的余额读取有 1500ms 去重缓存，交易 submitted 和 success 后会强制绕过该缓存分别触发一次余额刷新，提交开始阶段不发 `submitting` 链上提示，主按钮 loading/disabled 加 ref guard 防重复提交，默认只扫标准 Token Program，只有 Token2022 token 存在时才额外扫 Token2022 Program；VersionedTransaction 提交优先走 `signTransaction` + `sendRawTransaction`，避免部分钱包把 v0 交易按 legacy `Transaction` 处理后报 `recentBlockhash required` 且不弹确认；UI 复用 shared Swap / token / settings / risk / chart / tx views，由 Solana adapter 映射 mint/signature 语义；Solana liquidity、EVM 测税、EVM approve/allowance 和 EVM 专属批量设置不纳入 v1 |
| 询价架构 | 已实现 `QuoteSource`、registry、`native-wrap` source、RouteFi Onchain source、Four/OpenFour/Flap lazy source；RouteFi source 使用 `QuoteEngine` static call，按 `protocolType` 输出每跳 DEX 标签，final quote 只构造固定 Route `SwapExecutor` 交易；FourMeme 支持 exactIn/exactOut，Flap 只支持 exactIn；内盘池子类型统一使用 Handler `detectTokenPoolTypes`，Handler 命中后才读取各内盘协议状态做募集币校正。 |
| 轮询 | 已实现全局刷新调度器；EVM SwapPage 高频 quote 与 Handler USD 现价已收敛为一个 `swap-refresh` scheduler 任务，询价/现价间隔均为 1500ms，默认跳过 in-flight；`approveReady`、`approvalPending`、`readyToSwap` 期间继续刷新 quote 与当前价，仅 `finalLoading`、`approving`、`batchSubmitting`、`swapSubmitting` 等实际构造或发送交易阶段暂停 quote；Solana Swap 输入有效金额后使用同一全局 scheduler 注册 `solana-swap-quote-refresh`，按 1500ms 可见页周期刷新 muskcloud quote，且同请求 key 不叠加 in-flight；Solana USD 估值在输入有效金额后请求 Jupiter Price v3，并用 `solana-swap-price-refresh` 按 15s 可见页周期刷新、同 key in-flight 去重，失败不阻塞 quote；dev/build 高频路径由 `selection-orchestrator` + mode init/amount-refresh direct aggregate3 编排：RouteFi amount-refresh 将正式 quote 与 Handler 当前价拆成两个独立单 item aggregate3，HTTP RPC 支持时通过一次 JSON-RPC Batch 发送两个顶层 `eth_call`，否则用 `Promise.allSettled`，避免共享单个 eth_call Gas；FourMeme/Flap/OpenFour amount-refresh 继续各自使用一次 mode aggregate3；Swap 当前 USD 现价无金额输入时只读缓存，不做 Handler 当前价轮询；selection 阶段使用一次 aggregate3 读取必要 Handler pool kind、余额和缺失 metadata，常用代币不进 detect；关闭“节省 Gas”时的主动授权预检使用 allowance readiness cache，缺失/failed/stale 才按 key 去重补读；默认 gas price 只在 active wallet provider 上下文中读取，无已连接钱包冷启动不做 gas 预热；交易 hash 返回和 receipt 确认后通过 1500ms debounce 合并为一次 `post-tx-refresh` aggregate3 刷新余额和可选当前价；成功提交 swap 后清空输入和过期 quote，不再补过期 quote 的 allowance / 内盘税率；K 线不参与 `swap-refresh`，只在弹层打开后请求 GeckoTerminal |
| 开发调试日志 | 已实现开发环境事件日志系统；通过 Vite `define` 注入 `__DEV_EVENT_LOG__`，业务日志调用点使用编译期分支包裹，开发环境默认输出全部 dev event，不支持运行时按 scope 过滤；当前覆盖 `timer`、`swap-refresh`、`multicall`、`value-multicall`、`rpc-selection`、`handler-tax`、`handler-price`、`quote`、`routefi-submit` 等 scope；全局 `logDevEvent` 支持 `debug/error` 级别，RouteFi Gas 预估失败使用 `console.error` 输出筛选后的 Error/cause 链和安全交易元数据，不记录 raw calldata / RPC request body / signed tx / error data；`check:prod-logs` 已串入 `pnpm run check`，确认 `[w-debug:`、`logDevEvent`、`console.debug`、`estimate-gas:error` 等调试标记不进入包 |
| 首屏性能 | 2026-07-14 移动端贴底全宽导航与弹层层级调整后的 fresh build：`App-*.js` 为 18.37KB min / 5.85KB gzip，入口 `index-*.js` 为 18.96KB min / 7.94KB gzip，`index-*.css` 为 59.62KB min / 11.55KB gzip；`EvmShell` 17.84KB min / 6.68KB gzip、`SwapPage` 64.76KB min / 20.75KB gzip、`SolanaShellEntry` 28.41KB min / 8.86KB gzip、`SolanaShell` 254.52KB min / 72.45KB gzip，均在各自硬上限内；EVM/Solana 共用的 `MobileBottomNav` chunk 为 5.76KB min / 2.35KB gzip，共用的 `TransactionRecordsPage` 独立路由 chunk 为 9.72KB min / 3.28KB gzip。EVM/Solana runtime、Solana SDK、muskcloud Solana endpoint、Jupiter Price v3、Solana 风险 runtime、交易历史读写、交易后刷新、Handler / 内盘 ABI、GoPlus / Honeypot 风险客户端、默认 QuoteSource registry 继续 runtime 化，`check:first-screen-runtime --strict` 与 `check:prod-logs` 已接入 `pnpm run check`；最近一次首屏测量仍为 2026-07-12 的 desktop FCP 132ms、mobile FCP 76ms、500ms 内 BSC RPC 为 0，本次未重新测量 FCP。完整当前构建与历史基线区分见 `docs/performance-budget.md`。 |
| 兼容性 | 已实现 BigInt 等运行时能力检测，不支持 Web3 必需能力的浏览器显示带品牌 Header 和语言入口的升级提示；入口 HTML 和 `browser-zoom` guard 锁定页面缩放，所有 JSX `<input>` 显式关闭浏览器输入历史/自动补全 |
| 流动性页面 | 已实现 `/liquidity` 懒加载、管理/添加双 tab、设置弹层入口、共享 DEX/费率/代币选择，以及 V2/V3 添加与管理基础流程；当前 BSC 流动性配置包含 Pancake V2/V3、FST、Uniswap V2/V3；V2/V3 池信息、V2 用户仓位、V3 显式 position 和 V3 owner scan 已改为 direct aggregate3 read plan，减少进入流动性页后的独立 `eth_call` 次数；V3 同一 pair + fee 下的多个 NFT 仓位会全部保留在 position 下拉中，选中单仓位刷新详情不会让列表收缩；页面编排已拆出表单状态、V3 range state、链上动作 handlers 和 `ManageLiquidityPanel`；V4 / Pancake Infinity 流动性管理已废弃并移除，不再保留配置、adapter、Bin 自动发现或 V4 仓位扫描代码；添加 tab 的表单和 V3 自动金额/TickMath 计算继续二级按需加载，撤出/领取操作卡在查到可管理仓位后再加载，避免拖慢流动性页首个 chunk；V3 添加流动性已改为简化流程，提供 `10% / 20% / 50% / 全区间 / 自定义(0,100]百分比输入 / 手动设置` 价格范围入口；右侧为 `输入金额` 区，价格可靠时显示带 `$` 前缀的总投入金额自动拆分，无可靠价格时隐藏总投入金额模块并保留双币数量输入；已有 V3 仓位支持在管理 tab 点击“继续添加流动性”，进入添加 tab 的 `新建仓位 / 追加已有仓位` 模式，追加模式锁定 NFT 的 token pair、fee 与 tick 区间并调用 `increaseLiquidity`；新池顶部展示“该 V3 池还未创建。”短提示，初始价格支持无边框“汇率分母”图标切换显示方向，“使用市价”按钮与 `初始价格` 子标题两端对齐，未输入初始价格时全部范围入口不可点；链上操作成功后会刷新池子、仓位和余额 |
| 流动性 DEX | 当前池子类型选择项显示 Pancake V2/V3、FST、Uniswap V2/V3；FST 的实际配置为 `fstswap-v2` 并复用 V2 adapter，原生 BNB 按 FST Router `WETH()` 映射到 `0x0efb5FD2402A0967B92551d6AF54De148504A115`；V4 / Pancake Infinity 流动性管理已明确放弃，后续不新增相关 adapter/config/UI/test，除非有新的独立计划推翻该决策 |

## 当前计划

| 文件 | 状态 |
| --- | --- |
| `docs/plans/2026-07-12-w-static-json-data-frontend-integration.md` | 核心实施完成，待归档；同源根相对 baseUrl、EVM/Solana 共用 Banner、BSC/Solana tokenLists、tokenRankings、严格校验、缓存和运行时接入均已落地 |
| `docs/plans/2026-07-12-w-token-ranking-navigation-and-records.md` | 已执行完成，待归档；榜单、导航图标、交易记录入口、详情和快捷购买均已落地，其中交易记录占位能力已由 2026-07-13 真实接口页计划替代 |
| `docs/plans/2026-07-13-w-transaction-records-page.md` | 已执行完成；当前钱包积分/排名、分页、跨生态连接入口、响应式样式和完整状态机均已落地，原始双行金额展示已由 2026-07-14 同时间戳分组计划替代 |
| `docs/plans/2026-07-14-transaction-record-timestamp-grouping.md` | 已执行完成；同时间戳单行分组、金额完整倒序、严格符号格式和项间换行已落地，接口与远端分页保持不变；全量自动化和 PC/移动端 Control Chrome 临时 fixture 验收通过 |
| `docs/plans/2026-07-13-w-token-ranking-compact-three-column-layout.md` | 已执行完成；榜单紧凑三列、右侧主栏组合及 PC/移动端响应式验收已完成 |
| `docs/plans/2026-07-13-w-token-ranking-summary-and-internal-badge.md` | 已执行完成；双行摘要、内盘角标、内容寻址测试样本、全量检查与 PC/移动端 Chrome 验收均已完成 |
| `docs/plans/2026-07-13-w-token-ranking-expand-hint.md` | 已执行完成；摘要空白归一化、PC“...展开”提示、全量检查与 PC/移动端 Chrome 验收均已完成 |
| `docs/plans/2026-07-13-w-token-ranking-detail-information-cards.md` | 已执行完成；无标题详情弹层、统一信息框、五类 48px 图标、跳转/复制交互和介绍背景框均已完成，并通过全量检查与 PC/移动端 Chrome 验收 |
| `docs/plans/2026-07-13-token-ranking-detail-icon-and-qq-link.md` | 已执行完成；详情图标有效内容尺寸已归一，QQ 群桌面/移动协议跳转已接入，并通过 TDD、全量检查与 Chrome 验收 |
| `docs/plans/2026-07-13-w-token-ranking-detail-dialog-polish.md` | 已执行完成；详情状态改为左上角角标，外跳图标移入右侧操作区，移动地址字号、分隔线和介绍层级完成精修并通过 PC/移动端验收 |
| `docs/plans/2026-07-14-w-token-ranking-detail-header-layout.md` | 已执行完成；头像、两行币符和关闭按钮合并到标题栏，待开盘/预售颜色分离，分割线透明化并移除介绍标题 |

## 归档计划入口

| 目录 | 用途 |
| --- | --- |
| `docs/plans/archive/completed/` | 已执行或已完成计划；仅作历史追溯和实现细节参考，不作为当前待办 |
| `docs/plans/archive/deprecated/` | 已废弃计划；当前不允许按这些计划恢复功能，除非有新的明确计划推翻现有边界 |
| `docs/archive/` | 原始参考和临时排查材料归档；当前开发不应优先读取这些文件 |

## 待完成事项

| 模块 | 待做内容 |
| --- | --- |
| 静态 JSON 生产发布 | 开发测试源为同源 `/testResources`；全局 Banner、BSC `56` 与 Solana `-1` tokenLists/tokenRankings 的前端接入均已完成。生产环境仍由部署方配置 `VITE_STATIC_DATA_BASE_URL`，并等待后端按正式交付文档发布数据资源 |
| 多链网络选择恢复 | 当前全局网络选择配置只开放 BSC EVM 与 Solana 入口，后续恢复 Ethereum/Base/XLayer 等入口前需确认 RouteFi 或对应 source 可用性，并统一扩展 `src/config/networks.ts` |
| 默认交易速度链级配置 | 当前已落统一 fallback 档位，后续补不同链最低/标准/快速/即时建议值，详见 `docs/todo.md` |

## 文档保留规则

| 文档 | 用途 |
| --- | --- |
| `docs/README.md` | 文档入口，列出当前有效文档、计划归档目录和维护规则 |
| `docs/project-status.md` | 当前项目状态总览 |
| `docs/project-rules.md` | 项目级规则，记录 `W` 内部命名空间、MuskSwap 对外展示、前端+Handler 范围、流动性 V4 废弃和报价边界 |
| `docs/backend-integration-check.md` | 当前前端直连链上和旧后端接口弃用边界说明 |
| `docs/backend/static-json-data-backend-integration.md` | 提供给后端的正式规范：统一主 Manifest、多链 tokenLists、分链 tokenRankings、全局 banners、SHA-256、S3 API 条件发布和局部回滚契约 |
| `docs/routefi-onchain-integration.md` | 当前最新 RouteFi Onchain V1 Pure Onchain 询价与交易接入规范，整理自 `docs/archive/reference/routefi-v1-pure-onchain-frontend-handoff-static.html` |
| `docs/routefi-protocol-pool-display.md` | RouteFi `route.legs[]` 协议、venue、池地址、V4 `poolId` 与高级展示规则 |
| `docs/routefi-token-route-checks.md` | 指定 BSC token 的 RouteFi 只读报价核对报告；用于排查当前 QuoteEngine 买卖方向是否有可用 route |
| `docs/performance-budget.md` | 当前构建体积和首屏性能预算 |
| `docs/frontend-reuse-guide.md` | 前端共享组件、hooks、工具方法复用索引，新页面/新功能开发前优先查阅 |
| `docs/todo.md` | 暂不适合立即执行但需要保留上下文的 TODO 备忘 |
| `docs/plans/README.md` | 计划文件索引 |
| `docs/archive/reference/ca.html` | RouteFi Onchain CA 原始参考文档；其中后台扫块/注册等描述属于外部 RouteFi 参考，不是本项目生产后端部署范围 |
| `docs/archive/reference/routefi-v1-pure-onchain-frontend-handoff-static.html` | RouteFi V1 Pure Onchain 静态 handoff 原始参考；仅归档保留，当前有效实现和地址配置以代码、`docs/routefi-onchain-integration.md`、`contracts/README.md` 为准 |
| `docs/archive/reference/routefi-v1-frontend-univ2-univ3-and-submit-fix.html` | RouteFi Uniswap V2/V3 venue、提交预检、FST 与 EIP-5792 补充 handoff；仅归档保留，当前规范以两份 RouteFi 有效文档为准 |
| `docs/archive/temporary/temp-dev-event-timer-aggregate3.md` | 已归档临时数据：timer / aggregate3 / aggregate3Value dev event 排查表，不作为当前规则 |
| `docs/plans/archive/completed/2026-06-29-w-performance-rpc-structure-follow-up.md` | 已执行：Swap 首屏依赖收敛、Liquidity aggregate3 read plan、LiquidityPage 编排拆分、CSS 分层和旧兼容误导性注释清理 |
| `docs/plans/archive/completed/2026-07-08-w-routefi-v1-pure-onchain-upgrade.md` | 已执行：RouteFi V1 Pure Onchain 新 `QuoteEngine` / `SwapExecutor` / approval spender、`protocolType=5` Native Bridge 兼容和新版 Handler `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` 已接入并验证 |
| `docs/plans/archive/completed/2026-06-29-w-first-screen-abi-runtime-trim.md` | 已执行：首屏 runtime 边界扫描 strict 化，Handler / FourMeme / OpenFour / Flap ABI 按调用路径拆分，默认 QuoteSource registry runtime 化，Swap helper 宽入口拆分并移除 |
| `docs/plans/archive/completed/2026-06-30-w-first-screen-final-trim.md` | 已执行：交易历史读写、交易后刷新和 gas-speed 格式化从首屏静态依赖中移出，App chunk 达到 114.17KB gzip，首屏 500ms BSC RPC 保持 0 |
| `docs/plans/archive/completed/2026-07-03-w-first-screen-resource-boundary-and-ecosystem-loading.md` | 已执行：修复资源级首屏下载 `evm-viem` / `evm-runtime` 的问题，补齐 Vite/Rollup chunk 边界断言，并记录 EVM / Solana 生态包加载预算 |
| `docs/plans/archive/completed/2026-06-30-w-geckoterminal-kline-rework.md` | 已执行：K 线弹层保持按需加载，数据源改为 GeckoTerminal-only，基于当前选择 token 地址发现池子和读取 OHLCV，移除 RouteFi/MuskSwap K 线依赖 |
| `docs/plans/archive/completed/2026-06-23-w-routefi-price-handler-contract.md` | RouteFi Handler 合约执行计划和验收记录 |
| `docs/plans/archive/completed/2026-06-25-w-swap-refresh-performance.md` | Swap 刷新性能、Multicall3 与 tax UI 方案 |
| `docs/plans/archive/completed/2026-06-19-w-routefi-onchain-ca-migration.md` | RouteFi Onchain CA 全面替换旧 Java API 的执行计划 |
| `docs/plans/archive/completed/2026-06-19-w-route-path-protocol-arrows.md` | 兑换路径协议箭头展示执行计划 |
| `docs/plans/archive/completed/2026-06-20-w-native-wrap-unwrap.md` | 原生主币与 wrapped native 直接互转绕过 RouteFi 的执行计划 |
| `docs/plans/archive/completed/2026-06-20-w-routefi-advanced-route-details.md` | RouteFi 高级路线详情执行计划 |
| `docs/plans/archive/completed/2026-06-22-w-quote-error-submit-block.md` | 询价错误禁用主交易按钮执行计划 |
| `docs/plans/archive/completed/2026-06-17-w-simple-v3-liquidity-add.md` | V3 添加流动性简化流程执行计划 |
| `docs/plans/archive/completed/2026-06-26-w-v3-increase-existing-position.md` | 已执行：继续添加到已有 V3 仓位执行计划 |
| `docs/plans/archive/completed/2026-06-27-w-src-structure-cleanup.md` | 已执行：`src` 分层迁移、Swap/Liquidity feature 边界、单测移出 `src`、SwapPage 低风险模块抽离；selection / swap-refresh / mode-init / submit 的进一步 hook 化需后续单独计划 |
| `docs/plans/archive/completed/2026-06-27-w-wallet-rpc-binance-dapp-boundary.md` | 已执行：钱包 provider 与内置 RPC 读取边界分离，active wallet provider 仅用于连接/签名/交易/gas，普通读取走统一内置 RPC runtime；Binance DApp Browser 使用官方 `window.binancew3w.ethereum` |
| `docs/plans/archive/completed/2026-06-27-w-i18n-english-key-lazy-locale.md` | 已执行：英文展示文案即 key，无 `en-US` 语言包，非英文语言包空闲后按需加载，首次启动仍读取 `navigator.language` |
| `docs/plans/archive/completed/2026-06-27-w-swap-first-screen-runtime-code-splitting.md` | 已执行：Swap 提交、Handler tax、selection orchestrator、swap-refresh runtime 和 helper 依赖岛已拆分；后续钱包/RPC runtime 与流动性 CSS 继续拆分后，App chunk 当前为 121.15KB gzip |
| `docs/plans/archive/completed/2026-06-28-w-auto-slippage-from-tax.md` | 已执行：Swap 自动滑点模式，使用当前方向测税结果 + 1% 作为实际滑点，只保存自动开关，不写回手动滑点缓存；Liquidity 不显示自动 |
| `docs/plans/archive/deprecated/2026-06-18-w-v4-position-auto-discovery.md` | 已废弃归档：V4 流动性仓位自动发现历史记录，当前代码已移除，不作为有效计划 |
| `docs/plans/archive/completed/2026-06-16-w-openfour-internal-swap.md` | OpenFour 内盘独立接入执行记录 |
| `docs/plans/archive/completed/2026-06-05-w-four-flap-full-trade.md` | Four/Flap 内盘核心交易与边界状态计划 |
| `docs/plans/archive/completed/2026-06-05-w-liquidity-pair-management.md` | 流动性页面与 adapter 长期计划 |
| `docs/plans/archive/completed/2026-06-09-w-gas-speed-settings.md` | 默认交易速度设置执行记录 |
| `docs/plans/archive/completed/2026-06-08-w-liquidity-tabs-add-manage.md` | 流动性双 tab 重构执行记录 |
| `docs/plans/archive/completed/2026-06-10-w-chain-tx-feedback-and-history.md` | 链上交易反馈、流动性刷新和历史记录升级计划 |
| `docs/plans/archive/completed/2026-06-10-w-gas-saving-batch-setting.md` | 节省 Gas / EIP-5792 批量交易设置执行记录 |
| `docs/plans/archive/completed/2026-06-10-w-v3-liquidity-auto-amounts.md` | V3 添加流动性总金额和双币数量自动联动执行记录 |
| `docs/plans/archive/completed/2026-06-10-w-v3-liquidity-price-range-ui.md` | V3 添加流动性价格区间编辑器计划 |

过时的一次性验收报告和旧 V1 checklist 不再保留，避免后续开发误用旧要求。
