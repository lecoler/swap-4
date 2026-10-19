# 本地候选与池来源 Worker

后端 v2 的[实现与边界](backend-candidate-service-plan.md)已包含池管理、公式预筛、stream 和前端逐腿报价接入，BSC 已部署核验并在当前分支启用。BSC 完整报价不再订阅旧 Worker 来源；本文 Worker 流程继续用于其他已启用链，PGP 保持本地查询。

当前分支交易模式已启用 Robinhood、[Ethereum](ethereum.md)、[Base](base.md)、[BSC](bsc.md)、[Arbitrum](arbitrum.md)；子图及部署按链配置。Worker 和主线程降级均使用同一采集引擎，公共 UI、交易提交和未迁移链旧模式不变。候选续查部署状态见[架构与接口](README.md)。兼容基线见[旧设备兼容](../../development/compatibility.md)。

本地 V2/V3 候选及基础路径的 V4 模板与 Worker HTTP 共用候选和报价流程。BSC 首次快速路径改用已部署旧 QuoteFacade 的主路线提示；其他链沿原本地首报。均由当前 PathQuoter 核算数量，交易使用新主入口。

BSC 的 `bsc-legacy-fast-routes.ts` 按需读取旧 EI/EO 主路线，仅提取与当前配置匹配的池身份和币序列；旧数量、费用支路、执行器、授权和交易参数不进入新执行计划。V2/V3 重算 CREATE2，V4/Infinity 校验 Manager、完整 Key、PoolId、方向及当前 hookData。固定内盘首末腿仍使用当前适配器；EI 首腿或 EO 末腿需要时先报价其募集币数量，同募集币连接无需旧寻路。相同旧调用在本链正常报价刷新间隔内共享，不延长获取时间。快速路径与 Worker 并行，成功后仍按下述增量规则比较；改金额已有缓存路线报价时，不重调旧寻路或先做空模板候选。旧源失败或无法转换时恢复原候选流程，full 先就绪时不等待旧源。

首报可将路线 API 已完整核验的池身份直接组成至多八条四跳路线，按交换跳数从短到长枚举，批量调用现有 PathQuoter，不先读深度或补探模板。有本地 V2/V3 通道时，普通池列表先经过快照与实际金额比较，避免先到的小池图抢占首报。V2/V3 按配置 Factory/CREATE2 核对，V4 核对 Manager/PoolId，Infinity 另核对协议、Manager、完整 Key 哈希与币对；实际金额、手续费、EI/EO 和固定内盘腿仍由本项目合约计算。已完成的本地候选继续按金额比较，在途读取供 full 复用。仅由模板发现的自定义 Hook 端点、没有其他端点池可比较时，先等待已配置路线来源的结果；来源失败或结束后仍用原候选回退，不过滤该池。其余本地通道不等待后端。快速池图不伪造深度或宣称全量最优。

已有有效报价后，可用池图变化按本链正常报价间隔合并，最多三轮增量候选比较，不等待全部来源。相同池图或仅重复首次快速路线的池不触发读取；缺失 Key 的提前核验优先普通端点，两端均为常用币时保留两端。候选与报价串行消费，期间新数据只保留最新合并图；full 到达优先处理，最终范围不缩减。同一批实际交易路线、金额、方向、账户和报价上下文未变时，复用正常报价刷新间隔内的结果，不延长原报价时间；到期或路线变化仍询价。同一次路径 RPC 的进度与最终返回合并发布，full 不覆盖此前更优且仍有效的路线。寻路策略版本参与路线缓存身份，旧策略的路线不作为新策略首报复用。

## 职责与入口

代码位于 `src/ecosystems/evm/features/swap/modes/swap-aggregator/`。

| 入口 | 职责 |
| --- | --- |
| `pool-sources/service.ts` | 统一订阅、单实例 Worker、消息与取消、能力降级；调用方不管理 Worker |
| `pool-sources/engine.ts`、`providers.ts` | 多源 HTTP、缓存、限流、身份合并、light/full 事件 |
| `pool-sources/subgraph/`、`transit.ts`、`pancake.ts` | 独立子图、Transit 及 Pancake 候选来源；输出统一 SourcePool |
| `pool-sources/quote3.ts` | 路线摘要仅提取相邻币对，输出 SourcePair 供既有候选流程探测 |
| `pool-sources/scope.ts`、`selection.ts` | 常用/热门/募集币查询范围、允许的币序列、来源深度预筛 |
| `pool-identity.ts` | 完整 V2/V3 身份先按配置 Factory/CREATE2 本地核对；不足时批量查链，不读取风险缓存 |
| `identity-snapshots.ts` | 合并 V2/V3/V4/Infinity 缺失身份与已知池快照任务；消费后不重复读取刚返回的状态 |
| `v4-pool-identity.ts`、`infinity-pool-identity.ts` | 端点 PoolId 在 light 提前补齐缺失 PoolKey，验证 Manager、完整哈希及币对；其余身份在 full 合并 |
| `source-discovery.ts`、`source-candidates.ts` | 本地与 HTTP 来源共用串行候选会话；增量读取池状态，合并有效候选 |
| `bsc-legacy-fast-routes.ts` | BSC 旧 QuoteFacade 主路线转换、固定边界数量与同调用复用；不提供可执行旧交易 |
| 领域层 `local-pair-scope.ts` | 按本链常用/热门币限定 V2/V3 探测边，不产生全热门两两配对 |
| 领域层 `pool-identity-cache.ts` | 按链、来源配置和币对共享静态池身份；不保存深度或胜出池 |
| 领域层 `pool-catalog.ts`、`pool-catalogs/` | 逐链按需加载本地验证的常用/热门币池身份；替代已收录币对的模板探测，仍批量读取实时状态 |
| 模式与领域 `quote-source.ts` | 接入正常报价生命周期；固定路线重报优先，full 仅在更优时换路 |

