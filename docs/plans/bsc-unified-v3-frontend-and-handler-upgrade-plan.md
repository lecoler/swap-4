# BSC Unified V3 前端与 Handler 全量升级计划

更新时间：2026-08-22

状态：方案重整版；总体范围和已确认产品规则已经冻结，协议细节与新辅助合约契约仍需按第 10 节逐项确认，
确认完成前不进入生产实现。

本文以当前项目实现为基线，不把 `docs/tmp/README-START-HERE.md` 直接视为开发要求。`docs/tmp/` 只用于
核对新合约 ABI、部署地址、selector、错误和能力；最终前端行为以本文已确认规则为准。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../backend/token-list-v2-routing.md`](../backend/token-list-v2-routing.md)
- [`../tmp/README-START-HERE.md`](../tmp/README-START-HERE.md)
- [`../tmp/bsc-unified-exact-output-v3-frontend-config.json`](../tmp/bsc-unified-exact-output-v3-frontend-config.json)
- [`../tmp/abis/RouteFiBscUnifiedQuoteFacadeV3.json`](../tmp/abis/RouteFiBscUnifiedQuoteFacadeV3.json)
- [`../tmp/abis/RouteFiBscUnifiedBundleExecutorV3.json`](../tmp/abis/RouteFiBscUnifiedBundleExecutorV3.json)

## 1. 方案结论

### 1.1 本轮范围

首轮只升级 BSC Mainnet（Chain ID `56`），由 Unified V3 完整接管：

1. 普通 RouteFi；
2. FourMeme、OpenFour、Flap、Cheese 内盘聚合；
3. 当前 `evm-v2-child` 子母币路由。

BSC 验证和稳定运行后，其他 EVM 链分别建立独立升级计划。本轮不修改其他链的 RouteFi ABI、Profile、
缓存、Handler 或交易行为。

BSC 当前单体 Handler 不再原样升级，改为 `PoolClassifier`、价格 Lens 和 `UnifiedV3TaxSimulator` 等职责单一
的辅助合约。辅助合约与前端 V3 作为同一个迁移版本设计和验收，但保持独立地址、独立 ABI 和独立部署门禁。

### 1.2 已冻结的产品与执行规则

| 主题 | 最终规则 |
| --- | --- |
| 未连接钱包 | 不进行 BSC V3 询价，不使用零地址或占位地址，不展示缓存报价；到账区域提示连接钱包 |
| 普通 RouteFi | Exact Input 使用 V2 request/bundle；Exact Output 直接使用 V3 Exact Output |
| `evm-v2-child` | 由 V3 WithChildHints 接管；不再调用旧 V2 Routing Handler 或直接提交 Router calldata |
| 四内盘 | 全部只走 Unified V3 内盘聚合，只允许 Exact Input |
| 内盘到账输入框 | 下方到账数量输入框禁止输入，只展示报价；切入内盘后强制保持 Exact Input |
| Pool 分类降级 | 任一关键检测调用异常或结果冲突时，业务分类直接按 `ROUTEFI`；诊断信息可保留但不得阻断普通 V3 询价 |
| 失败回退 | 普通、child、内盘均不回退旧 V1、旧 Router 或平台官方直连，直接展示解码后的错误 |
| V3 多 plan | Executor 在同一笔 bundle 交易内依次尝试多个 plan 属合约内部执行，不是前端跨系统回退 |
| `expectedUserAmountOut` | 税前预估值，不是 recipient 税后实际到账 |
| Exact Input 最少到账 | 使用 `bundle.minimumUserAmountOut`，提交时作为 `userMinOut` |
| Exact Output | 直接调用 `quoteBestExactOutputV3` / `swapExactOutputWithBundle`，不转为 Exact Input |
| Exact Output 最多支付 | 使用 `bundle.maximumAmountIn`，同时作为 `userMaxAmountIn`、BNB value 和 ERC-20 allowance 上限 |
| 统一新 spender | Unified V3 Executor；旧 allowance 不继承 |
| 历史 spender | 继续在授权管理中显示，但只用于用户主动撤销，不得用于新授权或新交易 |
| 自动撤销 | 升级不自动迁移或撤销任何 allowance |
| 路径测税 | `UnifiedV3TaxSimulator` 测量所选 A→B 路径的综合执行扣减，用于 Exact Input 自动滑点保护，不宣称是 B 的纯买入税 |
| 测税路由 | Simulator 不写死路由、QuoteFacade、Executor、venue 或 adapter；由前端传入为 Simulator 身份单独取得且已生效的 V3 request/bundle |
| 回滚 | 只允许完整 BSC Profile 的人工版本级回滚，不允许运行时逐笔回退 |

### 1.3 目标执行流

```text
连接 BSC 钱包
  -> 识别普通 / child / 内盘模式
  -> 构造包含 payer、recipient、slippage 的 V3 request
  -> 调用对应 QuoteFacade 方法取得完整 bundle
  -> 校验身份、hash、配置、区块窗、deadline 和保护值
  -> 如需税币诊断，先完成诊断并用最终有效滑点重新报价
  -> 检查对 Unified V3 Executor 的 allowance
  -> 构造唯一 FinalQuote 和最终 calldata/value
  -> 预执行 / Gas 门禁
  -> 用户签名提交
  -> receipt 解码、历史回填和 allowance 复查
