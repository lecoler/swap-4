# BSC Unified V3 询价、交易与 Handler 全量升级计划

更新时间：2026-08-22

状态：讨论稿；已确认总体接管范围，剩余产品与协议细节须逐项确认后才能进入实现。

本文不是 `docs/tmp/README-START-HERE.md` 的照搬实现。`docs/tmp/` 只提供新合约能力、ABI、
错误和部署事实；最终前端行为、缓存、Handler、回退及验收规则以本计划逐项确认后的结论为准。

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

## 1. 已确认目标

首轮只升级 BSC Mainnet（Chain ID `56`）。BSC 验证和稳定运行完成后，其他 EVM 链再按各链
独立计划陆续迁移，不在本轮提前修改其他链的 RouteFi ABI、Profile、缓存或交易行为。

本轮 BSC Unified V3 必须完整接管以下三类询价与交易：

1. 普通 RouteFi；
2. FourMeme、OpenFour、Flap、Cheese 内盘聚合；
3. 当前 `evm-v2-child` 子母币路由。

BSC Handler 同步重新开发，不要求新 QuoteFacade/Executor 兼容当前 Handler 固化的 V1 selector。
新 Handler 的前端 ABI、价格、测税和部署门禁属于本计划组成部分，不能把旧 Handler 地址直接配给
V3 依赖后继续使用。

本轮目标不是合并三个 UI SwapMode。现有模式识别、选币约束、交易详情、税率来源和内盘平台语义
继续保留；统一的是底层询价、bundle、Executor、approval spender 和提交协议。

已确认内盘产品边界：FourMeme、OpenFour、Flap、Cheese 的交易全部只走 Unified V3 内盘聚合；
不在聚合询价或执行失败后回退各平台官方直连；内盘只支持 Exact Input，页面下方的到账数量输入框
必须禁止用户输入，仅用于展示报价结果。

## 2. 已核验的合约事实

下列地址均为用户资料提供，并已于 2026-08-22 在 BSC Mainnet 使用两个公开 RPC 只读核验：

| 角色 | 地址 | 核验结论 |
| --- | --- | --- |
| Unified V3 QuoteFacade | `0xEf35E793eb70Fa95BB0e88712f0D39f450e18452` | EIP-55 正确；runtime 非空；标准 EIP-1967 implementation/admin/beacon 槽为空 |
| Unified V3 Executor / approval spender | `0xabCE82130773bA7D0329C8c59ed36C92c390577E` | EIP-55 正确；runtime 非空；标准 EIP-1967 槽为空；`paused=false` |

只读核验还确认：

- QuoteFacade runtime 为 5,078 bytes，codehash 为
  `0x99cb8138d9dc86af75459952ab03c63f21ef4056ce79f1187a63f883eafc0b05`；
- Executor runtime 为 9,347 bytes，codehash 为
  `0x74416d68e0c094c459167414c79e0808317531273534de6b45398b2c1f78fa73`；
- Executor 当前 `MIN_ATTEMPT_GAS=350000`、`MAX_ATTEMPT_GAS=8000000`、
  `RESERVED_FALLBACK_GAS=250000`；
- BNB/USDT 双方向 Exact Input、Exact Output 在两个 RPC 均成功返回三份固定方案；
- BNB 输入的 `swapExactInputWithBundle` 和 `swapExactOutputWithBundle` 已使用完整
  `from/to/data/value` 通过双 RPC `eth_call`，没有签名、广播或链上写入；
- 开放交易
  `0x1b84bf994ed7fb9e3f5d508f9a96d6b7cbf9343153596a6847dd6a3165ef6386`
  receipt 成功，区块号为 `117239803`。

这些结论只证明当前地址和已测普通样本可读、可执行，不替代子母币、四个内盘、税币、fallback plan、
自定义 recipient 和真实钱包矩阵验收。地址、runtime 或配置 hash 发生变化时必须重新执行同等核验，
不能沿用本节快照。

## 3. 非目标与安全边界

本轮不做：

- 不修改 Base、Ethereum、Arbitrum One、PGP、X Layer、Robinhood 的现有 RouteFi 实现；
- 不引入后端报价、签名服务、私钥托管或生产管理接口；
- 不增加新框架或依赖，继续使用 Preact、TypeScript、Vite 和 viem；
- 不重写 Swap 页面、CTA、交易详情、通知、历史和钱包状态机；
- 不把完整 bundle、calldata、deadline、allowance 或可执行保护值写入 IndexedDB/localStorage；
- 不在 QuoteFacade、Executor、新 Handler 未完成部署门禁前执行真实签名交易；
- 不在用户未逐次明确确认时部署、充值、授权、签名或广播。

新旧 Quote/Executor 的 request、route、bundle 和 calldata 不能在同一笔交易中混用。已确认：普通
RouteFi、内盘和 child 任一 V3 报价、预执行或链上执行失败后，均不自动回退旧 V1、旧 Router 或平台
官方直连，直接展示解码后的错误信息。用户修正条件或主动重试时必须重新报价；生产回滚只能作为
完整 BSC Profile 的人工版本级原子切换执行。

## 4. 总体架构

### 4.1 链级协议分流

现有七链 RouteFi V1 共用类型和 ABI，不能为 BSC V3 全局替换。应在链级 Feature Profile 声明交易
协议版本，例如：

```text
routefi-v1
bsc-unified-v3
```

BSC V3 Profile 至少包含：

- `quoteFacade`；
- `executor`；
- `approvalSpender`；
- `abiVersion`；
- `configVersion/cacheSchemaVersion`；
- `attemptGasLimit`；
- 普通、child hints、explicit internal 和 Exact Output 能力开关。

`attemptGasLimit=8000000` 是 Executor 内部每个 plan 的尝试上限，不是钱包交易 `gasLimit`。
前端仍必须对最终相同的 `from/to/data/value` 执行 `eth_estimateGas`，再复用项目统一的 20% 上浮。

其他链 Profile 继续加载 V1 adapter。BSC V3 模块必须留在 BSC 动态业务闭包，不能进入 App、其他链
Profile 或首屏静态依赖。

### 4.2 统一执行提供方，保留业务模式

建议新增稳定执行标识：

```text
routefi-bsc-unified-v3
```

它与现有 `sourceId`/SwapMode 分离：

