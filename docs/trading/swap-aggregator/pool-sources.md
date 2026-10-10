# 本地候选与池来源 Worker

当前分支已接入 Robinhood；生产前端未发布。Worker 和主线程降级均使用同一采集引擎，公共 UI、交易提交和其他链旧模式不变。候选续查部署状态见[架构与接口](README.md)。兼容基线见[旧设备兼容](../../development/compatibility.md)。

本地 V2/V3 候选及基础路径的 V4 模板独立于 Worker HTTP 启动，二者进入同一候选与报价流程。复用现有 CandidatePools、PathQuoter，不涉及合约部署或其他链交易模式迁移。

首报可将 `/pools/quote` 的完整池身份直接组成至多八条四跳路线，批量调用现有 PathQuoter，不先读深度或补探模板。V2/V3 按配置 Factory/CREATE2 核对，V4 核对 Manager/PoolId；实际金额、手续费、EI/EO 和固定内盘腿仍由本项目合约计算。已到达的完整身份可在候选读取尚未完成时直接报价，在途候选继续供 full 复用，不重新发起同一读取。无身份、断路或报价失败沿原候选流程回退；full 继续读取深度并比较，本地通道不等待后端。快速池图不伪造深度或宣称全量最优。

## 职责与入口

代码位于 `src/ecosystems/evm/features/swap/modes/swap-aggregator/`。

| 入口 | 职责 |
| --- | --- |
| `pool-sources/service.ts` | 统一订阅、单实例 Worker、消息与取消、能力降级；调用方不管理 Worker |
| `pool-sources/engine.ts`、`providers.ts` | 多源 HTTP、缓存、限流、身份合并、light/full 事件 |
| `pool-sources/subgraph/`、`transit.ts` | 独立子图来源及官方 Transit 池元数据；仅输出统一 SourcePool |
| `pool-sources/scope.ts`、`selection.ts` | 常用/热门/募集币查询范围、允许的币序列、来源深度预筛 |
| `pool-identity.ts` | 完整 V2/V3 身份先按配置 Factory/CREATE2 本地核对；不足时批量查链，不读取风险缓存 |
| `identity-snapshots.ts` | 合并缺失身份与已知池快照任务；消费后不重复读取刚返回的状态 |
| `v4-pool-identity.ts` | full 按现有 PoolId 批量补齐缺失 PoolKey，验证完整哈希；light 只复用已校验身份 |
| `source-discovery.ts`、`source-candidates.ts` | 本地与 HTTP 来源共用串行候选会话；增量读取池状态，合并有效候选 |
| 领域层 `local-pair-scope.ts` | 按本链常用/热门币限定 V2/V3 探测边，不产生全热门两两配对 |
| 领域层 `pool-identity-cache.ts` | 按链、来源配置和币对共享静态池身份；不保存深度或胜出池 |
| 模式与领域 `quote-source.ts` | 接入正常报价生命周期；固定路线重报优先，full 仅在更优时换路 |

Worker 只提供池元数据，不查询钱包、不新增链上 RPC，不计算交易数量。既有候选合约读当前状态，路径合约计算真实 EI/EO 数量与费用。公共 UI 仍只消费标准报价与详情接口。

## V2/V3 本地候选

- 配置读取本链 Factory、initCodeHash、V3 fee、常用币 C、热门币 H 和包装币；端点 A/B 与这些币合并去重。仅探测 A/B 直连、端点与 C/H、H/C、C/C，不探测非端点 H/H。
- 前端计算地址，V2/V3 一并提交候选合约读当前快照。原生币按包装币发现；真实路线仍保留必要转换。V2 无池不跳过 V3，同币对保留各配置费率。
- 首次候选同批读取端点/常用币基础路径中已配置的 V4 模板及已验证身份缓存，不等待 HTTP；热门币的 V2/V3 扩展不扩大此 V4 范围。身份缓存只省去重新发现，池状态仍按现有时效读取。第三方特殊池由 light/full 继续补充。
- 四跳含固定内盘首末腿；普通部分用募集币作端点，不探测内盘币的普通交叉池。支持 `A → H1 → C → H2 → B` 及缩短路径。热门币只扩展本地 V2/V3 图，不扩大 Worker HTTP 或 V4 模板范围。
- 有可用本地报价后跳过 Worker light 的再次快报，full 补池后再比较；本地未报价成功时，light 仍可接续。后续有效报价按原有数量比较换路。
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