Worker 只提供池元数据，不查询钱包、不新增链上 RPC，不计算交易数量。既有候选合约读当前状态，路径合约计算真实 EI/EO 数量与费用。公共 UI 仍只消费标准报价与详情接口。

## 逐链静态池目录

- `pool-catalogs/{pgp,xlayer,arbitrum,ethereum,base,bsc,robinhood}.json` 分别保存常用币、热门币及包装币两两组合中，经本链当前 Factory、fee、Hook/Infinity 模板核验的池身份。保留多个费率和已初始化但当前零流动性的池；不保存储备、价格、深度或胜出路线。没有通用模板的 Infinity Bin 仍由已有来源补充，目录不声明全市场覆盖。
- 目录在新模式准备候选时动态加载，单链独立资源，不并入首屏或请求其他链目录；加载失败和来源配置不匹配时沿原探测流程。PGP 从真实 Factory `getPair` 验证地址，完整命中时直接批量读储备；混合未知币对仍用原来的合并发现/读取方法，避免新增 RPC。
- 已收录币对使用目录中的池，未收录币对继续探测；Worker、身份缓存、Classifier 及固定首末腿提供的新池独立合并，不受目录名单过滤。实时深度仍由原候选合约读取，EI/EO、四跳、内盘和子母币约束及数量比较不变；离线全组合不扩大在线中间币范围。
- 目录是发布时验证的池集合。新增池、常用/热门币、Factory、fee 或 Hook 配置后，运行 `pnpm run validate:swap:pool-catalog -- --chain <链名> --write --compare --quotes` 更新对应文件；纯复核现有配置使用 `--compare-only --quotes`。源码中 Factory、费率、模板或 initCodeHash 不匹配会回退发现，Robinhood 特殊模板继续使用其内容 revision。
- 工具只访问公开 RPC，不加载环境文件、不签名。扫描按批完成，有读取错误则不覆盖正式配置；报告保留核验区块、覆盖范围和前后候选/EI/EO 对比。延迟取决于链和网络，不以一次样本承诺固定加速比例。

## V2/V3 本地候选

- 配置读取本链 Factory、initCodeHash、V3 fee、常用币 C、热门币 H 和包装币；端点 A/B 与这些币合并去重。仅探测 A/B 直连、端点与 C/H、H/C、C/C，不探测非端点 H/H。
- 前端计算地址，V2/V3 一并提交候选合约读当前快照。原生币按包装币发现；真实路线仍保留必要转换。V2 无池不跳过 V3，同币对保留各配置费率。
- 首次候选同批读取端点/常用币基础路径中已配置的 V4 模板及已验证身份缓存，不等待 HTTP；热门币的 V2/V3 扩展不扩大此 V4 范围。身份缓存只省去重新发现，池状态仍按现有时效读取。第三方特殊池由 light/full 继续补充。
- 四跳含固定内盘首末腿；普通部分用募集币作端点，不探测内盘币的普通交叉池。支持 `A → H1 → C → H2 → B` 及缩短路径。热门币只扩展本地 V2/V3 图，不扩大 Worker HTTP 或 V4 模板范围。
- 有可用本地报价后，light 的可用池图变化按上述合并规则提前比较；后续有效报价按原有数量比较换路。
- 选币预询价复用同一发现入口；输入金额接管进行中的候选读取，跳过尚未提交的种子报价。已有种子 Rate 只作显示估算，真实数量仍走合约。常规本地首报目标为一次候选加一次路径 RPC；Gas 续查和后续 full 不受此数量承诺约束。

## 统一订阅

```ts
poolSources.subscribe({
  chainId, tokenIn, tokenOut,
  marketContext, // 可选：普通部分端点、固定腿数、内盘端点、募集币
  tokenDecimals, // 选币/缓存中已有的精度，供 Transit 固定采样；不额外查链
  type: 'light' // 或 'full'
}, listener); // 返回幂等取消函数
```