| 当前业务模式 | V3 询价入口 | V3 交易入口 |
| --- | --- | --- |
| 普通 RouteFi Exact Input | `quoteBestExactInputV2` | `swapExactInputWithBundle` |
| 普通 RouteFi Exact Output | `quoteBestExactOutputV3` | `swapExactOutputWithBundle` |
| `evm-v2-child` Exact Input | `quoteBestExactInputV2WithChildHints` | `swapExactInputWithBundle` |
| `evm-v2-child` Exact Output | `quoteBestExactOutputV3WithChildHints` | `swapExactOutputWithBundle` |
| 已识别内盘 Exact Input | `quoteExplicitExactInputV2` | `swapExactInputWithBundle` |
| 内盘 Exact Output | 禁止；内盘模式只允许 Exact Input，下方到账数量输入框不可编辑 |

普通 RouteFi、内盘和 child 仍可保留各自的 `sourceId`、详情模型和错误提示，但 raw quote 必须统一保存
V3 request、bundle、调用方法、配置身份和执行提供方。FinalQuote 根据执行提供方进入唯一 V3 构建器，
不能再分别生成旧 RouteFi、内盘 Executor 或 child Router calldata。

### 4.3 建议目录边界

建议新增：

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

现有 mode/orchestration 只负责选择应调用的 V3 报价方法和准备 child hints/explicit internal route，
不得在页面或 hooks 中复制 ABI 编码、bundle 校验和 value 规则。

完整 ABI 使用静态 TypeScript 常量或经过验证的 JSON 导入，禁止在浏览器运行时 `parseAbi`。首屏和错误
解释仍遵守延迟加载边界，完整错误字典只能进入失败分支。

## 5. V3 请求与可执行快照

### 5.1 request 构造

Exact Input request：

```text
tokenIn + tokenOut + amountIn + payer + recipient + slippageBps
```

Exact Output request：

```text
tokenIn + tokenOut + amountOut + payer + recipient + slippageBps
```

当前 V1 中 recipient 只进入 FinalQuote；BSC V3 必须改为询价身份的一部分。以下任一变化都必须废弃
整份 request + bundle 并重新报价：

- chain、QuoteFacade、Executor 或 ABI/config version；
- tokenIn/tokenOut、quote side 或用户主动金额；
- payer/account 或 recipient；
- slippage；
- token-list revision、child hints 或内盘 capability/config；
- bundle block window、deadline 或配置 hash 失效。

未连接钱包时没有可执行 payer/recipient。2026-08-22 已在固定区块 `117391190` 使用两个公开 BSC RPC
验证 `0.001 BNB -> USDT` Exact Input：当 payer 和 recipient 都传完整零地址
`0x0000000000000000000000000000000000000000` 时，QuoteFacade 调用本身不 revert，但返回
`ok=false`、`reason=BAD_REQUEST`、空 plans、零保护值和零 bundleHash；同区块使用非零地址的对照请求
则在两个 RPC 都返回 `ok=true` 和三份 plans。因此零地址不能用于未连接钱包时的 V3 报价身份，结果也
不是单一 RPC 节点异常。

已确认：未连接钱包时不进行任何 BSC V3 询价，不使用零地址、固定非零占位地址或历史 bundle 展示
display-only 报价；到账区域显示连接钱包提示，提交 CTA 保持连接钱包语义。钱包断开后必须立即废弃
内存中的 request、bundle 和可执行快照；钱包连接或账户改变后，使用真实 payer/recipient 发起全新询价。

### 5.2 bundle 验证

`ok=true` 不能单独代表可执行。进入 Preview/FinalQuote 前至少校验：

- plans 非空且不超过合约支持上限；
- request 与当前渲染身份完全一致；
- bundleHash、planHash、routeHash 均为非零有效 bytes32；
- `validAfterBlock <= validUntilBlock`，跨度不超过合约允许范围；
- deadline 尚未到期；
- Exact Input 的 `minimumUserAmountOut > 0`；
- Exact Output 的 `requestedAmountOut` 与 request 一致，`maximumAmountIn > 0`；
- 每个 plan 的 route 连续、端点正确、plan 输出/输入边界有效；
- child/internal 返回必须与本次 hints 或 explicit route capability 一致。

只读样本显示新 bundle 的 `validAfterBlock` 可能是报价区块的下一块。FinalQuote readiness 必须等待当前
可靠 RPC block number 已达到 `validAfterBlock`；未开始不能向用户暴露为普通合约失败，也不能原样循环
重报。到达 `validUntilBlock` 或 deadline 后立即废弃并重新报价。

### 5.3 executable identity

建议 V3 executable identity 至少包含：

```text
chainId
executionProvider
quoteFacade
executor
abiVersion/configVersion
quoteMethod
tokenIn/tokenOut
quoteSide/amount
payer/recipient
slippageBps
tokenListVersion
childHintsHash/internalCapabilityRevision
bundleHash
validAfterBlock/validUntilBlock/deadline
```

晚到结果必须按 current quote key、最新请求 revision 和 executable identity 三重校验，禁止 A→B→A、
切账户、切 recipient 或切配置后的旧 bundle 写回。

## 6. 三类询价接管

### 6.1 普通 RouteFi

V3 不提供当前前端依赖的 `quoteRouteExactInput/quoteRouteExactOutput`。BSC 普通报价不能继续使用“低频
发现 Route + 高频固定 Route 刷新”实现，需改为 bundle 生命周期：

1. 当前上下文首次有效金额立即请求 best bundle；
2. 金额、账户、recipient、滑点或配置改变时重新请求；
3. 上下文不变时按最终确认的刷新策略更新 bundle；
4. 旧 bundle 可在仍 live 时作为 last-known-good 展示，但不能跨身份生成新交易；
5. transport failure 可保留当前仍 live bundle，确定性配置/业务失效必须清除。

新 `quoteBest*` 搜索成本和 RPC Gas cap 尚未完成全矩阵测量，因此高频刷新间隔不能直接照搬 V1 的
固定 Route 1.5 秒周期；需要在只读压测后确定。

### 6.2 `evm-v2-child`

Token List 的 `v2Routing.routerAddress` 与 `additionalBaseAddresses` 继续是前端配置事实源，但不再调用
独立 V2 Routing Handler 生成 path，也不再向 Router 授权或直接发送 Router calldata。

前端将当前 child token 配置规范化为：

```text
childToken
router
baseTokens
```

并调用 WithChildHints 方法。必须继续执行：

