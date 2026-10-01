# 池来源 Worker 与两阶段候选

当前分支已接入 Robinhood；生产前端未发布。Worker 和主线程降级均使用同一采集引擎，公共 UI、交易提交和其他链旧模式不变。候选续查部署状态见[架构与接口](README.md)。兼容基线见[旧设备兼容](../../development/compatibility.md)。

## 职责与入口

代码位于 `src/ecosystems/evm/features/swap/modes/swap-aggregator/`。

| 入口 | 职责 |
| --- | --- |
| `pool-sources/service.ts` | 统一订阅、单实例 Worker、消息与取消、能力降级；调用方不管理 Worker |
| `pool-sources/engine.ts`、`providers.ts` | 多源 HTTP、分页、缓存、限流、身份合并、light/full 事件 |
| `pool-sources/scope.ts`、`selection.ts` | 常用/热门/募集币查询范围、允许的币序列、来源深度预筛 |
| `pool-identity.ts` | 完整 V2/V3 身份先按配置 Factory/CREATE2 本地核对；不足时批量查链，不读取风险缓存 |
| `source-discovery.ts`、`source-candidates.ts` | 两阶段共用候选会话；增量读取池状态，顺序处理 light/full |
| 模式与领域 `quote-source.ts` | 接入正常报价生命周期；固定路线重报优先，full 仅在更优时换路 |

Worker 只提供池元数据，不查询钱包、不新增链上 RPC，不计算交易数量。既有候选合约读当前状态，路径合约计算真实 EI/EO 数量与费用。公共 UI 仍只消费标准报价与详情接口。

## 统一订阅

```ts
poolSources.subscribe({
  chainId, tokenIn, tokenOut,
  marketContext, // 可选：普通部分端点、固定腿数、内盘端点、募集币
  type: 'light' // 或 'full'
}, listener); // 返回幂等取消函数
```

- 每个订阅异步发布一次事件；light/full 共用采集任务，参数及任务键不含金额/方向。切链、换币、取消后的旧结果不覆盖当前请求。
- `light` 在已有池结合基础连接可尝试报价时提前发布，否则按本链正常报价刷新间隔结束首次等待窗口。只有 PoolId/池地址但无完整身份不算已连通。
- `full` 在本轮来源成功、失败、跳过或截止后发布；是本轮来源结束，不代表全链完整或全量最优。单源异常不丢弃其他来源的结果。
- 事件含 `type/chainId/requestKey/collectionId/status/dispatchReason/pools/unresolved/candidateVersion/settled/coverage/sources`；`directoryPairs` 仅表示目录已完成的过滤币对范围。
- 完整 V4 身份按 Manager+PoolId 合并，重算 PoolId；V2/V3 按池地址合并后链上验证。币对/协议冲突不按响应先后覆盖。来源不会提供执行器、授权对象、适配器或本项目的 hookData。

## 来源与查询范围

按 `config/<链名>.ts` 的 SourceProfile 装配网络标识、常用/热门币、包装币、Manager、接口及时间参数。当前只启用 Robinhood；新链必须提供自己的 Profile，不默认套用 Robinhood。

| 来源 | 使用数据与限制 |
| --- | --- |
| DEX Screener | 单币池列表、币对、协议标签、美元流动性；V4 缺完整 Key 时等待其他来源补齐 |
| GeckoTerminal | 使用公开 `api/v2/networks/.../tokens/.../pools`，读取关系字段、美元储备和分页，不使用网页 dex-api |
| 自建 V4 目录 | schema 5、完整 PoolKey/PoolId、初始化与分页快照；没有深度 |
| Robinhood Pools | 嵌套币地址/费率、完整 V4 Key、储备与活跃 L；只在 Robinhood 启用 |
| GoPlus | 读取 dex 中的 UniV2/UniV3 地址线索、费率比例与美元流动性；与风险检测共享原始响应，不消费风险结论 |

不启用未通过浏览器直连验证的 DexPaprika/Pancake，不添加代理回退。mytokenpocket/Transit 来源、解析和专用金额任务已移除。

全市场单币来源不查询常用币、热门币、募集币和固定内盘端点。自建目录始终使用过滤集合：

```text
POST /v2/chains/{chainId}/v4/pools?pageSize=1000[&cursor=...]
{ tokens: Address[1..32], counterpartTokens: Address[1..256] }
```

- 热门端点只查询其与常用币的池；两端热门可合并。热门/普通端点的过滤集合不同则分组，不能合并成放大的交叉集合。调用方无需判断热门身份。
- 普通端点先查询常用币及另一交易端点；获得其他来源的直接配对证据后，再补查入选配对币及其常用币连接。最多一次证据补充，不递归扩展母币的母币。
- 常用端点、募集币仅定向查询常用币连接，不查询全市场；内盘代币本身不参与普通配对。整个热门名单不作为中间币补入。
- 两地址集合排序、去重并校验响应回显；已尝试币对不重复提交。分页保持水位/revision，409/快照变化最多撤销本组旧页并重启一次；其他来源的相同池保留。
- 部分页面不标记覆盖完整；只完成一个过滤币对不代表整枚代币已查全。无接口回退到无过滤请求。

## 路线及预筛边界

固定腿计入四跳，ETH/WETH 转换不计池跳数。地址统一小写，转换仍保留在真实执行计划中。

| 交易 | 允许结构（含其缩短形式） |
| --- | --- |
| 普通币 | A → P → C → Q → B；P/Q 是端点直接配对币，C 是常用币 |
| 买内盘 | A → C → F → T，或 A → P → C → F → T；F→T 固定 |
| 卖内盘 | 上述反向；T→F 固定 |
| 双内盘 | T1 → F1 → C → F2 → T2 |