- 每个订阅异步发布一次事件；light/full 共用采集任务，任务键不含输入数量或 EI/EO 模式，保留有序币对、普通部分端点和精度。金额变化取消旧数量计算，采集可跨订阅间隙继续至原截止时间；新币对接管后取消无人订阅的旧采集，回到该币对可重新补充。取消后的旧结果不覆盖当前请求。
- 任一来源已有可尝试连接的池时立即发布 `light`，不为尚未返回的 `/pools/quote` 等到首次窗口截止。该接口先返回时仅发布其池列表，不混入其他源待核验线索；`full` 始终合并各来源。
- 模式通过 `afterVersion` 持续订阅变更元数据，复用同一采集任务；元数据页不消耗报价次数。每轮最多三次已核验身份图快报（含 BSC 旧路线），另按上述规则合并增量候选，池与币序列预算不变。相同身份图不重复快报，已尝试端点不重复提前补齐；full 已到则优先消费 full。
- `full` 在本轮来源成功、失败、跳过或截止后发布；是本轮来源结束，不代表全链完整或全量最优。单源异常不丢弃其他来源的结果。
- 事件含 `type/chainId/requestKey/collectionId/status/dispatchReason/pools/unresolved/candidateVersion/settled/coverage/sources`；可选 `pairs` 为未证实具体池身份的币对线索，与池列表分开。服务配置/启动失败另带 `error`。
- 完整 V4 身份按 Manager+PoolId 合并，重算 PoolId；V2/V3 按池地址合并后链上验证。币对/协议冲突不按响应先后覆盖。来源不会提供执行器、授权对象、适配器或本项目的 hookData。
- V4 来源仅给 PoolId 时，在已有路线/同币对预算内，通过链配置的官方 PositionManager `poolKeys(bytes25)` 批量补齐；必须重算完整 PoolId 并匹配币对。端点池在 light 提前处理，Infinity 端点沿本链已有身份/快照读取入口补齐完整 Key；不等待所有 HTTP 来源结束。未登记、读取失败或冲突不接受，其他有效池继续报价。已验证身份复用缓存，深度仍按原规则刷新；light 正在补齐时 full 等待共享结果，避免并发重复读取。[官方接口](https://github.com/Uniswap/v4-periphery/blob/main/src/PositionManager.sol)；[Robinhood 部署地址](https://github.com/Uniswap/contracts/blob/main/deployments/4663.md)。
- full 到达即由前端区分缺失身份和已知身份。支持 `identitySnapshots` 的候选部署将 V2/V3 getter、V4 Key 补齐及同图新增池快照合入 `readPoolPage`；Infinity 使用现有 `readInfinityPage`，经 Multicall3 与普通页共享一次 RPC 及 3000 万 Gas 预算，分别按游标续查。已缓存完整 Key 不重复读取；无效 Infinity 身份沿现有寻路周期冷却，新完整 Key 可立即核验使用，不缓存流动性失败。light 正在读取时不启动重叠的 full 快照；light 报价期间仍可准备 full。返回后按原规则核验、选图和枚举；缺失身份揭示了新连接或状态已过期时正常补读，不为凑一次 RPC 删池。新旧阶段共享短期快照、原时效及迟到隔离；旧部署保留分开读取兼容。仅取首报的预询价不启动 full 准备。
- 快速身份图与带深度的完整候选分别比较；不能仅因 PoolId 列表相同，跳过 full 的按金额选路。两次完整候选与快照均相同且报价仍新鲜时，才省去重复报价。

## 来源与查询范围

按 `config/<链名>.ts` 的 SourceProfile 装配网络标识、常用/热门币、包装币、Manager、接口及时间参数。当前启用 Robinhood、Ethereum、Base、BSC、Arbitrum 和 X Layer；PGP 仅使用本地 V2，不启动 Worker。新链必须提供自己的 Profile，不默认套用其他链。

三个自有池接口按有效数据及现有适配器启用，不因接口接受 `chainId` 就全链添加：

| 链 | `/pools/quote` | `/pools/quote2` | `/pools/quote3` |
| --- | --- | --- | --- |
| BSC | 启用 | 启用 | 启用 |
| Ethereum、Base | 启用 | 不启用 | 不启用 |
| Robinhood | 启用 | 不启用 | 不启用 |
| Arbitrum、X Layer、PGP | 不启用 | 不启用 | 不启用 |

`quote2` 后端只接受 BSC/Base/Robinhood，但 Base/Robinhood 样本的池无法匹配当前配置 Factory，Infinity 也没有适配器，因此仍只启用 BSC。其他链的 `quote3` 尚未核验到有效线索；Arbitrum/X Layer 的 `quote` 未取得有效池元数据，暂不启用，不代表上游永久不支持这些链。Ethereum/Base 的 `quote` 有通过本链身份校验的样本；同一响应中的其他平台池仍由原 Factory/CREATE2、Manager/PoolKey 校验排除，不增加平台支持范围。

| 来源 | 当前启用链 | 使用数据与限制 | 上游公开速率口径 |
| --- | --- | --- | --- |
| DEX Screener | BSC、Robinhood、X Layer | `token-pairs/v1/{chain}/{token}` 返回单币池列表、币对、协议标签、美元流动性；V4 可能缺完整 Key | 当前接口 [300 次/分钟](https://docs.dexscreener.com/api/reference)，不是 profiles 接口的 60 次/分钟 |
| GeckoTerminal | BSC、Robinhood、X Layer | 公开 `api/v2/networks/.../tokens/.../pools`，读取关系字段、美元储备和分页，不使用网页 dex-api | 公共 API 的[官方公布值为 30 次/分钟](https://apiguide.geckoterminal.com/changelogs)，每页单独请求 |
| 自建 Graph 反代 | Ethereum、Base、Arbitrum、BSC | 前三链为 Uni V2/V3/V4；BSC 为 Pancake V3、Infinity Bin、Uni V4。读取身份、TVL 及索引时间；停用项见 [BSC](bsc.md#子图来源) | 按账号/API Key 的额度与限制；未确认统一公开 QPS。[月查询额度与速率不是一回事](https://thegraph.com/docs/en/gateways/subgraphs/consumer-side/pricing-payments/) |
| Transit `/pools/quote` | BSC、Robinhood、Ethereum、Base | 固定金额采样路线的 V2/V3/V4 池身份，无深度或可执行报价 | 未核实所用上游接口的公开固定数值；自有代理不取消上游限制 |
| Pancake `/pools/quote2` | BSC | V2/V3/Infinity CL/Bin 池提示及原始储备/L；接入边界见下文 | 未核实 `pancakeswap.finance/api/pools/candidates` 的公开固定数值 |
| Quote3 `/pools/quote3` | BSC | 现有裁剪接口仅保留 TokenPocket `dexs.bestPath`，作为相邻币对线索，无具体池身份；不采用上游数量与拆单比例 | 未核实所用 TokenPocket 接口的公开固定数值 |
| Robinhood Pools | Robinhood | `rhpools.lol/api/v1/pools`：完整 V4 Key、储备与活跃 L，按单币游标分页，当前每页 100 条 | 未确认公开数值 |
| GoPlus | BSC、Robinhood | `token_security` 中 UniV2/UniV3 地址线索、费率与美元流动性；与风险检测共享原始响应 | 免费 API [30 次/分钟](https://docs.gopluslabs.io/reference/support)；更高额度需按服务方授权确认 |
| Honeypot GetPairs | Ethereum、BSC、Base | V2/V3 地址、币对、协议提示及美元流动性，不补 V4 | 未确认统一公开速率；[每币最多返回 10 池](https://docs.honeypot.is/pairs)是结果数量限制，不是请求速率 |

以上以当前分支 SourceProfile 和公开文档为准，不是线上限流压测，也不代表各接口覆盖全市场。未确认数值不表示无限制；迁至后端后需按来源及实际账号/出口统一管理额度。除 HTTP 来源外，本地静态池目录、身份缓存、受配置约束的链上探测，以及 BSC 旧 QuoteFacade 快速路线也在使用；这些受 RPC 节点额度约束，不占上述第三方 HTTP 配额。

当前仓库的 Nginx 配置对 Graph、三个 `/pools/quote*` 和 DEX/Gecko 反代共用 **32 个并发请求**的限制，已无每 IP 每分钟 60 次规则；并发数不是每秒或每分钟限额。三个池接口及 Graph 的短缓存当前为 5 秒，前端来源任务通常复用 30 秒，两者不等于上游允许速率。具体服务器与缓存契约见 [后端文档](../../../backend/README.md)，线上现值需单独核验。

不启用未通过浏览器直连验证的 DexPaprika/Pancake 原始接口。BSC 的 Pancake 来源使用已部署的 `/pools/quote2`；DEX/Gecko 的固定公开路径支持直连失败回退，见下方公共 HTTP 规则，其他来源不自动套用代理。Worker 不直接请求 mytokenpocket 地址，仅通过自有 `/pools/quote3` 获取裁剪后的路线摘要；Transit 池身份仍来自 `/pools/quote`。旧 Java V4 目录 provider、分页及等待其他来源补查的逻辑已退出 Worker。

全市场单币来源不查询常用币、热门币、募集币和固定内盘端点。Graph/Transit/Pancake 使用当前普通部分端点；内盘采用募集币，不向来源传固定内盘端点。热门名单不逐币追加 HTTP。

### 独立子图模块

- `subgraph/config.ts` 仅配置服务器别名及协议字段，`provider.ts` 负责查询和解析，`types.ts` 定义配置；SourceProfile 的 `subgraphs` 为空即可停用。其他链扩展时显式调用 `subgraphSources(chainId)`，不改公共 UI。Robinhood/X Layer 没有已配置子图，自动跳过此来源。
- 每协议一次 POST，正文用别名合并查询。端点与常用币、端点直连、常用币之间默认用精确币对条件，每币对最多 8 池；V2/V3 可由链 Profile 配置 `v2PoolLookup`/`v3PoolLookup`，按同范围计算池地址并用 `id_in` 查询，复用本链已核验的 Factory、initCodeHash 和全部 V3 费率。普通端点的两侧索引仍各取 16 池，热门/募集/常用端点不展开全市场。跳过纯 ETH/WETH 转换币对，无全量分页。
- V4 通过 `subgraphRequest` 标记常用币连接池片段，供[后端短缓存](../../../backend/README.md#graph-常用连接池缓存)跨端点复用；完整 query 始终保留原范围。该能力按子图 ID/查询隔离，四链共用，不新增 HTTP/RPC，不改变 V2/V3 查询或 Worker 五秒期限。Base 替代索引已在后端切换，冷查询超时边界见 [Base](base.md)。
- 币对及端点查询按 reserveUSD/totalValueLockedUSD 排序；地址查询最多返回 1000 池，无需排序。只返回池身份、TVL 与索引时间，不返回未使用的储备或 liquidity；Infinity Bin 保留 reserveX/reserveY 排序，但不返回储备值。TVL 与获取时间只供来源粗筛，真实深度仍由候选合约读取。V3 地址查询的费率维护与实测入口见 [Ethereum](ethereum.md)。
- V4 重算完整 PoolKey。部分子图的 feeTier 是当前 LP 费：只有将动态标记 8388608 带入后重算 PoolId 一致，才接受该动态 Key；不会把当前费率直接作为初始化费率。
- `messari-v3` 以 `liquidityPools/inputTokens/fees` 映射 V3 身份，普通端点一次取 32 池；地址查询范围不变。Infinity CL/Bin 使用各自字段，返回 Manager + PoolId 线索，经既有批量身份/快照入口核验后进入候选。具体启停、费率与排序口径见 [BSC](bsc.md#子图来源)。
- 协议查询并行且失败隔离；GraphQL 错误、索引错误和超时不冒充完整结果。Base 当前查询限制与验证入口见 [Base](base.md)。

### Transit 采样

- GET 的六个字段遵循[后端接口](../../../backend/transit.md)。每轮来源任务仅请求一次；固定采样默认输入 1 个代币，Robinhood/Ethereum/Base 的原生 ETH/WETH 为 0.001，金额为最小单位整数字符串，修改交易金额不重启来源任务。
- 精度来自模式传入的选币数据、常用/热门配置或现有元数据缓存。缺少募集币精度时跳过该源，不猜 18 位、不增加 RPC、不等待详情接口。下一次正常报价有元数据时可重新采集。
- 严格校验链/币对、协议身份与 Manager；V4 Key 完整时重算 PoolId，缺 Key 保留 unresolved 线索，不补造 Hook/费率。Factory/CREATE2 由现有候选消费层核验。
- 仅保留池身份和来源；不消费 Transit 的金额结果、calldata、spender、收款地址或 hookData。所有结果标记 partial，不当作全市场目录，不用于证明某币对完整覆盖。
- 选币识别期间预连接后端域名，不额外请求 API 或 RPC。后端仅对成功非空池身份缓存 5 秒，同参数跨用户共享并合并在途请求；前端仍实时进行金额报价。1 秒是首个真实报价的优化目标，不能保证冷连接、上游超时及 RPC 波动下的最坏延迟。

## Pancake 候选来源

- 仅 BSC Profile 启用 `pancake.endpoint`。请求 `GET /pools/quote2`，只传 `chainId/addressA/addressB`；内盘使用普通部分募集币端点，保留原生币零地址，不需要金额、精度或钱包。其他链没有此来源请求，后端契约见 [Pancake 接口](../../../backend/pancake.md)。
- 每轮币对采集只请求一次，light/full 及缓存订阅共享结果；与现有来源并行，不阻塞已有 light。异常、取消和 429 沿公共 HTTP 机制处理，`pancake` 冷却独立于同域名的 Transit/Graph。
- 映射 V2/V3/Infinity CL/Bin 为统一池提示，保留原始储备/L 整数字符串及上游更新时间，不当作美元深度或实时链上快照。V2/V3 沿原有 CREATE2 核验；Infinity 核对已配置 Manager，用 Hook、明确的动态标志或固定 fee、tickSpacing/binStep 与位图本地构造完整 PoolKey，仅重算 PoolId 一致才保留 `infinityKey`，不新增身份 RPC。仍无法匹配的提示沿当前启用流程处理；新后端 v2 按其不额外补查规则跳过。无需修改交易合约或公共 UI。

## Quote3 币对线索

- 按链配置 `quote3.endpoint`；当前仅 BSC 启用。沿用 Transit 六参数与固定采样、已有精度，内盘使用普通部分募集币端点。每轮采集一次 GET，light/full 和缓存订阅共用；不请求钱包或额外精度 RPC。
- 校验响应链、路线端点、地址、四跳（含固定腿）和常用端点规则；原生/包装币归一，过滤环路及固定内盘币，提取相邻币对去重。`exchange` 不决定协议；金额、比例、calldata 不进入交易计划。
- 币对线索进入现有有界路线图，完整线索路径在同一预算内保留优先级；不将全部代币两两配对。V2/V3 使用本链 Factory/费率；V4/Infinity 仅使用现有模板和已知 Key，不能据币对猜任意自定义 Hook。
- 与既有候选池任务合并批量核验，复用短期快照；不按每条线索单独请求 RPC，也不让币对线索绕过读池阶段。数据量触发原有 Gas 续查时仍可增加批次，不承诺总 RPC 恒定。
- 单源超时、空结果和错误不阻塞已有 light；full 仍受原有五秒总期限约束。Quote3 使用独立失败冷却，无自动重试，不影响同域的 quote/quote2/Graph。仅有线索时事件可以为 ready，但不等同于已找到可交易池。
- 浏览器验证复用 `scripts/dev/audit-pool-sources.mjs --worker --proxy-chain 56 --configured-profile --quote3-only`，可指定 `--input-token/--input-decimals/--token/--report`；加 `--fallback` 验证无 Worker 的旧设备降级。

## 路线及预筛边界

固定腿计入四跳，ETH/WETH 转换不计池跳数。地址统一小写，转换仍保留在真实执行计划中。

| 交易 | 允许结构（含其缩短形式） |
| --- | --- |
| 普通币 | A → P → C → Q → B；P/Q 是端点直接配对币，C 是常用币 |
| 买内盘 | A → C → F → T，或 A → P → C → F → T；F→T 固定 |
| 卖内盘 | 上述反向；T→F 固定 |
| 双内盘 | T1 → F1 → C → F2 → T2 |

上述为 Worker 来源筛选结构，保留直连、共享配对币和有池证据的 P/Q 直连。与本地受限图合并后，在允许边上枚举不重复代币的四跳路线；固定腿仍计入上限。仅使用 Worker 的链继续核对入选币序列。

最终拼接统一执行常用端点规则，覆盖快速身份图、本地/full 金额预筛和缓存路线复用：普通部分仅输出为常用币时允许 `A → P → C → U`，仅输入为常用币时反向执行；保留直连及缩短形式，最多三次普通交换，P 只贴近非常用端点。两端均为常用币时，中间节点也必须是常用币；两端均非常用币时沿用原规则。固定首末腿先单独保留，再检查普通部分，整笔仍最多四跳；子母币仍须遵守指定母币/Factory，原生与包装币按同一常用币判断。热门币不自动视为常用币。限制在枚举前缀时生效，不让无效组合占用报价预算；缓存版本随规则隔离，读取时再次检查。各链读取自己的常用币配置，不增加 HTTP/RPC，不改公共 UI 或合约。

Worker 来源预算：端点配对币最多 8 个、每币对来源池最多 8 个、缺身份地址每端点最多 8 个、普通币序列最多 8 条。预筛保留最低已知静态费率和两个未知/Hook 名额；固定池独立保留。本地图不按缺失的第三方美元深度裁剪；合并后使用[按金额预筛](README.md)，保留不可建模端点的桥接备选。

选币时 PoolClassifier 已确认的普通市场 Pool/PoolKey 直接并入 light/full 候选，并在上述来源预筛中保留；仍核对本链配置来源、读取当前深度及参与金额比较，不把已毕业/Live 市场强制成固定腿。冲突的 HTTP 身份不能覆盖这份链上识别结果，不新增识别 RPC。

美元深度只作同币对/路线的预筛提示，保留来源、单位和获取时间；零值与未知区分，过期值按未知处理。储备和 L 不当作美元 TVL，不跨币对直接比较原始数值。最终由当前链上深度、金额预筛和保留路线的实际报价决定结果；不能保证全局最优。

基础模板只补探入选结构允许的边，沿用常用币通用模板及当前热门币 Hook 配置；已有 V4 池的币对跳过重复模板。Factory/Manager/hash/StateView 和 hookData 来自本链配置。

## 缓存、失败与兼容

- 元数据任务缓存 30 秒，金额变化直接复用；过期后先提供保留的池身份，同时刷新来源，旧深度提示保留原时间，报价仍读取当前链上状态。取消的采集重新订阅时重启，已收集身份仍可先用。Robinhood 每轮来源采集最多 5 秒，所有来源共享截止，到期停止未完成请求并返回已收集结果，标记部分覆盖。截止结果沿原始任务时间复用缓存；5 秒不含 Worker 启动及后续候选、链上报价耗时。独立来源并行 HTTP，同源分页顺序执行。
- `shared/http/source-http.ts` 管理缓存、在途共享及消费者取消；`source-transport.ts` 统一处理 HTTP 错误、冷却和有限重试。普通第三方按主机，Graph 按链/协议别名，Transit 独立；DEX/Gecko 进一步按来源及直连/反代通道隔离，429 不再暂停同一反代域名下的其他来源。网络失败、请求自身超时、408/5xx 使用 15/30/60/120/300 秒退避；429 优先使用有效 `Retry-After`（秒数或日期，含零），缺失时才使用默认退避。取消不记失败，404 不熔断整站，冷却期间仍可读取有效缓存。
- `market-source-options.ts` 只为 DEX 代币池、Gecko 代币池/OHLCV 配置 `api.muskswap.club/market` 反代。真实业务请求优先直连，直连等待上限 2 秒；仅 fetch/响应传输失败或自身超时才尝试一次反代，HTTP 429/5xx、取消、JSON/数据解析错误不触发切换。直连失败且反代成功后，在当前实例中按来源记忆 5 分钟，到期由下一次业务请求重新尝试直连；两路失败不建立反代记忆。不调用地区/IP 查询服务，不后台探测。
- DEX/Gecko 的只读请求允许至多一次 429 自动重试，等待时间附加 50～249ms 随机延迟，同来源并发只放行一个恢复请求。等待超出本次剩余预算则返回错误，留给后续业务调用恢复；最后消费者取消即终止等待。Worker 保留整轮 5 秒截止，K 线共享实现默认单次 HTTP 10 秒；RPC 节点恢复、页面刷新、交易提交不迁入此模块。
- `shared/market/gecko-kline-client.ts` 为 EVM/Solana 的池发现和蜡烛读取复用公共传输，保留业务解析及 `GECKOTERMINAL_RATE_LIMITED` UI 错误。Worker/主线程和各 K 线实例共享代码而非跨线程内存。前端原有任务/业务缓存时间不因后端 5 秒缓存改变；代理数据按请求开始时间减 5 秒保守计龄，不把缓存响应当成刚获取的新观测。后端缓存与错误契约见[后端反代](../../../backend/README.md#dex--gecko-反代契约)。
- `domains/token-security/goplus-source.ts`、`honeypot-pairs-source.ts` 按链/币管理共享缓存和在途请求。风险检测允许缓存 5 分钟，池来源要求 30 秒，命中不刷新获取时间。Worker 经 `token-source-bridge.ts` 的私有 `token-read/result/cancel` 消息使用主线程服务；降级引擎直接使用同一服务。取消一个消费者不终止其他消费者，不在公共 UI 中编排数据源。
- Honeypot 只读取普通端点，不扩展关联币；接口当前每币最多返回十池。Worker 消费者限时 2 秒，失败/超时保留其他来源，沿用 HTTP 冷却与任务总期限。只投影已校验的币对、地址、协议提示及流动性，忽略 Router 和浮点 Reserves；候选层仍按配置 Factory/CREATE2 验证。风险的 IsHoneypot 查询独立保留。
- HTTP 在途请求按规范化请求共享，取消一个消费者不会中断其他消费者；原始获取时间不因缓存命中而刷新。最后等待者取消后停止未完成采集。
- 本地/light/full 候选按链、部署和来源配置串行消费，共享跨交易币对的短期状态；full 的合并准备可与快速报价重叠。池状态从读取发起时间计龄，正深度、零深度及失败状态使用本链 getQuoteCacheSoftTtlMs；不存在/未初始化的模板状态只在内存复用至 30 秒重新发现周期，来源新提供的精确池身份立即绕过该负缓存。只读取新入选或过期池，修改金额仍用当前金额重新筛选并真实报价。
- 静态探测结构只在内存复用：V2/V3 推导地址按协议、Factory、initCodeHash、币对和 fee 区分，最多 8192 项；本地允许连接图及来源合并后的邻接表分别最多 48 项，范围变化重建。图为只读，不携带深度或实际连通结论；推导地址不代表池存在，所有配置费率保留；仅已链上读取的无池状态按上述重新发现周期复用，不延长可用池的实时状态期限。
- `w.swapCache.v2` schema 5 新增 `swap-aggregator-pool-identities-v1`，保留旧 store。按配置指纹＋无方向币对索引读取，内存优先、在途合并、异步批量写入；磁盘读取超过 25ms 则本轮继续发现，损坏/阻塞/不支持时降级。每链磁盘最多 4096 条，保留 30 天并按使用时间清理；内存最多 512 个币对、4096 条。
- 仅保存已确认存在的池身份：链、协议、Factory/Manager、池地址或完整 V4 PoolKey。V2/V3 回读按配置重算 CREATE2，V4 按完整 Key 重算身份；重新绑定当前 reader/sourceIndex。储备、L、sqrtPrice、实时费率、市价、深度、报价和“最大池”不落盘；不持久化负查询，也不把身份缓存当完整目录。新增 fee/池继续按正常发现进入集合，缓存不能压制模板补探。
- V2/V3 币对及地址可按本链 Factory、initCodeHash 和费率准确匹配时省去身份 RPC；V3 可枚举已配置费率。V2/V3 的 light 仅使用本地可核对或已缓存的身份，不串行等待可选身份 getter；其缺失信息在 full 批量核验，即使两阶段元数据版本相同也必须处理。端点 V4/Infinity 的提前补齐遵循上方独立规则。延后不计为失败。已核验不支持的身份冷却一个正常寻路周期，新完整信息可提前本地核对。池存在性及流动性始终由后续链上状态读取或真实报价确认。
- V2/V3 身份预算按池的实际币种归属筛选；币对来源的 `queriedTokens` 只用于币种不完整的身份线索。公共桥池不能仅凭查询标签占用另一个端点的名额。完整身份先本地核验再按原预算筛选，保留分类器保护池、已证实身份、低费和未知候选名额，避免高 TVL 的不匹配地址占满预算后无法补回真实池。既有八条币序列、每币对八池范围内，按配置 Factory/CREATE2 完整核验的中转身份独立保留，包括来源提供的非模板 V3 费率；它们不增加身份 getter。未知深度的币序列优先保留已发现的非常用端点连接，再按跳数排序，避免纯模板短路径挤掉“常用币→配对币→端点”的中转探测；完整深度路径及原有预算仍按既有规则筛选。
- 已限定边的稀疏图不受“最多 6 个币”限制。启用 `snapshotPages` 的部署在同一次 RPC 中按协议读取预算细分 calldata 分组，避免巨大内部 payload 占用编码预留 Gas 导致提前返回；不是拆成多个 RPC。合约仍按剩余 Gas 返回游标，确需续查时顺序执行；旧部署继续原组包边界。具体接口与启用状态见[候选池合约](README.md#候选池合约)。
- 已判定无连通路线的候选阶段跳过空路线 RPC，继续等待后续来源；固定内盘/转换仍依候选结果判断连通。
- 已核验端点池的非常用配对币到包装主币连接，随原 V2/V3 身份/深度批次补读，不扩展 V4 模板。该参考桥状态独立留给市价，即使交易连通筛选没有保留它；复用同一状态缓存和 Gas 续页机制，不另建报价请求。
- 元数据版本相同且状态有效跳过候选准备；最终池/币序列未变且报价有效时不增加路径 RPC。light 增量次数及快报条件遵守统一订阅约束；full 已先到则合并为一次候选，不叠加旧 expandCandidates 或持续批量寻优。
- 同币对、金额、方向、账户、收费/税率与准备上下文、缓存路线完全一致时，可复用正常报价刷新间隔内的真实数量（含刚完成的预询价），重新绑定 requestKey 并保留原 createdAt/expiresAt。配置、固定腿、收款人、EO 转账证据变化、时钟回退或到期均重新报价；UI 公式估算不能进入此缓存。
- 进行中的同金额报价由模式层 `pending-quote.ts` 接续：自动滑点或旧体系 `exactOutTaxBps` 更新只重新绑定本次限额，不取消重启候选流与寻路；沿用输入防抖窗口交接订阅，换币、金额、账户、收款人或交易身份变化立即切换。清空金额且没有接续者时终止任务。结果不延长真实报价时间，提交前校验保持不变。
- 市场报价身份包含阶段、池、募集币、协议、固定腿来源及买卖能力；详情新增税率/进度/价格可用字段不改变市场身份。EO 路线扣减仍按既有转账证据处理；重复进度及最终返回同一已校正路线时，复用仍新鲜的校正结果，过期或路线/扣减上下文变化仍重新固定报价。
- 已完成同金额寻路的维护刷新可只订阅 full；金额变化、冷启动及只有预询价路径时仍消费 light/full，避免薄池重报成功阻止新端点提前比较。快速结果可缓存路线，但完整候选流程结束前 `searchedAt` 保持 0；取消或被新请求替代不写入寻路刷新时间，同金额接续仍采集并比较完整来源。正常结束的失败仍遵守原重试间隔。固定重报或新鲜数量复用仍先发布，且不推迟重新寻路周期。完整池来源长时间未结束时，在报价硬期限前预留软期限做一次固定路线保鲜，不重读候选、不重复寻路；保鲜失败本轮不循环重试，仍遵守真实报价有效期。
- 所有来源空/失败时仍可尝试允许范围内的基础模板和固定腿。链上失败沿既有错误/未完成规则处理，不自动放宽 Gas 或付款限额。
- 候选与报价续查顺序执行；路径 RPC 提交本轮全部已选路线，合约在完整路线之间按剩余 Gas 停下，不再按固定八条拆 RPC。预筛路线预算见[按金额预筛](README.md)，与续查机制不同。Worker 不承诺消除所有 OOG，也不保证每笔固定两个 RPC。
- 按 Android Chrome/System WebView 80+、iOS Safari/WKWebView 14+ 的 ES2020/BigInt 基线构建。Worker 创建失败、2 秒启动握手未完成、运行/消息错误时，终止该 Worker 并懒加载主线程同一引擎；只续接未完成订阅，不循环重建 Worker。不用 UA 分支，不依赖新版 AbortSignal 辅助方法。

## 验证与诊断

使用 [验证工具](validation.md#工具入口) 中 `audit-pool-sources.mjs --worker` 构建真实 Worker 后在临时浏览器运行；`--fallback` 移除 Worker 和新版 AbortSignal 能力，`--quote` 增加候选及 EI/EO 只读核验，`--market` 复用识别与固定腿映射。`--flow` 运行实际新模式工厂，分别记录选币识别、首报、固定刷新和金额变化的首个可用结果/全程耗时/RPC 数；仅替换测试构建的 RPC transport，不改生产配置。测量不含公共 UI 的余额、市价与税率请求。`--proxy-chain 1|56|8453|42161` 单独核验三种子图与 Transit，记录来源请求数和协议深度，不代表旧链交易引擎切换；`--source-timeout` 仅用于诊断，产品预算不变。测试自动关闭临时服务，不读取钱包或项目 RPC 节点文件。

单元回归覆盖来源失败/429、订阅共享/取消、Worker 失败降级、Transit 身份/采样、子图字段/动态费、协议失败隔离、结构预筛、状态增量/过期及两阶段报价调度。Chromium 能力降级不能替代真实 Chrome 80、Safari 14 设备验收；来源跨地区/CORS、长期限流和完整端到端延迟仍须按实际使用环境观察。

旧 `directory-discovery.ts`、`cached-pools.ts` 与 schema 4 类仅由历史对照工具/测试使用，不进入产品 Worker 流程；其结果不能冒充新版验收。