- EIP-55、非零地址、同链和去重校验；
- 排除端点、Native sentinel 和重复 base；
- token-list revision 与 hint hash 绑定；
- Router/Factory/WBNB 由 V3 合约白名单复核；
- `BAD_CHILD_HINT`、`CHILD_HINT_BUDGET`、`CHILD_ROUTER_UNAPPROVED`、
  `CHILD_PAIR_MISSING`、`NO_CHILD_ROUTE` 分别映射，不能统一显示“无流动性”。

现有 `evm-v2-child` 的 UI mode、pair policy、价格展示和详情可以保留，执行保护必须改用 bundle 返回值，
不得继续叠加旧 V2 Handler 私有的额外 100 BPS，除非后续通过新合约语义单独确认。

### 6.3 内盘聚合

FourMeme、OpenFour、Flap、Cheese 的识别、实际募集币、方向、税率读取、平台详情和 pair selector 继续
复用现有实现。识别成功后由前端构造 V3 认可的 explicit route，再调用
`quoteExplicitExactInputV2`。

进入实现前，合约资料必须补全并用真实样本确认：

- 四个平台当前 V3 venueKey；
- V3 internal adapter 地址和 runtime/codehash；
- 每个平台 adapterData 编码；
- explicit route 的 routeHash 计算规范，或由新合约提供可信 hash/构造入口；
- Native/WBNB 边界、pool 字段和 poolHops 规则；
- FourMeme V2 用户直拉限制是否已由统一 Executor 完整处理；
- V3 是否保证所有 ERC-20 输入只需授权统一 Executor。

在这些事实缺失时，禁止调用旧内盘 QuoteEngine 的 `hashRoute` 后把结果拼进 V3 bundle，避免混用
不同配置域。

内盘只允许 Exact Input。进入任一内盘模式时，页面下方的到账数量输入框必须为只读/禁用状态，不能
通过编辑到账数量触发 Exact Output；若用户从其他模式携带了 Exact Output 编辑状态，切入内盘时必须
切回上方支付数量驱动的 Exact Input，并清除不兼容的到账输入状态。兑换方向翻转后仍由新的上方支付
数量驱动 Exact Input。

FourMeme、OpenFour、Flap、Cheese 全部只走 Unified V3 内盘聚合。聚合询价失败、`ok=false`、bundle
失效或执行失败时均不得自动改走平台官方直连；前端也不得为 bundle 额外拼接官方 fallback。若 V3
bundle 自身包含多个固定 plans，仍按 V3 Executor 的合约语义依次尝试，这不属于官方直连 fallback。

## 7. 保护值、授权与 FinalQuote

### 7.1 展示和提交边界

Exact Input：

- 税前预估到账：首选 plan 的 `expectedUserAmountOut`；
- 最少到账：`bundle.minimumUserAmountOut`；
- required input/allowance：`request.amountIn`；
- 提交 `userMinOut=bundle.minimumUserAmountOut`。

已确认 `expectedUserAmountOut` 是税前预估值，不是 recipient 的税后实际到账。页面如直接展示该字段，
必须按税前预估口径标识；不得把它解释为已包含买入税、卖出税、转账税或账户动态税。税后实际到账
估算和税币风控继续由第 9 节待确认的独立能力负责。

Exact Output：

- 预计到账与最少到账：`request.amountOut`；
- 预估支付：首选 plan 的 `requiredAmountIn`；
- 最多支付、Native value 和 required allowance：`bundle.maximumAmountIn`；
- 提交 `userMaxAmountIn=bundle.maximumAmountIn`。

前端不得按旧 RouteFi、内盘或 child 公式二次修改已经绑定 bundle 的上下限。现有 FST 额外 1000 BPS、
V2 Child 额外 100 BPS、税币 Exact Output 转 Exact Input 等兼容逻辑必须逐项重新确认，不能自动继承。

### 7.2 统一 spender

V3 接管的三类路径统一使用已验证 Executor
`0xabCE82130773bA7D0329C8c59ed36C92c390577E` 作为 approval spender 和交易 target。

- ERC-20 Exact Input 按 `request.amountIn` 判断 allowance；
- ERC-20 Exact Output 按 `bundle.maximumAmountIn` 判断 allowance；
- 精准/无限授权、USDT-like reset、allowance snapshot、receipt 后强制复查和 EIP-5792 能力继续复用；
- BNB 输入不授权；
- 新旧 spender allowance 不可互换。

已确认：旧 RouteFi Executor、旧内盘聚合 Executor、child Router 和官方内盘 spender 继续作为历史
“仅撤销”角色显示在授权管理中，供用户主动检查并撤销遗留 allowance；它们不得再用于新授权或新交易。
升级不得自动发送撤销交易，撤销仍需用户逐笔明确确认。

### 7.3 value 与 Gas

| 场景 | transaction value |
| --- | --- |
| Exact Input + BNB 输入 | `request.amountIn` |
| Exact Input + ERC-20 输入 | `0` |
| Exact Output + BNB 输入 | `bundle.maximumAmountIn` |
| Exact Output + ERC-20 输入 | `0` |

编码后必须使用最终完全相同的 `from/to/data/value` 执行 Gas 预估。`attemptGasLimit` 固定传入合约允许的
8,000,000，但钱包 `gasLimit` 只能来自 `eth_estimateGas` 及共享上浮策略。GasCap、超时、429、网络、
空响应和确定性 revert 继续按现有策略区分。

## 8. BSC 新 Handler

新 Handler 与前端 V3 必须作为同一迁移版本设计、部署和验收，但仍保持独立合约、独立地址和独立
安全门禁。

建议尽量保留前端已经稳定使用的顶层能力语义：

- 科学计数 Token/USD 现价 V2；
- pool kind 识别；
- 买/卖/转账税 evidence；
- owner、提款、funded 样本和只读安全 Harness；
- 价格失败不阻断用户 Swap。

但内部 RouteFi 交互必须重写为 V3 request/bundle，不能继续调用 V1 selector。新 Handler ABI 需在实现
前单独确认，至少解决：

1. 现价是否由 Handler 调用 QuoteFacade 的 V3 best quote，payer/recipient 使用何种稳定身份；
2. route-aware 测税如何传递或生成 V3 bundle；
3. Handler 测税和浏览器账户实际到账模拟的职责边界；
4. FourMeme/OpenFour/Flap/Cheese 内盘税率继续由协议 ABI读取，还是部分交给 V3 模拟；
5. child hints Token/USD 价格是否仍保留独立价格能力；
6. QuoteFacade、Executor、Registry 等地址继续由前端传入还是由部署配置绑定；
7. 新 ABI、Handler schema、cache key 和部署地址如何原子切换。