```

任一步失败都停止当前流程并展示错误，不启动旧交易路径。

## 2. 当前项目与目标架构的差异

| 能力 | 当前 BSC 实现 | Unified V3 目标 |
| --- | --- | --- |
| 普通 RouteFi | V1 best route + 固定 route 高频刷新；旧 Executor | V3 best bundle 生命周期；统一 Executor |
| 普通 Exact Output 税币 | 正税率时转换为税补偿 Exact Input | 直接 V3 Exact Output，并按税率计算有效 gross-up 后重报 |
| 账户实际到账 | 旧 route 使用 `userMinOut=1` 做账户只读模拟 | TaxSimulator 保护通用路径扣减；真实账户动态税仍需独立浏览器保护或阻断 |
| child 路由 | 独立 V2 Routing Handler 选 path，向 Router 授权和提交 | Token List 投影 child hints，统一 QuoteFacade/Executor |
| 内盘 | 独立聚合器，并保留部分平台官方执行能力 | explicit route + Unified V3；禁止官方 fallback |
| 手续费 | request/cache/details 携带 `feeMode` | V3 request 不含 `feeMode`，需确认 plan fee 字段映射 |
| Handler | BSC Handler v5 + 独立 V2 Routing Handler | 拆分 PoolClassifier、价格 Lens、UnifiedV3TaxSimulator；前端 Profile 组合能力 |
| executable cache | V1 route、child path、内盘 route 有各自缓存 | 完整 V3 request/bundle 仅保存在页面内存 |
| 授权 | 多个 Executor、Router、平台 spender | 新交易统一授权 V3 Executor；历史 spender 只撤销 |

本轮不合并现有三个 UI SwapMode，不重写 Swap 页面、通知、历史或钱包状态机。模式识别、选币约束、
平台详情和税率来源可复用，但底层报价、bundle、FinalQuote、spender 和提交协议统一到 V3。

## 3. 已核验的合约与 ABI 基线

### 3.1 地址与运行时

下列地址由合约资料提供，并已于 2026-08-22 使用两个公开 BSC RPC 只读核验：

| 角色 | 地址 | 核验结论 |
| --- | --- | --- |
| Unified V3 QuoteFacade | `0xEf35E793eb70Fa95BB0e88712f0D39f450e18452` | EIP-55 正确；runtime 非空；标准 EIP-1967 implementation/admin/beacon 槽为空 |
| Unified V3 Executor / approval spender | `0xabCE82130773bA7D0329C8c59ed36C92c390577E` | EIP-55 正确；runtime 非空；标准 EIP-1967 槽为空；`paused=false` |

核验快照：

- QuoteFacade runtime 5,078 bytes，codehash
  `0x99cb8138d9dc86af75459952ab03c63f21ef4056ce79f1187a63f883eafc0b05`；
- Executor runtime 9,347 bytes，codehash
  `0x74416d68e0c094c459167414c79e0808317531273534de6b45398b2c1f78fa73`；
- `MIN_ATTEMPT_GAS=350000`、`MAX_ATTEMPT_GAS=8000000`、`RESERVED_FALLBACK_GAS=250000`；
- 开放交易
  `0x1b84bf994ed7fb9e3f5d508f9a96d6b7cbf9343153596a6847dd6a3165ef6386`
  receipt 成功，区块号 `117239803`。

地址、runtime、codehash 或配置 hash 变化后必须重新完成同等级核验，不得继续沿用本节快照。

### 3.2 ABI 对照结论

已确认 QuoteFacade 五个报价 selector、Executor 两个交易 selector 与 ABI 计算结果一致，Quote 与 Executor
使用的 Exact Input/Exact Output request、bundle tuple 完全一致：

| 模式 | 报价方法 | 交易方法 |
| --- | --- | --- |
| 普通 Exact Input | `quoteBestExactInputV2` | `swapExactInputWithBundle` |
| 普通 Exact Output | `quoteBestExactOutputV3` | `swapExactOutputWithBundle` |
| child Exact Input | `quoteBestExactInputV2WithChildHints` | `swapExactInputWithBundle` |
| child Exact Output | `quoteBestExactOutputV3WithChildHints` | `swapExactOutputWithBundle` |
| 内盘 Exact Input | `quoteExplicitExactInputV2` | `swapExactInputWithBundle` |
| 内盘 Exact Output | 禁止 | 禁止 |

Quote 方法虽为 `nonpayable`，前端必须通过 `eth_call`/viem 只读调用，不能发送报价交易。

`attemptGasLimit=8000000` 是 Executor 内部单 plan 尝试上限，不是钱包交易 `gasLimit`。钱包 gasLimit 仍需
来自最终相同 `from/to/data/value` 的估算和项目统一 20% 上浮策略。

## 4. 前端架构方案

### 4.1 BSC 链级协议隔离

现有其他链继续使用 `routefi-v1`，BSC 新增独立协议版本 `bsc-unified-v3`。不能全局替换当前七链共用的
V1 类型和 ABI。

BSC V3 Profile 至少包含：

- QuoteFacade、Executor、approval spender；
- quote/executor/error ABI version；
- config/cache schema version；
- `attemptGasLimit`；
- 普通、child hints、explicit internal、Exact Output 能力开关；
- PoolClassifier、价格 Lens、TaxSimulator 地址及各自 ABI/schema version；
- 最终确认的 execution config/routing/venue identity。

V3 模块只进入 BSC 动态业务闭包，不能进入 App、其他链 Profile 或首屏静态依赖。

### 4.2 统一执行提供方

新增稳定执行标识：

```text
routefi-bsc-unified-v3
```

业务 `sourceId` 仍可保留 `routefi`、`evm-v2-child`、FourMeme/OpenFour/Flap/Cheese，用于模式、详情与统计；
但 raw quote 必须统一保存 V3 request、bundle、quote method、配置身份和 execution provider。所有来源进入
同一个 V3 FinalQuote builder，不再分别生成旧 RouteFi、Router 或内盘 Executor calldata。

### 4.3 建议模块边界

```text
src/ecosystems/evm/domains/routefi/unified-v3/
  abi.ts
  types.ts
  config.ts
  request.ts
  quote-client.ts
  quote-validation.ts
  quote-mapping.ts
  bundle-identity.ts
  final-quote.ts
  contract-error.ts
