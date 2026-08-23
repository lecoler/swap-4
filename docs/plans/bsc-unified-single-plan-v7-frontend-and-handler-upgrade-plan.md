# BSC Unified Single Plan V7 前端与辅助合约升级执行计划

更新时间：2026-08-23

计划版本：`BSC_SINGLE_PLAN_WALLETLESS_QUOTES_V7`

状态：V7 前端产品规则及 `PoolClassifierV1`、`TokenPriceLensV1`、`UnifiedTaxSimulatorV1` 三个辅助合约方案均已
冻结。合约方提供的 V7 接口与部署信息已完成 ABI、地址、runtime 和链上启用状态复核；项目尚未接入或发布 V7。

规则优先级：用户当前确认 > 当前项目规则与实现 > 本计划 > 外部临时交接资料。计划、代码、测试、构建和
发布不得引用临时交接目录；需要保留的 ABI、错误映射和链上事实必须先独立验证并提取到版本化正式目录。

## 1. 目标、范围与非目标

### 1.1 本轮目标

首轮只升级 BSC Mainnet（Chain ID `56`），由 V7 单计划报价与 Executor 接管：

1. 普通币交易；
2. 子母币交易；
3. FourMeme、OpenFour、Flap、Cheese 内盘交易。

BSC 验收稳定后，其他 EVM 链分别在新 Unified 目录内增加链级实现；当前其他链继续使用既有交易体系。

### 1.2 本轮交付

- BSC V7 独立 Profile、ABI、类型、错误映射和缓存身份；
- 普通币、子母币、四内盘的单 plan 报价、展示、授权、Gas 估算和提交链路；
- V7 固定路线缓存报价与本地 display-only 预估缓存；
- 新辅助合约：`PoolClassifierV1`、`TokenPriceLensV1`、`UnifiedTaxSimulatorV1`；
- 三个辅助合约的测试先行实现、私有部署、公开部署记录，以及 Simulator 精确 `0.001 BNB` 充值和 funded 验收；
- 代币选择弹层热门代币、交易对单侧门禁和历史 spender 撤销入口；
- 单元测试、合约 Harness、双 RPC、Control Chrome 和最终 calldata `eth_estimateGas` 验收；不广播用户 Swap。

### 1.3 明确不做

- 不修改其他 EVM 链现有交易、Handler、ABI、缓存或 Profile；
- 不删除旧 `routefi`、旧子母币或旧 Handler 目录；
- 不把 V6/V5/旧 V1 的 plan、bundle、allowance、calldata 或缓存与 V7 混用；
- 不为 V7 普通币、子母币或任何内盘交易配置旧合约、旧 Router、其他系统或平台官方交易回退；
- 不让 Simulator 处理内盘税率，也不在合约中写死内盘路由地址；
- 不从临时交接目录导入 ABI、配置、示例或测试；删除临时资料不得影响计划、开发、构建和验收；
- 不向 BscScan 或其他公开服务提交三个辅助合约的 Solidity source、metadata 或标准源码验证；
- 不使用部署钱包广播用户 Swap、approve、撤销授权或辅助合约以外的交易；浏览器验收只做到最终
  `eth_estimateGas`，不点击钱包确认、不广播真实 Swap。

### 1.4 已授权的链上写入与密钥边界

用户已授权在本计划测试门禁全部通过后，由本地部署三个 BSC 辅助合约，并只向
`UnifiedTaxSimulatorV1` 精确充值 `0.001 BNB`。授权范围固定为三笔直接部署交易和一笔 Simulator 充值交易；目标
链为 BSC Mainnet（Chain ID `56`），不得扩展到其他链、其他合约或其他金额。

- 私钥只允许由部署/充值 Node 进程通过 `node --env-file=ca/.env` 注入并读取 `process.env.PRIVATE_KEY`；任何代理、
  命令或脚本都不得打开、输出、复制、搜索、序列化或提交 `ca/.env` 内容；
- `ca/.env` 已由根 `.gitignore` 的 `.env*` 规则覆盖。部署前后只检查 staged 文件名和仓库状态，不对该文件执行
  `Get-Content`、`rg`、diff、日志采集或错误回显；
- 按用户要求不读取、检查或打印部署钱包余额；余额不足只接受 RPC 的 insufficient-funds 失败并停止，不自动换钱包、
  降低充值额或重试广播；
- 写链前仍须先生成不含秘密的 fresh preview，绑定 chainId、由私钥派生但不泄密的部署地址、nonce、creation/runtime
  hash、预测合约地址、gas estimate、fee cap、充值目标和金额。实际值与 preview 任一不一致即停止；
- 当前授权只覆盖本计划冻结的三个 creation bytecode 和精确充值。若合约源码/constructor、部署顺序、目标地址、交易
  数量、充值金额或链发生变化，必须重新生成测试与 preview，并再次取得用户确认后才能广播；
- “不开源”指源码仅保留在当前本地项目中，不执行浏览器源码验证、不复制到公开仓库或构建产物。链上 bytecode、
  必需前端 ABI、地址和交易记录本身公开可见，不能也不应伪装为秘密。

## 2. 已冻结的产品与安全规则

| 主题 | 执行规则 |
| --- | --- |
| 未连接钱包 | 仍调用 V7 报价方法并展示报价；报价 request 不含账户或 recipient。未连接时只生成 display/route 状态，不读取 allowance、不构建 FinalQuote 或可提交交易，CTA 提示连接钱包 |
| 接收地址 | 沿用当前项目：普通币交易允许用户启用自定义接收地址；子母币和内盘使用当前连接钱包。recipient 不进入报价或 Route key，只进入动态滑点、FinalQuote、calldata 和提交 identity |
| V7 返回模型 | 每次成功只返回一个 `plan`；不存在 `plans[]`、`plans[0]`、bundle 或执行 fallback plan |
| 普通币交易 | Exact Input 首次寻路调用 `quoteBestExactInputV7`、固定路线刷新调用 `quoteCachedExactInputV7`、交易调用 `swapExactInputV7`；Exact Output 依次使用 `quoteBestExactOutputV7`、`quoteCachedExactOutputV7`、`swapExactOutputV7` |
| 子母币交易 | Exact Input 首次寻路调用 `quoteChildExactInputV7`、固定路线刷新调用 `quoteCachedExactInputV7`、交易调用 `swapExactInputV7`；Exact Output 依次使用 `quoteChildExactOutputV7`、`quoteCachedExactOutputV7`、`swapExactOutputV7`；不再调用旧 V2 Routing Handler 或直接提交 Router calldata |
| 四内盘 | Exact Input 首次 explicit route 报价调用 `quoteInternalExactInputV7`、固定路线刷新调用 `quoteCachedInternalExactInputV7`、交易调用 `swapExactInputV7`；禁止 Exact Output，下方到账输入框不可编辑 |
| 内盘税率 | 沿用项目当前平台官方税率数据，不调用 Simulator；内盘失败同样不回退平台官方交易 |
| PoolClassifier | 任一关键检测异常、未知或冲突时返回 `STANDARD`；diagnostics 只用于诊断 |
| `expectedUserAmountOut` | 已含 V7 当前 fee 和 ExpectedTransferTaxRegistry 配置的方向预计税；不含钱包特有动态利润税和用户滑点，不再套旧最大税 30% 折扣 |
| Exact Input 展示 | 原始预估使用 `plan.expectedUserAmountOut`；交易保护通常使用最新 `plan.userAmountOutMin`；第 5.4 节 0.8% 偏移只用于 UI，不得进入交易保护 |
| Exact Output 展示 | 目标到账使用 request；预估输入使用 `plan.requiredAmountIn`；授权、原生 value 和保护使用 `plan.maxAmountIn` |
| 代币快捷分组 | 选择代币弹层新增“常用代币/热门代币”快捷 Tab；原“全部代币/自定义/币对”分区职责不变 |
| 单侧代币门禁 | 用户选择的任意一侧至少命中 BSC Unified 常用代币、热门代币或子母币配置 |
| FIST | 只在新 BSC Unified catalog 中从常用移到热门；不改变其他链和旧体系 |
| UI 预估偏移 | 保留当前非常用币被动输入框 UI-only 千分之八偏移；不得进入 plan、保护值、授权或 calldata |
| 子母币额外 1% | 删除旧子母币额外 100 BPS，不迁移到 V7 |
| FST_SWAP | 单 plan 的 `executionPlan.mainRoute` 命中 FST_SWAP 时，执行 `slippageBps=max(effectiveSlippageBps,1000)`；这是 10% 下限，不回写 UI |
| 默认 spender | V7 Executor；旧 allowance 不继承，新旧 spender 不混用 |
| FourMeme 卖出 | 沿用当前项目规则：FourMeme V2 卖出向官方 TokenManager2 `0x5c952063c7fc8610FFDB798152D69F0B9550762b` 授权；common token 买入及其他当前聚合卖出向 V7 Executor 授权；交易 target 始终为 V7 Executor |
| 历史 spender | 继续展示并允许用户主动撤销；不得用于 V7 新授权或新交易 |
| 缓存隔离 | 新建面向后续多 EVM 链迁移的 Unified Route/Rate IndexedDB object stores 与全新 record schema，首期只启用 BSC 分区；不读取、迁移、覆盖或淘汰其他 EVM 旧缓存，各链独立配额、淘汰与写入调度 |
| 报价调度 | 保留当前 100ms 金额触发、30 秒 best 重发现、固定路线高频 cached 报价、Seed 优先级、single-flight、latest-wins 和 pending 合并；所有 key 加入 V7 Profile/version 身份 |
| 独立读取 | Swap quote、价格和 Gas Price 继续作为独立 direct `eth_call` 任务，显式 `batch:false`；不得改成 Multicall、JSON-RPC Batch 或互相阻断 |
| 动态滑点 | 普通币和子母币中，真实连接账户、recipient、固定路线和 allowance 上下文的后台模拟统一命名为“动态滑点”；完整沿用当前 freshness、last-known-good、15 秒失败冷却、迟到结果隔离、`A=0` 与超过 80% 阻断规则；Exact Input 自动来源优先级固定为动态滑点 → Simulator → 第三方，Exact Output 跳过 Simulator；全部失败时使用已保存手动滑点且不阻断交易，滑点行显示 `xxx%（自动失败）` 并只将“（自动失败）”标红；内盘继续使用平台官方税率 |
| 最终预执行 | 点击普通非批量交易只对最终 `from/to/data/value/gasPrice` 执行 `eth_estimateGas` 并按当前规则上浮；不额外增加同 calldata `eth_call`，保留现有异常解析、RPC fallback 和重报动作 |
| EIP-7702 节省 Gas | 沿用当前项目：前端通过 EIP-5792 Wallet Call API 检测钱包原子能力并提交批次。需要动态滑点且 allowance 不足时先独立授权，receipt 后模拟再 Swap；其他命中 Gas Saving 门禁且需要授权的场景按 `[approve(0)?, approve, swap]` 原子合并 |
| 协议类型兼容 | 共享协议类型、路径 UI 和未来新 Unified 链级能力继续保留 `CUSTOM_ROUTER(3)`、`ALGEBRA_V3(6)`；BSC V7 Profile 当前不启用二者，不得为迁移 BSC 删除其他 EVM 链后续需要的类型与解析能力 |
| 失败处理 | 所有交易均不进行旧系统、旧合约或平台官方回退；直接解析并向用户展示失败原因 |
| 回滚 | 只允许人工原子切换完整 BSC Profile；禁止逐笔运行时回退 |