新 Handler 未完成 checksum、runtime/codehash、owner、非代理、依赖、价格、测税、funded 和提款门禁前，
不得切换生产 Profile。

## 9. 账户实际到账、自动滑点与税币 Exact Output

“账户实际到账保护”不等同于“最小接收值”。`minimumUserAmountOut`/`userMinOut` 是提交给合约的最终
执行下限，实际输出低于该值时交易应回滚；账户实际到账保护是在生成该下限之前，识别 payer/recipient
相关动态税、黑白名单或其他账户级扣除，并据此调整有效滑点、重新取得可执行 bundle，或在扣除过高时
阻止交易。它最终会影响最小接收值，但本身是一层账户级探测和风控机制。

合约方已确认 `ExecutionPlanV2.expectedUserAmountOut` 是税前预估数量。因此它只能作为税前报价基线，
不能替代账户实际到账模拟，也不能据此断言 QuoteFacade 已把代币税计入报价；
`minimumUserAmountOut`/`userAmountOutMin` 则是由该报价和滑点形成的执行保护值，同样不是税后预估字段。

2026-08-22 已针对用户指定的真实动态盈利税样本做双 RPC 只读验证：payer/recipient 为
`0x489988D19a52A5a2f450F057F4ADEc9028a70edA`，卖出 BSC 代币
`0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a` 到 BNB。代币 EIP-55 正确、runtime 非空，钱包当前为
EIP-7702 delegated account，当前 delegation target 为
`0x6C35Fbcf24E57E5aa2E3AA2CA82E052499D02CF8`，两个 RPC 均确认其 runtime 非空；钱包主网持币约
`196.456284357321959367`，但对新 Executor 的 allowance 为 `0`。为避免任何主网授权，测试只在
`eth_call` 的临时 state override 中模拟 allowance，不签名、不广播、不改变主网状态。

分别以约 10%、50%、100% 持仓作为输入，并使用 1%/20% 滑点验证，两个 RPC 结果完全一致：V3 quote
均为 `ok=true`、三份 plans，Executor plan 0 均模拟成功。1% 滑点下的代表结果如下：

| 卖出数量 | QuoteFacade `expectedUserAmountOut` | Executor 实际返回 | 结果 |
| --- | --- | --- | --- |
| `19.645628435732195936` | `0.000001087313027796 BNB` | `0.000001249448750261 BNB` | 实际高于报价约 14.91% |
| `98.228142178660979683` | `0.000005429713307438 BNB` | `0.000006238958884634 BNB` | 实际高于报价约 14.90% |
| `196.456284357321959367` | `0.000010849430913429 BNB` | `0.000012463627240705 BNB` | 实际高于报价约 14.88% |

换一种口径，V3 预估值比 Executor 实际返回低约 12.95%～12.98%，与该样本约 12% 动态盈利税处于同一
量级；所有实际返回也均高于 1% 滑点 bundle 的 `minimumUserAmountOut`。按现有账户保护公式
`ceil(max(0,Q-A)×10000/Q)`，因为 `A > Q`，本样本的额外账户动态扣除为 `0 bps`，无需再扩大滑点。

但小额对照测试中，真实钱包和另一非零身份得到的数值报价相同，仅 request 绑定导致 bundleHash 不同。
因此本次结果能够证明“该钱包、该代币、卖出 BNB”样本下 V3 报价足够保守并能保护最小到账，不能单凭
这一例证明 QuoteFacade 对所有账户特有税、黑白名单和动态限制都具有通用账户级模拟能力。

同日又按相反方向验证了 BNB 买入该代币。测试固定在区块 `117396606`，输入 `0.0001`、`0.001`、
`0.01 BNB`，payer/recipient 仍为上述钱包，两个 RPC 的 QuoteFacade、执行路径和结果完全一致。报价 plan 0
采用 WBNB→USDT→目标代币路径，`behaviorFlags=7`。为避免把 Executor 的 ABI 返回值误当成钱包实际到账，
本次在一次只读 `eth_call` 中同时读取收款钱包交易前后的目标代币余额；考虑到该钱包是 EIP-7702 delegated
account，测试仅临时覆盖其 delegation target 的代码，让调用仍以原钱包身份执行，不覆盖钱包自身的
EIP-7702 delegation marker。整个过程不签名、不广播、不改变主网状态。

| BNB 输入 | QuoteFacade `expectedUserAmountOut` | `minimumUserAmountOut` | 钱包实际余额增量 |
| --- | --- | --- | --- |
| `0.0001 BNB` | `748.450508830382975950` | `731.424468158434169339` | `1071.216912107682440549` |
| `0.001 BNB` | `7481.634398300424191368` | `7194.367270836426132819` | `10708.060457050565583804` |
| `0.01 BNB` | `74769.855821693476619327` | `62125.366469081246453512` | `107014.068568430243436503` |

三档输入中，Executor 返回值均与钱包实际余额增量逐 wei 相等，故该区块、该钱包、该路径实际观察到的
输出转账税为 `0%`；用户所述约 `7%` 买入税没有在本次样本中实际触发。与此同时，QuoteFacade 预估值均
比实际到账低约 `30.14%`（反向表述为实际到账比预估高约 `43.13%`），且实际到账均高于最小接收值。
结合合约方确认的字段语义，不能再把该结果表述为 V3 报价“已经包含约 7% 买入税”：本次实际没有触发
买入税，`expectedUserAmountOut` 又明确是税前预估。约 `30.14%` 差额说明该税前报价在此路径上仍明显
低于实际成交，不能在缺少 `behaviorFlags=7` 定义时归因于代币税。前端不得因为这一例重复增加 7% 保护，
也不能据此删除通用税后到账探测；页面若展示该字段，必须明确它是税前预估。

合约方随后提出约 30% 差额可能由本地验证传入的 `slippageBps` 导致。2026-08-22 又在固定区块
`117399052`、`0.001 BNB` 输入下，对 `0`、`100`、`3000`、`5000 bps` 做了双 RPC 报价及 Executor
只读执行对照，两个 RPC 结果完全一致：