保留直连、共享配对币和有池证据的 P/Q 直连，不枚举完整币集合的交叉图。完整路线与部分前缀都核对币序列，避免不同合法边重组成非法路线。

当前预算：端点配对币最多 8 个、每币对来源池最多 8 个、缺身份地址每端点最多 8 个、普通币序列最多 8 条。预筛保留最低已知静态费率和两个未知/Hook 名额；固定池独立保留。目录证据补充同样使用有界配对币集合。

美元深度只作同币对/路线的预筛提示，保留来源、单位和获取时间；零值与未知区分，过期值按未知处理。储备和 L 不当作美元 TVL，不跨币对直接比较原始数值。最终由当前链上深度、金额预筛和整笔最多八条实际路线报价决定结果；不能保证全局最优。

基础模板只补探入选结构允许的边，沿用常用币通用模板及当前热门币 Hook 配置；已有 V4 池或完整目录覆盖的币对跳过重复模板。Factory/Manager/hash/StateView 和 hookData 来自本链配置。

## 缓存、失败与兼容

- 元数据任务缓存 30 秒；每轮采集最多 20 秒，分页和补查共享截止。独立来源并行 HTTP，同源分页顺序执行。共享 HTTP 层每请求最多 10 秒；网络失败、超时、408/429/5xx 按主机累计冷却 15/30/60/120/300 秒，429 同时遵守 Retry-After。到期后由下一次业务请求放行一个恢复请求，不后台轮询；成功恢复，取消不记失败，单币 404 不熔断整站。冷却期间仍可返回有效缓存。
- `domains/token-security/goplus-source.ts` 独立管理按链/币区分的已校验原始响应和在途共享。风险检测允许缓存 5 分钟，池来源要求 30 秒，命中不刷新获取时间。Worker 经私有 `goplus-read/result/cancel` 消息使用主线程数据服务；降级引擎直接使用同一服务。取消一个消费者不终止其他消费者，不在公共 UI 中编排数据源。
- HTTP 在途请求按规范化请求共享，取消一个消费者不会中断其他消费者；原始获取时间不因缓存命中而刷新。最后等待者取消后停止未完成采集。
- light/full 候选使用同一串行会话。池状态从读取发起时间计龄，使用本链 getQuoteCacheSoftTtlMs；只读取新入选或过期池，不把 30 秒目录 TTL 用于链上状态。
- V2/V3 币对及地址可按本链 Factory、initCodeHash 和费率准确匹配时省去身份 RPC；V3 可枚举已配置费率。信息不足或不匹配仍走批量身份核验；已核验不支持的身份冷却一个正常寻路周期，新完整信息可提前本地核对。池存在性及流动性始终由后续链上状态读取确认。
- 已限定币序列的稀疏图不受“最多 6 个币”限制。启用 `snapshotPages` 的部署提交完整读取任务，由候选合约按剩余 Gas 返回进度，前端顺序续查；旧部署继续原组包边界。具体接口与启用状态见[候选池合约](README.md#候选池合约)。
- 元数据版本相同且状态有效跳过候选准备；最终池/币序列未变且报价有效时不增加路径 RPC。light 失败继续等 full，full 已先到则合并为一次候选；不叠加旧 expandCandidates 或持续批量寻优。
- 缓存路线已按当前金额成功重报时，只订阅 full 做一次后台寻路；冷启动才消费 light/full 两阶段。完整池来源长时间未结束时，在报价硬期限前预留软期限做一次固定路线保鲜，不重读候选、不重复寻路；保鲜失败本轮不循环重试，仍遵守真实报价有效期。
- 所有来源空/失败时仍可尝试允许范围内的基础模板和固定腿。链上失败沿既有错误/未完成规则处理，不自动放宽 Gas 或付款限额。
- 候选与报价续查顺序执行；路径 RPC 提交本轮全部已选路线，合约在完整路线之间按剩余 Gas 停下，不再按固定八条拆 RPC。预筛最多八条是选路范围，与续查机制不同。Worker 不承诺消除所有 OOG，也不保证每笔固定两个 RPC。
- 按 Android Chrome/System WebView 80+、iOS Safari/WKWebView 14+ 的 ES2020/BigInt 基线构建。Worker 创建失败、2 秒启动握手未完成、运行/消息错误时，终止该 Worker 并懒加载主线程同一引擎；只续接未完成订阅，不循环重建 Worker。不用 UA 分支，不依赖新版 AbortSignal 辅助方法。

## 验证与诊断

使用 [验证工具](validation.md#工具入口) 中 `audit-pool-sources.mjs --worker` 构建真实 Worker 后在临时浏览器运行；`--fallback` 移除 Worker 和新版 AbortSignal 能力，`--quote` 增加候选及 EI/EO 只读核验，`--market` 复用识别与固定腿映射。`--flow` 运行实际新模式工厂，分别记录选币识别、首报、固定刷新和金额变化的首个可用结果/全程耗时/RPC 数；仅替换测试构建的 RPC transport，不改生产配置。测量不含公共 UI 的余额、市价与税率请求。测试自动关闭临时服务，不读取钱包或项目 RPC 节点文件。

单元回归覆盖来源失败/429、订阅共享/取消、Worker 失败降级、schema 5 校验、结构预筛、状态增量/过期及两阶段报价调度。Chromium 能力降级不能替代真实 Chrome 80、Safari 14 设备验收；来源跨地区/CORS、长期限流和完整端到端延迟仍须按实际使用环境观察。

旧 `directory-discovery.ts`、`cached-pools.ts` 与 schema 4 类仅由历史对照工具/测试使用，不进入产品 Worker 流程；其结果不能冒充新版验收。
