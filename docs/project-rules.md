# W Project Rules

更新时间：2026-07-19

本文档记录 W 项目的长期边界规则。后续新增计划、代码或文档前，应先检查本文档，避免恢复已废弃方向或重新引入旧命名。

## 固定规则

- `W` 是本项目固定的内部命名空间。当前网站标题、favicon、Header Logo 和对外展示名称为 `MuskSwap`；代码命名空间、localStorage key、项目文档、测试样例和内部文案默认继续使用 `W` / `w`，不回退到 `momo` / `momoswap`，也不为旧命名保留兼容迁移。
- 项目范围是静态前端加 `contracts/Handler.sol` 合约；不要规划生产后端部署或前端依赖的后端报价/签名服务。
- 普通 Swap 的最优报价交由 RouteFi / Handler 合约能力处理；前端不做多源最优报价竞价。
- RouteFi 用户交易只允许先询价再按固定 Route 提交；`QuoteEngine.quoteBest*` 仅用于路线发现，前端和 Handler 均不得恢复 `SwapExecutor` 的链上重选路线提交入口。
- 新版 RouteFi Handler 的 `QuoteEngine` 与 `SwapExecutor` 必须由前端按同一个 `RouteFiContracts` 参数传入，不再固化进 Handler runtime；Handler 必须拒绝零地址和无 runtime code 地址。更换 Handler 时必须把地址、ABI、调用参数与测税缓存版本原子切换，不增加新旧 RouteFi 配置不一致时临时停用 Handler 的过渡功能。
- BSC RouteFi 的 base token 必须直接复用 `src/ecosystems/evm/domains/tokens/common-tokens.ts` 当前常用代币集合，当前为 `BNB / WBNB / ETH / USDT / USDC / USD1 / FIST`；不得在 RouteFi config、feeMode、UI 或文档中维护第二份地址/符号列表。后续调整常用代币时，选币约束、feeMode 和 RouteFi base 判断必须自动同步。
- RouteFi 的 0.8% UI-only 预估偏移只用于至少一侧为非常用代币的兑换；两侧均为 common token 时必须展示链上原始预估值。该判断同样复用 `common-tokens.ts`，不得维护第二份豁免列表。
- BSC Swap 用户主动选币后必须至少保留一侧常用代币；若新选择导致两侧均为非常用代币，保留用户刚选中的代币，并把另一侧重置为默认主币 BNB。历史非法缓存回退默认 `BNB -> USDT`；内盘识别后的实际募集币校正不受该 RouteFi 选币约束覆盖。
- EVM Swap 恢复历史币对时，如果任一缓存代币尚未出现在首批本地 token registry，必须等待 cached token list 合并后再判断和持久化；等待期间不得用临时 `BNB -> USDT` 覆盖原缓存。没有历史缓存、缓存币对已可解析或用户已主动改选时不受此门禁影响。
- EVM Swap 有有效金额时，`approveReady`、`approvalPending`、`readyToSwap` 都必须继续周期刷新 quote 与 Handler 当前价；只有 `finalLoading`、`approving`、`batchSubmitting`、`swapSubmitting` 等正在构造或发送交易的状态可以暂停 quote。Handler 当前价不得因 quote 门禁被连带永久暂停。
- RouteFi quote 与 Handler 当前价必须使用两个独立调度任务和两个独立 direct `eth_call`，两条调用都必须显式设置 viem `batch: false`，不得在应用层或 viem 客户端层重新放入 Multicall3，也不得合成 JSON-RPC Batch。存在有效输入金额时两者周期均为 1500ms，但各自执行、各自失败隔离、各自按 in-flight 防重入；冷币对输入 burst 的首个有效金额允许立即触发一次 leading quote，后续编辑与已有 Rate 的热输入保持 100ms trailing debounce，不得重启或额外触发当前价任务。无有效金额时不发周期 RouteFi quote 或 Handler 当前价请求。
- 普通 Swap 的 `quoteBestExactInput/quoteBestExactOutput` 只用于后台路径发现：首屏最终币对恢复、切币/换向、quoteSide/context 变化时执行一次；有效金额变化后 100ms 另行触发一次，并以该次触发为锚点每 30 秒刷新一次。30 秒任务只在 RouteFi、页面可见、金额有效且未处于 final/approve/batch/swap 构造或发送阶段时启用。已有 Route 后，金额变化与 1500ms 活跃报价仍必须调用方向匹配的 `quoteRouteExactInput/quoteRouteExactOutput`，不得等待后台 `quoteBest*`。所有路径发现入口统一进入按 Route context 唯一的 latest-wins 协调器，并显式区分 Seed 与用户金额优先级：同金额且同优先级共享 in-flight；用户金额高于 Seed，Seed 在飞行时用户请求必须立即开始，迟到 Seed 不得写入 Route、显示报价或 executable snapshot；用户请求执行中不得启动 Seed；同优先级的不同金额最多保留一个最新 pending，旧请求不得覆盖新状态。Exact Input/Output 完全隔离，固定 Route 返回必须校验 `ok`、非空 legs 和相同 routeHash；transport failure 保留 Route，确定性失效才删除并重发现。原始执行价格跨 100 bps 档位仍可提前触发同一协调器，不能另建并发请求。
- Route、QuoteRate 和执行质量 baseline 统一保存在 IndexedDB `w.swapCache.v1` 的 `routefi/routes` 单记录中，并 hydrate 为全局最多 64、单链最多 32 条的内存 LRU；不设置 freshness TTL，按 chain、方向、Exact Input/Output、feeMode、slippage、fee config 和 QuoteEngine identity 隔离。首次探测 BigInt structured clone，mutation 经 revision + 单 writer queue 串行写入；连续 30 天未访问、schema/config/Route/hash/BigInt 无效的数据及时清理，IndexedDB 失败回退内存。
- 持久化 QuoteRate 和本地 estimate 只用于即时显示，继续保留非常用代币 0.8% UI-only 偏移；它们永远不得生成 executable key、amountOutMin、final calldata 或直接广播交易。切币时必须清空旧币对 preview、executable key 和被动侧金额，但保留用户主动输入；有有效金额时，新币对 display QuoteRate 缓存读取必须立即启动，不得进入 selection idle/链上读取调度队列。chain、币对方向、Exact Input/Output、feeMode、fee config 和 QuoteEngine identity 匹配时可在 pool 检测完成前按保留金额自动恢复仅展示的本地 estimate，且连续切换两个同为持久化来源的历史币对时必须按 QuoteRate 实例变化重新计算，不能只监听相同的来源标识；selection 确认进入内盘时必须立即清除。自动滑点在切币后短暂回退到第三方值时，display Rate 允许跨 slippage 复用最近 baseline；Route 执行、正式报价和 executable snapshot 仍必须按有效滑点严格隔离。成功且上下文匹配的 `quoteBest*`/`quoteRoute*` 可生成内存 executable snapshot；3000ms 只控制报价 freshness 和后台刷新，不得因到期禁用交易。点击可认领最近一次同上下文成功 snapshot 并冻结本次 Route，由 `eth_estimateGas` 校验当前链上可执行性；金额、币对、方向或钱包上下文变化后仍必须等待对应的新 snapshot。
- RouteFi allowance、输入币余额、钱包原子批量能力与 Default Gas Price 必须在按钮可用前按上下文提前准备；raw allowance 按 chain/account/token/spender 只读取一次并缓存，修改金额只能用缓存值重新比较 required input，不得清空 readiness 或再次上链读取。approve receipt success 后主动复查一次，swap receipt success 后在后台标记 stale 并复查。按钮事件只消费最近一次同上下文 executable quote、余额、allowance、capability 和设置弹层 Gas Price 快照，不得重新发送余额、allowance、`eth_gasPrice` 或 capability 读取。非批量 RouteFi 提交只执行携带冻结 `gasPrice` 的 `eth_estimateGas`，按 120% 向上取整后拉起钱包交易；不再额外执行最终 `eth_call` 或 Gas 余额资金门禁。EIP-5792 原子批量继续由钱包管理整批 gas。
- FourMeme、OpenFour、Flap 合约提供的 `lastPrice` / `price` 是募集 quote asset X18，不是 USD X18。Handler 必须读取池子的实际 quote asset 后换算：原生 BNB / WBNB 使用 Chainlink BNB/USD，其他资产使用 RouteFi USD 参考价；quote asset 或其 USD 价格不可用时返回 0，禁止把原始募集币价格直接标记为 USD。
- 项目内固定 EVM RPC 必须通过 `pnpm rpc:add` 录入：开发期校验 Chain ID，HTTP transport 同时检测 JSON-RPC Batch 能力并写入结构化配置；用户端不得重复请求 `eth_chainId` 或主动探测 Batch。所有供应商节点统一按自定义 HTTP 或 WSS 完整 URL 录入，不再保留 NodeReal Key/URL builder 特例；每个 endpoint 必须带 `disabled`，默认 `false`，禁用后不得进入用户端测速、排序或故障切换，开发期联网复核也应跳过。节点 ID 必须由 chain、transport/provider、可读域名/路径尾标识和确定性短指纹组成，不再使用随机 UUID；疑似凭据的长路径只允许暴露末 4 位并附加不可逆指纹，不得把完整 URL/凭据带入 ID、确认日志或 sessionStorage。
- EVM RPC 必须按用途隔离：生产节点只写入已提交的 `rpc-nodes.json`；内部开发节点只写入 gitignored 的 `rpc-nodes.internal.local.json`，由 Vite `serve` 配置期注入，任何 `vite build` 均注入空内部配置。不得把内部节点和 `developmentOnly` 标记一起放入公共 JSON；生产构建必须执行内部 URL/Key 泄漏扫描并在命中时失败。
- EVM RPC 首屏在 `AppRuntimeLoader` 内与 EvmShell chunk 并行执行 quick selection：每节点并行读取 1 次 `eth_blockNumber`、单节点 800ms 超时、全局 1400ms 截止，完成或超时后才放行页面；随后后台执行原有每节点 4 样本完整测速，新链同样先 quick 后 full。WSS 建连只作为可达性门禁，建连耗时不得进入 RTT 排名，完整测速的 4 次消息必须复用同一 probe socket。每次成功区块响应必须记录观测时间，按链级 `expectedBlockTimeMs`、本轮最早/最晚观测时间差和 300ms 传播宽限动态计算区块容差，至少 1、最多 5 个区块；容差内统一视为同步并优先比较 RTT，只有超出容差才按真正落后节点降级。排序依次为成功次数、同步/落后分组、落后组区块差、RTT 中位数、抖动和配置顺序。
- RPC 测速完整排名必须保存在当前标签页内存和不含完整 URL/Key 的 `sessionStorage` 快照中；节点 ID 最多携带疑似凭据末 4 位脱敏标识，并以配置 schema/revision 隔离。429、超时和网络错误只影响公共只读 transport：当前请求允许 fallback，后续请求跳过冷却节点；业务 revert 不得惩罚节点。HTTP Batch 实际调用失败时只做当前会话防御性降级，不恢复运行时 Batch 能力探测。
- 流动性管理只保留 V2 / V3。V4 / Pancake Infinity 流动性管理已废弃，后续不要新增或恢复相关 adapter、配置、UI、测试和 TODO，除非有新的明确计划推翻该决策。
- RouteFi Handler 测税按 route family 分级：纯 V2/V3、1–4 条连续且每 leg 单池时，必须把完整买入 Route 逆序逐腿反转并验证同池卖出 Route；买入 Route 含 `protocolType=2`（Pancake Infinity）或 `protocolType=4`（Uniswap V4）时不得伪造反向 adapterData，改用 Handler 原始 `simulateTokenTaxes` 独立发现 buy/sell 最优路线。V2/V3 adapter、token 连续性、fee、pool、route hash 校验失败以及 Custom Router/未知协议仍保持 `unavailable/failed`，不得借 V4-family fallback 掩盖实现错误。
- Infinity/V4 的 independent-route 只属于 `eth_call` 测税回退，不得用于用户交易重选路线，也不得恢复 V4/Pancake Infinity 流动性管理。用户交易仍必须按最近一次同上下文成功 quote 的固定 Route 提交，并由 `eth_estimateGas` 校验当前可执行性。
- Handler 测税结果必须以单 token evidence 为缓存单元，在组合币对方向税率之前按 chain、effective account、模拟模式、route/context hash、Handler/config/cache schema、样本金额、transfer probe 和 flags 隔离；缓存只保存在内存并使用有界 LRU。paired-route 成功结果 fresh 60 秒、stale 5 分钟，independent-route fresh 30 秒、stale 2 分钟，失败/不可用负缓存 15 秒；stale 只能展示并触发单次后台刷新，不能直接参与自动滑点。
- EVM Swap 自动滑点在没有用户历史偏好时默认开启，用户明确选择手动滑点后持久化关闭状态。自动滑点优先使用当前方向非 `null` 的 Handler 实测税率；`status='failed'` 但当前方向已经得到税率时仍视为 Handler 可用。Handler 当前方向没有税率时，GoPlus 与 Honeypot 的有效方向税率统一为 bps 后取算术平均值并向上取整，只有一个有效来源时使用该来源；两者都不可用时保留自动偏好并临时使用已保存的手动滑点。第三方候补允许参与 `税率 + 1%` 自动滑点，不与 Handler 比较或验证，不新增税率来源/差异 UI。有效滑点超过 10% 时不得阻止报价或交易，只把 Swap 交易按钮切换为 warning 背景；手动和自动滑点仍共同遵守 80% 总上限。
- GoPlus/Honeypot 候补只接受成功、方向明确、可解析且处于 `0–10000 bps` 的值；0 税是有效值。Honeypot 明确 `simulationSuccess=false` 时不得使用其税率。第三方 5 分钟风险缓存与 Handler 路径缓存必须使用独立命名空间。
- 测税准备必须优先复用 fresh 路径缓存和兼容的 confirmed/seed quote。只有 chain、标准化后的 native/wrapped 方向、token、Exact Input、feeMode、配置版本、slippage 和样本金额完全一致时才能复用整份 quote；金额不一致时只能复用兼容 route，并按 `0.001 BNB` 样本重新 `quoteRouteExactInput`，不得复用旧 `amountOut`、UI-only 偏移值、final calldata 或提交边界数据。复用与测税不得阻塞主交易 quote。
- 同一静态数据 client 对 `/manifest.json` 必须共享进行中的请求，并在与后端 `max-age=60` 一致的 60 秒内复用已校验的内存快照；Banner、token list 和榜单不得在同一次首屏刷新中各自重复拉取 Manifest。Manifest 与其索引的内容 JSON 必须分别获得完整的 8 秒请求预算，禁止让慢 Manifest 消耗内容请求超时。失败不得进入快照，网络刷新按 1/3/10 秒限次重试；Banner、token list 和榜单先消费 last-known-good 缓存再后台刷新。冷缓存网络失败必须标记为 `unavailable`，不得伪装成合法空数组；内容 JSON 仍按 Manifest hash 和 last-known-good 规则处理。
- localStorage 按数据生命周期分层：静态数据不按来源 URL 拆 key，只允许 Banner 全局一条、token list/榜单每链每功能一条；token metadata 每链聚合且最多保留 256 个 fresh 条目；主题、语言、网络、交易设置、榜单显示和钱包类型提示统一写入 `w.userPreferences.v2`。交易历史、账户/链相关业务数据、pending 交易与 session RPC 健康状态继续使用独立记录，不得并入用户偏好。
- EVM 代币列表余额必须在钱包连接、静态列表就绪且首屏 secondary delayed idle 后通过额外低优先级 idle 后台预取，选择器打开可提前触发但不得重复发起整表读取。读取顺序固定为当前交易对、common token、导入币、榜单币和其余列表；ERC-20 每批最多 40 个并串行执行，缓存按 chain/account/token 隔离，fresh 60 秒、stale 最多展示 5 分钟，进行中请求必须去重。自定义代币地址形成有效导入预览时，必须用同一 Aggregate3 计划读取缺失 metadata、连接钱包的 `balanceOf` 和 Handler 池类型；余额写入既有账户缓存并由后续 selection 复用，池类型只作为 5 秒内可消费一次的内存预探测，不得并入 7 天 metadata 缓存。RPC/Multicall 单项失败保持 unknown，禁止伪装为真实 0；成交 receipt 成功后必须强制绕过缓存刷新本次交易对。
- EVM runtime 确认进入 Swap 后，`EvmShell` 应立即预取当前 Swap 页面，但 App 层仍不得静态引用 EVM 页面；代币榜单组件和数据必须从 Swap 核心 chunk 分离，并在主卡渲染后按可见性与 idle 条件加载。
- EVM Swap 选币按钮必须把 `pointerdown` 作为触摸、触控笔和鼠标共用的 runtime 预加载入口，保留 `focus`、`pointerenter` 与 click 兜底，并通过模块级 Promise 去重。该意图只允许预加载 TokenSelector、token list、selection 与 RouteFi 路径发现 runtime，不得等待下载后再开弹层，也不得提前发送 quote、余额或池类型请求；失败必须清理 Promise供正式路径重试，首屏静态边界不得回流。

## 维护要求

- 修改品牌、项目边界、报价职责或流动性范围前，必须先更新本文档，再同步 `docs/project-status.md`、`docs/frontend-reuse-guide.md` 和相关专项文档。
- 进行中规则完成实现后，从“已确认但待实现”移入“固定规则”，并同步 `project-status.md`、`completed-work.md`、RouteFi 专项文档和对应计划清理；不得长期保留“待实现”与“已上线”两套描述。
- 发现旧计划或 TODO 与本文档冲突时，优先清理或标记废弃，避免后续误执行。