| `slippageBps` | plan 0 `expectedUserAmountOut` | plan 0 `userAmountOutMin` | bundle `minimumUserAmountOut` | Executor 返回 |
| ---: | ---: | ---: | ---: | ---: |
| `0` | `7522.927328840416398841` | `7522.927328840416398841` | `7257.703733489888234726` | `10767.160805066965815395` |
| `100` | `7522.927328840416398841` | `7447.698055552012234852` | `7185.126696154989352378` | `10767.160805066965815395` |
| `3000` | `7522.927328840416398841` | `5266.049130188291479188` | `5080.392613442921764308` | `10767.160805066965815395` |
| `5000` | `7522.927328840416398841` | `3761.463664420208199420` | `3628.851866744944117363` | `10767.160805066965815395` |

因此该说法与当前主网返回不符：原验证传入的是 `100 bps`（1%），不是 30%；改变 `slippageBps` 只会
按比例改变每条 plan 的 `userAmountOutMin` 和 bundle 的 `minimumUserAmountOut`，不会改变 plan 0 的
`expectedUserAmountOut`，也不会改变本次 plan 0 的 Executor 返回。即使 `slippageBps=0`，预估值仍比
执行返回低约 `30.13%`。约 30% 差额不是前端传入滑点造成的，需要合约方从预估值计算、税币探测或
`behaviorFlags=7` 的内部逻辑继续定位。

为排除普通 RouteFi 报价普遍存在同类偏差，2026-08-22 又使用同一 payer/recipient，在固定区块
`117400646` 对 BNB→BSC USDT 做双 RPC 对照。QuoteFacade、Executor 和 USDT runtime 均非空且两个 RPC
的 codehash、报价与只读执行结果一致：

| BNB 输入 | `slippageBps` | plan 0 `expectedUserAmountOut` | Executor 返回 | 差额 |
| ---: | ---: | ---: | ---: | ---: |
| `0.0001` | `0` / `100` | `0.070114162050259014 USDT` | `0.070114162050259014 USDT` | `0%` |
| `0.001` | `0` / `100` | `0.701051349534958410 USDT` | `0.701051349534958410 USDT` | `0%` |
| `0.01` | `0` / `100` | `7.009741975705528445 USDT` | `7.009741975705528445 USDT` | `0%` |

三档输入下 `expectedUserAmountOut` 与 plan 0 Executor 返回逐 wei 相等，`0` 与 `100 bps` 也不改变预估
或执行返回，只改变最小接收字段。因此普通 BNB→USDT 不存在约 30% 偏差；前述偏差集中在目标税币路径，
进一步说明它不是前端统一传入 `slippageBps` 所造成的全局报价现象。`0.0001 BNB` 样本的 plan 0 同样
返回 `behaviorFlags=7` 但差额仍为 `0%`，所以也不能仅凭 flag 数值解释约 30% 差额。

同日继续用相同 payer/recipient 验证 BNB→`0xC6Bff31BbFa84d3c05AD61D8Ec47bE8B31517777`。
该地址 EIP-55 正确，runtime 是 45 字节 EIP-1167 minimal proxy，implementation 为
`0x024f18294970B5c76c0691b87f138A0317156422`；两个 RPC 均确认 proxy 与 implementation runtime
非空且 codehash 一致。固定区块 `117401283` 的双 RPC 结果如下：

| BNB 输入 | plan 0 `expectedUserAmountOut` | Executor 返回 | 相对预估短少 |
| ---: | ---: | ---: | ---: |
| `0.0001` | `25.248732996297951298` | `24.491271006409012760` | `3.00%` |
| `0.001` | `252.485399946718372004` | `244.910837948316820844` | `3.00%` |
| `0.01` | `2524.661014068204105822` | `2448.921183646157982648` | `3.00%` |

三档金额均不存在约 30% 偏差，而是精确的 `3%` 短少。`slippageBps=299` 时三档只读执行均以
`AllPlansFailed` 回滚，底层 selector `0xbb2875c3` 对应 `InsufficientOutput()`；`slippageBps=300` 时均
成功且 Executor 返回仅比最小接收多 `1 wei`，`301` 和 `500 bps` 也成功。因此该样本的
`expectedUserAmountOut` 是扣除 3% 前的预估，至少需要 300 bps 才能覆盖本次输出扣除；如果前端默认
仅传 100 bps，报价虽为 `ok=true`，实际提交仍会全部失败。该结果需要纳入税币自动滑点/阻断矩阵，不能
仅依据 QuoteFacade `ok=true` 判断 bundle 可执行。

当前 BSC RouteFi Exact Input 会用旧 Executor、固定 Route 和 `userMinOut=1` 对实际钱包账户执行只读
模拟，计算账户相关动态扣除。V3 bundle 会绑定 request、slippage、保护值和 hash，不能假定允许把
`userMinOut` 改为 `1`。

实现前必须在以下候选中确认一种：

1. V3 提供或确认专用诊断调用，可安全读取实际到账；
2. 使用高容差的独立诊断 request + bundle 做 `eth_call`，只产出 bps，再按最终有效滑点重新取得可执行
   bundle；诊断 bundle 永不进入钱包；
3. QuoteFacade 已明确保证按 payer/recipient 模拟账户相关税，并提供可验证证据；
4. 由新 Handler 提供等价账户级能力。

在真实税币矩阵证明等价前，不得删除或宣称无损替代当前账户实际到账保护。

已确认：正税率场景直接采用 V3 Exact Output，不再转换成独立 Exact Input bundle。前端使用
`quoteBestExactOutputV3` 的完整 request + bundle，提交 `swapExactOutputWithBundle`，并把
`bundle.maximumAmountIn` 同时作为 `userMaxAmountIn` 和 BNB 输入场景的 transaction value。

2026-08-22 使用上述 3% 买入扣除代币做了固定区块 `117402771`、双 RPC 只读验证。三档目标输出在
`slippageBps=309` 时虽然报价均为 `ok=true`，执行仍以 `InsufficientOutput()` 失败；提高到 `310 bps`
后均成功：

| `request.amountOut` | plan 0 `requiredAmountIn` | `maximumAmountIn`（310 bps） | Executor 输出 |
| ---: | ---: | ---: | ---: |
| `25` | `0.000097606097528727 BNB` | `0.000100631886552118 BNB` | `25.001749352860406372` |
| `250` | `0.000976068310103849 BNB` | `0.001006326427717069 BNB` | `250.017435286012682033` |
| `2500` | `0.009761416643332122 BNB` | `0.010064020559275418 BNB` | `2500.168528616293092781` |