- 每个订阅异步发布一次事件；light/full 共用采集任务，任务键不含输入数量或 EI/EO 模式，保留有序币对、普通部分端点和精度。切链、换币、取消后的旧结果不覆盖当前请求。
- 任一来源已有可尝试连接的池时立即发布 `light`，不为尚未返回的 `/pools/quote` 等到首次窗口截止。该接口先返回时仅发布其池列表，不混入其他源待核验线索；`full` 始终合并各来源。
- 首报失败时，模式最多追加一次带 `afterVersion` 的 light 订阅，复用同一采集任务，等待变化后可尝试报价的池列表；不因首次等待窗口已到期重复发布旧列表。已有成功报价不追加该订阅，full 已到则优先消费 full。
- `full` 在本轮来源成功、失败、跳过或截止后发布；是本轮来源结束，不代表全链完整或全量最优。单源异常不丢弃其他来源的结果。
- 事件含 `type/chainId/requestKey/collectionId/status/dispatchReason/pools/unresolved/candidateVersion/settled/coverage/sources`；服务配置/启动失败另带 `error`。
- 完整 V4 身份按 Manager+PoolId 合并，重算 PoolId；V2/V3 按池地址合并后链上验证。币对/协议冲突不按响应先后覆盖。来源不会提供执行器、授权对象、适配器或本项目的 hookData。
- V4 来源仅给 PoolId 时，full 在已有路线/同币对预算内，通过链配置的官方 PositionManager `poolKeys(bytes25)` 批量补齐；必须重算完整 PoolId 并匹配币对。未登记、读取失败或冲突不接受，其他有效池继续报价。light 不等待这项读取；已验证身份复用缓存，深度仍按原规则刷新。[官方接口](https://github.com/Uniswap/v4-periphery/blob/main/src/PositionManager.sol)；[Robinhood 部署地址](https://github.com/Uniswap/contracts/blob/main/deployments/4663.md)。
- full 到达即由前端区分缺失身份和已知身份。支持 `identitySnapshots` 的候选部署将 V2/V3 getter、V4 Key 补齐及同图新增池快照合入 `readPoolPage`；已缓存完整 Key 不重复读取。返回后仍按原规则核验、选图和枚举；缺失身份揭示了新连接或状态已过期时正常补读，不为凑一次 RPC 删池。新旧阶段共享短期快照、原时效及迟到隔离；旧部署保留分开读取兼容。仅取首报的预询价不启动 full 准备。
- 快速身份图与带深度的完整候选分别比较；不能仅因 PoolId 列表相同，跳过 full 的按金额选路。两次完整候选与快照均相同且报价仍新鲜时，才省去重复报价。

## 来源与查询范围

按 `config/<链名>.ts` 的 SourceProfile 装配网络标识、常用/热门币、包装币、Manager、接口及时间参数。当前只启用 Robinhood；新链必须提供自己的 Profile，不默认套用 Robinhood。

| 来源 | 使用数据与限制 |
| --- | --- |
| DEX Screener | 单币池列表、币对、协议标签、美元流动性；V4 缺完整 Key 时等待其他来源补齐 |
| GeckoTerminal | 使用公开 `api/v2/networks/.../tokens/.../pools`，读取关系字段、美元储备和分页，不使用网页 dex-api |
| 自建 Graph 反代 | Ethereum/BSC/Base/Arbitrum 的 Uniswap V2/V3/V4，池身份与索引深度；独立配置/解析模块，无客户端 Key |
| 官方 Transit 池接口 | `api.muskswap.club/pools/quote`，返回固定金额采样路线的 V2/V3/V4 池身份，无深度或可执行报价 |
| Robinhood Pools | 嵌套币地址/费率、完整 V4 Key、储备与活跃 L；只在 Robinhood 启用 |
| GoPlus | 读取 dex 中的 UniV2/UniV3 地址线索、费率比例与美元流动性；与风险检测共享原始响应，不消费风险结论 |

不启用未通过浏览器直连验证的 DexPaprika/Pancake，不添加代理回退。旧 mytokenpocket 私有接口不再使用；Transit 走已部署的官方接口裁剪服务。旧 Java V4 目录 provider、分页及等待其他来源补查的逻辑已退出 Worker。

全市场单币来源不查询常用币、热门币、募集币和固定内盘端点。Graph/Transit 使用当前普通部分端点；内盘采用募集币，不向来源传固定内盘端点。热门名单不逐币追加 HTTP。

### 独立子图模块

- `subgraph/config.ts` 仅配置服务器别名及协议字段，`provider.ts` 负责查询和解析，`types.ts` 定义配置；SourceProfile 的 `subgraphs` 为空即可停用。其他链扩展时显式调用 `subgraphSources(chainId)`，不改公共 UI。现有其他链交易引擎未迁移到此 Worker；Robinhood 没有已部署子图，自动跳过此来源。
- 每协议一次 POST，正文用别名合并查询。端点与常用币、端点直连、常用币之间用精确币对条件，每币对最多 8 池；普通端点的两侧索引各取 16 池，热门/募集/常用端点不展开全市场。跳过纯 ETH/WETH 转换币对，无全量分页。
- 查询按 reserveUSD/totalValueLockedUSD 排序，保留索引时间与获取时间，只供来源粗筛；真实深度仍由候选合约读取。精确币对条件避免常用币的大范围 OR＋TVL 排序。
- V4 重算完整 PoolKey。部分子图的 feeTier 是当前 LP 费：只有将动态标记 8388608 带入后重算 PoolId 一致，才接受该动态 Key；不会把当前费率直接作为初始化费率。
- 协议查询并行且失败隔离；GraphQL 错误、索引错误和超时不冒充完整结果。当前 Base V4 实测上游超时，其他协议结果仍保留，不能据此宣称其在线深度已验证通过。

### Transit 采样

- GET 的六个字段遵循[后端接口](../../../backend/transit.md)。每轮来源任务仅请求一次；固定采样默认输入 1 个代币，原生 ETH/WETH 为 0.001，金额为最小单位整数字符串，修改交易金额不重启来源任务。
- 精度来自模式传入的选币数据、常用/热门配置或现有元数据缓存。缺少募集币精度时跳过该源，不猜 18 位、不增加 RPC、不等待详情接口。下一次正常报价有元数据时可重新采集。
- 严格校验链/币对、协议身份与 Manager；V4 Key 完整时重算 PoolId，缺 Key 保留 unresolved 线索，不补造 Hook/费率。Factory/CREATE2 由现有候选消费层核验。
- 仅保留池身份和来源；不消费 Transit 的金额结果、calldata、spender、收款地址或 hookData。所有结果标记 partial，不当作全市场目录，不用于证明某币对完整覆盖。
- 选币识别期间预连接后端域名，不额外请求 API 或 RPC。后端仅对成功非空池身份缓存 15 秒；前端仍实时进行金额报价。1 秒是首个真实报价的优化目标，不能保证冷连接、上游超时及 RPC 波动下的最坏延迟。

## 路线及预筛边界

固定腿计入四跳，ETH/WETH 转换不计池跳数。地址统一小写，转换仍保留在真实执行计划中。

| 交易 | 允许结构（含其缩短形式） |
| --- | --- |
| 普通币 | A → P → C → Q → B；P/Q 是端点直接配对币，C 是常用币 |
| 买内盘 | A → C → F → T，或 A → P → C → F → T；F→T 固定 |
| 卖内盘 | 上述反向；T→F 固定 |
| 双内盘 | T1 → F1 → C → F2 → T2 |

上述为 Worker 来源筛选结构，保留直连、共享配对币和有池证据的 P/Q 直连。与本地受限图合并后，在允许边上枚举不重复代币的四跳路线；固定腿仍计入上限。仅使用 Worker 的链继续核对入选币序列。

Worker 来源预算：端点配对币最多 8 个、每币对来源池最多 8 个、缺身份地址每端点最多 8 个、普通币序列最多 8 条。预筛保留最低已知静态费率和两个未知/Hook 名额；固定池独立保留。本地图不按缺失的第三方美元深度裁剪；合并后使用既有按金额预筛，整笔最多比较八条路线。

选币时 PoolClassifier 已确认的普通市场 Pool/PoolKey 直接并入 light/full 候选，并在上述来源预筛中保留；仍核对本链配置来源、读取当前深度及参与金额比较，不把已毕业/Live 市场强制成固定腿。冲突的 HTTP 身份不能覆盖这份链上识别结果，不新增识别 RPC。

美元深度只作同币对/路线的预筛提示，保留来源、单位和获取时间；零值与未知区分，过期值按未知处理。储备和 L 不当作美元 TVL，不跨币对直接比较原始数值。最终由当前链上深度、金额预筛和整笔最多八条实际路线报价决定结果；不能保证全局最优。

基础模板只补探入选结构允许的边，沿用常用币通用模板及当前热门币 Hook 配置；已有 V4 池的币对跳过重复模板。Factory/Manager/hash/StateView 和 hookData 来自本链配置。

## 缓存、失败与兼容

- 元数据任务缓存 30 秒；Robinhood 每轮来源采集最多 5 秒，所有来源共享截止，到期停止未完成请求并返回已收集结果，标记部分覆盖。截止结果沿原始任务时间复用缓存，避免下一次报价重新请求所有来源；主动取消的未完成任务不复用。5 秒不含 Worker 启动及后续候选、链上报价耗时。独立来源并行 HTTP，同源分页顺序执行。共享 HTTP 层每请求最多 10 秒，Worker 的 5 秒整轮截止会提前取消自身等待，不修改风险检测等其他消费者的请求期限；网络失败、请求自身超时、408/429/5xx 按来源累计冷却（普通第三方按主机，Graph 按链/协议别名，Transit 独立） 15/30/60/120/300 秒，429 同时遵守 Retry-After，同一反代域名的 429 冷却共享。到期后由下一次业务请求放行一个恢复请求，不后台轮询；成功恢复，取消不记失败，单币 404 不熔断整站。冷却期间仍可返回有效缓存。
- `domains/token-security/goplus-source.ts` 独立管理按链/币区分的已校验原始响应和在途共享。风险检测允许缓存 5 分钟，池来源要求 30 秒，命中不刷新获取时间。Worker 经私有 `goplus-read/result/cancel` 消息使用主线程数据服务；降级引擎直接使用同一服务。取消一个消费者不终止其他消费者，不在公共 UI 中编排数据源。
- HTTP 在途请求按规范化请求共享，取消一个消费者不会中断其他消费者；原始获取时间不因缓存命中而刷新。最后等待者取消后停止未完成采集。
- 本地/light/full 候选按链、部署和来源配置串行消费，共享跨交易币对的短期状态；full 的合并准备可与快速报价重叠。池状态从读取发起时间计龄，使用本链 getQuoteCacheSoftTtlMs；只读取新入选或过期池，不把 30 秒来源 TTL 用于链上状态。
- 静态探测结构只在内存复用：V2/V3 推导地址按协议、Factory、initCodeHash、币对和 fee 区分，最多 8192 项；本地允许连接图及来源合并后的邻接表分别最多 48 项，范围变化重建。图为只读，不携带深度或实际连通结论；推导地址不代表池存在，所有配置费率仍按原周期探测，不增加“无池”缓存。
- `w.swapCache.v2` schema 5 新增 `swap-aggregator-pool-identities-v1`，保留旧 store。按配置指纹＋无方向币对索引读取，内存优先、在途合并、异步批量写入；磁盘读取超过 25ms 则本轮继续发现，损坏/阻塞/不支持时降级。每链磁盘最多 4096 条，保留 30 天并按使用时间清理；内存最多 512 个币对、4096 条。
- 仅保存已确认存在的池身份：链、协议、Factory/Manager、池地址或完整 V4 PoolKey。V2/V3 回读按配置重算 CREATE2，V4 按完整 Key 重算身份；重新绑定当前 reader/sourceIndex。储备、L、sqrtPrice、实时费率、市价、深度、报价和“最大池”不落盘；不持久化负查询，也不把身份缓存当完整目录。新增 fee/池继续按正常发现进入集合，缓存不能压制模板补探。
- V2/V3 币对及地址可按本链 Factory、initCodeHash 和费率准确匹配时省去身份 RPC；V3 可枚举已配置费率。light 仅使用本地可核对或已缓存的身份，不串行等待可选身份 getter；缺失信息在 full 批量核验，即使两阶段元数据版本相同也必须处理。延后不计为失败。已核验不支持的身份冷却一个正常寻路周期，新完整信息可提前本地核对。池存在性及流动性始终由后续链上状态读取或真实报价确认。
- 已限定边的稀疏图不受“最多 6 个币”限制。启用 `snapshotPages` 的部署在同一次 RPC 中按协议读取预算细分 calldata 分组，避免巨大内部 payload 占用编码预留 Gas 导致提前返回；不是拆成多个 RPC。合约仍按剩余 Gas 返回游标，确需续查时顺序执行；旧部署继续原组包边界。具体接口与启用状态见[候选池合约](README.md#候选池合约)。
- 已判定无连通路线的候选阶段跳过空路线 RPC，继续等待后续来源；固定内盘/转换仍依候选结果判断连通。
- 元数据版本相同且状态有效跳过候选准备；最终池/币序列未变且报价有效时不增加路径 RPC。light 失败可提前消费一次变化后的候选，之后仍等待 full；full 已先到则合并为一次候选，不叠加旧 expandCandidates 或持续批量寻优。
- 同币对、金额、方向、账户、收费/税率与准备上下文、缓存路线完全一致时，可复用正常报价刷新间隔内的真实数量（含刚完成的预询价），重新绑定 requestKey 并保留原 createdAt/expiresAt。配置、固定腿、收款人、EO 转账证据变化、时钟回退或到期均重新报价；UI 公式估算不能进入此缓存。
- 已有当前金额的真实报价（固定重报或上述新鲜复用）时，只订阅 full 做一次后台寻路；复用不推迟重新寻路周期，也不阻断预询价之后的 full 比较。冷启动才消费 light/full 两阶段。完整池来源长时间未结束时，在报价硬期限前预留软期限做一次固定路线保鲜，不重读候选、不重复寻路；保鲜失败本轮不循环重试，仍遵守真实报价有效期。
- 所有来源空/失败时仍可尝试允许范围内的基础模板和固定腿。链上失败沿既有错误/未完成规则处理，不自动放宽 Gas 或付款限额。
- 候选与报价续查顺序执行；路径 RPC 提交本轮全部已选路线，合约在完整路线之间按剩余 Gas 停下，不再按固定八条拆 RPC。预筛最多八条是选路范围，与续查机制不同。Worker 不承诺消除所有 OOG，也不保证每笔固定两个 RPC。
- 按 Android Chrome/System WebView 80+、iOS Safari/WKWebView 14+ 的 ES2020/BigInt 基线构建。Worker 创建失败、2 秒启动握手未完成、运行/消息错误时，终止该 Worker 并懒加载主线程同一引擎；只续接未完成订阅，不循环重建 Worker。不用 UA 分支，不依赖新版 AbortSignal 辅助方法。

## 验证与诊断

使用 [验证工具](validation.md#工具入口) 中 `audit-pool-sources.mjs --worker` 构建真实 Worker 后在临时浏览器运行；`--fallback` 移除 Worker 和新版 AbortSignal 能力，`--quote` 增加候选及 EI/EO 只读核验，`--market` 复用识别与固定腿映射。`--flow` 运行实际新模式工厂，分别记录选币识别、首报、固定刷新和金额变化的首个可用结果/全程耗时/RPC 数；仅替换测试构建的 RPC transport，不改生产配置。测量不含公共 UI 的余额、市价与税率请求。`--proxy-chain 1|56|8453|42161` 单独核验三种子图与 Transit，记录来源请求数和协议深度，不代表旧链交易引擎切换；`--source-timeout` 仅用于诊断，产品预算不变。测试自动关闭临时服务，不读取钱包或项目 RPC 节点文件。

单元回归覆盖来源失败/429、订阅共享/取消、Worker 失败降级、Transit 身份/采样、子图字段/动态费、协议失败隔离、结构预筛、状态增量/过期及两阶段报价调度。Chromium 能力降级不能替代真实 Chrome 80、Safari 14 设备验收；来源跨地区/CORS、长期限流和完整端到端延迟仍须按实际使用环境观察。

旧 `directory-discovery.ts`、`cached-pools.ts` 与 schema 4 类仅由历史对照工具/测试使用，不进入产品 Worker 流程；其结果不能冒充新版验收。