```

页面和 hooks 只负责选择报价方法、提供 child hints/explicit route 和消费统一状态；不得复制 ABI 编码、
bundle 校验、value、allowance 或错误解码规则。ABI 使用静态 TypeScript 常量或验证过的 JSON 导入，浏览器
运行时禁止 `parseAbi`；完整错误字典继续延迟加载。

## 5. Request、bundle 与缓存生命周期

### 5.1 钱包与 request

Exact Input request：

```text
tokenIn + tokenOut + amountIn + payer + recipient + slippageBps
```

Exact Output request：

```text
tokenIn + tokenOut + amountOut + payer + recipient + slippageBps
```

`payer` 使用当前连接钱包，默认 `recipient=payer`；自定义 recipient 进入报价身份。以下变化全部废弃旧
request + bundle 并重新报价：

- chain、QuoteFacade、Executor、ABI 或 config version；
- token、quote side、用户主动金额、slippage；
- payer/account、recipient；
- token-list revision、child hints、内盘 capability；
- bundle block window、deadline 或配置 identity 失效。

未连接钱包时不调用 V3。双 RPC 验证表明零 payer/recipient 会返回 `ok=false`、`reason=BAD_REQUEST`、
空 plans 和零 bundleHash，因此禁止零地址、固定占位身份或历史 bundle 报价。断开或切账户时立即清空
内存 request、bundle、FinalQuote 和 executable preview。

### 5.2 bundle 本地校验

`ok=true` 不能单独代表可执行。进入 Preview/FinalQuote 前至少校验：

- plans 非空且不超过协议上限；
- request 与当前 UI、payer、recipient、slippage 完全一致；
- bundleHash、planHash、routeHash 为非零 bytes32；
- `validAfterBlock <= validUntilBlock`，跨度不超过协议上限；
- deadline 未过期；
- Exact Input 的 `minimumUserAmountOut > 0`；
- Exact Output 的 `requestedAmountOut` 与 request 一致，`maximumAmountIn > 0`；
- route 连续、端点正确、每个 plan 输入/输出保护合法；
- child/internal 响应与本次 hints/capability identity 一致。

若当前可靠区块小于 `validAfterBlock`，FinalQuote 保持等待状态；窗口或 deadline 过期后清除并重报。窗口
端点的精确包含关系仍由第 10 节确认。

### 5.3 executable identity

至少包含：

```text
chainId / executionProvider / quoteFacade / executor
abiVersion / configVersion / quoteMethod
tokenIn / tokenOut / quoteSide / amount
payer / recipient / slippageBps
tokenListVersion / childHintsHash / internalCapabilityRevision
bundleHash / validAfterBlock / validUntilBlock / deadline
```

晚到结果必须经过 current quote key、请求 revision、executable identity 三重校验，防止 A→B→A、切账户、
切 recipient 或切配置后的旧 bundle 写回。

### 5.4 缓存与刷新

完整 request + bundle 只存当前页面内存。禁止写入 IndexedDB/localStorage：

- plans、planHash、bundleHash；
- minimum/maximum、deadline、block window；
- calldata、Gas、approval decision；
- payer/recipient 相关可执行快照。

现有 `w.swapCache.v2` 的 BSC RouteFi route、child path、内盘 route 不能生成 V3 executable。切换时提升
BSC 缓存 identity；其他链 V1 cache 不变。首版允许不保留 BSC display-only 报价缓存，且未连接钱包时
一律不显示缓存报价。

刷新原则：首次有效输入和身份变化立即请求；上下文不变时按 bundle 生命周期刷新；页面隐藏时停止高频
best quote；transport failure 可保留仍 live 的 last-known-good 展示；确定性 stale/config/bundle 错误立即
清除；同一身份 single-flight，旧请求 latest-wins 丢弃。具体刷新间隔和提前量待确认。

## 6. 三类交易接管

### 6.1 普通 RouteFi

V3 没有当前前端使用的 `quoteRouteExactInput/quoteRouteExactOutput`。BSC 普通报价改为完整 best bundle
生命周期，不再使用“低频发现 Route + 1.5 秒固定 Route 刷新”。

Exact Input/Output 均保留现有模式、详情、recipient 和 QuoteRate 投影，但可执行数据只来自 V3 bundle。
新旧报价可在开发期只读对比，生产运行时不得竞价或混用。

### 6.2 `evm-v2-child`

Token List 的 `v2Routing.routerAddress`、`additionalBaseAddresses` 仍是前端配置事实源，并投影为：

```text
childToken / router / baseTokens
```

前端继续执行 checksum、非零、同链、去重、端点/Native sentinel 排除和 token-list revision 绑定；
Router/Factory/WBNB 最终由 V3 白名单复核。旧 V2 Routing Handler、Router spender、path cache 和 Router
calldata 不进入新执行链。

child 保留 Exact Input 与 Exact Output。旧额外 100 BPS 暂不继承，最终是否删除以及 hint 预算见第 10 节。

### 6.3 FourMeme/OpenFour/Flap/Cheese 内盘

复用当前平台识别、实际募集币、方向、税率来源、详情和 pair selector。识别成功后构造 V3 explicit route，
调用 `quoteExplicitExactInputV2`。

已冻结：

- 内盘只允许 Exact Input；
- 下方到账输入框只读/禁用；
- 从其他模式切入内盘时清除 Exact Output 状态，由上方支付金额驱动；
- 兑换方向翻转后仍保持 Exact Input；
- 报价、bundle、预执行或交易失败后都不走平台官方直连；
- V3 bundle 内部多 plan 尝试不视为平台 fallback。

在 venueKey、adapter、adapterData、routeHash、Native/WBNB 和 poolHops 规范未冻结前，禁止复用旧内盘
QuoteEngine 的 `hashRoute` 拼装 V3 数据。

### 6.4 PoolClassifier 的业务判定

`PoolClassifier` 只负责识别当前已知内盘类型，不负责证明普通 RouteFi 一定存在可执行流动性，也不负责识别
`evm-v2-child`。child 仍由 Token List 的 `v2Routing` 元数据优先判定。单个交易对按以下顺序决策：

1. 任一端具有有效 child 元数据时，进入 child；
2. 否则，交易对恰好满足一个已知内盘的完整币对规则且检测结果一致时，进入该内盘模式；
3. 其余情况全部按 `ROUTEFI`，包括未知类型、关键检测调用异常以及多个检测结果冲突。

Classifier 可以附带 `CALL_FAILED`、`CONFLICT`、命中来源等诊断位供日志和可观测性使用，但业务结果不得返回
会阻断询价的 `UNAVAILABLE/AMBIGUOUS`。这里的“回落到 ROUTEFI”只是分类默认值，不是执行 fallback：后续只
调用普通 Unified V3 报价；若报价失败，直接展示其错误，不再切换旧 V1、平台官方或其他交易系统。

## 7. 展示、保护值与税币

### 7.1 Exact Input

| 用途 | 字段 |
| --- | --- |
| 下方输入框税前预估到账 | `plans[0].expectedUserAmountOut` |
| 最少到账 | `bundle.minimumUserAmountOut` |
| required input / allowance | `request.amountIn` |
| Executor `userMinOut` | `bundle.minimumUserAmountOut` |

`expectedUserAmountOut` 已确认是税前预估，不是 recipient 税后实际到账，不得宣称已包含买入税、卖出税、
转账税或账户动态税。若 UI 直接展示该字段，必须采用税前预估口径；税后预估需要独立能力。

前端不得在最终 bundle 上再叠加旧 FST 1000 BPS、child 100 BPS 或旧内盘公式。需要变化时，必须改变
最终有效 `slippageBps` 并重新取得整份 bundle。

### 7.2 Exact Output

| 用途 | 字段 |
| --- | --- |
| 预计/最少到账 | `request.amountOut` |
| 预估支付 | `plans[0].requiredAmountIn` |
| 最多支付 | `bundle.maximumAmountIn` |
| Executor `userMaxAmountIn` | `bundle.maximumAmountIn` |
| BNB input value | `bundle.maximumAmountIn` |
| ERC-20 required allowance | `bundle.maximumAmountIn` |

正税率场景已确认直接采用 V3 Exact Output，不转换为 Exact Input。3% 输出扣除样本证明，300/309 bps
虽然 Quote `ok=true`，执行仍失败；310 bps 才成功。输出税为 `t` 时，仅覆盖该输出扣除的 gross-up 为：

```text
ceil((1 / (1 - t) - 1) * 10000) bps
```

最终还需与输入税和市场滑点合并，并受 80% 总上限约束。税率来源和合并公式尚未冻结，属于实现阻塞项。

### 7.3 路径执行扣减与账户实际到账保护

路径执行扣减、账户实际到账保护与最少到账不是同一概念：

- `expectedUserAmountOut`：税前预估；
- `minimumUserAmountOut/userAmountOutMin`：由报价和滑点形成的合约执行下限；
- A→B 路径执行扣减：Simulator 对所选 Exact Input 路径的税前预估与实际余额增量做比较，用于自动滑点；
- 账户实际到账保护：识别 payer/recipient 动态税、黑白名单和转账限制，再决定有效滑点、重报或阻断。

路径测税结果定义为：

```text
pairExecutionDeductionBps =
  ceil(max(0, expectedAmountOutOfUsedPlan - actualRecipientBalanceDelta)
       * 10000 / expectedAmountOutOfUsedPlan)
