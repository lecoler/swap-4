# W Project Rules

更新时间：2026-08-01

本文档记录 W 项目的长期边界规则。后续新增计划、代码或文档前，应先检查本文档，避免恢复已废弃方向或重新引入旧命名。

## 固定规则

- `.env` 文件安全边界：开发者、AI 代理及诊断/审查工具不得打开、读取、搜索、打印、复制、上传或将仓库内任何 `.env`、`.env.*` 及子目录环境文件（包括 `ca/*/.env`）的内容带入终端输出、日志、截图或模型上下文；禁止以调试、验证、构建或排障为由获取其中的私钥、助记词、Token、RPC 密钥等秘密。仅允许检查文件是否存在，以及由 Vite、Node 或既有业务脚本在不回显具体值的前提下按运行时机制加载。配置排查只能依据不含秘密的 `.env.example`、文档、代码中的变量名或用户提供的脱敏状态；不得要求用户粘贴秘密值。`.env.example` 必须只保留占位符，禁止写入真实凭据。
- `W` 是本项目固定的内部命名空间。当前网站标题、favicon、Header Logo 和对外展示名称为 `MuskSwap`；代码命名空间、localStorage key、项目文档、测试样例和内部文案默认继续使用 `W` / `w`，不回退到 `momo` / `momoswap`，也不为旧命名保留兼容迁移。
- 项目当前范围是静态前端加 BSC `ca/bsc/Handler.sol`、Base `ca/base/Handler.sol`、Ethereum
  `ca/ethereum/Handler.sol`、Arbitrum `ca/arbitrum/Handler.sol`、PGP
  `ca/pgp/Handler.sol` 与 X Layer `ca/xlayer/Handler.sol` 合约。BSC V2 子币计划已完成
  现有源码到 `ca/bsc/Handler.sol` 的无行为迁移，并新增独立候选
  `ca/bsc/V2RoutingHandler.sol`；候选部署和前端接入仍未完成。BSC 已使用单一 Remix Workspace，两个
  合约同级、独立部署，Remix artifacts 保持自动平铺；不要规划生产后端部署或前端依赖的
  后端报价/签名服务。
- 当前生产网络范围为 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 与 Solana，EVM 运行时保留 BSC Mainnet（56）、Base Mainnet（8453）、Ethereum Mainnet（1）、Arbitrum One（42161）、PGP（860621）和 X Layer（196）。已启用链的 Handler、生产 Descriptor、Typed Registry 和链级 Profile 以 [`project-status.md`](project-status.md) 的最新状态为准。X Layer 已按计划原子加入 descriptor、生产 RPC、Registration、Registry 和网络入口，不存在隐藏配置、禁用 Registration 或额外“隐藏链”开关。其他链没有新的明确产品计划时不得恢复隐藏配置或入口。无历史偏好时 BSC 仍是默认 EVM 链。
- 用户明确要求新增 EVM 主网时，必须按 `docs/evm-chain-integration-standard.md` 以 Base/Ethereum 的 internal-anchor Handler 候选架构接入：共享现有 EVM 页面、状态机和标准 V2/V3 Adapter，链级事实只进入最小 descriptor、动态 Registry、Feature Profile、RPC JSON、本地资产与 `ca/<chain>` Handler。Handler 未由用户部署并通过 checksum、bytecode、owner、非代理、Oracle/Sequencer、内部锚定寻路、quote-estimate 回退和固定路线测税只读验收前，不得把新链加入生产可选 Registry，不得使用零地址或临时 Handler 占位；部署、充值和真实交易仍需用户逐次明确确认。
- 已连接 EVM 钱包与项目链不一致时必须主动打开统一网络选择弹层，但用户关闭后不得在同一账户、钱包链和项目链上下文中反复弹出。Swap 主交易按钮必须在“连接钱包”同一前置判断层禁用并显示“网络不一致”，不得进入提交会话或拉起钱包请求；Header 和不受支持的当前钱包链统一使用三角感叹号。不受支持链优先显示钱包提供的名称，其次使用本地常用 Chain ID 映射，仍未知时显示 `???`，不得因此把该链加入项目支持范围。
- 站点可能部署到多个且不固定的域名。当前只维护域名无关的 title、description 与 robots，不写死 canonical、sitemap 或包含站点 URL 的 JSON-LD；只有确定主域名或部署系统能按目标域名生成 SEO 文件时再启用。
- 生产产物固定部署在每个域名的根路径 `/`，Vite `base` 必须保持 `/`；Web 服务器必须把 `/swap`、`/liquidity`、`/transactions` 及尾斜杠形式统一回退到根目录 `index.html`。不得改回相对 `./` 资源路径，也不得在没有新部署计划时把同一产物挂到子目录。
- 普通 Swap 的最优报价交由 RouteFi / Handler 合约能力处理；前端不做多源最优报价竞价。
   EVM Token List 中显式带 `v2Routing` 的子币是唯一例外候选：当前链配置并部署的新
   V2 Routing Handler 使用 `v2Routing.routerAddress`。前端把“当前链常用代币 +
   `v2Routing.additionalBaseAddresses`”合并，去除零地址、端点和重复地址，作为单一
   `baseTokens` 传入；Handler 信任该数组，不接收 `childToken`/来源分组、不再次去重，
   也不设置 Base 或候选数量硬上限。它完整沿用 3.0 的 direct、单 Base、双 Base 候选和
   50 BPS 少 hop 优先规则，使用原始 `amountOut / amountIn` 分数做 full-precision 比较，
   寻找最多 3 个池跳的 V2 path；异常超大输入或 Router 耗尽整次 Gas 时允许只读 RPC 原样
   OOG。已有 path 后由独立 `quoteV2Path` 按方向调用 `getAmountsOut/getAmountsIn` 刷新
   amounts 和保护值，不重新寻路；路径发现、固定 path 活跃刷新、latest-wins 与暂停节奏
   完整沿用 RouteFi。钱包随后直接向
   同一 Router 授权并提交 Exact Input 或 Exact Output 交易；不得为该来源构造 RouteFi Route、Leg、
   `V2_LIKE`、Adapter、VenueKey 或 `routeHash`，也不得调用 RouteFi QuoteEngine 或
   SwapExecutor。`v2Routing` 可出现在任意 EVM 链，不能由前端 parser 按 BSC 写死；实际
   是否启用由当前链 `handlerProfile.v2RoutingHandler` 的已部署地址和该 Handler 的返回状态
   决定。BSC 当前仅登记为 `planned`，不得使用现有旧 Handler 地址或零地址冒充支持。本文
   首版三个方法的 `abiVersion` 固定为 `v2-routing-v1`，不兼容 ABI 变化必须提升版本并发布
   新地址。
   `evm-v2-child` 必须作为独立 SwapMode，固定排在 Native Wrap 与当前链内盘之后、
   RouteFi 之前；其他普通 Swap 仍遵守 RouteFi 规则。Router 地址只能来自当前 Token List
   revision，同一地址必须贯穿 quote/allowance/Gas estimate/transaction。该模式私有的
   `executionSlippageBps` 固定为“UI 当前显示滑点 + 100 BPS”：自动滑点现有 100 BPS 继续
   显示在 UI，进入该模式后确认再次叠加 100 BPS；RouteFi、内盘、Native Wrap、Liquidity
   和其他来源不得套用该私有执行缓冲。deadline 统一复用 EVM
   `EVM_SWAP_TRANSACTION_POLICY`，当前默认值为 1200 秒（20 分钟），不得复用询价
   freshness，也不增加 V2 私有配置。第一版 Exact Input 使用
   `SupportingFeeOnTransferTokens` 方法族，Exact Output
   使用标准 V2 Exact Output 方法族。关闭“节省 Gas”时，两者都必须在 allowance 满足后
   通过当前 calldata 的 Gas 预估；开启“节省 Gas”且 EIP-5792 批次包含授权动作时，由钱包
   管理整批模拟/估算，前端不得对尚未获得 allowance 的独立 swap 做必然失败的预估。
   `evm-v2-child` 全部 path 失败或 Handler 返回 `NO_LIQUIDITY` 时不得回退 RouteFi，UI
   固定显示“此交易暂无流动性”。该模式必须复用 RouteFi 当前使用的 `QuoteDetails`、
   `SwapTradeDetailsView`、`RoutePath`、展开交互和样式，不得创建 V2 专属交易详情面板；
   V2 专用 Router/path/method/保护值/value 进入以 `sourceId` 判别的
   `V2ChildQuoteDetails`，展示组件只消费公共 view model。页面会话内的 V2 数据按
   route-search、quote-snapshot、executable、token-usd-price 四层身份隔离；交易 route
   identity 必须包含 nativeIn/nativeOut，Native 与 wrapped ERC-20 不能因规范化后地址相同
   而复用 method/value/allowance/executable；Route、原始
   QuoteRate 和 display-only 本地 estimate 使用新的 `w.swapCache.v2`
   IndexedDB/LRU/30天清理基线，首次启用不读取、不迁移旧 `w.swapCache.v1`，RouteFi 与
   V2 都从空缓存开始。`w.swapCache.v2` 必须由单一共享数据库模块打开和升级，并隔离
   object store `routefi`/record `routes` 与 object store `v2-child`/record `routes`；
   RouteFi/V2 cache 不得各自竞争 `indexedDB.open` 或 schema 升级；两个 store 各自维护
   64/单链32条配额、record schema、revision 和 writer queue，不共享 entry 预算或互相
   淘汰。此后的版本升级必须保留兼容数据、处理多标签页
   `versionchange/blocked`，失败回退当前会话内存，不得清空或重建新基线数据库。缓存数据
   不得生成保护值、授权金额、calldata 或 executable。最终 calldata、
   deadline、签名请求和钱包交易不得作为可复用报价缓存。BSC V2 Token/USD 现价在合约内
   固定 canonical WBNB 与已验收 BNB/USD Feed，价格请求不得传入或覆盖 wrapped native；
   Oracle 必须校验精确 returndata、正 answer、非零 roundId/updatedAt、
   `answeredInRound >= roundId`、updatedAt 不晚于当前区块且 3600 秒内有效，并安全归一化
   为非零 X18，任一失败返回 `ORACLE_UNAVAILABLE`；
   前端从同一基本代币组排除 canonical WBNB 和 target 后传入带 decimals 的价格 Base；
   Handler 把固定 10 USD 换算为 WBNB 探测量，在同一 Base 图中选择路径，再读取
   获胜路径 Factory/Pair reserves 计算零冲击比例；10 USD 到 WBNB 原始数量必须向下取整，
   结果为零或算术失败返回 `ARITHMETIC_ERROR` 且不得调用 Router；所有价格请求的 Router
   必须非零且有 runtime，非 canonical WBNB target 还必须验证 `router.WETH()`；canonical
   WBNB 直接返回 BNB/USD Oracle 价格与单元素 path，不调用 `WETH()`/Factory/Pair，非 OK
   结果 path 为空。不得扫描 Factory 自动发现
   Base，也不得把用户交易金额或交易 path 用作价格前提。该价格只用于 UI，继续使用现有 60 秒
   TTL 会话内存缓存与 RouteFi/Handler 的有效金额下首轮立即读取、页面可见时链级周期
   刷新、无有效金额不请求、in-flight 去重、latest-wins 和失败静默规则，不写入
   IndexedDB。所有
   Router/Factory/Pair/Oracle 读取必须先检查精确 returndata 长度再有限复制；两个 status
   enum 都以 `UNSET=0` 作为不得正常返回的零值哨兵，前端收到时按 ABI/Handler 异常处理；
   路由状态包含 `AMOUNT_TOO_SMALL` 与 `ARITHMETIC_ERROR`，无效 swap method 使用 `NONE`。新合约 runtime
   必须低于 EIP-170 的 24,576 bytes 硬上限，超过 23,500 bytes 项目预警线即停止发布并
   评估拆分。Handler 现有池识别、现价、RouteFi 测税、权限和提款方法必须保持 ABI 与行为
   不变。三个 V2 Handler 方法必须分别使用 direct `eth_call + batch:false`，不得进入
   Multicall 或 JSON-RPC Batch；交易 quote 与 Token/USD 价格为独立调度任务。可恢复
   RPC/节点故障按共享 endpoint 策略有限切换，确定性 revert 与结构化 status 不换节点；
   route-quote 与 price 能力冷却互不影响，也不得影响余额/metadata 等普通读取。