这证明 V3 Exact Output 的自适应重报价在最大输入足够时能够覆盖正税率并达到目标输出，但 QuoteFacade
不会因 3% 输出扣除自动把 `slippageBps` 从 300 提高到所需的 gross-up 边界。3% 输出扣除对应的输入
放大约为 `1 / (1 - 3%) - 1 = 3.0928%`，因此本样本需要向上取整到 `310 bps`；`100`、`300`、`309 bps`
均不可执行。税币路径成功时会实际用完 `maximumAmountIn`，而 BNB→USDT 对照会按 plan 0
`requiredAmountIn` 成交并退回多余 BNB。

因此“直接采用 V3 Exact Output”的前提不是原样使用用户基础滑点，而是由现有账户测税或新 Handler
先得到输入/输出税，再计算 Exact Output 有效 gross-up，使用该值重新取得最终 bundle。前端必须展示
`requiredAmountIn` 为预估支付、`maximumAmountIn` 为最多支付，并在最终相同 calldata/value 上执行只读
模拟或 Gas 预估；Quote `ok=true` 但 `InsufficientOutput` 时不得降低保护盲重试。有效 gross-up 仍必须受
80% 总滑点上限约束。

## 10. 缓存与刷新

完整 request + bundle 只允许保存在当前页面内存。禁止持久化：

- plans、planHash、bundleHash；
- minimum/maximum、deadline、block window；
- calldata、approval decision 或 Gas；
- payer/recipient 相关可执行快照。

现有 `w.swapCache.v2` 中 BSC RouteFi route、BSC 内盘聚合 route 和 V2 child path 不能生成 V3 executable。
切换时必须提升 BSC 相关缓存身份，使旧记录只可丢弃或作为严格 display-only 历史基线；不得修改其他链
V1 cache。

可继续持久化的仅限不具备执行能力的展示数据，例如经过新 schema 隔离的 QuoteRate。是否保留 BSC V3
display-only 缓存需在性能测量后决定；即使后续保留，也不得在未连接钱包时作为报价展示。首版允许从
空缓存启动以降低混用风险。

刷新策略需通过真实 RPC 压测确定：

- 首次报价、用户编辑和身份变化立即请求；
- bundle 未开始时等待 block gate；
- bundle live 期间允许 last-known-good 展示；
- 接近 `validUntilBlock/deadline` 前后台刷新；
- 页面隐藏时停止高频 best quote；
- transport failure 不把 live bundle转换成“无流动性”；
- 确定性 stale/config/bundle 错误立即清除并重报；
- 同一身份请求 single-flight，旧请求 latest-wins 丢弃。

## 11. 错误处理

错误分为三层：

1. QuoteFacade 正常返回 `ok=false + reason`；
2. Executor/模块 custom error 或字符串 revert；
3. RPC、钱包和网络基础设施错误。

必须优先使用最终 Executor ABI 解码 custom error，并按恢复动作分类：

- 重新报价：bundle/config/plan/输出变化；
- 修复参数：request、value、recipient、hints；
- 重新授权：真实 allowance 不足；
- 停止提交并上报：收费、依赖、模块或配置异常；
- 更换 RPC：超时、429、5xx、Gas cap、missing trie、空响应；
- 不自动重试：用户拒签、明确余额不足、确定性 token block 或重复广播风险。

已确认所有失败分支都不启动旧 V1、旧 child Router 或平台官方直连作为替代执行路径；Quote `ok=false`、
预执行失败和链上执行失败均直接展示对应错误信息。上面的“重新报价/修复参数/重新授权/更换 RPC”只描述
错误后的用户恢复动作，不代表静默自动回退；用户选择继续时必须基于当前 V3 Profile 重新构造有效请求。

`SEARCH_BUDGET_EXHAUSTED` 不能显示为“无流动性”；`AllPlansFailed` 也只表示固定计划执行失败，不能
推断所有市场无流动性。错误日志不得包含私钥、RPC 凭据或秘密，但开发诊断应保留 chain、阶段、
bundleHash、to、value、selector、原始错误 data、RPC marker 和时间。

## 12. 实施阶段

### 阶段 0：讨论与契约冻结

- 逐项确认本文第 16 节问题；
- 补齐 internal explicit route 与 child hints 规范；
- 冻结新 Handler ABI；
- 修正参考包状态和文件名不一致；
- 保存当前 V1 单元、E2E、RPC 时延、首笔报价和 bundle 体积基线。

### 阶段 1：V3 基础设施

- 增加链级协议版本和 BSC V3 Profile；
- 接入静态 ABI、类型、request builder、bundle validator、identity 与错误解码；
- 建立 V3 只读 client、RPC failover 和测试 mock；
- 确认 V3 模块不回流其他链及首屏。

### 阶段 2：普通 RouteFi

- Exact Input/Output 预览和 FinalQuote；
- payer/recipient、block window、deadline、value、allowance、Gas；
- quote polling、latest-wins、last-known-good 和错误恢复；
- 新旧报价只读对比，不开放生产钱包提交。

### 阶段 3：`evm-v2-child`

- Token List → child hints 投影；
- Exact Input/Output；
- 移除新执行路径对 V2 Routing Handler、Router spender 和 Router calldata 的依赖；
- 保留 mode、pair policy、详情和价格能力的必要语义。

### 阶段 4：内盘聚合

- 四平台 explicit route 构造与验证；
- Exact Input 买卖、Native/ERC-20 边界和统一 spender；
- 税率/详情/选币语义复用；
- 禁止下方到账数量输入和所有内盘 Exact Output 入口；
- 移除新路径对各平台官方直连及其失败 fallback 的依赖。

### 阶段 5：新 Handler 与税保护

- 新 Handler 合约、Harness、部署和 funded 门禁；
- 价格、pool kind、RouteFi 测税和内盘税率；
- 账户实际到账与自动滑点迁移；
- 税币直接采用 V3 Exact Output，并按输入/输出税计算有效 gross-up 后重新取得最终 bundle。

### 阶段 6：原子切换与发布验收

- 统一切换 QuoteFacade、Executor、spender、ABI、Handler、错误表和缓存身份；
- 禁止新旧执行路径运行时自动竞价或失败回退；
- 完整自动化、Control Chrome、双 RPC 和真实钱包小额矩阵；
- 用户确认后才发布，并单独观察 BSC；
- BSC 稳定后再为下一条链建立独立迁移计划。

## 13. 自动化与只读验收矩阵

至少覆盖：

### 普通 RouteFi