```

`expectedAmountOutOfUsedPlan` 必须取 Simulator 实际成功 plan 的 `expectedUserAmountOut`，不能固定取
`plans[0]`。该值会综合反映 A 输入/卖出扣减、中间币扣减和 B 接收/买入扣减，适合保护这条 A→B 路径，
但不得在 UI、缓存或埋点中命名为“B 买入税”。负差额按 0 处理；取整方向必须向上，避免低估保护值。

当前 V1 还会用固定 route、`userMinOut=1` 对真实账户做只读模拟。V3 bundle 绑定 request、slippage、保护值
和 hash，不能直接照搬。Simulator 使用自身作为 payer/recipient，无法覆盖真实钱包相关的盈利动态税、
白名单、黑名单或账户额度；因此它只提供通用路径自动滑点证据，账户相关风险仍由浏览器真实账户模拟或
明确阻断策略处理。不得把税前字段或 Simulator 通用结果宣称为真实账户税后到账。

## 8. 授权、提交与错误

### 8.1 统一 spender 与历史撤销

新交易统一使用 `0xabCE82130773bA7D0329C8c59ed36C92c390577E` 作为 approval spender 和 target：

- ERC-20 Exact Input 按 `request.amountIn` 检查 allowance；
- ERC-20 Exact Output 按 `bundle.maximumAmountIn` 检查 allowance；
- BNB 输入不授权；
- 精准/无限授权、USDT-like reset、allowance snapshot、receipt 后复查和 EIP-5792 能力继续复用；
- 新旧 spender allowance 不可互换。

旧 RouteFi Executor、旧内盘 Executor、child Router 和官方平台 spender 继续显示在授权管理中，但角色
固定为“历史授权 / 仅撤销”。它们不得用于新授权或新交易；撤销需用户逐笔确认，升级不自动发送交易。

### 8.2 calldata、value 与 Gas

| 场景 | transaction value |
| --- | --- |
| Exact Input + BNB | `request.amountIn` |
| Exact Input + ERC-20 | `0` |
| Exact Output + BNB | `bundle.maximumAmountIn` |
| Exact Output + ERC-20 | `0` |

最终完全相同的 `from/to/data/value` 需要完成提交门禁。当前项目以 `eth_estimateGas` 为主、基础设施错误时
轮换公共 RPC，并对估算值上浮 20%；是否额外强制 `eth_call/simulateContract`、授权后重报和 EIP-5792
例外仍待确认。

### 8.3 失败处理：显示错误，不跨系统回退

错误分三层：

1. QuoteFacade `ok=false + reason`；
2. Executor/模块 custom error 或字符串 revert；
3. RPC、钱包和网络基础设施错误。

所有失败都直接展示对应错误，不启动旧 V1、旧 child Router 或平台官方直连。用户选择修复参数、授权、
更换 RPC 或重新报价时，必须使用当前 V3 Profile 构造新请求；这属于用户恢复，不是自动 fallback。

`SEARCH_BUDGET_EXHAUSTED` 不等于无流动性；`AllPlansFailed` 只表示当前签名 bundle 的固定 plans 全部失败。
日志不得包含私钥、RPC 凭据或秘密；诊断只保留必要的 chain、阶段、bundleHash、to、value、selector、
原始错误 data、RPC marker 和时间。

### 8.4 receipt 与历史

Solidity 交易返回值不能从普通 receipt 直接读取。Executor ABI 已提供 `ExecutionPlanSucceeded/Failed`；
是否必须用成功事件的 planIndex、amountIn、amountOut 回填交易历史和执行价，属于待确认项。无论最终
如何处理，receipt 失败不得触发另一条执行路径。

## 9. Handler 拆分后的辅助合约方案

当前 `ca/bsc/Handler.sol` 已自然分为 `detectTokenPoolTypes`、`getTokenPricesV2` 和
`simulateTokenTaxesWithRoutes` 三类外部能力，前端也已有独立的检测、价格和测税 ABI。新版本不再用一个
owner 合约承载全部能力，而由 BSC Profile 将下列只读/模拟能力组合起来。

### 9.1 `PoolClassifierV1`

职责仅为批量识别 FourMeme、OpenFour、Flap、Cheese 等已知内盘及活动状态。普通 RouteFi 不是需要被
合约“检测成功”的池型，而是排除 child 和有效内盘后的默认业务类型。因此输出应同时包含：

- `kind`：可靠命中内盘时返回具体类型，其他一律返回 `ROUTEFI`；
- 可选 `diagnostics`：记录调用失败、结果冲突、未知市场或命中证据，不影响 `kind`；
- `classifierRevision`：进入前端 quote identity，升级识别逻辑后使旧分类缓存失效。

新内盘上线时可以部署 `PoolClassifierV2` 并原子切换 Profile。不得因检测依赖异常返回一个阻断普通询价的
业务类型。分类完成后的普通 V3 报价仍是可执行性的唯一判定依据。

### 9.2 价格 Lens

价格能力与分类、测税分离，继续返回当前前端使用的科学计数 Token/USD 结果和逐项状态；单项失败返回
不可用价格，不阻断 Swap。考虑当前四内盘定价规则基本稳定、后续主要是新增市场，建议采用：

- `RouteFiPriceLensV1`：普通 RouteFi 价格；每次只处理一个目标 token，前端以独立 JSON-RPC Batch
  `eth_call` 并发，不在一个合约调用或 Multicall 中循环多次 Unified V3 best quote；
- `CurrentInternalPriceLensV1`：冻结现有四内盘定价实现；
- 后续每类新内盘增加实现同一结果 schema 的独立 reader；只有不触发 Unified V3 搜索的低成本 reader
  才允许小批量查询；
- 不在链上引入可变模块注册表，也不为新增市场修改已冻结的四内盘 reader。

如果最终部署成本要求合并，允许首版把前两者部署为一个版本化 `TokenPriceLensV1`，但 ABI 中仍应保持价格
请求 `kind` 和逐项 status，未来新增市场时部署 V2 并原子切换，不能使用可变 delegatecall 插件。

本地双 RPC 验证确认，Unified V3 能为普通 RouteFi 单 token 提供完整 `mainRoute`，足以继续读取 V2/V3、
Infinity、Uniswap V4 池状态并计算零冲击 Token/USD spot；但不能把 `expectedUserAmountOut` 直接当现价，
因为其包含报价金额的价格影响、费用及税币行为。Lens 对 QuoteFacade 的入口不得标记 Solidity `view`，应以
普通 `CALL` 调用 nonpayable quote，外层仍由前端使用 `eth_call`。

Unified V3 best quote 不适合作为单次链上批量价格源：同一固定区块实测单 token 内层调用约消耗
9.5M～56.6M gas，四个混合样本累计约 89.3M；不同公共 RPC 的 `eth_call` gas cap 会导致批量调用失败、
后续项返回 `NO_EXECUTABLE_ROUTE`，甚至让同区块候选 plan 集合不同。因此 ABI 应提供单 token 方法，逐项
失败隔离由前端 JSON-RPC Batch 完成，不能保留当前 Handler“合约内循环最多 20 个 RouteFi 报价”的实现。

当前活动 FourMeme/OpenFour/Flap 样本直接调用 `quoteBestExactInputV2` 均返回 `NO_EXECUTABLE_ROUTE`，证明
内盘价格仍必须读取平台状态再用 BNB/USD 或募集币 USD 换算，不能退化为普通 best quote。child hints 使用
现有项目样本时返回 `CHILD_ROUTER_UNAPPROVED`；资料包未提供已批准 child fixture，因此 child Token/USD
是否能由 V3 route 计算仍是阻塞项，不能把这次失败解释为 WithChildHints 能力不存在。

### 9.3 `UnifiedV3TaxSimulatorV1`

Simulator 是“执行并测量”合约，不是报价器或路由器。它不在内部寻找路径，也不写死 QuoteFacade、Executor、
venue、adapter、router 或 pool 地址。前端先取得与当前用户报价相同路径语义、但以 Simulator 为
`payer/recipient` 的独立诊断 request/bundle，等待 bundle 进入有效区块窗后，将以下数据作为外部参数传入：

```text
executor
seedExactOutputRequest + seedExactOutputBundle   // BNB -> 固定 probeAmountA
pairExactInputRequest + pairExactInputBundle     // 固定 probeAmountA：A -> B
attemptGasLimit
```

传入已生效 bundle 可以规避“合约内部现报价、但 `validAfterBlock` 尚未到达，无法在同一调用中执行”的问题。
用户交易 bundle 绑定真实钱包身份，不能直接复用；必须为 Simulator 身份单独报价。推荐路径复用流程为：

1. 从当前用户预览 bundle 的全部可执行 plan 提取并去重 `mainRoute.routeHash`，不能只测 `plans[0]`；
2. 分别用相同 route 为 Simulator 身份重新取得 Exact Input 诊断 bundle；
3. Simulator 逐条执行并返回成功 `planIndex`、route/bundle hash、税前预估和实际余额增量；
4. 对可能被 Executor 尝试的 routes 取综合扣减上界，生成有效自动滑点后重新取得用户最终 bundle；
5. 若最终 bundle 的 routeHash 集合变化，则重新测新增路径并再次报价；设置有限轮次，仍不收敛时提示
   `TAX_ROUTE_CHANGED`，不得带着旧路径证据提交；
6. 前端仅在 executor、token、amount、route identity 与当前用户最终 bundle 全部匹配时应用测税结果；
7. 任一身份不一致或 bundle 过期，证据作废并重测，不静默套用其他路径的税率。

之所以必须覆盖全部 plan，是因为 Executor 可能在 plan 0 失败后于同笔交易执行 plan 1/2；只测首选路径
无法保护实际成功的备用路径。若合约方能证明同一 bundle 的所有 plan 共享等价税务路径，可在该证明进入
机器配置后按等价组减少模拟次数，前端不能自行假设。

对 ERC-20 A，先用 Exact Output seed bundle 获得固定 `probeAmountA`，再只批准并投入该固定数量执行 A→B，
以隔离 BNB→A 种子路径的扣减。A 为 BNB 时跳过 seed。若 A 无法 Exact Output seed，则返回
`SEED_UNSUPPORTED`，不在 Simulator 长期预存任意代币。结果按第 7.3 节定义为整条 A→B 的综合执行扣减，
服务于 Exact Input 自动滑点，不拆解或宣称单独的 B 买入税。

单币转账税使用独立入口：seed 固定 token 数量后，向独立 `TaxProbeReceiver` 转账并比较余额增量。
Probe 地址可由 BSC Profile 作为参数传入，但生产前端必须校验其 runtime/codehash，不能接受页面或用户任意
输入。它衡量的是 Simulator→Probe 的通用转账扣减，不能代表真实用户账户的动态税。路径测税与单币转账税
的结果 schema、cache key 和有效期必须分开。

### 9.4 Simulator 安全与调用边界

外部传入依赖不等于允许任意执行。Simulator 至少必须：

- 禁止 `delegatecall`，设置重入/执行阶段保护；
- 校验 executor 有 runtime code，request 的 payer/recipient 为 Simulator，seed/pair 的 token 和数量连续；
- 校验 request/bundle/hash/区块窗/deadline，批准额度只覆盖本次固定 probe 数量；
- 通过自定义 revert 返回结果，使整次模拟的代币、授权和外部状态原子回滚；
- 结果附带 executor、route、bundle 和成功 plan 身份，供前端做 Profile 白名单复核；
- 由 Harness 验证无论成功、失败或恶意外部依赖都不会留下余额、allowance 或可重入状态。

因为地址完全由调用参数传入，合约本身无法证明某个 executor 是官方部署。可信身份必须由当前 BSC Profile
在前端校验；生产前还需确认是否额外使用只读 Registry 白名单。如果采用 Registry，它也只能做身份校验，
不得替 Simulator 内部发现路径或替换前端传入 bundle。

所有辅助合约未完成 checksum、runtime/codehash、owner/代理槽、依赖、批量边界、价格、测税、funded、
提款和恶意依赖 Harness 门禁前，不得进入生产 Profile。只读 Lens 原则上不应接收或提款用户资产；只有
必须真实执行后回滚的 Simulator 才保留 funded 样本和受控提款能力。

## 10. 剩余阻塞问题

以下问题按实现依赖排序。确认后应把结论写回前述章节并从本节删除：

1. **税币诊断与有效滑点：** 已确定 Simulator 提供 A→B 综合执行扣减并保护 Exact Input 自动滑点；仍需
   冻结“路径扣减 + 用户设置市场滑点”的合并/封顶公式、缓存有效期、重测阈值，以及真实账户动态税由
   浏览器模拟还是直接阻断。Exact Output 的输入税、输出 tax gross-up、市场滑点合并公式、取整和 80%
   上限也尚未冻结。
2. **`behaviorFlags`：** 每一 bit 的完整定义是什么？当前同为 `behaviorFlags=7` 的样本既有 0% 差额，
   也有约 30% 差额，前端不能自行猜测税币或直达语义。
3. **辅助合约最终契约：** PoolClassifier、各价格 Lens、TaxSimulator 的 ABI、错误、batch/gas 上限、
   schema/cache identity 和部署地址是什么？`quoteExplicitExactInputV2` 虽在 ABI 上接受通用 `Route`，但
   合约方需确认它能否把普通 RouteFi 和 child 最终 plan 的 `mainRoute` 按 Simulator 身份重新报价，而不只
   支持四内盘 explicit route。若不支持，是否提供“指定 route + 新 payer/recipient”的诊断报价入口？
   价格 ABI 应冻结为单 token RouteFi 方法和独立低成本 internal reader，不能继续承诺 20 项 RouteFi 链上批量。
4. **收费模式：** V3 request 没有当前前端的 `feeMode`。`feeAnchor`、`feeSettlement`、
   `sourceFeeAmount`、`expectedSettledFee`、`feeAmountOutMin` 分别使用什么 token/decimals，如何映射
   FROM_INPUT/FROM_OUTPUT/转换收费、详情和 cache identity？
5. **配置身份与门禁：** `currentExecutionConfigHash()`、`currentExactOutputExecutionConfigHash()`、
   `routingConfigVersion`、`venueConfigHash` 的关系、刷新和失效规则是什么？Executor authorization Registry、
   Venue/TokenSafety 等依赖用什么地址和只读方法验证？
6. **bundle 时间窗与刷新：** block window 是闭区间还是半开区间？`validUntilBlock` 当块是否可提交？
   deadline 优先级、刷新间隔、提前块数/秒数和 RPC block skew 容差是什么？
7. **预执行与授权：** 每笔 V3 是否强制 `eth_call/simulateContract`？顺序授权 receipt 后是否总是丢弃
   bundle 重报？EIP-5792 approve+swap 如何处理未生效 allowance 的预估和钱包排队期间过期？
8. **多 plan 不变量：** `plans[0]` 是否永远为首选？`minimumUserAmountOut` 是否为所有 plan 最低 min、
   `maximumAmountIn` 是否为所有 plan 最高 max？fallback 顺序是否必须原样保留？
9. **child hints：** hint 数量、每个 baseTokens 数量、双侧 child 顺序/去重、WBNB/端点排除、白名单
   和 `CHILD_HINT_BUDGET` 阈值是什么？旧额外 100 BPS 是否彻底删除？请提供至少一个当前 V3 已批准的
   childToken/router/baseTokens 主网 fixture，用于验证 child Token/USD 的 route、spot reader 和 gas 上限。
10. **内盘 explicit route：** 四平台的 venueKey、adapter/runtime/codehash、protocolType、pool、fee、
    adapterData、poolHops、routeHash 与 Native bridge 规范是什么？毕业币走普通 best quote 还是内盘错误？
11. **错误机器表：** 请提供完整 `bytes32 reason -> 文案 -> 恢复动作`；当前 JSON 缺少 BAD_REQUEST、
    NO_EXECUTABLE_ROUTE、SEARCH_BUDGET_EXHAUSTED 和 child reasons。未知 reason、AllPlansFailed、字符串
    revert 如何展示和上报？
12. **receipt 回填：** 是否必须解码 `ExecutionPlanSucceeded/Failed`，用 planIndex、amountIn、amountOut
    更新历史、执行价和 fallback 统计？事件缺失、重复或 planHash 不匹配如何处理？
13. **账户与 Native 退款：** 是否强制 `payer == msg.sender == 当前钱包`？自定义 recipient 的范围、
    Exact Output 多余 BNB 退给 payer 还是 msg.sender、EIP-7702/合约钱包拒收退款如何处理？
14. **资料包一致性：** manifest 的 START_HERE 文件名不存在，但现有 README hash 与记录相同；错误说明
    标记 paused，机器配置和 README 标记生产已启用。请发布状态、文件名和 hash 一致的最终包。

## 11. 实施顺序

### 阶段 0：契约冻结与基线

- 解决第 10 节阻塞问题；
- 冻结 child/internal 规范、辅助合约 ABI、错误机器表和配置 identity；
- 修正资料包一致性；
- 保存 V1 单元/E2E、RPC 时延、首笔报价、bundle/calldata 体积和构建体积基线。

### 阶段 1：V3 基础设施

- 增加 BSC 协议版本与 V3 Profile；
- 接入静态 ABI、类型、request builder、bundle validator、identity 和错误解码；
- 建立 V3 只读 client、RPC failover 和测试 mock；
- 确认 V3 代码不进入其他链或首屏。

### 阶段 2：普通 RouteFi

- Exact Input/Output Preview 和 FinalQuote；
- payer/recipient、保护值、block window、deadline、value、allowance、Gas；
- polling、latest-wins、last-known-good 和错误展示；
- 只读对比 V1，不开放生产钱包提交。

### 阶段 3：`evm-v2-child`

- Token List 投影 child hints；
- Exact Input/Output；
- 移除新链路对 V2 Routing Handler、Router spender、path cache 和 Router calldata 的依赖；
- 保留现有 mode、pair policy、详情与必要价格语义。

### 阶段 4：四内盘

- explicit route 构造和验证；
- Exact Input 买卖、Native/ERC-20 与统一 spender；
- 保留税率/详情/选币语义；
- 禁止到账输入和全部内盘 Exact Output；
- 删除新链路对平台官方执行/fallback 的依赖。

### 阶段 5：辅助合约与税保护

- 开发 PoolClassifier、价格 Lens、UnifiedV3TaxSimulator、Harness、部署和 funded 门禁；
- 接入默认 ROUTEFI 分类、分 reader 价格和 A→B 路径执行扣减；
- 使用前端所选 route 为 Simulator 身份生成独立 live bundle，不在 Simulator 内发现或写死路由；
- 接入 Exact Input 自动滑点，并保留真实账户动态税的独立保护；
- 税币 Exact Output 按最终税率公式 gross-up 后重报 V3 bundle。

### 阶段 6：原子切换与发布

- 原子切换 QuoteFacade、Executor、spender、ABI、辅助合约集合、错误表和 cache identity；
- 完整自动化、Control Chrome、双 RPC 和真实钱包小额验收；
- 用户确认后发布并单独观察 BSC；
- BSC 稳定后为下一条链单独规划。

## 12. 验收与发布门禁

### 12.1 自动化矩阵

普通 RouteFi：

- BNB/ERC-20 Exact Input 与 Exact Output 买卖；
- token-to-token、Native/WBNB、单/多 hop、三 plan；
- plan 0 失败、plan 1/2 成功，以及全部失败；
- FST、V2、V3、Infinity、Uniswap V4、混合 route；
- 税前展示、最少到账、税币阻断/gross-up。

Child：

- child 在输入/输出两侧，Exact Input/Output；
- direct、单 Base、双 Base；
- hint 缺失/超预算、Router 未授权、Pair 不存在、无 child route；
- token-list revision/Router 改变使旧 bundle 失效。

内盘：

- FourMeme/OpenFour/Flap/Cheese 买卖；
- BNB、WBNB、稳定币和实际募集币；
- 唯一内盘 leg、adapterData、routeHash、毕业/暂停/税币/受限账户；
- 到账输入始终不可编辑，方向翻转仍为 Exact Input；
- 所有失败均不触发平台官方直连。

辅助合约：

- Classifier 单项/批量调用成功、依赖 revert、空返回、恶意返回和多平台结果冲突；
- 上述异常的业务 `kind` 均为 `ROUTEFI`，且普通 V3 报价可继续；
- RouteFi、现有四内盘与新增 reader 的科学计数价格、逐项失败隔离和 revision 失效；
- A 为 BNB/ERC-20 的 A→B 路径测税、单币转账税和 `SEED_UNSUPPORTED`；
- 多 plan 路径去重、plan 0 失败后 plan 1/2 成功、route 集合变化后的有限重测；
- 外部 executor/bundle 身份错误、过期、token/amount 不连续、恶意重入和残留 allowance/余额；
- Simulator 结果 routeHash 与最终用户 bundle 不匹配时禁止应用。

身份、授权、提交和错误：

- 未连钱包提示、连接/断开/切账户/切网络；
- 默认/自定义 recipient 和 recipient 改变重报；
- 精准/无限授权、reset、历史 spender 撤销、receipt 复查；
- Exact Output allowance/value 使用 maximum；
- block window、deadline、Native refund；
- 最终参数预执行/Gas、RPC failover、EIP-5792；
- 所有 reason/custom error/transport error；
- latest-wins、A→B→A、迟到 bundle、拒签不重复广播；
- 普通/child/内盘失败均不调用旧路径。

### 12.2 工程门禁

阶段完成后执行：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check
pnpm run check:full
pnpm run report:bundle
pnpm run check:first-screen-runtime
```