## 3. V7 已确认合约基线

### 3.1 生产身份

| 角色 | BSC 地址 |
| --- | --- |
| V7 QuoteFacade | `0xA662F14536FAA0Ae87BBAD9e3697c8E74E055825` |
| V7 Executor / 默认 approve spender | `0xf1Ab4B7AD1580e6A4E6ae25d20bBA2b294186755` |
| Exact Input Engine | `0x550e796472EADAE0B6EecF97F7F78f0579D910F2` |
| Cached Input Module | `0x59602879e208808780e8e3A91fe7d6075CF3A5bB` |
| Explicit Internal Module | `0x2fbF9924DC105Af0e98bb73E632673a6cBdeeb14` |
| Exact Output Engine | `0x2B0bD6AC70020f124De862cA8269607BCf57eB5E` |
| ExecutorAuthorizationRegistry | `0x3b3deD0A1e042c2c668eBDeeB6d85721cC8d6D87` |

2026-08-23 本地复核结果：

- Quote/Executor ABI 和错误映射已按原始 SHA-256 提取到
  `docs/references/bsc-unified-single-plan-v7/`，本计划不依赖临时交接文件；
- 两个独立公共 BSC RPC 均返回 `chainId=56`；
- 上述七个 V7 核心合约均为有效 EIP-55 地址、runtime 非空，runtime bytes/codehash 与主网证据一致；
- QuoteFacade 四个 component getter 与表中模块一致；
- V7 Executor `paused=false`，Registry `isExecutorAllowed(V7 Executor)=true`；
- 合约方提供了 Exact Input、Exact Output 成功 Canary；项目发布前仍须独立重做运行时和小额交易门禁。

这些地址不是可热更新的散项。Profile 必须同时绑定地址、ABI、runtime codehash、错误适配器和缓存命名空间。

### 3.2 报价与交易入口

所有报价方法只通过 `eth_call`/`simulateContract` 调用，统一返回：

```text
(bool ok, plan, bytes32 reason)
```

| 模式 | 完整报价 | 固定路线刷新 | 交易 |
| --- | --- | --- | --- |
| 普通 Exact Input | `quoteBestExactInputV7` | `quoteCachedExactInputV7` | `swapExactInputV7` |
| 普通 Exact Output | `quoteBestExactOutputV7` | `quoteCachedExactOutputV7` | `swapExactOutputV7` |
| 子母币 Exact Input | `quoteChildExactInputV7` | `quoteCachedExactInputV7` | `swapExactInputV7` |
| 子母币 Exact Output | `quoteChildExactOutputV7` | `quoteCachedExactOutputV7` | `swapExactOutputV7` |
| 内盘 Exact Input | `quoteInternalExactInputV7` | `quoteCachedInternalExactInputV7` | `swapExactInputV7` |
| 内盘 Exact Output | 禁止 | 禁止 | 禁止 |

Exact Input request 只有 `tokenIn/tokenOut/amountIn/slippageBps`；Exact Output request 只有
`tokenIn/tokenOut/amountOut/slippageBps`。报价不包含 payer、recipient、deadline、区块有效窗或配置 hash。

V7 只返回一个 Exact Input `ExecutionPlanV2` 或一个 Exact Output `ExactOutputPlanV3`。必须完整保存和原样编码
返回 plan；不得只更新数量字段，也不得修改 route、fee、flags 或 hash。

前端 V7 adapter 必须统一暴露 `executionPlan`：Exact Input 取返回 plan 本身，Exact Output 取
`plan.executionPlan`。主路线、fee 字段、behaviorFlags 和 FST_SWAP 检查均从该 `executionPlan` 读取；
`requiredAmountIn/maxAmountIn` 仍从 Exact Output 外层 plan 读取，禁止误用 `plan.mainRoute`。

### 3.3 V7 route 能力边界

| `protocolType` | 类型 | BSC V7 当前能力 |
| ---: | --- | --- |
| 0 | V2_LIKE | 支持固定路线重报价和执行 |
| 1 | V3_LIKE | 支持固定路线重报价和执行 |
| 2 | INFINITY | 支持固定路线重报价和执行 |
| 3 | CUSTOM_ROUTER | 不支持 |
| 4 | UNISWAP_V4 | 支持固定路线重报价和执行 |
| 5 | NATIVE_BRIDGE | 不进入 V7 route；原生边界由 Executor 处理 |
| 6 | ALGEBRA_V3 | 当前 BSC V7 不支持 |
| 7 | INTERNAL_MARKET | 仅 explicit internal Exact Input |

枚举存在不代表前端可以构造普通交易 route。普通币和子母币执行必须原样使用报价 plan；只有内盘入口允许
前端按受控 Profile 构造 explicit route。

## 4. 目标目录与唯一执行流

### 4.1 新 Unified 目录

V7 不进入旧 `routefi` 或旧子母币目录。目标结构为：

```text
src/ecosystems/evm/domains/unified/
  core/                    # 中性业务模型、FinalQuote、缓存和错误边界
  versions/single-plan-v7/ # V7 ABI、tuple、quote/swap adapter
  chains/bsc/              # BSC Profile、能力、子母币 hints、内盘 route、代币 catalog

ca/unified/
  bsc/                     # 三个生产辅助合约、Harness、部署与只读验收
```

同一 ABI/语义版本的新链复用 `versions/single-plan-v7/`，只增加 `chains/<chain>/`；只有 selector、tuple、route 或
字段语义不兼容时才增加新的 `versions/<protocol-version>/`。链上辅助合约放入 `ca/unified/<chain>/`，不得把 BSC
地址、内盘适配或代币目录写入 `core/` 和 version adapter。全部 EVM 迁移并逐链验收前，不删除旧目录，不做全局
字符串替换。
新代码业务命名固定为：

| 业务 | 标识 |
| --- | --- |
| 普通币交易 | `standard` / `STANDARD` |
| 子母币交易 | `parent-child` / `PARENT_CHILD` |
| 内盘交易 | `internal` / 具体平台 kind |

### 4.2 旧链隔离与后续 EVM 扩展契约

- 交易引擎选择必须由链级迁移注册表显式声明 `legacy | unified`；首期只有 `chainId=56` 为 `unified`，未迁移链继续
  走其现有 legacy 实现，禁止默认套用 BSC Profile；一旦某链标记为 `unified`，其 Profile/能力校验失败只能令该链
  Unified 不可用，不得在单笔请求中退回 legacy；
- 依赖方向固定为 `chains/<chain> -> versions/<version> -> core`。`core` 和版本层不得反向导入 BSC；共享组件新增能力
  必须通过显式 props/typed adapter 注入，默认值保持当前其他 EVM 行为；
- 每个 `UnifiedChainProfile` 至少声明 chain/protocol identity、QuoteFacade/Executor/spender、ABI adapter revision、
  runtime codehash、能力开关、Native/Wrapped Native、报价与 Gas 策略、catalog/子母币/内盘配置、Helper 地址以及各类
  cache revision；缺少任一必需项时该链 Unified fail closed，不得借用其他链配置；
- 常用/热门 Tab、`auto-failed-manual`、FST 10% 下限、V7 动态滑点优先级和新 allowance 状态只在当前
  `UnifiedChainProfile` 能力开启时生效；不得直接修改共享组件默认行为、旧链 catalog、旧 auto-slippage resolver 或
  旧 allowance key；
- 新链迁移时独立完成 Profile、地址/codehash、协议能力、辅助合约、缓存分区、自动化和小额真实交易验收，再单独
  将该链注册表从 `legacy` 原子切换为 `unified`；不得因 BSC 上线批量切换其他 EVM 链。

### 4.3 BSC Profile 原子内容

- V7 QuoteFacade、Executor、default spender、核心组件地址和 runtime codehash；
- Quote/Executor ABI、V7 tuple adapter、reason/custom error 映射；
- 普通、子母币、内盘、Exact Output 和 cached quote 能力开关；
- `attemptGasLimit` 范围与推荐值；
- 内盘 venue、Adapter、平台依赖和 FourMeme V2 固定卖出 spender；
- 三个辅助合约地址、ABI、runtime codehash 和前端适配器身份；
- BSC Unified common/hot/parent-child catalog 及 revision；
- V7 spender 与历史仅撤销 spender 列表；
- 独立 plan cache、display cache 和证据 cache schema。

### 4.4 BSC 唯一执行流

1. 加载并原子校验 BSC V7 Profile；失败时整个 V7 功能不可用。
2. 未连接钱包也按当前模式发起 V7 best/cached 报价并展示结果，但只生成 display/route 状态；连接后才重建
   allowance、FinalQuote、Gas 和可提交状态。普通币使用当前项目的有效接收地址，子母币与内盘使用当前钱包。
3. 子母币配置优先；否则由 PoolClassifier 判断内盘，异常/冲突归 `STANDARD`。
4. 根据模式和输入侧选择 best/child/internal Exact Input 或 best/child Exact Output。
5. 若有同模式可用固定路线，先 cached quote；按第 5.1 节 reason 矩阵决定保留或清除，只有确定性路线失效才清除并
   在同一模式执行一次完整寻路。
6. 校验 `ok/plan/reason`、request、route 连续性、hash、hop、保护值和当前 Profile 身份。
7. 内盘读取官方税率；普通币/子母币按第 5.4 节更新动态滑点证据，Exact Input 在需要时读取 Simulator 证据。
8. 解析当前自动或手动来源得到 `effectiveSlippageBps`，再计算 FST 下限；若最终执行滑点与当前 plan 不同，对同一路线
   cached 重报并完整替换 plan，禁止只在本地改写 min/max。
9. 映射最终 raw 展示值；只在 UI 层应用 0.8% 偏移，FST 隐藏下限不回写 UI。
10. 计算 spender、allowance、recipient、value 和最终 V7 calldata。
11. 授权 receipt 后废弃交易资格，并用固定路线重新报价生成最新 plan。
12. 普通非批量提交只对最终 `from/to/data/value/gasPrice` 执行 `eth_estimateGas`，保留钱包 Provider 优先、公共
    RPC fallback、错误解析和 Gas 上浮；不额外发送同 calldata `eth_call`。