- Swap 金额输入应在受控输入阶段移除整数部分多余前导零，例如 `00000.1` 立即规范化为 `0.1`；必须保留 `0.`、小数末尾零等仍可继续编辑的合法中间态，并继续按代币精度限制小数位数。
- RouteFi 用户交易只允许先询价再按固定 Route 提交；`QuoteEngine.quoteBest*` 仅用于路线发现，前端和 Handler 均不得恢复 `SwapExecutor` 的链上重选路线提交入口。
- 新版 RouteFi Handler 不得在 runtime 内固化任何 RouteFi 合约地址。现价方法由前端显式传入 `QuoteEngine`；测税方法由前端按同一个 `RouteFiContracts` 参数传入 `QuoteEngine` 与 `SwapExecutor`。Handler 必须拒绝零地址和无 runtime code 地址。更换 Handler 时必须把地址、ABI、调用参数与测税缓存版本原子切换，不增加新旧 RouteFi 配置不一致时临时停用 Handler 的过渡功能。
- 每条 EVM 链的 RouteFi base token 必须直接复用 `src/ecosystems/evm/domains/tokens/common-tokens.ts`：BSC 当前为 `BNB / WBNB / ETH / USDT / USDC / USD1 / FIST`，Base 为 `ETH / WETH / USDC / EURC`，Ethereum 为 `ETH / WETH / USDC / USDT / DAI`，Arbitrum One 为 `ETH / WETH / USDC / USD₮0 / DAI`，PGP 为 `PGA / WPGA / FIST / BTCD`，X Layer 为 `OKB / WOKB / USDC / WETH`；不得在 RouteFi config、feeMode、UI 或文档中维护第二份地址/符号列表。后续调整常用代币时，选币约束、feeMode 和 RouteFi base 判断必须自动同步。
- RouteFi 的 0.8% UI-only 预估偏移只用于至少一侧为非常用代币的兑换；两侧均为 common token 时必须展示链上原始预估值。该判断同样复用 `common-tokens.ts`，不得维护第二份豁免列表。
- EVM Swap 用户主动选币后必须至少保留一侧当前链常用代币；若新选择导致两侧均为非常用代币，保留用户刚选中的代币，并把另一侧重置为当前链默认主币。历史非法缓存按链回退：BSC 为 `BNB -> USDT`，Base 与 Ethereum 为 `ETH -> USDC`；内盘识别后的实际募集币校正不受该 RouteFi 选币约束覆盖。
- EVM Swap 恢复历史币对时，如果任一缓存代币尚未出现在首批本地 token registry，必须等待 cached token list 合并后再判断和持久化；等待期间不得用临时 `BNB -> USDT` 覆盖原缓存。没有历史缓存、缓存币对已可解析或用户已主动改选时不受此门禁影响。
- EVM Swap 有有效金额时，提交会话的 `waitingDependencies`、`approveReady`、`approvalPending`、`swapReady` 都必须继续周期刷新 quote 与 Handler 当前价；只有 `buildingTransaction`、`approving`、`batchSubmitting`、`swapSubmitting` 等正在认领执行快照、构造或发送交易的阶段可以暂停 quote。Handler 当前价不得因 quote 门禁被连带永久暂停。
- RouteFi quote 与 Handler 当前价必须使用两个独立调度任务和两个独立 direct `eth_call`，两条调用都必须显式设置 viem `batch: false`，不得在应用层或 viem 客户端层重新放入 Multicall3，也不得合成 JSON-RPC Batch。RouteFi quote 对空 revert、GasCap/out-of-gas、超时、限流、网络或节点状态异常必须在同一次询价内按测速顺序串行切换 endpoint；成功节点只对此前失败节点写 RouteFi 能力级冷却，不得影响其余额/metadata 等普通读取，并且备用节点返回的当前上下文成功报价必须继续进入 preview、executable snapshot 与被动侧金额，不能只更新 Route 缓存；有非空 revert data 的确定性合约错误和已解码的 `quote.ok=false` 业务结果不得换节点；全部节点同类失败时不得冷却全部节点。`RpcRequestError`、`HttpRequestError` 和通用 `RPC Request failed` 在没有非空 revert data 时必须作为可恢复节点异常，保留已有估算并继续切换/重试；面向用户的错误只显示本地化短提示，不得暴露完整 RPC URL、请求体或 calldata。BSC Handler 对 RouteFi 代币返回零价时，使用 BNB Chainlink USD 价与 direct QuoteEngine 候补。Base/Ethereum internal-anchor Handler 由前端传入当前链 QuoteEngine 与 token 列表，合约不得内部维护任何 RouteFi 地址；Handler 以约 10 美元等值 WETH 独立执行 `quoteBestExactInput(WETH -> token)`，优先用完整 Route 的 V2/V3 pool spot 与 ETH/USD Oracle 计算，任一 leg 暂无 spot reader 或池读取失败但 Quote 成功时使用 `amountIn/amountOut` 返回 `QUOTE_ESTIMATE` 近似展示价。Quote 只负责发现现价路线和提供回退估值，不得把当前用户交易 Route、方向或金额作为现价前提，也不得用 spot/quote 偏差拒绝已有正价格。生产 Profile 必须使用 internal-anchor ABI、v2 schema 与对应新地址，禁止新旧 ABI 和地址交叉调用。逐项 Quote、Oracle/Sequencer、代币精度或路线结构不可用只保留既有候补，不得阻断报价或交易。存在有效输入金额时 quote 与 Handler 当前价周期均按 `floor(expectedBlockTimeMs / 0.3)` 计算（BSC 1500ms、Base 6666ms、Ethereum 40000ms），通用代币价格和交易后刷新复用同一链级周期；各任务独立执行、失败隔离并按 in-flight 防重入。冷币对输入 burst 的首个有效金额允许立即触发一次 leading quote，后续编辑与已有 Rate 的热输入保持100ms trailing debounce，不得重启或额外触发当前价任务。无有效金额时不发周期 RouteFi quote 或 Handler 当前价请求。
- RouteFi 有有效输入金额后，交易详情必须立即固定展示价格、滑点、税率、当前方向限额（Exact Input 为最小接收、Exact Output 为最大支付）和兑换路径；缺失且仍在请求的数据原位显示 loading，请求结束仍不可用时显示 `--`，已有缓存/本地估算不得被 loading 覆盖。税率无结果时仍固定展示“买-/卖-/转-”，查询中在其后显示 loading；兑换路径 loading 必须与其他值一样右对齐。已废弃的独立“DEX 类型”行不得恢复，协议只通过兑换路径箭头 badge 与无障碍提示表达；Native Wrap 和内盘详情继续按各自适用字段展示。
- 普通 Swap 的 `quoteBestExactInput/quoteBestExactOutput` 只用于后台路径发现：首屏最终币对恢复、切币/换向、quoteSide/context 变化时执行一次；有效金额变化后 100ms 另行触发一次，并以该次触发为锚点每 30 秒刷新一次。30 秒任务只在 RouteFi、页面可见、金额有效且未处于 final/approve/batch/swap 构造或发送阶段时启用。已有 Route 后，金额变化与链级活跃报价周期（`floor(expectedBlockTimeMs / 0.3)`）仍必须调用方向匹配的 `quoteRouteExactInput/quoteRouteExactOutput`，不得等待后台 `quoteBest*`。所有路径发现入口统一进入按 Route context 唯一的 latest-wins 协调器，并显式区分 Seed 与用户金额优先级：同金额且同优先级共享 in-flight；用户金额高于 Seed，Seed 在飞行时用户请求必须立即开始，迟到 Seed 不得写入 Route、显示报价或 executable snapshot；用户请求执行中不得启动 Seed；同优先级的不同金额最多保留一个最新 pending，旧请求不得覆盖新状态。Exact Input/Output 完全隔离，固定 Route 返回必须校验 `ok`、非空 legs 和相同 routeHash；transport failure 保留 Route，确定性失效才删除并重发现。原始执行价格跨 100 bps 档位仍可提前触发同一协调器，不能另建并发请求。
- Route、QuoteRate 和执行质量 baseline 统一保存在 IndexedDB `w.swapCache.v2` 的 `routefi/routes` 单记录中，并 hydrate 为全局最多 64、单链最多 32 条的内存 LRU；首次启用 `v2` 时不读取、不迁移旧 `w.swapCache.v1`，从空缓存开始。`v2` 建立后必须对后续版本执行向前兼容升级，保留兼容 store/record，处理多标签页 `versionchange/blocked`，失败回退当前会话内存。不设置 freshness TTL，按 chain、方向、Exact Input/Output、feeMode、slippage、fee config 和 QuoteEngine identity 隔离。首次探测 BigInt structured clone，mutation 经 revision + 单 writer queue 串行写入；连续 30 天未访问、schema/config/Route/hash/BigInt 无效的数据及时清理。
- 持久化 QuoteRate 和本地 estimate 只用于即时显示，继续保留非常用代币 0.8% UI-only 偏移；它们永远不得生成 executable key、amountOutMin、final calldata 或直接广播交易。切币时必须清空旧币对 preview、executable key 和被动侧金额，但保留用户主动输入；有有效金额时，新币对 display QuoteRate 缓存读取必须立即启动，不得进入 selection idle/链上读取调度队列。chain、币对方向、Exact Input/Output、feeMode、fee config 和 QuoteEngine identity 匹配时可在 pool 检测完成前按保留金额自动恢复仅展示的本地 estimate，且连续切换两个同为持久化来源的历史币对时必须按 QuoteRate 实例变化重新计算，不能只监听相同的来源标识；selection 确认进入内盘时必须立即清除。自动滑点在切币后短暂回退到第三方值时，display Rate 允许跨 slippage 复用最近 baseline；Route 执行、正式报价和 executable snapshot 仍必须按有效滑点严格隔离。成功且上下文匹配的 `quoteBest*`/`quoteRoute*` 可生成内存 executable snapshot；展示报价 freshness 取链级活跃报价周期的 2 倍（`2 × floor(expectedBlockTimeMs / 0.3)`，BSC 3000ms、Base 13332ms、Ethereum 80000ms），只控制后台刷新，不得因到期禁用交易。点击可认领最近一次同上下文成功 snapshot 并冻结本次 Route，由 `eth_estimateGas` 校验当前链上可执行性；提交前必须用当前 render 的 chain、币对、方向、用户主动金额、有效滑点、fee mode/config 重新派生期望 quote key，并同时校验 current/executable/result key，禁止把税率或滑点更新前的 snapshot 送入 Gas 估算。金额、币对、方向或钱包上下文变化后仍必须等待对应的新 snapshot。
- 模式识别与金额报价并发时，模式切换已经清理或停止的旧报价任务不得再写入 unavailable、错误、金额、preview 或 executable 状态；尤其从 RouteFi 切换到 `evm-v2-child` 后，迟到的 RouteFi `NO_ROUTE` 只能丢弃，必须保留 V2 模式按原输入金额完成的重新报价。
- RouteFi allowance、输入币余额、钱包原子批量能力与 Default Gas Price 必须按上下文提前准备；它们仍在读取时，具备当前展示报价的提交意图按钮可以点击，但同一提交会话必须只等待已启动的读取，并在全部 ready 前禁止进入钱包请求。余额读取完成后必须用当前支付金额重新校验同上下文输入币余额；不足时立即结束提交会话，CTA 禁用并显示“余额不足”，不得继续构造授权/Swap、执行 `eth_estimateGas` 或拉起钱包。该门禁同样覆盖 RouteFi、Native Wrap 和内盘模式，不新增点击阶段余额 RPC。用户选择默认 Gas 且存在有效金额时，`eth_gasPrice` 必须加入 Handler 当前价的同一链级周期调度并与现价读取并行执行，每周期强制绕过 15 秒普通缓存；每次 RPC 查询成功后必须按 `ceil(rawWei × 103 / 100)` 上浮 3% 再写入共享缓存，失败保留最近一次成功的已上浮值且不得阻断 Handler 价格，固定 Gas 档位不得启动该周期查询或应用上浮。设置弹层默认档位只把已上浮值四舍五入到最多 3 位小数，内部 Wei、交易快照和提交参数必须保留同一已上浮完整值，禁止消费缓存时重复上浮。流动性管理没有 Handler 报价 tick，因此默认档必须在授权、添加、移除、收益领取、空仓位销毁及原子批量等每笔钱包写请求前即时刷新 `eth_gasPrice`；普通交易的估算和发送携带同一完整 Wei，流动性 EIP-5792 批次在 `wallet_sendCalls` 前刷新一次并给批次内每个 call 使用同一值。若刷新失败则交由钱包补全费用，若新区块 baseFee 在估算期间超过快照，只允许在确认首笔未广播后刷新并重试一次。固定档仍使用用户原值且禁止静默抬高；raw allowance 按 chain/account/token/spender 只读取一次并缓存，修改金额只能用缓存值重新比较 required input，不得清空 readiness 或再次上链读取。approve receipt success 后主动复查一次，swap receipt success 后在后台标记 stale 并复查。按钮事件只消费最近一次同上下文 executable quote、余额、allowance、capability 和设置弹层 Gas Price 快照，不得重新发送余额、allowance、`eth_gasPrice` 或 capability 读取。原生币 `MAX` 必须先按当前 Gas Price 扣除模式级安全 Gas 预算，余额不足以同时覆盖 value 与 Gas 时不得填入全额；ERC-20 `MAX` 仍使用完整代币余额。当前币对/模式成功完成真实 Gas 预估后，可在当前页面会话内按 route hash 记录带 10% 余量的观测 GasLimit，不能持久化或替代最终预估；用户切换 Gas 档位时必须清空旧 `MAX` 金额，避免按旧费率提交。非批量 RouteFi 提交只执行携带冻结 `gasPrice` 的 `eth_estimateGas`，按 120% 向上取整后拉起钱包交易；Gas 预估先使用钱包 Provider，只有 GasCap、`gas required exceeds allowance` 或网络/限流类错误才通过应用公共 RPC fallback 重试，确定性 revert 不得换节点。RPC 的 gas allowance 不得映射为 ERC-20 allowance；原生币输入不得标记 allowance stale 或提示重新授权。Quote reason、Gas 预估和提交 revert 的合约错误必须统一进入 `routefi/onchain/contract-error.ts` 的 `resolveRouteFiContractError()`：按合约文档处理 ASCII/keccak bytes32 reason、adapter 前缀、`Error(string)`、`Panic(uint256)`、RouteFi/代币 custom error 与 ERC-6093/SafeERC20，并返回国际化消息及 `refresh_quote/check_allowance/change_pair/use_exact_input/retry_later/do_not_retry/report_config` 动作；未知 ABI 保留 selector，禁止展示完整 calldata、RPC URL 或签名交易。空 revert 与各类 RPC/Gas/网络故障再由 `routefi/onchain/errors.ts` 分别提示；不得只显示通用“Gas 预估失败，请重试”。合约文档建议的 `simulateContract` 不适用于当前点击快路径，仍不得额外执行最终 `eth_call` 或 Gas 余额资金门禁。Swap EIP-5792 原子批量继续由钱包管理整批 gas。
- Swap 授权使用按 chain/account/token/spender 隔离且带 revision 的快照；旧 `allowance-readiness` 类型和缓存不再兼容。没有历史偏好时设置中的“精准授权”默认关闭；已有 `exact` 或 `unlimited` 偏好必须原样保留。精准模式仅当 `required <= allowance <= required + floor(required / 10)` 时复用现有额度，区间外按 required 精准覆盖；无限授权模式仅在额度不足时授权 `uint256.max`。有效金额下，精准授权或有限额度随 Handler 当前价的共享 scheduler tick 进入独立 allowance lane，并按自己的周期、可见性与 in-flight 条件决定是否安静核对；`uint256.max` 无限额度跳过周期读取。授权/交易 receipt 终态、本项目撤销授权、Gas Saving 切换及页面从后台恢复会显式标记 stale 并刷新；安静核对值未变化时不递增 revision、不通知 UI，也不得触发额外 quote/Handler 刷新。按钮事件只消费 ready 且上下文、revision、授权模式与 required 匹配的快照，stale/unknown 时停止并请求后台刷新，禁止在点击路径新增 allowance RPC；最终 `eth_estimateGas` 保留链上执行兜底。Gas Saving 关闭时，只有连接、选币、金额、余额、报价和 allowance 决策已通过且计划确实需要授权，才显示授权操作；其他表单拦截、allowance 已满足及无需 allowance 的流程只显示原交易 CTA。仅当前计划第一步为 reset 时使用“重置 + 授权”同排、交易按钮下一排的三按钮布局；无需 reset 时授权与交易两按钮同排。普通路径每次只发送当前 intent 对应的一笔交易，receipt 复查后才开放下一步，授权成功不得自动发起 Swap。Gas Saving 开启且确有授权步骤时，EIP-5792 按 `[approve(0)?, approve(target|max)?, swap]` 原子提交；无需授权时继续普通单笔 Swap。只有拿到交易 hash 后才标记 stale 并持久化 pending，钱包在广播前取消不得改变授权事实；pending 按 chain/account/token/spender/step 恢复，TTL 24 小时、最多 20 条，终态后复查真实 allowance。
- 设置弹层底部的“授权管理”只在用户主动打开后异步加载。扫描代币范围必须复用当前链选币注册表的 common、缓存远程、自定义与新增远程代币，排除 native sentinel、保留 wrapped native；spender 必须来自当前链 RouteFi、V2 交易路由、内盘和 Liquidity 配置事实源，地址去重并合并角色，扫描前校验 checksum 与 runtime bytecode。BSC 的 MuskSwap V2 交易路由固定登记为 `0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4`，仅归入 Swap 范围。allowance 使用独立 Multicall 读取，每批最多 150 项、全局最多 2 个顶层 worker；整批失败在原 worker 内二分降级到单项，失败保持 unknown。列表只展示 allowance > 0 的项目，支持搜索、角色筛选、分页、进度、失败汇总与重试。逐项“撤销授权”必须先展示网络、钱包、代币、spender、完整地址、当前额度和 Gas 风险；确认时再次校验链、账户、白名单、bytecode 与真实 allowance，额度变化则要求重新确认，零额度不得拉起钱包。撤销统一发送 `approve(spender, 0)`，receipt 后真实复查到 0 才移除；未确认或复查失败的 pending 记录按 chain/account 恢复，TTL 为 24 小时。
- PGP（Chain ID `860621`）是绝对 legacy 交易链：`AppChain` 必须显式保持 `supportsEip1559=false` 与 `transactionType='legacy'`。普通 Swap、Wrap/Unwrap、Approve 和流动性写入必须在公共 RPC 上补齐当前完整 `gasPrice` 与 120% buffer 的 `gas`，随后直接通过钱包 Provider 发送只含 legacy fee shape 的 `eth_sendTransaction`；标准请求必须显式携带 `chainId=0xd21cd` 与 `type=0x0`，并移除 `maxFeePerGas`、`maxPriorityFeePerGas` 与 `accessList`。TokenPocket 在自定义链确认页会按自己的 Gas 选项重新决定签名类型，因此还必须附带其识别的仅含 `gasPrice`/`gasLimit` 的 legacy `gasList` 与 `selectedGas`，防止确认页重新注入 Type-2 fee 字段；其他钱包不得收到这些非标准字段。不得走 Viem 的 `wallet_sendTransaction` fallback，不得查询或使用 EIP-5792 batch，也不得让钱包自行补全费用或 Gas。钱包 Provider 预估返回 `rlp: expected input list for types.txdata` 时，Gas 预估使用既有公共 RPC fallback，确定性合约 revert 仍不得换节点。
- 钱包、RPC details 或 Solidity `Error(string)` 中出现 `Pancake: TRANSFER_FAILED` 时，必须统一映射为可操作的国际化提示，说明某个兑换代币可能存在问题并建议调整滑点限制或兑换数量；不得向用户直接暴露英文 revert 原文。
- FourMeme、OpenFour、Flap 合约提供的 `lastPrice` / `price` 是募集 quote asset X18，不是 USD X18。Handler 必须读取池子的实际 quote asset 后换算：原生 BNB / WBNB 使用 Chainlink BNB/USD，其他资产使用 RouteFi USD 参考价；quote asset 或其 USD 价格不可用时返回 0，禁止把原始募集币价格直接标记为 USD。
- 项目内固定 EVM RPC 必须通过 `pnpm rpc:add` 录入：开发期校验 Chain ID，HTTP transport 同时检测 JSON-RPC Batch 能力并写入结构化配置；用户端不得重复请求 `eth_chainId` 或主动探测 Batch。所有供应商节点统一按自定义 HTTP 或 WSS 完整 URL 录入，不再保留 NodeReal Key/URL builder 特例；Origin 白名单节点可通过 `--origin` 或交互提示提供仅本次验证使用的 Origin，该值不得写入 RPC JSON。每个 endpoint 必须带 `disabled`，默认 `false`，禁用后不得进入用户端测速、排序或故障切换，开发期联网复核也应跳过。节点 ID 统一使用 `h|s + chainId + marker` 短格式：HTTP 为 `h`、WSS 为 `s`，有路径时 marker 只取末段规范化后的末 4 位，无路径时取 hostname 首段；同链同协议发生碰撞时按配置顺序追加 `-2`、`-3`。RPC 配置、测速、排序、失败计数、冷却和恢复探测一律保持 endpoint 级，不新增 supplier/provider group 字段，同供应商的多个 URL 也不得共享健康度；quick 需要覆盖不同来源时只调整配置前两项顺序。不得把完整 URL、查询参数或凭据带入 ID、确认日志和 sessionStorage。
- EVM RPC 必须按用途隔离：生产节点只写入已提交的 `rpc-nodes.json`；内部开发节点只写入 gitignored 的 `rpc-nodes.internal.local.json`，由 Vite `serve` 配置期注入，任何 `vite build` 均注入空内部配置。不得把内部节点和 `developmentOnly` 标记一起放入公共 JSON；生产构建必须执行内部 URL/Key 泄漏扫描并在命中时失败。
- EVM 首次进入或每次切换 EVM 网络时，RPC quick selection 都必须与目标链 EvmShell/Profile 加载并行启动，不得复用上一条链的 active endpoint；品牌 M Loading 必须同时等待 EvmShell 和 quick selection 完成后退出，不得为了动画人为增加固定最短展示时间。Solana 生态 runtime Loading 同样只等待真实模块加载。quick 只按目标链会话健康顺序探测最多 2 个 endpoint，各读取 1 次 `eth_blockNumber`，单节点 800ms 超时、quick promise 全局 1400ms 截止，截止后即使节点仍未响应也必须结束启动等待，不能让品牌 Loading 无限挂起。系统启用 `prefers-reduced-motion` 时，品牌、Banner 流光、节目单刷新和数据骨架等功能性 Loading 仍按原设计保留完整跑线、旋转和流光动画；仅非加载用途的装饰性动效继续缩短。未参与 quick 的 endpoint 仍必须保留在公共读取 fallback 池中。全量测速不得再固定与 Banner/静态数据在页面挂载 3 秒后竞争：Swap 路由等待目标链主要内容、首张活动 Banner 图片加载/失败或确认无 Banner 后至少 2800ms，再进入后台 idle；Banner feature/data/image 异常时最多等待 8 秒后兜底启动，非 Swap 路由在目标链路由内容就绪后使用相同后台调度。首次进入、切链和新链接入都统一先 quick 后 full。WSS 建连只作为可达性门禁，建连耗时不得进入 RTT 排名，完整测速的 4 次消息必须复用同一 probe socket。每次成功区块响应必须记录观测时间，按链级 `expectedBlockTimeMs`、本轮最早/最晚观测时间差和 300ms 传播宽限动态计算区块容差，至少 1、最多 5 个区块；容差内统一视为同步并优先比较 RTT，只有超出容差才按真正落后节点降级。排序依次为成功次数、同步/落后分组、落后组区块差、RTT 中位数、抖动和配置顺序。
- 品牌 M Loading 还必须等待当前初始路由页面和当前生态语言包，与 EvmShell/quick RPC 并行而非串行；完成后预加载页面必须同步成为 lazy hook 初始组件，禁止退出品牌 Loading 后再次显示纯文本路由 `Loading`。品牌加载覆盖层必须相对视口居中，pending Header 复用现有 `ThemeModeControl`，并通过统一主题偏好即时切换与持久化。整块空白等待区域统一复用 `src/shared/components/BrandLoader.tsx`，通过 `size` 控制尺寸且不显示可见加载文案，但必须保留场景化 `ariaLabel`；小尺寸默认不显示进度条。按钮、输入框、字段值、余额和单项数据源继续使用 `LoadingInline`/spinner 及必要的业务阶段文案，列表和统计继续使用骨架屏，不得在紧凑区域重复堆叠品牌动画。
- RPC 测速完整排名必须保存在当前标签页内存和不含完整 URL/Key 的 `sessionStorage` 快照中；节点 ID 最多携带疑似凭据末 4 位脱敏标识，并以配置 schema/revision 隔离。RouteFi 每次获得非空 direct quote 响应时，必须把该 endpoint 本次真实调用耗时加入仅内存的最近 5 次成功样本，并以滚动中位数和 endpoint ID 原子更新 Footer；实时样本只用于展示，不得持久化、改变启动测速排名或增加额外探测请求。429、超时和网络错误只影响公共只读 transport：当前请求允许 fallback，后续请求跳过冷却节点；业务 revert 不得惩罚节点。HTTP Batch 实际调用失败时只做当前会话防御性降级，不恢复运行时 Batch 能力探测。
- 流动性管理只保留 V2 / V3。BSC 继续展示现有 PancakeSwap、FSTSwap 与 Uniswap V2/V3；Base、Ethereum 与 Arbitrum One 只展示 Uniswap V2/V3，V3 默认费率为 0.3%。X Layer 只管理 Uniswap、PotatoSwap、DYORSwap、XLS 和 OKIE 五个 V2；QuickSwap Algebra V3 仅作为 RouteFi Swap venue，不得进入 Liquidity DEX 类型、Adapter、池查询、position 生命周期或费率 UI。V4 / Pancake Infinity 流动性管理已废弃，后续不要新增或恢复相关 adapter、配置、UI、测试和 TODO，除非有新的明确计划推翻该决策；此限制不约束 RouteFi Swap 接受 QuoteEngine 返回的协议与 venue。
- Base Handler `0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155` 已充值固定 `0.0001 ETH` 样本并接入 chainId 8453。前端地址与 `ca/base/deployments/base-mainnet.json` 是两个独立、版本化事实源，运行时不得互相读取；不得改用零地址、BSC Handler、占位地址或 `.env`。`.env` 只允许保存 Base RPC 与 owner 私钥，不得保存 Handler 或 token 等业务地址。Base 只启用 internal-anchor 价格与 routed tax，必须跳过 `detectTokenPoolTypes`、BSC legacy 价格和 independent-route `simulateTokenTaxes`；Handler 失败不得阻断 RouteFi 报价、全协议路线或提交。
- Ethereum Handler `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` 已充值固定 `0.0001 ETH` 样本并接入 chainId 1。前端 Profile 与 `ca/ethereum/deployments/ethereum-mainnet.json` 分别保存运行时配置和部署事实，不得改用零地址、其他链 Handler、占位地址或 `.env`。Ethereum 与 Base 共用 internal-anchor 价格和 routed tax 能力，不启用 pool detection、BSC legacy price 或 independent-route；L1 模式显式禁用 Sequencer Feed。
- RouteFi Handler 测税按链区分能力。BSC 保持现有分级：纯 V2/V3、1–4 条连续且每 leg 单池时，必须把完整买入 Route 逆序逐腿反转并验证同池卖出 Route；Infinity/V4 不伪造反向 adapterData，使用既有 `simulateTokenTaxes` independent-route 回退。Base/Ethereum Handler 只接受上述可验证的 V2/V3 单池逐腿直接反转路线，买卖 Route 必须保持相同 adapter、venue、pool、fee、poolHops，并使用规范反向 adapterData；Infinity、Uniswap V4、Custom Router、Native Bridge、未知协议和不支持的 route shape 一律返回 `unavailable/failed`，不得调用 independent-route 回退，也不得阻断 RouteFi 正常报价与交易。
- BSC Infinity/V4 的 independent-route 只属于 `eth_call` 测税回退，不得用于用户交易重选路线，也不得恢复 V4/Pancake Infinity 流动性管理。用户交易仍必须按最近一次同上下文成功 quote 的固定 Route 提交，并由 `eth_estimateGas` 校验当前可执行性。
- Handler 测税结果必须以单 token evidence 为缓存单元，在组合币对方向税率之前按 chain、effective account、模拟模式、route/context hash、Handler/config/cache schema、样本金额、transfer probe 和 flags 隔离。成功 evidence 写入独立 IndexedDB `w.handlerTaxCache.v1`，内存热层每链最多64条、全局最多128条；1小时内为 `trusted-exact`，1–6小时为 `bootstrap`，6小时–30天为 `display-only`；trusted exact 或 `status='failed'` 但当前方向已得到完整 fresh 税率时可作为 Handler 税率参与自动滑点，失败/不可用只保留15秒内存负缓存。每次有效选币仍请求后台更新，但同 exact key 复用 in-flight 且成功后30秒冷却；自动滑点下快速提交必须等待既有测税 Promise 完成并先把结果应用到页面状态：当前方向存在可用实测税率时更新滑点，failed/unavailable 且当前方向无结果，或只有 bootstrap/display-only 时沿用当前第三方/手动候补滑点，不得因此阻断交易或另起测税。随后统一等待当前有效滑点匹配的 executable quote，等待报价期间必须保持 quote 调度可运行且同一个期望 key 只主动刷新一次。RouteFi 交易按钮点击事件必须同步创建提交会话并进入 `waitingDependencies`，CTA 立即显示 loading，不得等待提交控制器、测税协调器或钱包依赖 chunk 加载；Quote 暂停只能由 `SubmitAttempt` 的交易构造/发送阶段驱动，不得恢复 `finalLoading` 或让旧 `SwapStatus` 参与 CTA 判定。授权交易 receipt 确认后的 executable quote 刷新必须从确认时重新获得完整 15 秒等待窗口，禁止继续消费点击交易按钮时创建且可能已在链上确认阶段耗尽的旧 deadline。选币或导入代币刚清空旧 `quoteResult` 的过渡阶段必须按当前 Swap mode 识别 RouteFi，并等待同一次提交所需的 executable quote 与已启动 readiness 后自动继续，不得要求用户再次点击；模块加载异常必须退出 loading 并进入可重试失败态。提交上下文只绑定用户主动编辑侧金额，被动预估金额随新报价更新不得取消等待；链级展示缓存 freshness 到期不等于 executable snapshot 失效。手动滑点不新增测税门禁。共享 `SwapPanelView` 只负责渲染调用方提供的唯一 `submitAction`，不得恢复通用 submit text/loading/disabled/onSubmit 回退或同时挂载多个真实 CTA。
- common token 对 common token 的 RouteFi 组合按既有业务规则同步解析为买/卖/转均为 0%：不得查询或写入 Handler 测税缓存，不得加载测税 runtime，也不得短暂展示“测税中”；含非 common token 的组合继续遵守完整 evidence key、缓存和模拟规则。
- 钱包在授权、普通发送或 EIP-5792 批量发送阶段返回用户拒绝时，属于可恢复的取消结果：保留现有 executable quote、回到 `previewReady` 并结束当前 `SubmitAttempt`，错误区域可提示“用户已取消”，但不得把该提示固化成禁用 CTA 或要求编辑表单后才能再次提交。
- EVM Swap 自动滑点在没有用户历史偏好时默认开启，用户明确选择手动滑点后持久化关闭状态。自动滑点优先使用当前方向非 `null` 的 Handler 实测税率；`status='failed'` 但当前方向已经得到税率时仍视为 Handler 可用。Handler 当前方向没有税率时，GoPlus 与 Honeypot 的有效方向税率统一为 bps 后取算术平均值并向上取整，只有一个有效来源时使用该来源；两者都不可用时保留自动偏好并临时使用已保存的手动滑点。第三方候补允许参与 `税率 + 1%` 自动滑点，不与 Handler 比较或验证，不新增税率来源/差异 UI。有效滑点超过 10% 时不得阻止报价或交易，只把 Swap 交易按钮切换为 warning 背景；手动和自动滑点仍共同遵守 80% 总上限。
- GoPlus/Honeypot 候补只接受成功、方向明确、可解析且处于 `0–10000 bps` 的值；0 税是有效值。Honeypot 检测必须先调用 `/v1/GetPairs`，从当前链结果中选择流动性最高且地址有效的 pair，再把该地址显式传给 `/v2/IsHoneypot`；没有 pair 时不得跳过 pair 发现直接模拟。Honeypot 明确 `simulationSuccess=false` 时不得使用其税率。Arbitrum One 与 X Layer 不支持 Honeypot，不得发起 Honeypot 请求、展示该来源或将其纳入自动滑点候补。第三方 5 分钟风险缓存与 Handler 路径缓存必须使用独立命名空间。
- 测税准备必须优先复用 fresh 路径缓存和兼容的 confirmed/seed quote。只有 chain、标准化后的 native/wrapped 方向、token、Exact Input、feeMode、配置版本、slippage 和样本金额完全一致时才能复用整份 quote；金额不一致时只能复用兼容 route，并按 `0.001 BNB` 样本重新 `quoteRouteExactInput`，不得复用旧 `amountOut`、UI-only 偏移值、final calldata 或提交边界数据。复用与测税不得阻塞主交易 quote。
- 同一静态数据 client 对 `/manifest.json` 必须共享进行中的请求，并在与后端 `max-age=60` 一致的 60 秒内复用已校验的内存快照；Banner、token list 和榜单不得在同一次首屏刷新中各自重复拉取 Manifest。Token List 的 `schemaVersion` 只作为可选正整数元数据，不参与准入或功能分支；payload 无该字段、值为历史版本或未来正整数版本时，均按实际字段能力严格解析。核心 token 字段始终必填，EVM `v2Routing` 缺失即视为无该能力，存在时必须完整校验；Solana 不接受该 EVM 专用字段。Manifest 与其索引的内容 JSON 必须分别获得完整的 8 秒请求预算，禁止让慢 Manifest 消耗内容请求超时。失败不得进入快照，网络刷新按 1/3/10 秒限次重试；Banner、token list 和榜单先消费 last-known-good 缓存再后台刷新。Banner 与 token list 在缓存 entry hash 等于当前 Manifest entry hash 时必须直接复用缓存，不得重复请求内容 JSON；hash 变化时才下载、校验并原子覆盖对应持久化缓存。榜单手动刷新仍可显式重取当前内容。冷缓存网络失败必须标记为 `unavailable`，不得伪装成合法空数组。
- 品牌 Loading 预取 Banner 时，静态数据入口只允许携带 Manifest/Banner schema、请求与缓存；token list/榜单 parser、hash、内容请求和缓存实现必须通过薄动态 wrapper 留在后置 `token-resource`，但不得因此创建第二份 Manifest client、Promise 或快照。共享 Tooltip 的 `preact/compat` portal renderer 必须在首次 hover/focus/touch 用户意图后加载，禁止通过直接动态导入完整 compat namespace 扩大 App/EVM/Solana 静态闭包；无用户意图的首屏测量不得请求 `tooltip-portal`。
- `public/testResources` 不得恢复；静态数据测试最小样本只允许放在 `tests/fixtures/static-data`，测试榜单生成结果只写入 `.tmp`。开发服务器与生产构建都必须读取对应环境的 `VITE_STATIC_DATA_BASE_URL`，不得在 Vite 配置中把开发环境强制覆盖为 fixture；`/testResources/**` 只读映射只供测试和显式本地联调。前端自有 PNG/JPEG/WebP/AVIF 必须通过 `pnpm run check:static-assets` 的格式签名、尺寸与字节预算；完全相同的图片必须收敛到 `public/assets/shared` 或唯一业务资源并复用路径，公开构建不得携带重复图片、测试 Manifest、测试 JSON 或测试图片。
- localStorage 按数据生命周期分层：静态数据不按来源 URL 拆 key，只允许 Banner 全局一条、token list/榜单每链每功能一条；token metadata 每链聚合且最多保留 256 个 fresh 条目；主题、语言、网络、交易设置、榜单显示和钱包类型提示统一写入 `w.userPreferences.v2`。交易历史、账户/链相关业务数据、pending 交易与 session RPC 健康状态继续使用独立记录，不得并入用户偏好。
- 全局公告复用内容寻址静态 JSON 体系，Manifest 通过可选 `resources.announcements` 指向全局单份快照；每项只包含 13 位 Unix 毫秒时间戳字符串 `id`、支持换行和 Emoji 的纯文本 `content`、以及与 ID 对应的北京时间 `publishedAt`。快照按 ID 倒序且最多 30 条，修改内容必须生成新 ID、新 JSON hash 与 Manifest revision。前端只按 entry 是否存在启用公告，不按 Manifest schemaVersion 分支；首屏主要内容结束后至少等待 2000ms 的第二级 idle 再动态加载，最新公告未读时以中央弹层展示，EVM/Solana Header 共用铃铛入口，用户主动点击铃铛可绕过后台等待。公告弹层最大高度固定为 `60vh/60dvh`；标题左侧显示 5×32px 主题色圆角竖线，竖线中心必须与时间线节点中心对齐。内容区内边距固定为 `6px 0`，时间线使用低对比度主题边线绘制连续轨道及默认 16×16px 空心节点；倒序列表存在多项时，从最新节点中心到第二节点中心的首段轨道及最新节点使用主题强调色，其余轨道和节点保持低对比度。日期胶囊使用 12px 字号与 `3px 6px` 内边距且不设置最小高度；仅最新公告日期使用主题强调背景与文字色，其余日期使用低对比度面板背景与次要文字色。正文保持无卡片边框，桌面/移动端轨道列分别为 24px/20px，正文附加左间距分别为 12px/4px，条目间距为 16px、正文行高为 1.1 且使用常规主题文本色；长内容只在弹层 body 内滚动，标题栏保持固定。桌面和移动端均保持屏幕居中，只允许关闭按钮或 Escape 关闭，不响应外部遮罩点击。弹层打开时继续把焦点置于容器以维持键盘焦点上下文，但公告容器必须移除浏览器默认 outline，关闭按钮等可交互控件仍保留共享 `focus-visible` 提示。本设备只在 `w.userPreferences.v2` 保存已阅读的最新公告 ID；公告内容、parser、缓存和时间线 CSS 必须留在 `announcement-feature` 后置 chunk，不能阻塞品牌 Loading 或进入生态首屏静态闭包。
- EVM 代币列表余额必须在钱包连接、静态列表就绪且首屏 secondary delayed idle 后通过额外低优先级 idle 后台预取，选择器打开可提前触发但不得重复发起整表读取。读取顺序固定为当前交易对、common token、导入币、榜单币和其余列表；ERC-20 每批最多 40 个并串行执行，缓存按 chain/account/token 隔离，fresh 60 秒、stale 最多展示 5 分钟，进行中请求必须去重。自定义代币地址形成有效导入预览时，必须用同一 Aggregate3 计划读取缺失 metadata、连接钱包的 `balanceOf` 和 Handler 池类型；余额写入既有账户缓存并由后续 selection 复用，池类型只作为 5 秒内可消费一次的内存预探测，不得并入 7 天 metadata 缓存。RPC/Multicall 单项失败保持 unknown，禁止伪装为真实 0；成交 receipt 成功后必须强制绕过缓存刷新本次交易对。
- EVM runtime 确认进入 Swap 后，`EvmShell` 应立即预取当前 Swap 页面，但 App 层仍不得静态引用 EVM 页面。可视区首张 Banner 在品牌 Loading 阶段即预取 feature 与静态数据，Swap 核心挂载后消费同一个共享请求，不再等待 secondary idle；Banner view 与静态数据 runtime 必须共用同一个异步 feature chunk，活动图片使用明确尺寸、异步解码、eager/high 优先级，并在图片加载、失败或确认无 Banner 后发布首屏静态内容就绪信号。代币榜单组件、样式和数据必须从 Swap 核心 chunk 分离，并把 view 与数据 runtime 合并为同一个后置异步 feature chunk，避免总是成对请求的碎片化 JS。榜单标题统一显示“Musk节目单”，标题栏刷新按钮必须复用已有重载入口，加载期间禁用并显示旋转状态，不能另建数据请求路径。榜单基础样式与 1280/860/480/640 响应式覆盖必须共同保存在榜单异步 CSS 中，并让响应式规则位于基础规则之后，禁止把组件专属移动端覆盖留在更早加载的全局 CSS。榜单 feature 仍在主卡渲染后的 secondary idle 加载，远程图片只在接近真实视口后赋值 `src`，固定尺寸、异步解码且全局最多 2 个并发；Solana 的 Banner 保留接近视口门禁，榜单数据和 feature 还必须等待接近视口，避免移动端首屏抢占带宽。
- EVM Swap 选币按钮必须把 `pointerdown` 作为触摸、触控笔和鼠标共用的 runtime 预加载入口，保留 `focus`、`pointerenter` 与 click 兜底，并通过模块级 Promise 去重。该意图只允许预加载 TokenSelector、token list、selection 与 RouteFi 路径发现 runtime，不得等待下载后再开弹层，也不得提前发送 quote、余额或池类型请求；失败必须清理 Promise供正式路径重试，首屏静态边界不得回流。
- 移动端交易设置 bottom sheet 必须由共享 `SwapSettingsDialogView` 按 `window.visualViewport` 的实时高度和顶部偏移约束可见区域，软键盘弹起或浏览器视口滚动时同步收缩弹层并把自定义滑点输入框滚动到可见区域中部；不得只依赖 `vh/dvh` 假设软键盘一定会调整 layout viewport。桌面端布局与弹层焦点恢复行为保持不变。
- 共享 `BaseDialog` 挂载期间必须锁定根节点和 body 的背景滚动，并由弹层自身的 `.dialog-body` 承担长内容滚动；关闭最后一个弹层后自动恢复页面滚动，不得由各业务弹层重复维护滚动锁状态。
- 设置弹层、网络/代币选择、图表周期和流动性档位等关键可操作状态必须同时提供 ARIA 语义与不依赖 `color-mix()` 的静态颜色/主题令牌；关键布局不得依赖 `:has()`。CSS mask、动态视口单位、`overflow: clip` 和 `backdrop-filter` 必须提供旧 WebKit/旧浏览器回退，并通过 `pnpm run check:css-compat`；支持基线、视觉回归矩阵和新增 UI 检查清单统一遵循 [`legacy-device-compatibility.md`](legacy-device-compatibility.md)。
- EVM Swap 设置弹层可开启专家模式；仅 RouteFi 模式显示自定义接收地址。地址必须由异步 viem `getAddress()` 规范化并拒绝零地址；空值/非法值在现有 CTA 表单状态层阻止提交。recipient 不得进入询价、价格或 Route key，只进入 FinalQuote/readiness/submit identity；地址变化必须废弃旧 calldata，普通发送、授权后重建和 EIP-5792 batch 必须使用同一捕获地址，交易 sender、授权 owner 与输入资产始终属于连接钱包。普通模式不得显式传 recipient，继续由合约构建层回退连接钱包。
- 专家 RouteFi 的成交 toast 与本地交易历史可用既有 `compactAddress()` 生成可见接收地址，但完整地址必须继续保存在记录、`title` 和复制值中；复制按钮紧跟地址右侧并保持 6px 间隔，同一行垂直居中，窄屏只压缩文本列，不得压缩或错位复制按钮。
- EVM/Solana Swap 金额区域的风险入口统一显示“风险检测”；风险详情代币框右侧的 low/medium/high 等级统一显示“注意风险”，但 severity 与对应文字颜色继续保留，loading/未检测状态仍显示真实状态文案。
- Solana 交易详情的兑换路径必须复用 EVM 的单行路径视觉契约：逐跳 token、长箭头与每跳协议 badge 保持同一水平轴，窄屏只允许路径 viewport 横向滚动；API 将 native SOL 规范化为 WSOL 时，路径首尾仍必须展示用户实际选择的 SOL/输出代币。SOL↔WSOL wrap 固定显示 1:1 价格和直接路径，不展示不适用的滑点；Token-2022 交易详情不展示“转账费”提示项。普通 Solana Swap 从开始 debounce/请求初始报价到成功或失败前，CTA 必须显示“正在寻找最优交易路径”并保持 disabled；后台刷新已有可用报价时不禁用。
- Solana 自定义代币不能只依赖 metadata 判断 Token Program。导入时及首次参与报价时必须通过只读 `getAccountInfo` 核验 Mint owner，并按 Mint 缓存不可变的 Token Program 结果；历史缓存中缺少 `isToken2022` 的代币在选中后必须自动补全。任一侧为 Token-2022 时，quote 与 swap 必须使用同一识别结果、移除 Jupiter platform fee/fee account，并继续使用 Token-2022 余额读取路径；不得为未知自定义 Mint 默认套用 legacy SPL Token 行为。

## 维护要求

- 修改品牌、项目边界、报价职责或流动性范围前，必须先更新本文档，再同步 `docs/project-status.md`、`docs/frontend-reuse-guide.md` 和相关专项文档。
- 进行中规则完成实现后，从“已确认但待实现”移入“固定规则”，并同步 `project-status.md`、对应专项文档和计划清理；不得长期保留“待实现”与“已上线”两套描述，也不要另建逐任务完成流水。
- 发现旧计划或 TODO 与本文档冲突时，优先清理或标记废弃，避免后续误执行。