Control Chrome 验证桌面、移动视口、慢 RPC、钱包拒签、账户/recipient 变化、授权后重建和错误展示。
真实 BSC RPC 只读矩阵至少使用两个独立 endpoint 在同区块或相邻区块复核。

真实签名必须由用户逐次明确确认，顺序为“小额 BNB Exact Input → 小额 ERC-20 授权/Exact Input →
Exact Output → child → 四内盘买卖”。每一步 receipt、余额、allowance 和历史均确认后再继续。

## 13. 切换、回滚与观察

生产切换必须原子包含：

- BSC protocol version；
- QuoteFacade、Executor、approval spender；
- quote/executor/error ABI；
- PoolClassifier、价格 Lens、TaxSimulator 的地址、ABI、schema 和 capability mapping；
- bundle/executable/cache identity；
- approval registry 的新交易与历史仅撤销角色；
- 文档与测试期望。

回滚恢复上一版完整 BSC Profile 和 ABI，并清空全部内存 V3 bundle、pending FinalQuote、V3 allowance
decision。不得把 V3 bundle 交给 V1，不得只回滚地址，不得自动迁移/撤销 allowance。

发布后观察：Quote reason、RPC transport failure、预执行/Gas revert、BundleNotLive、plan 使用率、授权失败、
Exact Input/Output 成功率，以及普通/child/四内盘分来源成功率。生产日志继续遵守隐私和 secret 边界。