13. 用户确认后签名；receipt 后刷新余额、allowance、历史和错误状态。

报价、动态滑点、授权、Gas 估算或交易失败均不切换旧 V6、旧 V1、旧 Router、其他系统或平台官方交易；解析当前
错误并直接提示用户。cached quote 清除后的一次同模式完整寻路不是跨系统回退。

## 5. 前端实现规则

### 5.1 Plan 生命周期与固定路线缓存

Unified Route/Rate cache identity 至少包含：

```text
chainId / protocolFamily / protocolVersion / quoteFacade / executor
tokenIn / tokenOut / exactInput|exactOutput
standard|parent-child|internal
parentChildHintsRevision|internalRouteRevision
abiAdapterRevision
```

V7 报价不绑定钱包或 recipient，因此未连接钱包时仍可生成并展示 best/cached 报价，账户/recipient 变化也不需要
销毁固定路线缓存；但未连接状态不得生成可执行交易，账户变化后必须重新 cached quote、重建
allowance/value/FinalQuote，禁止直接提交旧交易状态。

Route/Rate 持久化必须在当前唯一的 `w.swapCache.v2` database module 中新增 `unified-routes-v1` 与
`unified-rates-v1` 两个 object store，并将 IndexedDB numeric schema version 从 `2` 升到 `3`。升级必须原样保留
`routefi`、`v2-child`、`bsc-internal-aggregator` 三个旧 store；Unified 模块不得自行竞争
`indexedDB.open`、重建数据库、读取或迁移旧记录。首期只启用 `chainId=56 + protocolVersion=single-plan-v7` 分区；
后续 EVM 链通过自身 Profile 开启独立分区并复用同一 schema/调度实现。IndexedDB 不可用时只降级 Unified 当前会话
内存，不得清理、禁用或改变其他链缓存。对旧缓存基础设施的唯一改动是由共享 database opener 注册三个新 store
并提升 numeric version；旧 RouteFi、子母币和 BSC 内盘 reader/writer、record schema 与配额逻辑不得修改。

- 每个 `chainId` 分区独立执行容量配额、LRU、淘汰统计、writer queue、pending 合并与 revision 失效，未来某条链的
  高频报价不得挤占或污染其他链；
- Route 拓扑允许在 V7 交易询价与 `TokenPriceLensV1` 之间共享；同一记录至少保存 `mainRoute`、`routeHash`、
  `origin`、`lastUsedAt`、`lastPriceBestDiscoveredAt`、`lastExecutionQuoteAt`；
- 共享 Route 数据和可选 `cachedSeedPlan`，但不共享最终执行资格：价格侧只需通过 `priceRoute` 校验；交易侧必须
  先用兼容 seed 调用对应 V7 cached quote，再持有与金额、方向、模式、滑点及 profile 完全匹配的最新
  `executionPlan`。PriceLens 回传的 Route 或 seed plan 均不得直接升级为 FinalQuote；
- Rate 写入 `unified-rates-v1`，只供 UI 展示和报价调度，永远不得作为交易执行凭据；
- `quoteFacade / executor / protocolVersion / profileRevision / abiAdapterRevision` 任一变化均形成新 identity，禁止跨
  identity 复用；当前 BSC 代码只访问 `chainId=56` 分区，禁止自动扫描或回退读取其他链及旧缓存。

- 第一次进入币对、切换币对或固定路线失效时调用完整寻路；
- 金额、滑点变化时调用 cached quote，不使用旧数量；
- 每次 cached 成功必须以返回的新 plan 原子替换旧 plan；
- `PLAN_STALE`、`FIXED_LEG_FAILED`、`INPUT_REQUOTE_FAILED`、`INSUFFICIENT_OUTPUT` 属于确定性路线失效：删除该
  模式的固定路线，并在同一 standard/parent-child/internal 与 Exact Input/Output 模式执行一次完整寻路；
- cached 成功结果出现空 legs、routeHash 与缓存不一致或结构校验失败，同样视为确定性路线失效并执行上述动作；
- `BAD_REQUEST` 可能来自 token、amount、slippage、模式或 route hash 参数，不能证明路线本身失效：保留 Route，
  不自动 best；先按本地校验和配置错误提示处理；
- RPC/transport、timeout、429、空响应、节点 gas cap、header/state unavailable 等不确定错误保留 Route，按现有
  endpoint failover/重试规则处理，不映射成无路线；
- 清除后同模式完整寻路仍失败时直接展示最新原因，不恢复已删除 Route，也不切换旧系统；
- 普通 cached 方法不能接收含内盘 leg 的 plan；内盘必须使用 cached internal 方法；
- V7 没有 3 秒过期、deadline 或 block window，不保留 V6 的提前 3 blocks/15 秒重报逻辑；
- Executor 提交时只对同一路线实时重报价，不全局换池；实时失败则交易原子失败。
- 保留当前调度：金额稳定 100ms 后触发当前报价，以链级活跃周期执行 cached 报价，以 30 秒为锚点静默 best
  重发现；Seed/用户金额优先级、single-flight、latest-wins、最多一个最新 pending 和前后台 lane 均不变；
- 已连接与未连接钱包都允许 Seed 预热及有效金额报价；未连接结果只能写入 V7 route/display store。

可以保留 display-only rate cache，为快速输入提供本地预估，但它不得生成 plan、min/max、allowance、calldata
或“可提交”状态。旧 V1/V6 route、bundle、子母币 path 和内盘 route cache 不得进入 V7 store。

### 5.2 三类交易

#### 普通币交易

- Exact Input/Output 均支持首次完整寻路和固定路线刷新；
- V2/V3/Infinity/Uniswap V4 可以在同一连续 route 中混合；
- V7 单次成功结果内部不存在 plan 0/1/2 fallback；
- 开发期允许只读对比旧系统；生产失败不跨系统，也不回到旧合约或官方交易链路。

#### 子母币交易

- 由 BSC Token List 的完整子母币配置判定，不由 PoolClassifier 猜测；
- 前端投影 1～2 个 hints，每个最多 8 个 baseTokens，双侧组合最多 8；
- child router 固定为 `0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4`，pair 由其 Factory
  `0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73.getPair(child,base)` 解析；
- Exact Input/Output 均只返回一个最优 plan；固定路线刷新复用通用 cached 方法；
- 删除旧 V2 Routing Handler、Router spender、path cache、Router calldata 和额外 100 BPS。

#### FourMeme/OpenFour/Flap/Cheese

- 只允许 Exact Input；到账输入框不可编辑，翻转后仍保持 Exact Input；
- 普通完整寻路不会自动识别内盘，前端分类后直接调用 internal 入口；
- explicit route 必须从规范化 tokenIn 连续到 tokenOut，最多 4 hops，且恰好一个内盘 leg；
- 若用户端点不是内盘底池币，前端必须补齐内盘 leg 前后的标准 DEX legs；不能只提交孤立内盘 leg；
- 外部 BNB 使用零地址，route 内使用 WBNB，不增加 Native bridge leg；
- 报价成功后只使用返回的新 plan，原始 explicit route 不能直接交给 Executor；
- internal cached 失败按第 5.1 节 reason 矩阵处理；确定性路线失效只允许同一 internal 模式完整寻路一次，不得
  回退平台官方交易。

共同内盘 leg：`protocolType=7`、`fee=0`、`poolHops=1`、`pool=内盘 token 合约`，Adapter 为
`0x720C2f2bB38844081B08DCFBCE70DBB3DC777323`，route 内 WBNB 为
`0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`。

| 平台 | venueKey | `adapterData` |
| --- | --- | --- |
| FourMeme | `0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8` | `0x` |
| OpenFour | `0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b` | `abi.encode(uint256 options,bytes proof)` |
| Flap | `0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a` | `0x` |
| Cheese | `0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77` | `0x` |

`routeHash` 必须按 ABI `abi.encode` 逐腿折叠并对 `adapterData` 取 hash，禁止 packed/JSON hash。

### 5.3 代币选择、热门代币与单侧门禁

- 把顶部常用快捷列表改为默认选中的“常用代币”Tab，在右侧增加“热门代币”Tab；
- 两个快捷 Tab 复用现有“全部代币/自定义”Tab 的交互、ARIA、键盘焦点和激活态，但不删除下方原有分区；
- 切换快捷 Tab 不改变搜索词、输入/输出侧或下方筛选状态；
- 当前热门币列表全部强制使用默认头像，包括 FIST；地址和 symbol 不命中旧专属头像；
- 身份和去重只按 `chainId=56 + normalized address`，不按 symbol 或用户从哪个 Tab 选择。

| 顺序 | Symbol | BSC 地址 | Decimals |
| ---: | --- | --- | ---: |
| 1 | 1Piece | `0xF263cC32caED261A819713f3Dcc494A96c3e5111` | 18 |
| 2 | FIST | `0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A` | 6 |
| 3 | SPCXB | `0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1` | 18 |
| 4 | SPYB | `0x7138b48df7D98D7e3cc221BfE7192D0a178182D8` | 18 |
| 5 | SKHYB | `0xCA750eF65f295BBECd685Abf54e82CAf297BDB61` | 18 |
| 6 | XAUt | `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` | 6 |
| 7 | QQQB | `0x205812CdBed920aFf76C6580abD681a46D11efc7` | 18 |
| 8 | NVDAB | `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436` | 18 |
| 9 | AAPLB | `0x431a3BEE82E2ca41e49895CbECE5bB0F76A89b7A` | 18 |
| 10 | TSLAB | `0x5b1910eAaD6450E50f816082Aa078C41F10C292f` | 18 |
| 11 | UUSD | `0x61a10E8556BEd032eA176330e7F17D6a12a10000` | 18 |
| 12 | MSFTB | `0x80106cb3EAD06659A5ad19DF39D9b4733863B9b0` | 18 |
| 13 | HOODB | `0xA394dCEa3fd3847fD793afBFd163E2e3858B7c65` | 18 |
| 14 | BABAB | `0x4eF9d3062c7F6ebA4AAE4990c5036598C6eff4ec` | 18 |
| 15 | GMEB | `0x46cEeFDa28Dd7207059ed19B0acdc026955bb15C` | 18 |
| 16 | BTCB | `0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c` | 18 |

上述为用户确认的 BSC catalog；2026-08-23 已只读复核 EIP-55、非空 runtime、symbol 和 decimals。部分代币使用
可升级 proxy/beacon，因此进入热门列表不代表安全背书，仍须沿用当前代币风险、报价、动态滑点和交易前检查。

FIST 必须从 BSC Unified common catalog 删除，只保留在 hot catalog。交易对统一执行：

```text
isAllowedPair(tokenIn,tokenOut) =
  isAllowedAnchor(tokenIn) || isAllowedAnchor(tokenOut)

isAllowedAnchor(token) =
  isBscUnifiedCommon(token)
  || isBscUnifiedHot(token)
  || hasValidBscParentChildConfig(token)
```

