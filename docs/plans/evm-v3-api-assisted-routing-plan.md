# EVM V3 API 辅助询价与指定 Router 交易计划

更新时间：2026-08-04

状态：初步讨论稿；可行性评估已完成，关键产品与合约参数尚未冻结，未开始修改
前端、合约、配置或测试。

首期建议范围：BSC Mainnet（Chain ID `56`）。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [Honeypot GetPairs 官方文档](https://docs.honeypot.is/pairs)
- [Honeypot 支持网络](https://docs.honeypot.is/chains)
- [Honeypot Authentication](https://docs.honeypot.is/authentication)
- [Honeypot Error Handling](https://docs.honeypot.is/errors)

## 0. 评估结论

该需求可以收敛成一个独立的“V3 API 辅助路由”业务模块，并复用现有报价注册、
交易详情、allowance、Gas 预估、提交、交易历史和通知基础设施。

这里的“单个模块”应理解为一个内部自洽、按需加载的领域模块，而不是一个源文件，
也不是完全不触碰共享代码。它仍需要在 `SwapMode`、`QuoteSource` 注册、链级 Profile、
Handler 测税调度和 FinalQuote 分发处增加少量接线。

| 需求 | 结论 | 关键约束 |
| --- | --- | --- |
| 调用 `GetPairs` 并取最大池 | 可实现 | API 最多返回 10 项，只能证明是“返回集合中的最大池”；必须自行比较 `Liquidity`，不能依赖数组顺序 |
| 结合常用代币链上寻路 | 可实现 | 最大池应作为目标代币的锚定边；V3 池还需要链上补齐 fee/pool 类型，不能只有 token 地址路径 |
| 计算最优路径 | 可实现 | 必须限定候选图和最大 hop，并分别定义 Exact Input、Exact Output 的评分规则 |
| 接入 Handler 当前价 | 可直接复用 | 当前价是独立展示任务，不需要把新报价伪装成 RouteFi 报价 |
| 接入 Handler 测税 | 有条件可行 | 现有 Handler 只信任可验证的 RouteFi V2/V3 同池反向路线；任意 Custom Router 不能直接复用 |
| 复用 RouteFi 交易详情 | 可直接复用展示契约 | 复用 `PreviewQuote`、`QuoteDetails`、`SwapTradeDetailsView`，不复用或伪造 RouteFi raw quote |
| 走指定交易 Router | 有条件可行 | 实施前必须取得 Router 地址、ABI、Quoter/Factory、spender、原生币和税币方法语义 |

因此，整体结论是“技术上可行，但属于条件可行”。当前有两个发布前硬门禁：

1. 指定 Router 的完整执行与询价契约必须明确，并能执行所选池类型和多跳组合。
2. Handler 测税必须证明与最终执行 Router、pool、path、fee 和方向等价；否则不能把
   现有 RouteFi 路线的税率标记为该 V3 交易的 Handler 实测税率。

## 1. 名词与推荐定义

### 1.1 “V3 模式”与 AMM V3 分开命名

本需求中的“V3”是 MuskSwap 的第三种询价/执行模式，不一定只交易 Uniswap V3 类池。
Honeypot 返回结果可能同时包含 V2 和 V3 池，因此建议：

- 对外产品文案继续称“V3 模式”。
- 内部 `SwapMode` / `QuoteSourceId` 使用不混淆协议版本的
  `evm-api-assisted-router`。
- 池类型单独使用 `v2`、`v3`，路线每跳单独记录 pool、protocol、fee。

最终内部 ID 可在实施前调整，但不能用同一个 `v3` 同时表达产品模式和 AMM 池类型。

### 1.2 目标代币

首版建议沿用 `evm-v2-child` 的单目标模型：

- 交易两端恰好只有一个代币被标记为 V3 模式目标代币。
- 另一端必须是当前链 common token，或后续明确允许的附加 base。
- 两个 V3 目标代币互换首版不支持。
- Native 地址在链上路径中规范化为 wrapped native。

### 1.3 “最大池”的推荐定义

推荐定义为：

> `GetPairs` 当前返回集合中，通过结构校验、目标链校验、目标代币成员校验、受支持
> pool family 校验、指定 Router 兼容性校验和链上真实性校验后，`Liquidity` 最大的正
> 流动性池。

必须先过滤出“可由指定 Router 执行”的候选，再选最大值。否则会出现 API 原始最大池
是 Pancake V2，而指定 Router 只支持 V3，导致“必须取最大池”和“必须走指定 Router”
两个要求互相冲突。

`GetPairs` 只作为发现提示，不是执行事实源。API 返回的 Router、金额、流动性和名称都
不能直接成为授权或交易参数。

## 2. API 现状核验

2026-08-04 对用户提供的 BSC 样例地址进行了只读核验：

```text
GET /v1/GetPairs
address=0x671ecbcb89ee3f85e2199294e723d309d98c4444
chainID=56
```

本次响应为 HTTP `200`，共 10 项。前两项按前端显式比较 `Liquidity` 后为：

| 顺序 | Pair | 类型 | 对手币 | Router（仅作 API 观测） | Liquidity |
| --- | --- | --- | --- | --- | ---: |
| 1 | `0x8c46930c8a84dc5f8f9f545be1e255ce41d0b206` | PancakeSwap V2 | WBNB | `0x10ed43c718714eb63d5aa57b78b54704e256024e` | 约 `280540.55` |
| 2 | `0x1eb710ca964daa9eea3b42cfe4636ac5af5b5f13` | PancakeSwap V3 | WBNB | `0x1b81d678ffb9c0263b24a97847620c99d213eb14` | 约 `103.60` |

该结果只证明接口与样例当前可用，不得固化地址、排序或流动性数值。官方文档明确
`GetPairs` 最多返回 10 个 pair，但没有承诺响应顺序，因此实现必须自行选择最大值。

当前响应允许浏览器简单 GET 跨域访问，并观测到 `Access-Control-Allow-Origin: *` 和
`x-ratelimit-limit: 50`；这些响应头及限额窗口不是当前官方接口契约，不能作为稳定配置。
官方 Authentication 页面同时说明当前请求不要求 API key，但未来可能调整。本计划因此
只接受当前无认证的公开 GET；一旦服务端强制认证，静态前端必须停用该发现能力并重新评估，
不能把 key 放进 `VITE_*` 或浏览器请求。

Honeypot 官方当前只列出 Ethereum、BSC 和 Base 支持。首版不应向 Arbitrum、PGP、
X Layer 或其他未登记链发送该请求。

## 3. 目标与非目标

### 3.1 首版目标

1. 只在显式启用的链和目标代币上加载 V3 模块。
2. 使用 Honeypot `GetPairs` 发现目标代币的候选池，并选出经过兼容性过滤的最大池。
3. 把最大池作为目标代币的必经锚定边，与当前链 common token 组成受限路径图。
4. 通过链上 Quoter、只读 Routing Handler 或指定 Router 的只读报价接口计算最优路径。
5. 生成来源独立的 `QuoteResult` / `PreviewQuote`，复用现有交易详情。
6. 并行复用 Handler 当前价，并在满足路线等价证明后接入 Handler 测税。
7. 最终只向链级受信配置中的指定 Router 授权和提交。
8. 保持 RouteFi、内盘、Native Wrap、`evm-v2-child` 与 Liquidity 行为不变。

### 3.2 首版非目标

- 不把 Honeypot 变成报价或执行预言机。
- 不扫描全链 Factory、事件日志或所有 DEX。
- 不让 API 返回的 Router 自动成为 spender 或交易 `to`。
- 不把 RouteFi 最优路线强行翻译成另一 Router 的 calldata。
- 不伪造 RouteFi `routeHash`、adapterData 或协议类型来通过 Handler 测税门禁。
- 不在浏览器中保存 Honeypot API key。
- 不引入自建报价或签名后端。
- 不修改现有生产 Handler 地址或 ABI；确需新测税能力时使用新版本/新合约方案。
- 不在本计划阶段部署合约、发送交易或修改业务代码。

## 4. 推荐模块边界

建议把核心能力收敛在一个动态领域目录中：

```text
src/ecosystems/evm/domains/quotes/api-assisted-router/
├─ types.ts                       # API、池、路线、raw quote 类型与守卫
├─ pair-client.ts                 # GetPairs 请求和严格响应解析
├─ pair-selection.ts              # 兼容性过滤、最大池选择、稳定 tie-break
├─ pool-validator.ts              # pool/factory/token/fee/runtime 链上核验
├─ route-candidates.ts            # common token + anchor pool 候选图
├─ route-quote-client.ts          # Quoter/RoutingHandler direct eth_call
├─ route-ranking.ts               # Exact In/Out 排序和响应校验
├─ quote-source.ts                # QuoteSource 适配与 latest-wins
├─ route-cache.ts                 # 独立 discovery/route 缓存
├─ final-quote.ts                 # allowance、deadline、Router calldata
└─ contract-error.ts              # 本模式错误映射
```

目录名只是计划建议，实施时可按现有分层微调。模块之外只允许薄接线：

| 接线位置 | 预计变化 |
| --- | --- |
| `QuoteSourceId` / `SwapMode` | 增加独立模式 ID |
| 默认 Quote Source Registry | 使用 lazy loader 注册新来源 |
| Selection Orchestrator | 只做资格与 Profile 门禁，不在首屏主动请求 Honeypot |
| Chain Feature Profile | 保存受信 Router、spender、Quoter/Handler、pool family 和版本 |
| FinalQuote dispatcher | 按 source 动态加载新 final quote builder |
| Handler tax effect | 接受新来源提供的已验证 tax route identity |
| Native MAX / allowance | 增加模式预算并复用既有快照 |
| 测试与文档 | 新增 API、寻路、提交、安全和性能门禁 |

新模块不得静态进入 `SwapPage` 或 EVM 首屏依赖闭包。

## 5. 推荐运行流程

```text
选币与链级 Profile
        │
        ▼
V3 模式资格门禁
        │
        ▼
GetPairs(target token)
        │
        ▼
严格解析 → 兼容性过滤 → 取最大池
        │
        ▼
链上校验 pool / token0 / token1 / factory / fee / runtime
        │
        ▼
锚定池 + common tokens 构造受限候选图
        │
        ▼
链上报价 → 校验 → 最优路线 → executable snapshot
        │                         │
        │                         ├─ Handler 当前价（独立、失败隔离）
        │                         └─ Handler 测税（仅等价路线）
        ▼
PreviewQuote → 复用现有交易详情
        │
        ▼
最终上下文复核 → allowance → estimateGas → 指定 Router
```

### 5.1 模式资格

推荐由“Token List 能力标记 + 链级 Profile”共同决定，不建议对所有自定义代币和每次
金额输入都调用 Honeypot：

- Token List 只声明目标代币参与 V3 模式，例如 `apiRouting.profileId`。
- 链级 Profile 保存 Router 和合约事实。
- `v2Routing` 与新标记首版必须互斥；同时存在时发布校验失败，而不是依赖优先级猜测。
- 推荐选择顺序保持：
  Native Wrap → 当前链内盘 → 显式 V2/V3 专用来源 → RouteFi。
- V2 与 V3 标记互斥后，两者不会在运行时竞争。
- 切链或切目标代币时重新发现 pair；只修改金额不得重新请求 `GetPairs`。

如果产品希望由用户手动切换 V3，而不是 Token List 自动识别，需要单独设计模式切换 UI、
持久化和恢复规则，不应在实施时默认添加。

### 5.2 Pair 请求、过滤与链上校验

请求建议：

- 仅使用无认证的 HTTPS simple GET。
- 单次超时建议 8 秒，并支持 `AbortSignal` 和 latest-wins 取消。
- `chainID` 与当前链严格一致，地址先完成 EVM 规范化。
- 只接受数组；设置响应项数量、字符串长度和数值范围上限。
- 429、5xx、超时、断网与非法 JSON 分开映射，不暴露请求细节。

候选必须依次验证：

1. `ChainID` 等于当前链。
2. Pair、Router 和两个 token 都是完整 20-byte 地址。
3. Pair 的 token 列表恰好包含目标代币，且两个 token 不相同。
4. `Liquidity` 为有限、非负数；执行候选要求严格大于 0。
5. pool family 和 venue 在链级 Profile 支持范围内。
6. API Router 仅用于兼容性对照；执行 Router 仍只取链级 Profile。
7. Pair 地址存在 runtime code。
8. 链上 `token0/token1` 与 API token 集合一致。
9. V2 池校验 Factory、`getPair` 和 reserves；V3 池校验 Factory、`getPool`、`fee`、
   `slot0/liquidity` 等实际能力。
10. 结果可由指定 Router/Quoter 表达并执行。

所有候选通过后再按 `Liquidity` 降序选第一项；相同值按规范化 Pair 地址字节序稳定
tie-break。API 名称中的 `V2`/`V3` 只能用于展示提示，不能代替链上类型识别。

### 5.3 锚定池与候选路径

推荐把选出的最大池设为目标代币旁边的必经锚定边，否则“先找最大池”不会真正约束
后续路线，需求 1 与需求 2 会失去因果关系。

候选节点来源：

- 当前交易两端；
- 锚定池的对手币；
- `getCommonTokens(chainId)` 返回的当前链 common tokens；
- 后续经审核加入 Profile 的附加 base，首版可不开放。

清理规则：

- Native sentinel 替换为 canonical wrapped native。
- 去掉零地址、重复地址、重复池和会形成循环的 token。
- 不递归扩展 unknown token。
- 每条路线最多 3 个 pool hop，目标代币相邻的第一/最后一跳固定为锚定池。

首版拓扑：

```text
target ↔ anchorPartner
target ↔ anchorPartner ↔ endpoint
target ↔ anchorPartner ↔ commonBase ↔ endpoint
```

反向交易使用同一 pool 集合的反向路径。对于 AMM V3，每一跳的 identity 至少包含
`pool + tokenIn + tokenOut + fee`，不能只缓存 `address[] path`。

### 5.4 链上报价与最优路径

报价能力按以下顺序选择：

1. 指定 Router 官方/项目自有 Quoter 能返回完整可执行路线时，直接使用该只读接口。
2. 否则使用独立、版本化、只读的 V3 Routing Handler 枚举并报价。
3. 不建议由浏览器对大量 pool 逐个临时调用后自行拼接交易语义。
4. 不使用 RouteFi `quoteBest*` 的结果再翻译到 Custom Router。

评分规则建议冻结为：

- Exact Input：有效候选中 `amountOut` 最大。
- Exact Output：有效候选中 `amountIn` 最小。
- 主指标相同时：pool hop 更少优先，再按完整 route identity 字节序稳定排序。
- 首版不做 gas-adjusted best route；若后续加入，必须先定义原生 Gas 到输出币的可信换算。

返回值必须校验：

- 路径起终点、方向、pool、fee、Router 和 quote kind 与请求一致。
- 所有金额为正，数组长度与 hop 一致，无溢出或截断。
- Exact Input 的首金额、Exact Output 的末金额等于用户指定值。
- `amountOutMin` / `amountInMax` 由本模式的有效滑点只计算一次。
- 返回 Router 必须等于链级受信配置，不能由 API 或过期缓存替换。

调度沿用现有“双层”模型：

- 选币、方向、Profile、pool discovery 或路线失效时执行 best-route discovery。
- 金额变化和链级活跃周期只按固定路线刷新。
- 后台最多每 30 秒重新发现最优路线。
- 所有入口进入同一个 latest-wins 协调器，旧 API/链上响应不得覆盖新币对或新金额。

### 5.5 Handler 当前价

当前 Handler 价格任务可直接复用：

- 继续与交易 quote 独立调度和失败隔离。
- 价格只用于美元展示、缓存与刷新，不生成 Router calldata 或保护值。
- 新模式只需放宽当前仅按既有模式触发的页面门禁，不修改 Handler 价格语义。
- Handler 返回 0 或失败时保留现有候补规则，不阻断 V3 报价和提交。

### 5.6 Handler 测税

这是本计划最关键的架构分叉。

当前 Handler routed tax 只接受可验证的 RouteFi V2/V3 路线，要求买卖路线严格同池反向，
并校验 adapter、venue、pool、fee、poolHops 和 adapterData。Custom Router、未知协议或
不支持的 route shape 当前必须返回 `unavailable/failed`。

可选方案：

| 方案 | 条件 | 结论 |
| --- | --- | --- |
| A. 复用现有 routed tax | 最终指定 Router 对同一 pool/path/fee 的执行语义与可验证 RouteFi Route 完全等价，并能取得合法 RouteFi buy/sell Route | 改动较小，但必须有逐字段等价证明，不能手工伪造 routeHash |
| B. 新增版本化测税能力 | 指定 Router 是 Custom Router，现有 RouteFi Route 无法准确表达 | 推荐新增独立 V3 Handler 或新版本 Handler，按最终 Router/path/method 做买、卖、转账模拟 |
| C. 使用无关 RouteFi 最优路线测税 | 实际交易路线与测税路线不同 | 不接受；可能在 pair 白名单、税币方向、Router 差异下给出错误税率 |

首版上线前必须在 A 或 B 中选择一种并完成验证。未完成时可以把 Handler 税标记为
`unavailable`，继续使用现有 GoPlus/Honeypot 候补，但这不算完成用户要求的“接入
Handler 测税”。

V3 税 evidence/cache key 至少包含：

```text
chain + effective account + target token + source id
+ execution router + method family + pool/path/fee identity
+ buy/sell route identity + Handler address/ABI/cache schema
+ sample amount + transfer probe + flags
```

路线或 Router 任一字段变化都必须废弃旧 tax evidence。测税失败不得切换用户交易路线，
也不得阻断手动滑点下的正常交易。

### 5.7 交易详情复用

新来源应输出通用展示投影：

- `inputAmount` / `outputAmount`
- `minReceiveAmount` 或 `maxPayAmount`
- `PreviewQuote.route.path`
- 与每跳一一对应的 `PreviewQuote.route.protocols`
- Handler 当前价与税率状态
- 独立的 `source` 和 `routeSnapshotKey`

这样可直接复用 `QuoteDetails`、`SwapTradeDetailsView`、`RoutePath` 和协议 badge。

不得把 `sourceId` 写成 `routefi`，不得构造假的 `RouteFiOnchainRawQuote`，也不得让
RouteFi final quote builder 处理本模式。复用的是交易详情的共享展示契约，不是 RouteFi
执行域。

### 5.8 FinalQuote、授权与提交

链级 Profile 是唯一执行事实源，至少需要冻结：

- execution Router 地址和 runtime/code hash 验收规则；
- allowance spender，不能未经 ABI 证明就默认等于 Router；
- Router/Quoter/Factory 地址与 ABI version；
- 支持的 pool family、fee tier 和 route encoding；
- Exact Input / Exact Output 方法；
- fee-on-transfer token 方法；
- Native 输入/输出与 `value` 语义；
- recipient、deadline、平台费和退款语义；
- custom error ABI；
- 是否支持 EIP-5792 原子批量。

最终提交继续复用现有公共能力：

1. 按当前 render 上下文重新校验 quote key、route identity、Profile version 和账户。
2. ERC-20 输入读取 `chain/account/token/spender` allowance 快照。
3. 按精准/无限授权偏好构造既有 Reset/Approve 流程。
4. 重新生成 deadline、recipient、保护值和 Router calldata。
5. 非批量路径必须对冻结的 `to/data/value/account/gasPrice` 执行 `eth_estimateGas`。
6. 确定性 revert 不换路线、不自动扩大滑点、不切 RouteFi。
7. 成功提交后复用通知、pending、历史、余额和 allowance 刷新。

首版建议只开放 Exact Input；Exact Output 仅在指定 Router 明确支持、税币行为可验证且
Handler/Quoter 能生成确定保护值后再开放。若产品要求首版双向 quote side，需作为 P0
条件提前冻结。

## 6. 缓存与调度边界

建议分成三类生命周期，不能合并：

| 数据 | 建议缓存 | 可否用于直接执行 |
| --- | --- | --- |
| Honeypot 原始 pair discovery | 独立内存/in-flight 缓存，建议 5 分钟 | 否 |
| 已链上验证的 pool topology | 按 chain/token/Profile/API schema 隔离，可短期持久化 | 否，使用前仍要检查配置和链上身份 |
| 当前固定 route quote / executable snapshot | 沿用交易上下文、滑点、金额、方向和配置版本隔离 | 只有当前成功 snapshot 可以 |

Honeypot 风险检测已有的 5 分钟缓存与新模式执行发现缓存必须保持不同命名空间。可以
抽取共享的无状态 `GetPairs` transport/parser，但不能让风险页缓存直接变成可执行路线。

任何持久化缓存都不得保存可直接广播的 calldata、deadline、过期保护值或 API 提供的
Router。API discovery TTL 也不能替代链级 active quote freshness。

## 7. 失败与降级策略

| 场景 | 建议行为 |
| --- | --- |
| API 超时、429、5xx、断网 | 保留 display-only 数据；清除本模式 executable；提示重试 |
| API 返回非法结构或跨链 Pair | 丢弃对应项并记录脱敏诊断；全部非法则无可用池 |
| 没有正流动性兼容池 | 显示“当前没有受支持的流动性池” |
| 最大池链上身份不一致 | 视为第三方数据失效，不尝试使用该地址交易 |
| 最大池与指定 Router 不兼容 | 从兼容候选中重新取最大；没有兼容项则不可报价 |
| 固定路线 quote transport failure | 保留仅展示缓存，按现有 RPC endpoint 策略有限重试 |
| 固定路线确定性失效 | 删除 route，重新执行 pair/pool/route discovery |
| Handler 当前价失败 | 价格显示候补或 `--`，不阻断交易 |
| Handler 测税 unavailable | 不伪装成 0 税；按现有第三方/手动滑点规则处理 |
| Gas 预估确定性 revert | 停止提交并输出可操作错误，不放宽滑点或切换 Router |
| Honeypot 将来要求 API key | 禁用本模式 discovery，并重新做架构决策；禁止把 key 放进 `VITE_*` |

显式进入 V3 模式后，首版不建议在同一次请求失败时静默回退 RouteFi，因为这会改变用户
指定的执行 Router。全局关闭 V3 Profile 后恢复普通 RouteFi 选择属于明确回滚，不属于
请求内静默降级。

## 8. 安全与性能约束

### 8.1 安全

- 所有第三方字段都按不可信输入处理。
- API 只能提供候选 Pair，不能提供 spender、calldata、签名、保护值或交易地址。
- Pair、Factory、Router、Quoter 和 Handler 必须分别检查 chain、地址、runtime 与版本。
- 指定 Router 地址必须进入链级 Profile 和部署验收记录，不能来自 `.env` 或 API。
- 不读取、记录或输出 `.env`；所有 `VITE_*` 都是公开值，不能保存 API key。
- 对重复 token、循环 path、零地址、超长路线、异常 fee、异常 returndata 和大整数边界
  设置明确门禁。
- 日志不得输出完整 RPC URL、calldata、用户签名或 API key。

### 8.2 性能

- 新模块、ABI、错误字典和提交 builder 全部动态加载。
- `GetPairs` 只在模式资格确认后请求，不进入首屏、选币弹层预加载或 common-token
  普通 RouteFi 路径。
- 金额变化只刷新固定路线 quote，不重复请求 API 或重新校验全部池。
- Pair/pool 核验可使用受限读取计划；最终 route quote 使用独立 direct `eth_call`，
  并与 Handler 当前价、测税任务失败隔离。
- 继续通过 `check:first-screen-runtime` 和现有 gzip 预算验证无静态回流。

## 9. 分阶段实施计划

### 阶段 0：冻结输入与协议事实

- 确认首期链、模式触发方式、模式命名和与 `v2Routing` 的互斥规则。
- 提供指定 Router、Quoter、Factory、spender 的地址、ABI、源码/验证页和部署记录。
- 确认支持 V2、V3 或混合 pool，是否要求最大池成为必经边。
- 确认 Exact Input/Output、fee-on-transfer、Native、recipient、deadline、平台费和滑点。
- 在 Handler 测税方案 A/B 中作出选择。
- 固定“兼容候选最大池”与失败不静默回退规则。

退出条件：第 10 节 P0 决策全部有明确答案。

### 阶段 1：只读技术 Spike

- 用固定区块和样例 token 保存脱敏的 `GetPairs` fixture。
- 解析 V2/V3 混合结果，完成 pool/factory/token/fee 链上核验。
- 证明指定 Router 可表达并报价锚定池 + common token 路径。
- 验证 Exact Input；如要求 Exact Output，再验证其方法和税币边界。
- 对比直接、1 base、2 base 路线的报价和稳定 tie-break。
- 证明 Handler 税路线与最终执行路线等价，或完成新测税合约接口设计。

退出条件：不存在“API 最大池可发现但指定 Router 无法执行”的未解释路径。

### 阶段 2：模块与 QuoteSource

- 增加严格 API schema、超时、取消、错误分类和独立缓存。
- 增加 pair 过滤、链上验证、候选构造、报价校验和排名。
- 增加独立 `QuoteSource`、raw quote 类型守卫和 executable snapshot。
- 接入 latest-wins、固定路线刷新和 30 秒后台重新寻路。
- 保证旧 RouteFi 响应不能污染 V3 状态，反之亦然。

### 阶段 3：Handler 与交易详情

- 接入独立 Handler 当前价任务。
- 按已选 A/B 方案接入 route-aware tax 和 evidence cache。
- 输出通用 `PreviewQuote`，复用现有价格、滑点、税率、限额和路径 UI。
- 为 V2/V3/mixed hop 提供准确 protocol badge，不增加重复详情组件或 CSS。

### 阶段 4：授权与交易提交

- 增加 Profile、FinalQuote builder、spender 与 Router calldata。
- 复用 allowance、精准/无限授权、EIP-5792、Gas Price 和余额门禁。
- 提交前执行 route/config/account/slippage/amount 全量一致性检查。
- 非批量交易执行 `eth_estimateGas`，接入错误映射、通知、历史和 receipt 刷新。

### 阶段 5：验证与灰度

- 完成单元、集成、构建、性能和 E2E 门禁。
- 首先把链级 Profile 保持 `planned/disabled`，只做只读验收。
- 用户独立完成必要部署后，核对 runtime/code hash、ABI、owner/proxy 和链上只读向量。
- 配置原子切换后，执行小额真实钱包 Exact Input 验收。
- Exact Output、Native、多 hop、税币和 Gas Saving 分别验收，不以单笔成功代替。

## 10. 实施前必须确认的 P0 决策

| 决策 | 推荐默认值 | 当前状态 |
| --- | --- | --- |
| 首期网络 | 仅 BSC 56 | 待确认 |
| 模式触发 | Token List 显式能力标记，非全量自动探测 | 待确认 |
| 内部 ID | `evm-api-assisted-router`，UI 称 V3 | 待确认 |
| 与 `v2Routing` 关系 | 同一 token 互斥 | 待确认 |
| 最大池口径 | 受支持且可执行候选中的最大值 | 待确认 |
| 锚定池是否必经 | 是 | 待确认 |
| pool family | 由 Router 能力决定，不默认支持 mixed V2/V3 | 待 Router ABI |
| 最大 hop | 3 | 待确认 |
| 最优规则 | Exact In 最大输出；Exact Out 最小输入；同值少 hop | 待确认 |
| 首版 quote side | 建议 Exact Input only | 待确认 |
| 指定 Router/Quoter/Factory/spender | 链级受信 Profile | 缺地址、ABI 和部署事实 |
| Handler 测税 | A 等价 RouteFi Route，否则 B 新版本测税能力 | 待选择 |
| 滑点与额外 buffer | 只计算一次，具体 BPS 待业务确认 | 待确认 |
| 平台费/Router fee | 必须进入 quote 与 final protection | 待确认 |
| API 失败 | V3 请求失败，不在请求内静默切 RouteFi | 待确认 |
| Honeypot 认证变化 | 静态前端禁用该能力，不嵌入 key | 建议冻结 |

阶段 0 未完成前，不应开始正式编码或合约部署。

## 11. 自动化与人工验收清单

### 11.1 自动化

- API：200、空数组、非法 JSON、错误对象、429、5xx、超时、取消、跨链、重复项、
  非法地址、NaN/负数/零流动性。
- 最大池：不依赖响应顺序、先兼容过滤后比较、相同流动性稳定 tie-break。
- Pool：V2/V3 类型识别、token0/token1、Factory、fee、runtime、零流动性和代理漂移。
- 路径：direct/1 base/2 base、反向、循环排除、重复池、最大 hop、mixed family 门禁。
- 报价：Exact Input/Output 排名、金额数组、保护值舍入、溢出、异常 returndata。
- 并发：切链、切币、换向、快速输入、API 迟到、旧 RouteFi/V3 响应隔离。
- Handler：当前价失败隔离、tax route identity、缓存隔离、错误路线 unavailable。
- 提交：spender、approve/reset、native value、recipient、deadline、route/config 变更、
  Gas revert、用户取消、EIP-5792 与交易历史。
- UI：价格、滑点、买卖转税、最小接收/最大支付、每跳协议和 loading/`--`。
- 工程：`pnpm run lint`、`pnpm run test:unit`、`pnpm run build`、
  `pnpm run check:first-screen-runtime`；完成后再执行相关 E2E。

### 11.2 后续人工验收

人工清单只在实现完成后另建，至少覆盖：

- BSC 冷缓存与热缓存首次询价。
- API 最大池与区块浏览器/链上读取一致。
- common token 的直接与多跳报价。
- 税币买入、卖出、转账税和自动滑点。
- ERC-20 精准/无限授权、Reset、Gas Saving 开关。
- Native 输入/输出。
- 指定 Router 的交易 `to`、spender、path/pools/fees 与详情一致。
- API 失败、Handler 失败、route 失效和 Gas revert 的可恢复状态。
- 小额真实钱包成交后的余额、allowance、toast 和本地历史。

真实交易、部署、充值和写链操作仍需用户在对应阶段明确确认。

## 12. 完成定义与回滚

只有同时满足以下条件，才能把计划标记为完成：

1. P0 决策、Router/Quoter/Handler ABI 与链级地址全部冻结并形成事实文档。
2. API 只负责候选发现，所有可执行参数均通过受信配置和链上报价验证。
3. 最大兼容池、候选路径、最优评分和固定路线刷新行为可重复验证。
4. Handler 当前价已复用，Handler 测税与最终执行路线存在可审计的等价证明。
5. 交易详情没有复制 RouteFi UI，也没有伪造 RouteFi raw quote。
6. allowance spender、交易 Router、calldata、保护值和 Gas 预估保持同一快照。
7. 全量自动化、构建、性能门禁与人工验收通过。
8. 稳定结论更新到 `project-rules.md`、`project-status.md` 和专项规范，随后删除本计划。

回滚以链级 Profile/Token List 原子关闭 V3 能力为主；关闭后恢复普通来源选择。不得在
单笔 V3 请求失败时临时换 Router，也不得保留能够继续广播的旧 executable snapshot。