## 14. 本地只读验证摘要

所有验证均未签名、未广播、未改变主网状态；使用两个公开 BSC RPC 交叉复核。

### 14.1 未连接钱包零地址

固定区块 `117391190`，`0.001 BNB -> USDT` Exact Input：payer/recipient 都为零地址时返回
`ok=false`、`reason=BAD_REQUEST`、空 plans、零保护值和零 bundleHash；非零身份对照返回三 plans。

### 14.2 动态盈利税样本

钱包 `0x489988D19a52A5a2f450F057F4ADEc9028a70edA`，代币
`0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a`：

- 卖出到 BNB：V3 税前预估比 Executor 返回低约 12.95%～12.98%；
- BNB 买入：所述约 7% 买入税在固定区块未触发，recipient 实际余额增量与 Executor 返回逐 wei 相等；
- 同一买入路径的税前预估比实际到账低约 30.14%；
- `slippageBps` 从 0 调到 5000 只改变 min 字段，不改变 expected 或 Executor 返回；
- BNB/USDT 对照中 expected 与 Executor 返回逐 wei 相等，不存在 30% 偏差；
- 同为 `behaviorFlags=7` 的普通样本差额可为 0，因此 flag 语义不能由数值猜测。

这些结果与 `expectedUserAmountOut` 已确认的税前语义一致，但仍不能解释特定路径约 30% 的保守差额，
也不能证明 QuoteFacade 已覆盖账户动态税。