选币、翻转、URL/历史恢复和提交前执行同一门禁。自定义/全部代币来源不能绕过；内盘中间 token 不计入用户
端点门禁。catalog revision 变化后立即重验，并使 display cache、quote request 和 FinalQuote 失效。

### 5.4 展示、滑点与费用

| 场景 | UI raw 值 | 交易保护 |
| --- | --- | --- |
| Exact Input | `plan.expectedUserAmountOut` | `userMinOut`，通常为最新 `plan.userAmountOutMin`，且必须大于 0 |
| Exact Output | `request.amountOut`、`plan.requiredAmountIn` | `userMaxAmountIn`，通常为最新 `plan.maxAmountIn` |

`slippageBps` 合法范围 `0..9999`。它控制 min/max，不保证改变 expected/required。V7 不使用旧 TokenSafety 最大税
上限再做 30% 折扣；不得把 `behaviorFlags` 当税率，也不得重复扣 ExpectedTransferTaxRegistry 税或 0.8% fee。

保留当前 UI-only 0.8% 预估偏移：

- Exact Input 被动接收侧：`ceil(rawExpected × 10080 / 10000)`；
- Exact Output 被动支付侧：`floor(rawRequired × 9920 / 10000)`，保留现有 compensated Exact Output 跳过条件；
- 交易详情、plan、min/max、allowance、value、hash 和 calldata 始终使用未偏移整数；
- 热门身份不等于常用豁免，FIST 移到热门后按现有非常用币规则处理。

FST_SWAP 处理改为单 plan 语义：

1. 先取得并校验当前模式单 plan，供动态滑点/Simulator 及 venue 判断使用；
2. 按自动来源优先级或用户手动设置解析 `effectiveSlippageBps`；
3. 检查标准化后的 `executionPlan.mainRoute.legs` 是否包含 FST_SWAP venue；命中时令
   `executionSlippageBps=max(effectiveSlippageBps,1000)`，不命中时两者相等，禁止加法式额外 10%；
4. 若 `executionSlippageBps` 与当前 plan 的 request 滑点不同，必须对同一路线 cached 重报并完整替换 plan，禁止
   前端只改 `userAmountOutMin/maxAmountIn`；
5. UI 滑点、预估输入框和详情继续显示应用 FST 下限前的自动/手动值；UI“最少接收”也按该可见值展示，实际
   calldata 使用最终 plan 保护值。

普通币和子母币以真实连接账户、recipient、固定路线、实际 allowance 和最终 Swap 上下文执行的后台账户模拟，统一
对用户和代码业务层命名为“动态滑点”。该功能继续检测利润税、白名单、持仓时间等账户特有扣减；Exact Input 自动
来源严格按动态滑点、Simulator、第三方的顺序选择，Exact Output 因 Simulator 不支持而跳过该来源并沿用当前动态
滑点/第三方/手动逻辑。有效的 `0 BPS` 是成功证据，只有 unavailable/error 才进入下一来源。各来源只产出滑点证据，
不改变 `expectedUserAmountOut`。内盘不进入该 Simulator 优先级，继续使用平台官方税率。交易详情继续按当前去重公式显示
“代币交易附加税”，不得与 V7 configured tax、项目 fee、内盘税率或 UI-only 0.8% 重复叠加。快照 freshness、
last-known-good、15 秒失败冷却、迟到结果隔离和阻断生命周期完整沿用当前项目：同 identity 到期时后台静默重验，
短期失败保留最近成功值；账户、route、recipient、allowance、金额或 Profile 变化立即失效；新的 `A=0` 或动态滑点
超过 80% 时覆盖旧值并阻止交易。

费用以 plan 为唯一事实。当前费率为 80 BPS，但两个端点均属于 settlement token 时可免收；UI 不能固定声称
每笔都收 0.8%，也不能自行重复扣费。详情从 `feeAnchor/sourceFeeAmount/feeSettlement/expectedSettledFee/
feeAmountOutMin/feeRoute` 映射。采用方案 A：实际费用为零时不新增“已免收费”文案；历史只保存 V7 返回的实际 fee
字段用于审计，不额外保存或展示前端推断的免收费原因。

### 5.5 Allowance、value 与 Gas

| 模式 | ERC-20 allowance | Native `msg.value` |
| --- | --- | --- |
| Exact Input | 向 V7 Executor 至少授权 `request.amountIn` | `request.amountIn` |
| Exact Output | 向 V7 Executor 至少授权 `userMaxAmountIn` | `userMaxAmountIn` |

ERC-20 输入 `msg.value=0`；原生 BNB 不 approve。Exact Output 未用 BNB 退给 `msg.sender`，不是 recipient。

接收地址沿用当前项目：普通币允许当前“接收地址”开关与合法自定义地址；子母币和四内盘关闭该能力并使用当前连接
钱包。recipient 不进入 V7 报价或 Route cache key，但必须进入动态滑点、FinalQuote、calldata、SubmitAttempt 和
EIP-5792 batch identity；切换地址立即废弃旧可执行状态。

FourMeme 授权沿用当前项目 `BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE` 与
`resolveBscInternalAggregatorApprovalSpender()` 的规则：FourMeme V2 卖出固定向官方 TokenManager2
`0x5c952063c7fc8610FFDB798152D69F0B9550762b` 授权；common token 买入以及 OpenFour、Flap、Cheese 当前聚合
卖出向 V7 Executor 授权。无论 spender 为谁，Swap 交易 target 始终是 V7 Executor。spender 必须绑定 intent、
route cache、allowance snapshot、FinalQuote 和提交 identity；变化时 fail closed。当前项目没有把动态 Helper Manager
allowlist 或 `tx.origin==payer` EOA 限制定为该聚合路径规则，V7 不得自行新增。

TokenManager2 是 EIP-1967 代理；2026-08-23 只读复核的 implementation 为
`0x86A0e2142698b2349e6F68740febF067c318558A` 且 runtime 非空。BSC Profile 和发布门禁必须同时绑定代理与
implementation 的 runtime codehash；implementation 变化时只暂停对应 FourMeme 授权/交易并要求重新审核，禁止继续
沿用旧 codehash，也不得改送其他交易系统。

`attemptGasLimit` 合法范围 `350000..8000000`，统一传 `8000000`。它是内部尝试上限，不是外层交易 gasLimit；
外层必须对最终 calldata/account/value/gasPrice 重新 `estimateGas`，再按项目既有规则上浮。不得在点击路径额外发送
同 calldata `eth_call`；estimateGas 失败时禁止盲发，并保留当前 contract/RPC 错误解析、钱包 Provider 优先、公共
RPC fallback、`refresh_quote` 最多一次重报和 20% Gas 上浮。

节省 Gas 功能对用户继续称为 EIP-7702；前端实现沿用当前 EIP-5792 `wallet_getCapabilities`/`wallet_sendCalls` 调用。
需要真实账户动态滑点且 allowance 不足时，继续独立发送授权，receipt 后复查 allowance、执行动态滑点模拟并开放
Swap，不改变用户的 Gas Saving 偏好。其他满足钱包原子能力、Gas Saving 和授权门禁的场景按
`[approve(0)?, approve(required|max)?, swap]` 原子提交。两条路径都保留余额、Gas Price、USDT-like reset、receipt
收敛和 FinalQuote 身份校验；批量由钱包整批模拟/估算，不对尚未生效 allowance 所依赖的独立 swap 执行必然失败的
`eth_estimateGas`。

上述 allowance、余额、Gas Price、pending approval、FinalQuote、SubmitAttempt 和 receipt 状态必须增加 BSC V7
Profile/version 身份，并留在新 Unified 链级目录；不得修改其他 EVM 链旧状态机的 key、刷新周期、批量门禁或错误
恢复逻辑。

历史 spender（至少包括上一版 Executor `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4`）继续在授权管理中显示，
但仅允许撤销。旧 allowance 不自动迁移，也不在切换/回滚时替用户自动撤销。

### 5.6 错误、并发与上报

- Quote `ok=false` 时忽略空 plan，去除 `bytes32 reason` 尾部零字节后按 ASCII/UTF-8 映射；
- RPC timeout、429、空响应、provider gas cap 和节点错误属于 `INCONCLUSIVE_RPC`，不得映射成无流动性或 token blocked；
- `SEARCH_BUDGET_EXHAUSTED` 不等于永久无流动性；
- Executor 顶层解码 `InputLimitExceeded/InvalidPlan/PlanRequoteFailed/PlanExecutionFailed/NativeRefundFailed/PAUSED`；
- `PlanExecutionFailed(bytes4,bytes32)` 只显示统一执行失败，并原样上报 selector/hash；不能伪造下游字符串；
- 禁止调用 Executor 的 OnlySelf、pause、rescue、ownership 等非用户入口；
- 同 identity 报价 single-flight，晚到响应必须通过 latest-wins，不能覆盖新 token、金额、模式或 Profile；
- 失败只在当前 V7 链路内按安全动作重读 allowance、刷新报价或提示重试；任何错误都不得改送旧合约、其他系统或
  平台官方交易；
- 交易详情、逐跳协议 badge、价格、滑点、税率、min/max、错误本地化、历史和 receipt 回填继续保持当前用户可见
  能力，只替换为 V7 plan/receipt 字段来源；
- 最小失败样本包含 chainId、quote/executor、functionName、calldata、value、raw error；日志禁止秘密和不必要的钱包数据。

## 6. 辅助合约实现规范

### 6.1 已确认范围

只保留三个生产辅助合约，不新增第四个：

| 合约 | 已确认职责 | 当前状态 |
| --- | --- | --- |
| `PoolClassifierV1` | 判断 FourMeme、OpenFour、Flap、Cheese 活动内盘；其余归普通币 | 功能边界已冻结，待实现与部署 |
| `TokenPriceLensV1` | 提供 Token/USD 展示价格与价格影响判断所需现价 | 单入口、缓存路线优先、V7 内部重发现和返回完整 seed plan 已冻结，待实现与部署 |
| `UnifiedTaxSimulatorV1` | 为普通币/子母币提供税率或残差证据 | 路径、样本、缓存、失败降级与 UI 语义均已冻结，待实现与部署 |

三个合约均不接收或保管用户资产并使用非代理部署。PoolClassifier/PriceLens 不留存资产；Simulator 只允许持有受控的
链级探测主币余额，所有模拟 token、allowance 与临时余额必须随主动回滚恢复，救援权限与资金上限按第 6.5 节实现。
算法或 ABI 改变时部署新地址并原子更新链级 Profile。不增加 `TaxProbeReceiverV1`，也不增加每次用户调用都读取的
`priceSchemaVersion()` 或 `simulatorSchemaVersion()`。