- BNB/ERC-20 Exact Input 买入、卖出；
- BNB/ERC-20 Exact Output 买入、卖出；
- token-to-token、Native/WBNB 边界、单 hop、多 hop、三份 fallback plan；
- fallback plan 0 失败后 plan 1/2 成功及全部失败；
- FST、V2、V3、Infinity、Uniswap V4 和混合 route。

### `evm-v2-child`

- child 为输入/输出两侧；
- Exact Input/Output；
- direct、单 Base、双 Base 路径；
- hint 缺失、超预算、Router 未授权、Pair 不存在、无 child route；
- token-list revision 和 Router 变化使旧 bundle 失效。

### 内盘

- FourMeme/OpenFour/Flap/Cheese 买入和卖出；
- BNB、WBNB、稳定币和实际募集币；
- 内盘 leg 首尾位置、唯一内盘 leg、adapterData 和 routeHash；
- 迁移/毕业、暂停、税币、受限账户和不支持 Exact Output；
- 下方到账数量输入框不可编辑，切入内盘及兑换方向翻转后始终保持 Exact Input；
- 聚合失败、bundle 失效或执行失败时不触发平台官方直连/fallback。

### 身份、授权与提交

- 未连接钱包时不调用 V3、不展示缓存报价并提示连接；连接、断开、账户切换、网络不一致；
- 默认 recipient、自定义 recipient、recipient 改变后重报；
- 精准授权、无限授权、reset、授权取消、receipt 后真实复查；
- Exact Output allowance/value 使用 maximum；
- Native refund 成功/失败；
- block window 未开始、live、过期，deadline 过期；
- Gas estimate 最终参数一致、20% 上浮、RPC fallback；
- EIP-5792 分支不得对未生效 allowance 的 swap 单独做必然失败预估。

### 错误与并发

- 所有 V3 ABI custom error selector 编解码；
- Quote reason 与 RPC transport error 分离；
- 429、超时、5xx、Gas cap、空 response、多 endpoint failover；
- latest-wins、A→B→A、切账户/recipient、迟到 bundle；
- stale routing/venue config、bundle hash/plan hash 不一致；
- 钱包拒签不自动重试或重复广播。

## 14. 构建、浏览器与真实钱包门禁