### 14.3 3% 输出扣除样本

代币 `0xC6Bff31BbFa84d3c05AD61D8Ec47bE8B31517777` 是 EIP-1167 proxy，implementation 为
`0x024f18294970B5c76c0691b87f138A0317156422`；proxy 与 implementation runtime 已双 RPC 核验。

Exact Input：

| BNB 输入 | 税前 `expectedUserAmountOut` | recipient 实际到账 | 差额 |
| ---: | ---: | ---: | ---: |
| `0.0001` | `25.248732996297951298` | `24.491271006409012760` | `3.00%` |
| `0.001` | `252.485399946718372004` | `244.910837948316820844` | `3.00%` |
| `0.01` | `2524.661014068204105822` | `2448.921183646157982648` | `3.00%` |

`299 bps` 全部失败，`300 bps` 成功且只高于 minimum `1 wei`，证明税前 expected 不能代替税后保护。

Exact Output：

| 目标到账 | `requiredAmountIn` | `maximumAmountIn`（310 bps） | Executor 输出 |
| ---: | ---: | ---: | ---: |
| `25` | `0.000097606097528727 BNB` | `0.000100631886552118 BNB` | `25.001749352860406372` |
| `250` | `0.000976068310103849 BNB` | `0.001006326427717069 BNB` | `250.017435286012682033` |
| `2500` | `0.009761416643332122 BNB` | `0.010064020559275418 BNB` | `2500.168528616293092781` |