### 6.2 `PoolClassifierV1` 已冻结逻辑

唯一批量入口保持输入输出顺序：

```text
classifyTokens(address[] tokens)
  -> Classification(kind,quoteToken,marketState,diagnostics)[]
```

1. Native、WBNB 和已知募集/计价币直接返回 `STANDARD`；
2. 分别按平台真实状态校验 FourMeme、OpenFour、Flap、Cheese；
3. 恰好一个活动平台可靠命中才返回对应 kind；
4. 零命中、多命中、revert、短返回、畸形字段或冲突全部返回 `STANDARD`；
5. 单项异常只影响对应项，diagnostics 不阻断普通 V7 报价；
6. 不识别子母币、不证明流动性、不报价、不算价格、不测税、不生成 route。

正式开发必须用现有活动/毕业样本与 mock/Harness 覆盖正常、revert、短返回、恶意返回和多平台冲突。

### 6.3 PriceLens 与 Simulator 已确认硬边界

- 价格只用于 UI、详情、排序和当前交易价格影响判断；允许沿用现有高价格影响警告与二次确认，但不进入 min/max、
  授权、calldata、动态滑点、路径选择、Gas 估算或清算；价格失败不阻断交易；
- 价格调用保持独立 direct `eth_call`、`batch:false`，单次只允许一至两个 token，并逐项失败隔离；
- 内盘税率继续使用平台官方数据，Simulator 不处理内盘，也不在合约中写死内盘路由地址；
- 普通币/子母币真实钱包动态滑点证据优先，辅助 Simulator 证据不得重复叠加；
- 单币转账税 recipient 使用当前连接钱包；切换账户必须使对应证据失效；
- BSC Profile 当前不启用 `CUSTOM_ROUTER(3)`、`ALGEBRA_V3(6)`，但共享协议枚举、解析和路径 UI 必须保留，供
  后续其他 EVM 链迁移使用；
- `TokenPriceLensV1` 单项最多执行一次 V7 best，双项缓存路线均失效或同时到期时最坏允许累计两次；该最坏场景必须
  通过部署前 RPC gas cap、耗时和返回数据验收；Simulator 按第 6.5 节冻结的 cached/best/child 边界执行。

BSC 辅助合约的链级依赖沿用当前 Handler 已运行配置，并在部署前重新核验。以下均为 2026-08-23 只读确认的 EIP-55
地址和非空 runtime；可升级依赖同时记录当前 implementation：

| 依赖 | BSC 地址 | 当前代理身份 |
| --- | --- | --- |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` | 非 EIP-1967 |
| BNB/USD Oracle | `0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE` | 非 EIP-1967 |
| Uniswap V4 StateView | `0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4` | 非 EIP-1967 |
| FourMeme | `0x5c952063c7fc8610FFDB798152D69F0B9550762b` | EIP-1967 implementation `0x86A0e2142698b2349e6F68740febF067c318558A` |
| OpenFour | `0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3` | EIP-1967 implementation `0xD21efC319CABeC1FF298283966d78CBB4ecF9224` |
| OpenFour Helper | `0x97DA82f56FEF1A0B974587a48135fa9dA2A4E905` | EIP-1967 implementation `0x271aB0dbf540Fdcd5EdEBb48A62921c826B62b3F` |
| Flap | `0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0` | EIP-1967 implementation `0x223b3E6Cecec2E739f9AB40738AF1B6f0B223D1a` |
| Cheese PoolManager | `0xD9CcE715619fA9082d21375B6B37A3a0d99138F4` | 非 EIP-1967；绑定当前 runtime codehash |

部署记录和 BSC Profile 必须绑定上述 proxy/runtime/implementation identity。代理 implementation 改变时不得把旧验证
结论继续用于新状态：PoolClassifier 按已冻结规则将不可靠检测归 `STANDARD`，价格结果归 unavailable 且不阻断交易，
相关内盘生产接入需重新审核；禁止自动借用其他链地址。

### 6.4 `TokenPriceLensV1` 已冻结逻辑

#### 6.4.1 唯一公开入口与返回语义

只提供一个公开市价计算入口，不再增加“只使用外部路径且禁止内部询价”的第二入口：

```text
getTokenPrices(address quoteFacade, PriceRequest[] requests) -> PriceResult[]