开发过程中至少持续运行相关 Vitest；阶段完成后执行：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check
pnpm run check:full
pnpm run report:bundle
pnpm run check:first-screen-runtime
```

Control Chrome 依次验证桌面、移动视口、慢 RPC、钱包拒签、账户/recipient 变化、授权后重建和错误展示。
真实 BSC RPC 只读矩阵必须在至少两个独立 endpoint 同区块或相邻区块复核。

真实签名验收必须由用户明确确认，按“小额 BNB Exact Input → 小额 ERC-20 授权/Exact Input → Exact
Output → child → 四个内盘买卖”的受控顺序执行；每一步 receipt、余额、allowance 和交易历史均确认后
再进入下一步。

## 15. 切换与回滚

生产切换必须原子包含：

- BSC protocol version；
- QuoteFacade、Executor、approval spender；
- quote/executor/error ABI；
- 新 Handler 地址、ABI 和 cache schema；
- bundle/executable/cache identity；
- approval registry 角色；
- 文档与测试期望。

回滚同样是版本级原子回滚：恢复上一版完整 BSC Profile 和 ABI，立即清空所有内存 V3 bundle、pending
FinalQuote 和 V3 allowance decision。不得把 V3 bundle交给 V1，不得只回滚地址而保留 V3 ABI，也不得
自动替用户撤销或迁移 allowance。

发布后观察至少包括：Quote `ok=false` reason 分布、RPC transport failure、Gas estimate revert、
BundleNotLive/expired、plan fallback 使用率、授权失败、Exact Input/Output 成功率和四内盘/child 分来源
成功率。生产日志继续遵守隐私与 secret 边界。

## 16. 尚待逐项确认

2026-08-22 再次按当前 Preact/viem 前端实现逐项对照最终 QuoteFacade、Executor ABI、机器配置、
错误表和 manifest。已确认五个报价 selector、两个交易 selector 均与 ABI 计算结果一致，Quote 与 Executor
使用的 Exact Input/Exact Output request、bundle tuple 也完全一致；以下内容则无法仅凭 ABI 推断，或与
当前实现存在必须先定责的差异。问题按阻塞顺序讨论，确认后把答案写回对应章节并移除“待确认”状态：

1. **税币诊断与有效滑点由谁负责？** 已测卖出动态盈利税样本的 V3 预估比执行返回低约 13%，买入
   样本的 V3 预估比钱包实际到账低约 30.14%，且所述约 7% 买入税没有实际触发；另一买入样本实际
   短少 3%，Quote `ok=true` 但基础 1% 滑点不可执行。最终是继续保留浏览器账户模拟，采用独立高容差
   诊断 bundle 后重报最终 bundle，还是由新 Handler/V3 提供专用诊断？输入税、输出税、市场滑点同时
   存在时 Exact Input 与 Exact Output 的合并公式、向上取整规则、失败阻断条件和 80% 总上限也需冻结。
2. **`behaviorFlags` 的合约定义是什么？** `expectedUserAmountOut` 已确认是税前预估值，但 ABI 仍未说明
   `behaviorFlags` 每一 bit 的含义。请提供完整 bitmask 定义，并确认前端能否据此判断直达、税币、
   受限账户或其他只读/展示行为；当前同为 `behaviorFlags=7` 的样本既有 0% 差额，也有约 30% 差额，
   前端不能自行猜测。
3. **新 Handler 的最终职责和 ABI 是什么？** 需给出完整函数、tuple、错误、地址/依赖传入方式及部署
   结构，并逐项确认 Token/USD 科学计数价格、pool kind、route-aware 买/卖/转账税、四内盘税、child
   hints 价格能力的归属。特别需要解决未连接钱包仍需展示价格、但 V3 报价拒绝零 payer/recipient 的
   身份选择；以及 QuoteFacade、Executor、Registry 是调用时传入、部署时绑定，还是由可验证 Registry
   获取。若一个 Handler 无法满足 EIP-170，是否允许拆分价格/测税合约也需先确定。
4. **V3 的收费模式如何映射当前前端？** 当前 RouteFi request/cache/details 明确携带 `feeMode` 和
   `feeConfigVersion`，而 V3 两类 request 均没有 `feeMode`；plan 仅返回 `feeAnchor`、`feeSettlement`、
   `sourceFeeAmount`、`expectedSettledFee`、`feeAmountOutMin`。需明确 V3 如何决定 FROM_INPUT、FROM_OUTPUT
   或转换收费，各字段的 token/decimals 与展示含义，以及普通、child、内盘和 fallback plan 应使用哪份
   手续费数据；否则无法稳定迁移报价 identity、详情和手续费显示。
5. **配置身份和生产门禁如何读取？** Quote ABI 暴露 `currentExecutionConfigHash()` 与
   `currentExactOutputExecutionConfigHash()`，bundle 另带 `routingConfigVersion`、`venueConfigHash`，但资料
   没说明四者的对应关系、刷新时机和失效条件。请提供应进入 Profile/cache/executable identity 的最终
   字段、轮询/事件策略，以及 Executor authorization Registry、Venue/TokenSafety 等关键依赖的地址和
   只读门禁方法；前端不能只依赖资料文件中的 `authorized=true` 快照。
6. **bundle 时间窗的精确边界和刷新策略是什么？** 需确认 `validAfterBlock`、`validUntilBlock` 是闭区间
   还是半开区间，deadline 与区块窗谁优先，以及刚到 `validUntilBlock` 是否仍可提交。普通 best quote 在
   金额不变时的刷新间隔、临近过期提前块数/秒数、页面后台恢复策略和 RPC block skew 容差也需给出；
   不能直接继承当前固定 Route 的高频刷新。
7. **最终预执行与授权流程采用什么门禁？** 当前项目普通提交主要依赖最终相同
   `from/to/data/value` 的 `eth_estimateGas`，但税币测试已证明 Quote `ok=true` 不等于可执行。需确认每次
   V3 提交是否额外强制一次 `eth_call`/`simulateContract`，失败时如何分类；顺序授权 receipt 后是否必须
   丢弃旧 bundle 并重报；EIP-5792 的 approve+swap 原子批次因预估时 allowance 尚未生效，是否继续允许
   跳过 swap 单独预估，以及钱包排队期间 bundle 过期如何处理。
8. **多 plan 的排序和总保护值是否为合约稳定不变量？** 请确认 `plans[0]` 永远是首选最优方案，Exact
   Input 的 `minimumUserAmountOut` 是否等于所有可尝试 plan 的最低 `userAmountOutMin`，Exact Output 的
   `maximumAmountIn` 是否等于所有 plan 的最高 `maxAmountIn`，以及 fallback 顺序是否必须原样保留。
   这些关系决定 UI 显示、allowance、BNB value 和本地响应校验，不能只根据当前样本推断。
9. **child hints 的最终约束是什么？** 当前项目由 common tokens 与 `additionalBaseAddresses` 合并且没有
   候选硬上限；V3 ABI 接收 hints 数组并可能同时覆盖输入、输出两侧 child。需明确 hint 数量、每个
   `baseTokens` 数量、两侧 child 的顺序/去重、是否排除 WBNB/端点、Router/Factory/WBNB 白名单规则和
   `CHILD_HINT_BUDGET` 的具体阈值；旧路径额外 100 BPS 是否彻底删除也需最终确认。
10. **四内盘 explicit route 如何可信构造？** 需提供 FourMeme、OpenFour、Flap、Cheese 各自最终
    `venueKey`、adapter 地址与 runtime/codehash、`protocolType`、`pool`、`fee`、`adapterData`、
    `poolHops` 和 `routeHash` 规范，并确认前端只构造一个内盘 leg，还是还需拼普通 DEX/Native bridge
    legs。还需确认毕业/迁移币应返回普通 best quote 还是确定性内盘错误；在规范到齐前不能复用旧
    QuoteEngine 的 `hashRoute`。
11. **Quote reason 和 Executor error 的最终机器映射在哪里？** `RouteFiErrorCatalog.zh-CN.json` 没有
    `BAD_REQUEST`、`NO_EXECUTABLE_ROUTE`、`SEARCH_BUDGET_EXHAUSTED` 及 child reason，现仅在 Markdown
    中列出部分值。请提供完整 `bytes32 reason -> 文案 -> 恢复动作` 的机器表，并确认未知 reason、
    `AllPlansFailed(lastFailureSelector,lastFailureHash)` 以及字符串 revert 的上报/展示规则。
12. **成交回执如何进入历史和监控？** 交易调用的 Solidity return values 无法从普通 receipt 直接读取，
    Executor ABI 已提供 `ExecutionPlanSucceeded/Failed`。需确认前端是否必须解码成功事件，以
    事件中的 `planIndex`、实际 `amountIn/amountOut` 回填交易历史和执行价，并用失败事件统计 fallback；同时
    明确事件缺失、重复或未知 planHash 时是否把 receipt 视为异常。
13. **payer、recipient 与 Native 退款的账户约束是什么？** 需确认前端是否必须强制
    `request.payer == msg.sender == 当前钱包`、自定义 recipient 支持范围、Exact Output 多余 BNB 最终退给
    payer 还是 msg.sender，以及 EIP-7702/智能合约钱包拒收退款时的产品处理；这些规则关系到
    `BAD_REQUEST`、`BAD_RECIPIENT_DELTA` 和 `NativeRefundFailed`，ABI 本身没有说明。
14. **最终资料包需先消除两处一致性问题。** manifest 声明的 START_HERE 路径
    `bsc-v1-567636-to-unified-v3-frontend-migration-zh-CN.md` 在目录中不存在；现有
    `README-START-HERE.md` 内容 hash 与 manifest 记录相同，应确认只是重命名还是缺包。另外错误说明首行
    仍标为 `DARK_DEPLOYED_CANARY_PASS_PAUSED`，但机器配置和 README 标为生产已启用、未暂停；请合约方
    发布状态一致、hash 可复核的最终包后再冻结实现基线。

## 17. 文档维护

讨论阶段只维护本计划和 `docs/README.md` 入口，不把未实现能力写成当前生产状态。

实施完成并通过验收后：

- 更新 `project-rules.md`，用 V3 request/bundle 规则替代失效的 BSC V1/独立聚合/child 执行规则；
- 更新 `project-status.md` 的 BSC 能力、Handler 和生产验收结论；
- 更新 `routefi-onchain-integration.md`、`frontend-reuse-guide.md` 和运行时边界；
- 将仍有查询价值的 V1/独立聚合资料移动或收敛到 references/，不得继续作为当前实现说明；
- 删除本计划，由 Git 历史保留实施过程，稳定结论归入当前规则和专项规范。