309 bps 虽 `ok=true` 仍以 `InsufficientOutput()` 失败，310 bps 成功；普通 BNB/USDT Exact Output 则按
requiredAmountIn 成交并退回多余 BNB。

### 14.4 Unified V3 作为 TokenPriceLens 数据源

2026-08-22 使用两个公开 BSC RPC 在固定区块 `117430707` 完成只读交叉验证，未签名、未广播：

- QuoteFacade、Executor、测试调用合约、WBNB、BNB/USD Feed 和全部样本 runtime 在两 RPC 一致；
- 使用约 10 USD 的 WBNB 探针和合约身份 payer/recipient，USDT、普通 RouteFi、动态税、输出税四个样本的
  `quoteBestExactInputV2` 均成功，返回 1～3 个 plan，首选 route 的端点、1～3 legs 和 hash 完整；
- V3 `mainRoute` 覆盖本次样本所需的 V2、V3、Infinity、Uniswap V4 protocolType，逐腿读取池状态计算 spot
  在两 RPC 逐值一致；USDT spot 约 1.00034 USD，普通样本约 0.12962 USD；
- 动态税样本的 quote-implied 价格约 0.00009493 USD，而 route spot 约 0.00006105 USD，相差约 35.7%，
  证明价格 Lens 不能直接用 `expectedUserAmountOut` 代替零冲击现价；
- 三个活动内盘样本走普通 best quote 均返回 `NO_EXECUTABLE_ROUTE`，仍需平台状态 reader；
- 当前项目 child fixture 走 WithChildHints 返回 `CHILD_ROUTER_UNAPPROVED`，尚缺 V3 已批准 fixture；
- 通过 state override 执行 1,077-byte 最小 Lens Probe，证明“Lens 普通 CALL QuoteFacade、外层 eth_call”
  可行；单项内层 gas 约为 9.5M、12.6M、15.5M 和最高 56.6M；
- 四个混合样本在一个 Lens 调用内累计约 89.3M gas；同区块一处 RPC 成功而另一处 RPC 因 gas cap
  `Transaction creation failed`。重复 7/20 次 USDT 时，后续项还可能因剩余 gas 返回
  `NO_EXECUTABLE_ROUTE`；高搜索成本普通样本在同区块、不同 RPC 默认 gas 预算下的首选 expected 也出现
  约 0.0035% 差异。当前 BSC 最新块 gasLimit 同期为 55M。

结论：Unified V3 满足“普通 RouteFi 单 token 路由发现 + route spot 数据”的功能需求，但不满足“一个
TokenPriceLens 调用批量完成最多 20 个 Unified V3 搜索”的稳定性需求，也不能单独覆盖内盘和尚未验收的
child。最终采用单 token RouteFi Lens + 前端 JSON-RPC Batch，以及独立 internal readers；任何单项失败只
返回该项不可用，不阻断 Swap。

## 15. 文档维护

讨论阶段只维护本计划和 `docs/README.md` 入口，不把未实现能力写入当前生产状态。

实施完成并通过验收后：

- 更新 `project-rules.md`，以 V3 request/bundle 替代 BSC V1/独立内盘/child 执行规则；
- 更新 `project-status.md` 的 BSC 能力、辅助合约和生产验收；
- 更新 `routefi-onchain-integration.md`、`frontend-reuse-guide.md` 和运行时边界；
- 将仍有查询价值的 V1/独立聚合资料收敛到 references；
- 删除本计划，由 Git 历史保留过程，稳定结论进入当前规则和专项规范。