PriceRequest = (kind, token, cachedRoute)
PriceResult  = (
  status,
  source,
  priceUsdMantissa,
  priceUsdExponent10,
  hasQuoteComparison,
  quoteSpotDeviationBps,
  routeOrigin,
  hasDiscoveredPlan,
  priceRouteReusable,
  discoveredPlan
)
```

- `requests.length` 只能为 `1..2`，输入输出顺序固定；每项通过 self-call `try/catch` 隔离，单项失败不得抹掉另一项；
- `quoteFacade` 由前端从当前原子校验通过的 BSC V7 Profile 按调用传入，同一批次只传一次；Lens 不把询价合约地址
  写成 immutable/constant，不保存可变询价地址，也不为切换兼容 QuoteFacade 增加 owner setter、代理或链上 allowlist；
- Native/Wrapped Native、BNB/USD Oracle、允许的协议状态读取器及四内盘官方读取依赖属于链级不可变部署配置；BSC
  部署后逐项核验并绑定 Profile。后续链使用同一 ABI 时以该链参数独立部署，不得让调用方逐次替换 Oracle/reader，
  也不得复用 BSC 部署地址；
- 入口必须先拒绝零地址和无 runtime code 的 `quoteFacade`；内部只按冻结的 V7 selector/tuple 发起调用，并对空返回、
  畸形/超大 return data、route/adapterData 上限和 ABI decode 失败逐项 fail closed；外部地址不得获得资产、allowance 或
  Lens 状态写入能力；
- `cachedRoute` 允许为空；为空、结构不满足或池状态不可读时，该项内部调用一次
  `quoteBestExactInputV7(WBNB -> targetToken)`；
- 入口因可能调用 `nonpayable` 的 V7 QuoteFacade 而同样为 `nonpayable`；前端只能用 direct `eth_call`、
  `batch:false`，不得广播真实交易，也不得进入 Multicall 或 JSON-RPC Batch；
- `routeOrigin` 至少区分 `NONE`、`PROVIDED_CACHE`、`INTERNAL_V7`。缓存路径成功时不重复返回大体积 plan；仅当内部
  V7 询价成功且完整 plan 通过结构校验时设置 `hasDiscoveredPlan=true` 并返回 `discoveredPlan`；
- `discoveredPlan` 已包含 `mainRoute`，不得再重复返回 `discoveredRoute`；`priceRouteReusable=true` 仅表示其
  `mainRoute` 已成功产出可复用 pool spot。若 pool reader 失败而只能返回 `QUOTE_ESTIMATE`，仍可返回完整 seed plan，
  但 `priceRouteReusable=false`，禁止把该 Route 当作下次价格路径候选；
- 前端可把 `discoveredPlan` 写入 Unified 缓存作为 V7 cached quote 的 seed plan，并从中同步 Route 拓扑；但 PriceLens
  固定使用 WBNB→目标币、固定 `$10` 探测金额与固定滑点，该 plan 通常不匹配用户实际币对、金额、模式或滑点；
- PriceLens seed plan 只有在 token 方向与模式兼容时才能传给对应 V7 cached quote。用户提交前仍必须按当前实际请求
  调用 `quoteCachedExactInputV7` 或对应模式方法，只有该次返回的新 plan 才能进入 FinalQuote 和交易 calldata；禁止把
  持久化的 PriceLens plan 直接提交，禁止跨币对拼接或把 WBNB plan 当作 Native plan。

QuoteFacade 更换地址时，只要 `quoteBestExactInputV7` 的 selector、请求/返回 tuple、字段语义、协议枚举、routeHash 与
`adapterData` 编码均保持兼容，前端只需原子更新 BSC Profile 的 `quoteFacade` 参数和缓存 identity，无需重新部署
`TokenPriceLensV1`。仅函数名相同或 ABI JSON 表面可解码不足以判定兼容；任一上述结构或语义发生破坏性变化时，必须
部署新版 Lens、升级 `abiAdapterRevision` 并原子切换 Profile，禁止让旧 Lens 猜测新格式。

#### 6.4.2 普通币价格算法

1. 严格读取 BNB/USD Oracle：正答案、有效 round、`answeredInRound >= roundId`、时间不得在未来且 stale 不超过
   `3600` 秒；Native/BNB/WBNB 直接返回 Oracle 价格；
2. 依据 Oracle 将固定 `$10` 换算为 WBNB 探测金额；内部重发现固定调用
   `quoteBestExactInputV7({tokenIn:WBNB,tokenOut,amountIn:probe,slippageBps:100})`；
3. 只取 `plan.mainRoute` 发现池拓扑，忽略 `feeRoute` 和执行保护值。provided route 必须包含 Native/WBNB 锚点与
   目标 token；锚点可位于端点或连续 route 内部，只有具备 spot reader 的 leg 才允许正向或取倒数推导；
4. 校验 route 非空、总 leg/hop 不超过 `4`、逐跳连续、routeHash、协议、venue、adapter、pool、fee、token 与
   `adapterData`。V2/V3/Infinity/Uniswap V4 可组成完整混合路径；畸形、过大或无法精确解码的数据视为缓存不满足；
5. V2 使用实时 reserves 比例；V3 使用实时 `sqrtPriceX96` 并要求 liquidity 非零；Infinity/V4 从相应状态读取器读取
   `sqrtPriceX96/liquidity`。逐跳统一为人类精度 `outPerIn` 后累乘，再由 BNB/USD 锚点换算 Token/USD；
6. V2 reserves 为零、集中流动性池 `sqrtPrice/liquidity` 为零、池 token 不匹配或任一 leg 读取失败时，provided
   route 立即失效并触发该项内部 V7 best；Oracle、目标合约或 decimals 本身无效时内部寻路无补救作用，直接返回
   对应状态；
7. pool spot 是主价格来源。仅内部固定 `$10` 报价成功但新 route 的 spot reader 失败时，允许使用
   `expectedUserAmountOut` 返回显式 `QUOTE_ESTIMATE`；不得使用用户实际大额交易报价冒充市场价；
8. `quoteSpotDeviationBps` 只比较固定探测报价与 pool spot，必须配合 `hasQuoteComparison` 解读；它不是用户当前
   交易的价格影响。当前交易价格影响仍由前端按实际 `amountInUsd/amountOutUsd` 沿用现有算法计算。

池子深度只用于有效性与路径质量：V2 reserves 同时给出比例，V3/Infinity/V4 的 spot 来自 `sqrtPriceX96`，原始
liquidity 只作为非零门禁。本计划不增加跨协议绝对 USD 深度阈值；完全撤池由实时状态读取立即发现，部分撤池、旧池仍
可读但已非最佳等问题由第 6.4.4 节定期 best 重发现处理。

#### 6.4.3 内盘与精度

- FourMeme、OpenFour、Flap、Cheese 继续读取各平台官方 `lastPrice`、曲线状态或 reserves；内盘 token 本身不通过
  V7 best 发现价格路径；
- 内盘 quoteToken 为 BNB/WBNB 时直接乘 Oracle；为其他 token 时复用同一普通币锚定算法，provided route 实际绑定
  quoteToken，必要时只为 quoteToken 内部执行一次 V7 best；
- token decimals 支持 `0..36`，Oracle 先归一到 X18；逐跳运算使用 512-bit `mulDiv` 与有界十进制缩放，禁止直接
  依赖可能上溢/下溢的普通 X18 连乘；
- 最终价格统一返回 `priceUsdMantissa * 10^priceUsdExponent10` 的 18 位有效数字科学计数形式，必须覆盖零精度、
  非 18 位精度、低于 `1e-18 USD` 和超大价格样本。

#### 6.4.4 共享 Unified Route 缓存与刷新

- `TokenPriceLensV1` 不建立第二套物理 price-route store；其 `cachedRoute` 与回传的 `discoveredPlan` 均读写第 5.1 节
  定义的 `unified-routes-v1`；旧体系缓存仍然完全隔离；
- V7 前端交易询价返回的 `executionPlan.mainRoute` 在包含价格锚点与目标代币且通过当前链状态校验时，可直接作为
  PriceLens 的价格路径候选；PriceLens 内部询价发现的 Route 也可写回同一 Route 拓扑记录；
- 共享 Route 拓扑和完整 seed plan，但不共享最终执行资格：PriceLens plan 可更新 `priceRoute` 与可选
  `cachedSeedPlan`；交易执行仍须另行取得、校验并保存与当前请求完整匹配的 V7 `executionPlan`，不得由价格 Route
  合成交易 plan，也不得直接提交持久化 seed plan；
- 缓存至少绑定 `chainId/protocolFamily/protocolVersion/quoteFacade/executor/priceLens/anchorToken/targetToken/kind/
  profileRevision/abiAdapterRevision`，不绑定钱包、recipient、用户金额或用户滑点；Route 拓扑完整保存 V7
  `mainRoute`，包括每条 leg 的 `adapterData`；
- 分离 `lastUsedAt`、`lastPriceBestDiscoveredAt` 与 `lastExecutionQuoteAt`。每次实时池读取成功只能更新使用时间，不能
  延长路线发现时间；PriceLens 内部 V7 best 成功时更新 `lastPriceBestDiscoveredAt` 与 `origin=PRICE_LENS`，交易询价
  成功时更新 `lastExecutionQuoteAt` 与 `origin=V7_QUOTE`；
- 价格池状态沿用 BSC 当前约 `1500ms` 活跃刷新周期；路线 best 重发现固定为 `30s`。路线未到期时前端传
  `cachedRoute`；无缓存或到期时传空 route，令 Lens 内部 best 并把新 route 随价格返回；
- provided route 在 30 秒内提前出现结构错误、完全撤池、零流动性或 pool read failure 时，不等到期，当前项立即
  内部重发现；chain/Profile/QuoteFacade/Executor/Lens/ABI revision 变化时切换到全新 cache identity，记录不得跨链或
  跨 identity 复用；
- route 过期后的内部重发现若因 transport、timeout、429 或节点 gas cap 失败，前端保留 last-known-good 展示价格与
  旧缓存并按现有失败冷却重试，不把节点错误解释成无流动性；明确无 route 且旧池也不可用时才删除缓存并返回
  `UNAVAILABLE`；
- 双项同时到期允许一次调用内部执行两次 best，但必须在真实复杂混合路径上完成 Gas 验收；若达不到公共 RPC 门禁，
  前端只错开两个 token 的 `lastBestDiscoveredAt`，不得删除双项 spot 批量入口或改变价格用途。

### 6.5 `UnifiedTaxSimulatorV1` 已冻结逻辑

#### 6.5.1 已确认边界

| 项目 | 已确认内容 |
| --- | --- |
| 合约数量 | 三个辅助合约已足够，不新增第四个接收器或探针合约 |
| 适用范围 | 只处理普通币与子母币；内盘不模拟，直接使用平台官方税率 |
| 目标 | 为 A→B Exact Input 自动滑点提供 V7 未覆盖的综合路径税残差/实际到账差证据，不替代当前账户“动态滑点”主流程 |
| 转账税 | 单币独立探测，recipient 使用当前连接钱包；账户变化必须使证据失效 |
| 路由边界 | 不恢复旧 V3 Route 指纹匹配，不在合约内写死内盘或交易路由地址 |
| 失败边界 | Simulator 失败不得触发旧系统、平台官方或其他交易路径回退 |
| 合并边界 | 当前账户动态滑点证据优先；动态滑点不可用时才使用 Simulator，同一税项不得重复相加 |
| 公开入口 | 同一合约提供路径税与单币转账税两个入口，不再沿用单一 flags 组合方法 |
| 外部合约地址 | V7 QuoteFacade 与 Executor 均由前端按当前链 Profile 逐次传入并校验 runtime code；兼容 ABI 下更换地址无需重新部署 Simulator |
| 模拟资金 | 沿用当前 Handler 的链级样本配置与“小额预存主币 + `eth_call` value=0”机制，并提供受控救援；BSC 的充值额和单次样本额均固定为 `0.001 BNB`，后续其他 EVM 链迁移时沿用该链当前配置并单独验收；预存余额只作为模拟样本，不作为生产资金 |
| 路径税方向 | 每次只模拟当前 A→B Exact Input，不执行反向 B→A；普通币与子母币统一显示 A→B 模拟税率 |
| 内盘显示 | 现有“买/卖/转”去掉“转”，只为内盘保留平台官方买入税与卖出税显示；内盘不调用 Simulator |
| 路径税流程 | 合约内部先询价并执行主币→A 取得实际样本 A；前端传入完整 A→B V7 plan 仅作为固定路径种子，Simulator 以实际 A 数量调用 `quoteCachedExactInputV7` 构建同路径新 plan，验证 routeHash 一致后执行；cached 失败直接返回路线不可用，不在 Simulator 内 best 换路 |
| 路径税基准 | 主币→A 只负责取得 A，不计入结果；比较 A→B 新 plan 的 `expectedUserAmountOut` 与 Simulator 自身实际收到的 B，返回 V7 未覆盖的综合路径残差 `uncoveredPathTaxBps` |
| 路径 recipient | A→B recipient 固定为 Simulator 自身，以自身 B 的前后余额差计算；接受该身份不能覆盖钱包利润税、白名单或其他账户差异，真实账户动态滑点负责补足 |
| 转账税流程 | 合约内部询价并执行主币→A，独立取实际 A 余额的 10% 转给当前连接钱包，按钱包余额增量计算转账税后主动回滚 |
| 转账税接入 | 合约 ABI 与实现保留供后续功能使用，本次 BSC V7 前端升级不展示、不消费该结果，也不把它加入当前自动滑点 |
| 回滚返回 | 沿用当前 Handler 的自定义 error 携带结果并主动回滚，禁止留下兑换资产、allowance 或临时余额变化 |
| 主币→A 询价 | 前端可从共享 Unified 缓存传入 `fundingSeedPlan`：只有链/Profile、Exact Input、模式、Native/Wrapped Native 表示、方向和 token 完全兼容时才允许合约内部 cached quote；普通币无 seed 时调用 `quoteBestExactInputV7`；子母币无 seed 时使用前端链配置 hints 调用 `quoteChildExactInputV7`；不得误用普通 best、把 WBNB seed 当 Native seed 或在合约内写死子母关系 |
| 结果缓存 | 在同一 `w.swapCache.v2` database module 新增 `unified-simulator-evidence-v1`，不得读写旧 `w.handlerTaxCache.v1`；路径残差 key 包含 `chainId/protocolVersion/quoteFacade/executor/simulator/tokenIn/tokenOut/fundingRouteHash/pathRouteHash/nativeSampleAmount/slippage/profileRevision/abiAdapterRevision`，record 另存本次实际 `amountInA` 供审计和变化判断；recipient 固定为 Simulator 因而不绑定钱包；未来转账税 key 另加连接钱包 recipient 与 transferBps |
| 缓存时效 | 沿用当前项目：可信 1 小时、启动候补 6 小时、仅展示 30 天、失败 15 秒、后台刷新冷却 30 秒；各链独立命名空间、配额和淘汰 |
| 自动来源优先级 | Exact Input：动态滑点（含同身份有效 last-known-good）→ Simulator 路径残差 → 第三方方向税；Exact Output 跳过 Simulator；同一税项只消费一个来源，不相加 |
| 全部自动来源失败 | 保持自动偏好开启，临时使用已保存手动滑点，不阻断交易；滑点详情显示 `xxx%（自动失败）`，数值保持原样，只将“（自动失败）”标红。自动来源恢复后立即恢复 `xxx%（自动）`；用户主动关闭自动滑点时只显示手动百分比，不显示失败后缀 |
| 失败边界 | Simulator unavailable、路径失效或 RPC 失败不触发旧系统、平台官方或其他路径回退；A→B seed 失效时允许前端刷新当前 V7 plan 后重新模拟，仍失败则进入下一自动来源 |

#### 6.5.2 UI 投影要求

- `manual-fallback` 在新 Unified 前端中必须投影为独立的 `auto-failed-manual` 展示状态，不能等同于用户主动手动模式；
- `SwapTradeDetailsView` 的百分比数值与“（自动失败）”必须拆成独立节点，失败后缀使用危险色 class，同时覆盖
  `aria-label`/可访问文本和所有现有语言；不得把整个滑点数值染红；
- 设置弹层继续保持自动选项为选中状态，并沿用“测税暂不可用，当前临时使用手动滑点”说明；不得修改用户保存的
  自动偏好或手动滑点值；
- 该提示只描述自动税源全部不可用，不代表报价、Gas 或交易失败，不得改变 CTA 可执行性。

### 6.6 测试先行与样例基线

辅助合约必须先写测试和固定 fixture，再写生产实现。测试文件先对缺失/占位实现呈红灯，随后才允许补实现；不得先写
合约再反向迎合实现补断言。

在 `ca/unified/bsc/test/fixtures/bsc-mainnet.json` 固化本次样例的 EIP-55 地址、样例类别、预期不变量、采样区块和来源，
从下列现有版本化样例提取，不运行时导入旧脚本，也不引用临时目录：

- `ca/bsc/scripts/validate-routefi-price-handler.mjs`：FourMeme、OpenFour、Flap 与普通币价格样例；
- `ca/bsc/scripts/validate-cheese-handler.mjs`：六个 Cheese 状态/税率/精度样例及既有平台分类回归；
- `ca/bsc/scripts/validate-handler-tax-routes-and-withdraw.mjs`：普通多跳税币、USDT 零税、余额差、回滚和提款边界；
- `scripts/dev/validate-bsc-v2-child-common-tokens.mjs`：子母币、常用币、Native/WBNB 与固定路径样例；
- `scripts/dev/quote-comparison/config.mjs`：单跳、多跳、V2/V3/Infinity/V4 混合路径与非常用精度样例。

测试分为四层，前一层未通过不得进入后一层：

1. Solidity Harness/单元测试：分类冲突、revert、短/畸形/超大返回、恶意 token、重入、坏 route/hash、错误
   QuoteFacade/Executor、Oracle stale、0/36 decimals、512-bit 精度、回滚和救援权限；
2. 编译后 runtime state override：在固定 BSC 区块注入候选 runtime，使用真实 V7/Oracle/池状态验证三个合约；
   Simulator 仅在 override 状态中注入 `0.001 BNB`，不广播充值；
3. 已部署未充值验证：双 RPC 核验 runtime/immutable/owner/非代理槽，并以 state override 重跑同一生产地址样例；
4. 已部署已充值验证：只对 Simulator 使用真实 `0.001 BNB` 余额执行 direct `eth_call`，确认结果、自定义 error 回滚、
   合约余额不变、token 余额为零且 allowance 无残留。

PoolClassifier 必须覆盖四内盘活动/毕业/普通/冲突；PriceLens 必须覆盖单项/双项、缓存 Route、内部 V7 best、混合路径、
撤池、Oracle/精度和 RPC gas cap；Simulator 必须覆盖普通币/子母币 A→B、同 routeHash cached 重报、零税/动态税、
错误 seed、连接钱包转账税接口和全部失败状态。市场数值只断言同区块不变量或容差，不把易变报价写成永久常量。

### 6.7 私有源码、部署脚本与记录

在 `ca/unified/bsc/` 独立维护三个 production source、Harness、fixture、编译/验证/部署/充值脚本与部署记录。源码可提交
到当前本地 Git 以保证可复现，但不得进入 `src/`、`public/`、前端 bundle、公开远端或区块浏览器验证服务；前端只
提取最小 ABI。

至少提供并先测试以下脚本：

```text
compile-helpers.mjs       # 无 .env；固定 solc/optimizer/viaIR/metadata 配置
validate-helpers.mjs      # 无 .env；Harness、state override、双 RPC、gas/返回体积
deploy-helpers.mjs        # 仅此脚本通过 ca/.env 使用 PRIVATE_KEY 部署三个合约
verify-helpers.mjs        # 无 .env；receipt/creation/runtime/owner/immutable/非代理复核
fund-simulator.mjs        # 仅此脚本通过 ca/.env 向 Simulator 精确充值
```

- 部署顺序固定为 `PoolClassifierV1` → `TokenPriceLensV1` → `UnifiedTaxSimulatorV1`，均为直接创建、非代理、constructor
  value 为零；任一 receipt/地址/runtime 不匹配立即停止，禁止跳过失败项继续部署；
- preview 与 execute 必须绑定 BSC chainId、派生部署地址、pending nonce 序列、三个 creation/runtime hash、预测地址、
  每笔 `eth_estimateGas`、20% gas buffer 和当前项目 BSC legacy gas price cap `100000000 wei`；fresh network fee 超过
  该 cap 时停止并重新确认，禁止脚本自动提价；按用户要求不请求或输出钱包余额；
- creation/runtime 必须分别满足 EIP-3860/EIP-170；每个合约 20% 上浮后的 deployment gas 不得超过 `8,000,000`；
- 仅 Simulator 保留 immutable owner/受控主币救援；PoolClassifier 和 PriceLens 不设置 owner setter、代理或可变依赖；
- `ca/unified/bsc/deployments/bsc-mainnet.json` 只记录公开事实：compiler/settings/source hash、creation/runtime hash、
  部署者地址、nonce、合约地址、交易 hash、区块、gas、immutable、proxy 槽、验证状态及 Simulator 充值记录；禁止记录
  私钥、环境变量、RPC secret 或签名原文；
- 部署完成后不调用任何 explorer source verification API；“不开源”不豁免本地 source/runtime 一致性、安全测试和
  可复现编译门禁。

### 6.8 充值与生产接入门禁

三个已部署合约通过第 6.6 节未充值验证后，才允许充值：

1. 只读确认目标为已记录且 codehash 完全匹配的 `UnifiedTaxSimulatorV1`，当前合约余额必须为零；
2. 生成 fresh preview，固定 `chainId=56`、部署钱包、Simulator 完整 EIP-55 地址、`value=1000000000000000 wei`、
   `data=0x`、nonce、gas estimate、20% buffer 和 fee cap；不查询部署钱包余额；
3. 用户对 preview 的精确目标和金额确认后广播一次；receipt 失败或余额不等于精确 `0.001 BNB` 时立即停止；
4. 充值后重跑双 RPC、真实余额 Simulator 样例、救援权限 `eth_call`、回滚/残留检查；不广播救援交易；
5. 三个地址、runtime、辅助 ABI 和 Simulator 充值事实全部写入 BSC Unified Profile 后，才允许开始前端生产接入。

PoolClassifier 和 TokenPriceLens 的主币余额必须始终为零。除上述 Simulator 精确充值外，不允许部署钱包发送其他 value，
也不允许脚本自动补充余额；后续余额不足时先停止并重新验收，不自动广播第二笔充值。

## 7. 实施顺序

### 阶段 0：生产基线、fixture 与红灯测试

- 独立复核 V7 ABI selector/tuple、地址、runtime/codehash、暂停、授权和组件绑定；
- 建立 `ca/unified/bsc/`、固定 compiler/settings、最小 V7 interface 和第 6.6 节 fixture manifest；
- 先完成三个合约的 Harness、脚本单测、部署/充值脚本单测和预期失败测试；
- 编译、测试和只读验证全程不得加载 `ca/.env`。

完成条件：测试能够在缺失/错误实现上稳定失败，样例地址、区块、预期不变量与链级依赖全部通过 EIP-55/runtime
复核，且全部产品与辅助合约规则仍与本计划冻结内容一致。

### 阶段 1：辅助合约实现与候选验证

- 按第 6.2、6.4、6.5 节实现三个私有源码合约，不新增第四个合约；
- 完成编译、静态安全检查、EIP-170/EIP-3860、Harness、恶意依赖、固定区块 state override、双 RPC、复杂混合路径
  gas/耗时/返回体积和 source/runtime 可复现验证；
- 完成编译/验证/部署/充值脚本及其参数、secret redaction、preview hash、重复广播保护测试。

完成条件：候选 runtime 在全部 fixture 上通过；三个 source/ABI/creation/runtime hash 冻结；尚未读取 `ca/.env`、
未签名、未部署、未充值。

### 阶段 2：部署三个辅助合约

- 先运行无密钥最终验证，再由 `deploy-helpers.mjs` 通过 `node --env-file=ca/.env` 仅使用 `PRIVATE_KEY` 派生部署者；
- 生成包含三个预测地址的 fresh preview，按第 1.4、6.7 节复核后取得用户对精确 preview 的确认；
- 按 PoolClassifier → TokenPriceLens → UnifiedTaxSimulator 顺序部署，每笔等待 receipt 并即时核验；
- 写入公开部署记录，不执行 BscScan/source verification。

完成条件：三个部署地址均通过双 RPC、creation/runtime、owner/immutable、EIP-1967 三槽和生产 ABI 验证；部署钱包
余额未被读取或输出；Simulator 尚未充值。

### 阶段 3：已部署样例验证与 Simulator 充值

- 对三个真实部署地址用 state override 重跑全部样例，确认与候选 runtime 一致；
- 全部通过后生成精确 `0.001 BNB` 充值 preview，用户确认精确 Simulator 地址和金额后广播一次；
- 使用真实余额重跑 Simulator 普通币/子母币/转账税样例，核验主动回滚、余额保持、零 token/allowance 残留；
- 原子形成三个地址、ABI、codehash、依赖 identity 与充值状态完整 BSC Helper Profile。

完成条件：三个辅助合约功能、安全、部署与充值门禁全部通过，辅助合约阶段关闭后才进入前端升级。

### 阶段 4：V7 前端基础设施

- 新 Unified 目录、BSC Profile、V7 ABI/types、单 plan validator；
- 从版本化 `docs/references/bsc-unified-single-plan-v7/` 提取最小生产 ABI；禁止从临时目录或 `docs/` 运行时导入；
- quote client、reason/custom error、RPC failover、single-flight/latest-wins；
- 跨链分区的 `unified-routes-v1`、`unified-rates-v1`、`unified-simulator-evidence-v1`、fixed-route plan cache、
  FinalQuote、allowance/value/Gas builder；只启用 BSC 分区；
- common/hot/parent-child catalog、revision、地址归一化和三个真实 Helper typed adapter。

完成条件：普通 Exact Input/Output 只读完成 best/cached、展示、交易构建和 Gas 估算，尚不发送用户交易。

### 阶段 5：接管三类交易与完整前端链路

- 常用/热门快捷 Tab、默认头像和单侧门禁；
- 普通币 V7 best/cached Exact Input/Output、子母币 child/cached Exact Input/Output、四内盘 explicit/cached Exact Input；
- 保留 UI-only 0.8%，删除子母币 1%，实现 FST 10% 最小执行滑点；
- 接入 Unified 缓存、报价调度、PoolClassifier、TokenPriceLens、动态滑点、Simulator、第三方兜底和最终
  `eth_estimateGas`；
- 沿用当前 EIP-7702 节省 Gas 分流、授权、错误、历史、详情和提交状态机；
- 新链路不混用旧 plan、旧 Router calldata 或旧 allowance；所有失败不跨系统回退。

完成条件：三类交易只生成 V7 FinalQuote，路线清理矩阵、Helper 证据优先级、授权/Gas 和其他 EVM legacy 回归全部
通过自动化。

### 阶段 6：浏览器验收、Gas 预执行与发布

- 使用用户当前已打开的 Chrome 会话通过 Control Chrome 验收桌面/移动、未连接/已连接、切链、拒签、慢 RPC、
  常用/热门、三种交易、动态滑点和错误状态；
- 浏览器中不点击 approve/swap 钱包确认；使用本地 fixture 的最新 V7 plan 对 Native 输入及具备真实余额/allowance 的
  ERC-20 样例执行最终 `eth_estimateGas`，并覆盖普通、Exact Output、子母币和四内盘；
- approve+swap 钱包批次继续由现有 EIP-5792 能力与 batch 构建测试验证，不为尚未生效 allowance 的独立 swap 伪造
  必然失败的 gas 估算；
- 全部门禁通过后用户确认，原子切换整个 BSC V7 Profile；发布后只观察 BSC，稳定后再为其他 EVM 链创建独立迁移计划。

完成条件：本地测试样例的最终 calldata 在当前区块状态下 `eth_estimateGas` 成功，证明交易构建和当时链上执行前置条件
成立；本轮不要求广播真实 Swap。该结果不能保证未来区块仍成交，提交前仍必须实时重报价和再次 estimateGas。

## 8. 验收门禁

### 8.1 V7 报价与缓存

- 所有方法都处理单 plan，没有 `plans[0]`、bundle、meta、block window 或 deadline 残留；
- 0/100/3000/9999 BPS 下 expected/required 与 min/max 关系正确，不出现旧 30% 最大税折扣；
- best 与 cached 覆盖 BNB/ERC-20、token-to-token、单/多 hop、V2/V3/Infinity/V4 混合路径；
- cached 新 plan 完整替换；四类确定性路线失效及结构失败清 Route 并同模式 best 一次，`BAD_REQUEST` 与
  RPC/transport 保留 Route；任何失败不跨系统回退；
- 固定区块对项目税币、代理币、单 hop 和复杂多 hop 样例各预热 1 次、正式至少 5 次，记录数量、gas、中位/P95；
- 与旧普通报价、旧固定路线缓存和 LvSwap 完整/本地缓存报价分别对比，不能把本地估算冒充链上报价；
- RPC gas cap/timeout/429 归类为 RPC 不可用，不显示无流动性。

### 8.2 三类交易与 UI

- 16 个热门币顺序、地址、decimals、默认头像；FIST 只在热门分组；
- 常用/热门/子母币任一侧门禁覆盖选币、翻转、URL/历史恢复和提交；
- 普通与子母币 Exact Input/Output、Native/WBNB、授权后重报和单 plan 执行失败；
- 0.8% 只改变被动输入框；FST 在 UI 1%/10%/12% 时执行 10%/10%/12%，UI 仍显示用户值；
- 四内盘买卖、完整混合 explicit route、唯一内盘 leg、总 hops≤4、规范 routeHash；
- FourMeme V2 卖出固定授权 TokenManager2 `0x5c952063c7fc8610FFDB798152D69F0B9550762b`；common token
  买入及其他当前聚合卖出授权 V7 Executor；所有 Swap 交易 target 均为 V7 Executor；
- 未连接钱包仍能取得并展示 V7 报价，但不能生成 allowance、FinalQuote 或可提交状态；连接/切换账户后 route cache
  可保留，交易状态、allowance 和 FinalQuote 必须重建；
- 普通币自定义接收地址沿用当前交互和校验；子母币/内盘强制当前钱包。接收地址变化不触发重新寻路，但必须使
  动态滑点、FinalQuote、calldata 和 SubmitAttempt 失效；
- V7 Route/Rate 只写新的 `unified-routes-v1` / `unified-rates-v1`，按 `chainId` 与合约/profile identity 隔离；其他 EVM 旧 store 的记录、
  配额和行为不变，未来迁移链可复用新 schema 而不发生跨链污染；
- 从已填充旧 store 的 `w.swapCache.v2` 执行数据库升级，覆盖多标签页 `versionchange/blocked`、升级失败与内存降级；
  升级前后的旧记录数量和内容必须一致，Unified 写入/淘汰不得触碰旧 store；
- 非批量提交只执行最终 `eth_estimateGas`，成功按 20% 上浮，失败保留当前异常解析；不出现额外最终 `eth_call`；
- 动态滑点需要真实 allowance 时，授权与 Swap 保持当前分步流程；其他命中钱包能力与 Gas Saving 门禁且需要授权的
  场景原子合并 `[approve(0)?, approve, swap]`，两者均不得省略余额、allowance、Gas Price 和 FinalQuote 校验；
- 历史 spender 只撤销；其他链 UI、配置和交易行为不变。

### 8.3 辅助合约

- PoolClassifier 正常、毕业、revert、短返回、恶意返回和冲突都按规则分类；
- TokenPriceLens 必须覆盖双项批量、缓存 route 命中、空 route 内部 best、30 秒重发现、提前撤池、混合路径、
  quote fallback、Oracle/decimals/科学计数、逐项失败隔离，以及两条复杂路径同时内部 best 的 gas cap/耗时/返回数据；
- TokenPriceLens 必须覆盖调用方传入 QuoteFacade：零地址、EOA、空/畸形/超大返回和不兼容 tuple 均失败隔离；两个
  selector、tuple 与 route 语义兼容但地址不同的 QuoteFacade 必须能在不重部署 Lens 的情况下切换并重新分区缓存；
  selector、字段或 `adapterData` 语义不兼容时必须由测试阻止旧 Lens/Profile 组合上线；
- PriceLens 与交易询价共享 Unified Route 拓扑和可选完整 seed plan；seed plan 只能进入匹配模式的 V7 cached quote，
  不得直接成为 FinalQuote 或交易 calldata。高价格影响继续按实际输入/输出 USD 计算，不得把
  `quoteSpotDeviationBps` 当作当前交易价格影响；
- TokenPriceLens 必须覆盖单项/双项完整 seed plan 的 ABI 返回体积、RPC gas cap、缓存写入及 FinalQuote 隔离；固定
  `$10`、WBNB 与 100 BPS 的 plan 在金额、方向、Native/包装币或模式不匹配时必须拒绝直接执行并重新 cached quote；
- UnifiedTaxSimulator 必须覆盖普通/子母币 funding seed、best/child 寻路、A→B 同 routeHash cached 重报、合约自身
  recipient 余额差、0.001 BNB 样本、自定义 error 回滚、证据缓存跨链隔离、Exact Input
  动态→Simulator→第三方→手动优先级，以及 Exact Output 不调用 Simulator；
- 自动来源全部失败必须覆盖 `xxx%（自动失败）`、仅后缀危险色、设置弹层仍选中自动、手动数值回退、来源恢复、
  用户主动手动模式、可访问文本和不阻断交易；
- 已冻结的共同门禁必须覆盖：逐项失败隔离、价格不阻断交易、内盘不进入 Simulator、真实账户动态滑点不重复叠加、
  单币转账 recipient 账户隔离、单次调用 RPC gas cap，以及无余额/allowance/value 残留。
- 测试必须先于实现提交；fixture、Harness、candidate state override、已部署未充值 state override 和已充值真实余额四层
  结果使用同一 ABI/预期不变量；任何一层失败不得继续部署、充值或前端接入；
- 三个部署必须顺序、receipt、预测地址、creation/runtime、immutable/owner、EIP-1967 三槽和双 RPC 一致；只有
  Simulator 接收精确 `0.001 BNB`，另外两个余额为零；
- deployment record 不含 secret，`ca/.env` 不出现在 staged files、日志、异常、构建物或部署记录；部署和充值脚本不
  查询/输出部署钱包余额，不执行 explorer 源码验证，重复执行必须 fail closed；
- 已充值 Simulator 的每个真实 `eth_call` 前后主币余额都保持 `0.001 BNB`，token 余额/allowance 为零；owner 救援只
  做授权与 calldata/estimate 验证，不在本轮广播提款。

### 8.4 工程门禁

```bash
pnpm run lint
pnpm run test:unit
pnpm run check
pnpm run check:full
pnpm run report:bundle
pnpm run check:first-screen-runtime
pnpm run test:helpers:bsc
pnpm run validate:helpers:bsc:candidate
pnpm run verify:helpers:bsc:deployment
pnpm run validate:helpers:bsc:funded
```

还必须完成 Solidity 编译、ABI selector/tuple 对照、静态安全检查、Harness、两个独立 BSC RPC 和 Control Chrome
桌面/移动验收。真实签名仅限用户确认后的三笔辅助合约部署与一笔 Simulator 精确充值；不广播 approve、swap 或救援。
交易验收顺序固定为：普通 BNB → 普通 ERC-20 → Exact Output → 子母币 → 四内盘；每项使用最新 plan 构建最终
calldata 并执行适用的 `eth_estimateGas`，记录 chain/block/from/to/value/function/routeHash/gas 或结构化失败原因。

对迁移注册表中的每条 legacy EVM 链增加回归断言：仍解析到原交易引擎，现有 token catalog、缓存 key、动态滑点、
allowance/Gas Saving、错误和历史恢复行为不变；共享组件在未传 Unified 专用 props 时保持当前默认输出。

## 9. 开发就绪结论

### 9.1 决策状态

前端、三个辅助合约、缓存、授权、动态滑点、错误、密钥使用、私有部署、充值与回滚边界均已冻结，不存在仍需产品
确认的执行规则。必须按第 7 节先测试并完成辅助合约部署/充值，再开始完整 BSC V7 前端升级，不得调换阶段或在开发中
自行补充新产品判断。

### 9.2 其他 EVM 链影响结论

首期注册表只切换 BSC；新目录、链级 Profile、独立 object stores/分区和能力开关已为后续 EVM 迁移保留扩展点。
只要遵守第 4.2、5.1、5.5 节的依赖方向和隔离门禁，现有其他 EVM 链的交易入口、缓存、catalog、动态滑点、授权、
批量能力和错误恢复均不会改变。共享组件如需增加 props，默认值必须保持 legacy 行为，并以旧链回归测试证明。

### 9.3 剩余发布门禁

剩余事项均为实现与验证，不是待确认需求：测试先行、辅助合约实现与候选验证、三笔部署、一笔 Simulator 充值、完整
前端升级、自动化/浏览器验收、最终 calldata `eth_estimateGas` 和 BSC Profile 原子切换。本轮不以真实 Swap receipt
作为门禁；estimateGas 成功只证明当前区块状态下交易构建和执行前置条件成立，不构成未来区块必然成交承诺。任一门禁
失败只阻止 BSC Unified 发布，不得修改或切换其他 EVM 链。

## 10. 切换、观察与回滚

生产切换必须原子更新 BSC Profile：V7 QuoteFacade、Executor、spender、ABI、错误、缓存 schema、catalog revision、
内盘配置和三个辅助合约。不能只换地址，也不能先改共享常用代币影响其他链。

旧 V6 只保留为人工回滚的上一完整 Profile 和历史 allowance 撤销目标，不参与任何逐笔运行时 fallback。交易失败
直接提示当前解析原因。人工回滚时必须恢复上一版完整 Profile，清除全部 V7 plan/display/证据缓存、pending
FinalQuote 和授权决策；不得把 V7 plan 交给 V6，也不得自动迁移或撤销用户 allowance。

发布后观察 quote reason、RPC transport、best/cached 比例、cached stale 原因、estimateGas/receipt 失败、单 plan
重报价失败、授权失败，以及普通币/子母币/四内盘分来源成功率。日志不得记录私钥、RPC 密钥或敏感钱包数据。
