# EVM RouteFi 账户动态税与实际到账保护开发计划

更新时间：2026-08-15

状态：首期前端实现、自动化验证、本地生产构建及 BSC 本地真实网页只读样本已通过；生产发布验收、
授权后重验和后续逐链扩展待执行。本次未修改合约、ABI 或生产地址配置。

首期范围：先在 BSC Mainnet（Chain ID `56`）完成 RouteFi Exact Input，实现保持现有
EVM RouteFi runtime 共享；BSC 验收稳定后再按 chain、SwapExecutor 与 Route-family 只读能力
逐步启用。Solana、内盘、
`evm-v2-child`、流动性和 RouteFi Exact Output 不纳入首期。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../manual-verification/README.md`](../manual-verification/README.md)

## 0. 结论

2026-08-14 已按当前代码完成复用审计。总体方案可实施，但原草案的代码落点存在重复建设和
现有规则冲突，必须按本文修正版执行：

1. 不新建 allowance 读取、缓存、授权 pending 或 receipt 状态机，完整复用现有
   `SwapAllowanceSnapshot`、readiness、授权 UI 和授权后强制复查链路。
2. 不新建第二套页面调度器或独立的 `use-account-aware-output-effect`；账户模拟作为现有
   `useSwapRefreshEffect` / `swap-refresh-runtime` 的一个 readiness 阶段运行。
3. 报价使用的 seed slippage 与模拟后生效的 auto slippage 必须分离，否则当前 Route key、
   quote key 和 selection orchestrator 会形成“滑点变化 → 重报价 → 再模拟”的反馈循环。
4. allowance 不足时，当前 Gas Saving 的 `[approve, swap]` 原子批次不能复用，因为批准前的
   `eth_call` 必然看不到批次内尚未生效的 allowance；此场景只复用现有分步授权流程。
5. 账户模拟产生的是 UI/基础自动滑点，最终 calldata 仍经过现有 RouteFi submit policy；尤其
   `FST_SWAP` 的现有执行专用 `+1000 bps` 不得在新模块中复制、遗漏或再次叠加。

除“构造最终 Swap 的只读调用”和“由 Q/A 推导 bps”之外，报价、Route 缓存、RPC fallback、
授权、余额、提交会话、FinalQuote、CTA、Gas 预估、错误解析和交易跟踪都已有可复用实现。

本计划不识别、反编译或维护每种代币的动态税公式，也不把账户动态税计算放进当前
Handler。统一解法是：在用户输入金额、固定 Route、余额和 allowance 已准备好后，用当前
连接钱包作为 `from`，对最终 `SwapExecutor.swapExactInputWithRoute` 执行一次只读
`eth_call`。调用使用实际交易参数，但把诊断性 `userMinOut` 设为 `1`，直接取得该账户在
当前链上状态下的模拟实际到账 `A`。

只读模拟成功后只产出新的“账户模拟自动滑点”，不直接产出或覆盖 `amountOutMin`。最终
最小接收仍严格复用项目现有 Exact Input 统一公式。计算关系为：

```text
Q = 当前固定 Route 的正常报价
A = 当前钱包通过同一 SwapExecutor、同一 Route、同一金额得到的模拟实际到账
B = 市场波动缓冲，自动模式首期仍为 100 bps

账户动态扣除 bps = ceil(max(0, Q - A) × 10000 / Q)
账户模拟自动滑点 bps = 账户动态扣除 bps + B
最终有效滑点 S = 按“账户模拟 → 现有自动滑点 → 用户手动值”三级优先级选出的 bps
共享/UI 最小接收 = floor(Q × (10000 - S) / 10000)
最终 calldata 最小接收 = 继续交给现有 RouteFi submit policy
```

账户模拟结果直接更新当前运行态自动滑点 `S`；随后由现有
`computeExactInputAmountOutMin(Q, S)` 计算并展示共享最小接收。模拟模块本身不得保存
`amountOutMin`，也不得绕过现有最小接收公式直接向 calldata 注入保护值。正式 RouteFi
calldata 继续调用 `resolveRouteFiSubmissionBounds()`：普通 Route 的执行值等于共享展示值；
含 `FST_SWAP` 的 Route 按现有规则仅在最终 calldata 使用 `S + 1000 bps`，新模拟模块不得自行
处理这项执行专用缓冲。

只有用户开启“自动滑点”时才允许启动账户只读模拟。自动模式的完整优先级为：

1. 账户只读模拟成功：使用账户模拟自动滑点。
2. 账户模拟不适用或失败：回退到当前 Handler / GoPlus / Honeypot / 内盘税率组成的既有
   自动滑点逻辑。
3. 账户模拟与既有自动滑点均不可用：保持自动偏好开启，但本次使用用户已保存的手动滑点；
   交易按钮明确显示“以 XXX% 滑点执行交易”。

用户关闭自动滑点后，不启动账户模拟，也不消费历史模拟结果，直接使用用户手动滑点。

该方案可以覆盖按持仓成本、持仓时间、账户余额、卖出次数、输入金额区间、黑白名单或
接收地址动态变化的扣除逻辑，不需要事先知道这些机制的名称或公式。它反映的是模拟区块
当时的状态，不承诺下一块绝对一致，因此仍保留 1% 市场缓冲和最终
`eth_estimateGas`。

## 1. 背景与已确认样本

### 1.1 现有 Handler 的能力边界

当前 Handler 测税流程先把测试代币买到 `address(this)`，再由 Handler 自己卖出。它能稳定
测出普通买卖税和转账税，但对于依赖真实卖家账户状态的代币，得到的是 Handler 的税率，
不是用户的税率。

即使给 Handler 增加 `user` 参数，实际调用者和实际持币者仍然是 Handler，EVM 不允许其
无授权地冒充用户。让 Handler 变成正式 spender/交易入口会改变授权对象和转账路径，还可能
让税币多发生一次转账，因此不作为本计划方向。

Handler 在本方案中继续承担：

- 未连接钱包时的基础税率预览；
- 普通税币的快速买/卖/转税率展示；
- 账户模拟暂不适用时的展示候补；
- 现价、池类型和既有链级能力。

Handler 结果不再作为符合本计划触发条件时的第一自动滑点来源，但仍是账户模拟失败后的既有
自动滑点候补；它不直接决定 `amountOutMin`。共享展示值始终由统一公式根据有效滑点计算，
最终 calldata 再沿用现有 RouteFi submit policy。

### 1.2 BSC 已验证样本

已验证样本合约：
[`0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a`](https://bscscan.com/address/0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a#code)。
该地址已通过 EIP-55、BSC 非空 runtime 和 BscScan 已验证源码核对。

2026-08-14 使用当时网页连接的钱包和既有 allowance，对卖出 `100` 枚、接收 USDT 的固定
Route 进行只读验证，观测到：

```text
正常 Route 报价 Q       = 0.004017420529767761
账户模拟实际到账 A     = 0.003575482428334170
账户动态扣除（向上取整）= 11.01%
账户模拟自动滑点        = 12.01%
统一公式计算最小接收    = 0.003534928324142652
```

同一时段用 `1` 枚和当时全部余额交叉验证，账户动态扣除仍约为 `11%`，按新规则得到的账户
模拟自动滑点约为 `12%`。这只是该钱包、该金额范围和当时链上状态的验收记录，不应硬编码
为代币静态税率或回归测试固定结果。

## 2. 目标与非目标

### 2.1 首期目标

1. 对 BSC RouteFi Exact Input 中所有满足执行前置条件的代币，以当前连接账户模拟真实到账；
   不再先按 common token、自定义代币或已有税率证据分类。
2. 不配置代币白名单、函数选择器或专属计算公式即可覆盖账户动态扣除。
3. 自动模式使用模拟实际到账生成账户模拟自动滑点，再由现有统一公式与 submit policy 计算
   展示/执行 `amountOutMin`，避免重复叠加 Handler 税率或 FST 执行缓冲。
4. 金额、账户、链、Route、recipient、fee mode 或 allowance 变化后，旧结果不能提交。
5. 模拟在报价准备阶段后台执行；点击按钮不新增独立 `eth_call`。兼容执行上下文已有成功缓存时直接
   提交并静默刷新，首次模拟没有缓存时才等待已启动任务。
6. 首次授权时先完成授权并等待 receipt，再模拟实际到账，然后才开放 Swap。
7. 保留最终 `eth_estimateGas` 作为发送前的链上可执行门禁。
8. 只有自动模式启动模拟；关闭自动模式后不发起、续用或展示账户模拟结果。
9. 当前 identity 从未成功模拟时，失败明确回退既有自动滑点；既有自动来源也不可用时回退已
   保存手动值，并用 CTA 明示实际执行滑点。已有成功缓存的临时重验失败继续使用缓存。
10. 模拟失败时不把 `amountOutMin` 降为零，也不把 Handler 候补伪装成账户模拟结果。
11. 对动态扣除、市场缓冲、有效自动滑点和来源分别建模；交易详情只展示最终有效滑点与最小
    接收，内部来源和动态扣除不单独占行。
12. 不改变普通代币、内盘、V2 子币、Native Wrap 和 Liquidity 的现有执行规则。

### 2.2 首期非目标

- 不修改、升级或重新部署 Handler、QuoteEngine、SwapExecutor。
- 不引入自建报价、模拟或签名后端。
- 不解析任意代币源码，不维护动态税 ABI/公式/地址名单。
- 不在合约中按 1% 等步长循环尝试滑点。
- 不把模拟结果写入 localStorage、IndexedDB 或跨账户持久化缓存。
- 不为 allowance 使用未知 storage slot 的 state override。
- 不自动发送授权或 Swap，不改变用户签名确认边界。
- 不把 `userMinOut=1` 的诊断 calldata 暴露给任何发送交易路径。
- 不在首期为 RouteFi Exact Output 实现多次金额求解；动态税 Exact Output 继续提示用户改用
  Exact Input，不能错误复用首期快照。
- 不把本次 BSC 样本的 `12.01%` 写成固定配置。

### 2.3 现有能力复用审计

下表是实施边界，不允许为同一职责另建平行实现：

| 能力 | 当前权威实现 | 本计划处理 |
| --- | --- | --- |
| allowance 读取与快照 | `domains/wallet/allowance.ts`、`swap-allowance-snapshot.ts` | 直接消费 ready snapshot、raw allowance 与 revision；不增加一次 allowance RPC，不复制缓存 |
| spender 与 readiness identity | `page/swap-allowance-readiness.ts`、`allowance-preload-runtime.ts`、`SwapAllowanceLifecycleHost.tsx` | 复用实际 quote 中的 SwapExecutor spender、稳定 key、预载、页面恢复和安静刷新 |
| 精准/无限授权计划 | `swap-approval-mode.ts`、`approval-transaction.ts`、`final-quote.ts` | 继续由现有 approval decision 产出 reset/approve 步骤，不由模拟模块判断授权交易 |
| 授权 pending 与 receipt 恢复 | `swap-approval-submissions.ts`、`swap-routefi-submit-runtime.ts`、`swap-approval-tracking-runtime.ts` | 复用 pending 去重、receipt 等待和 `refreshSwapAllowanceFromApproveTx()`；授权成功后只触发重新 readiness，不自动代签 Swap |
| 自动滑点候补 | `page/auto-slippage.ts` | 扩展现有解析器增加账户模拟来源和 source metadata；保留 Handler → 第三方 → 内盘 → 手动值逻辑，不另建第二个 resolver |
| Exact Input 最小接收 | `domains/quotes/exact-input-min-receive.ts` | 原样复用 `computeExactInputAmountOutMin()`，禁止复制 bigint 公式 |
| RouteFi 执行边界 | `routefi/onchain/submit-policy.ts` | 原样复用 `resolveRouteFiSubmissionBounds()` 与 FST 执行专用额外缓冲 |
| SwapExecutor ABI | `routefi/onchain/abi.ts` | 复用现有 `SWAP_EXECUTOR_ABI` 编码和返回值定义，不新增重复 ABI |
| Swap calldata 构造 | `routefi/onchain/final-quote.ts` 内现有 `buildSwapTx()` | 将现有纯编码函数最小导出/抽取后同时供 FinalQuote 与只读模拟调用；模拟只替换诊断 `userMinOut=1`，不得复制整段 calldata 编码，也不得调用完整 FinalQuote 触发授权规划 |
| 公共 RPC 与节点切换 | `routefi/onchain/quote-rpc-client.ts`、`rpc-error-policy.ts`、`rpc/public-read-client.ts` | 最小扩展现有 direct-call 请求参数以支持 `account/value/gas`；复用串行 fallback、冷却和错误分类，不另写 endpoint 循环 |
| Route 与报价缓存 | `quote/routefi-route-cache.ts`、`quote/quote-cache.ts`、RouteFi quote source | 复用现有 claim、single-flight、executable quote 和缓存；账户模拟不建立第二份 Route/quote cache |
| 报价/执行 identity | `swap-submit-quote-key.ts`、`swap-async-context.ts`、`swap-allowance-snapshot.ts` 中的 `buildSwapTradeContextKey()` | quote identity 继续绑定 seed slippage；最小扩展现有 trade context key 纳入 protection source/revision/digest，不创建平行提交 identity |
| 余额门禁 | 现有 Swap `payBalance`、`balanceReady` 与 readiness precheck | 只消费同上下文余额快照；不在模拟或点击阶段新增余额读取 |
| 调度与竞态 | `use-swap-refresh-effect.ts`、`swap-refresh-runtime.ts`、`globalRefreshScheduler`、`swap-async-context.ts` | 增加一个模拟 dirty/ready key 和 in-flight；复用 visibility、latest-wins、现有 100ms 输入 debounce 与上下文取消 |
| 提交会话 | `tx/swap-submit-attempt.ts`、`use-swap-submit-attempt.ts`、`swap-submit-controller.ts`、`swap-submit-readiness.ts` | 把账户模拟状态接入现有 waitingDependencies；兼容执行上下文有缓存时直接提交，无缓存时只等待已启动任务，不新增提交状态机 |
| CTA | `components/submit/SwapSubmitAction.tsx`、`SwapPanel.tsx`、现有 action model | 复用单一语义按钮与 `submitText` 通道；账户模拟保持后台静默，仅手动候补扩展实际滑点文案，不新建按钮组件 |
| Gas 与错误 | `submit-precheck.ts`、`contract-error.ts`、`errors.ts` | 继续使用最终 `eth_estimateGas`、20% GasLimit 缓冲、确定性错误解析和基础设施 fallback |
| 交易发送与跟踪 | `swap-routefi-submit-runtime.ts`、`submit-tracking.ts`、通知/历史模块 | 不改变真实发送与记录边界；模拟模块从类型上不能持有 wallet send 能力 |

审计后确认真正需要新增的核心能力只有两项：

1. 一个只读的最终 Swap 模拟函数：构造与正式交易同 Route/账户/金额的 `eth_call` 并解码
   `amountOut`。
2. 一个纯计算函数：根据 `Q/A` 向上取整动态扣除 bps，再加入现有 100 bps 自动缓冲。

账户模拟快照的轻量类型、identity/digest 和 in-flight 容器可与上述模拟函数就近放置；只有当
单文件体积或测试边界确实需要时才拆文件，不能先创建一组空泛的 types/identity/runtime/hook。

## 3. 为什么不采用“合约内逐档尝试”

滑点不会改变同一状态下的实际到账，只决定交易是否满足最低保护：

```text
userMinOut > 实际到账  → revert
userMinOut <= 实际到账 → success
```

在合约中从 8%、9%、10% 逐档尝试，只是在用多次完整 Swap 执行寻找同一个实际到账值。
失败通常发生在完整路径接近结束时，循环会放大 Gas、触发 RPC GasCap 或区块 Gas 上限，并且
容易演变为“不断降低保护直到成交”。

只读 `eth_call` 一次即可取得 `swapExactInputWithRoute` 返回的 `amountOut`，没有逐档尝试的
必要。本计划必须保证：

- 诊断只执行一次最终路径；
- 诊断调用永远是 `eth_call`；
- 正式交易仍使用经过保护的 `amountOutMin`；
- 不能因为诊断成功就自动广播交易。

## 4. 触发范围与通用判断

### 4.1 首期触发条件

同时满足以下条件时进入账户实际到账模拟：

1. 当前来源为 `routefi`。
2. 当前为 Exact Input，即用户主动输入支付数量。
3. 自动滑点已开启；这是启动模拟的硬前置条件。
4. 钱包已连接且网络与页面 chain 一致。
5. `amountIn > 0`，当前固定 Route 和 executable quote 已存在。
6. 输入余额已解析且足够。
7. ERC-20 输入的 allowance 已足够；Native 输入不需要 allowance，但必须具有足够余额。

只要满足上述条件，common token、自定义代币、Handler 报告零税或缺少第三方税率证据都应
尝试同一账户模拟。这样账户模拟才能成为 RouteFi Exact Input 自动模式的第一事实来源，而不是
再次依赖“先识别税币”。额外 RPC 成本通过 debounce、in-flight 共享、latest-wins、短 freshness
和首期 chain/SwapExecutor/Route-family capability 控制，不能通过跳过主流代币来改变功能
语义。

### 4.2 不适用范围

以下模式不进入本流程：

- Native Wrap/Unwrap；
- FourMeme、OpenFour、Flap、Cheese 等协议内盘；
- `evm-v2-child`；
- Liquidity；
- Solana；
- RouteFi Exact Output；
- 断开钱包、网络不一致、余额不足、Route 不完整或报价不可执行。

内盘和 V2 子币继续使用各自协议 quote/税率事实源，不能把 RouteFi SwapExecutor 模拟强行
套用到不同交易入口。

## 5. 只读模拟协议

### 5.1 调用参数

账户模拟必须复用将来正式发送的同一上下文：

```text
method      = eth_call
from        = 当前连接钱包
to          = 当前链 Profile 中的 SwapExecutor
params      = 当前 QuoteParams（真实 tokenIn/tokenOut/amountIn/feeMode）
route       = 当前固定 Route
userMinOut  = 1，仅用于只读诊断
recipient   = 当前最终 recipient；未开启自定义接收地址时为连接钱包
deadline    = 足以覆盖本次模拟的短期 deadline
value       = Native 输入时的真实 amountIn；ERC-20 输入为 0
```

约束：

- 使用 read-only Public Client/RPC request，不允许持有或调用 `sendTransaction` 能力。
- 必须显式 `batch: false`，不得进入 Multicall3 或 JSON-RPC Batch。
- 不调用钱包签名 API；正常模拟不得弹出钱包确认。
- RPC 节点只接收公开地址和未签名 calldata，不读取浏览器 storage 或钱包私钥。
- 首选当前配置的活跃只读 endpoint；只有网络、限流、超时或 GasCap 类错误才串行 fallback。
- 确定性合约 revert 不换节点，直接进入业务错误解析。
- 模拟调用的显式 Gas 上限复用 RouteFi 链级安全策略，禁止无界 Gas，也不能把模拟 Gas 当成
  正式交易 GasLimit。

### 5.2 返回值与余额差

首期直接复用 `routefi/onchain/abi.ts` 中现有 `SWAP_EXECUTOR_ABI`，解码
`swapExactInputWithRoute` 的 `uint256 amountOut`，不增加第二份 ABI。

能力门禁不能只按 chain 粗粒度判断。必须验证当前 `chain + SwapExecutor runtime/config +
route adapter/venue family` 的返回值语义确实等于 recipient 净到账；至少要覆盖最终输出币本身
收税的样本。如果某类 Route 的返回值只是 Router 毛输出、而不是 recipient 余额增量，则该
Route family 的账户模拟必须标记 unavailable 并回退，不能由前端猜测补税，也不能因为同链的
其他 Route 已通过就默认启用。

### 5.3 计算规则

建议新增只负责派生自动滑点的纯函数：

```ts
interface AccountAwareAutoSlippageInput {
  quotedAmountOut: bigint;
  simulatedAmountOut: bigint;
  marketBufferBps: number;
  maxSlippageBps: number;
}

interface AccountAwareAutoSlippageResult {
  dynamicDeductionBps: number;
  accountAutoSlippageBps: number;
  exceedsMaximum: boolean;
}
```

计算要求：

1. `quotedAmountOut <= 0` 或 `simulatedAmountOut <= 0` 直接不可执行。
2. `A >= Q` 时动态扣除为 `0`，不能把额外模拟收益反向变成负滑点。
3. 动态扣除 bps 向上取整，避免展示与风险判断低估 1 bps。
4. `accountAutoSlippageBps = dynamicDeductionBps + AUTO_SLIPPAGE_EXTRA_BPS`，首期额外缓冲
   继续使用 `100 bps`。
5. 模拟值已经包含全部实际税费；模拟成功后不得再叠加 Handler、GoPlus、Honeypot、内盘
   税率或 `0.8%` UI 偏移。
6. 模拟计算函数只返回 bps，不返回 `amountOutMin`。
7. UI 共享最小接收必须由现有 `computeExactInputAmountOutMin(Q, S)` 使用 bigint 向下取整；
   正式 calldata 继续由 `resolveRouteFiSubmissionBounds()` 计算。普通 Route 两者一致，
   `FST_SWAP` 仅由既有 submit policy 在 calldata 侧应用 `S + 1000 bps`。新模块不得复制或
   提前叠加 FST 规则。
8. 账户模拟自动滑点超过现有 `MAX_SLIPPAGE_BPS = 8000` 时不做 clamp 后继续交易，而是标记
   `exceedsMaximum` 并阻止自动提交。

自动滑点来源必须由单一解析器决定，禁止页面、FinalQuote 和 CTA 各自实现一套优先级：

```ts
type EffectiveSlippageSource =
  | 'account-simulation'
  | 'legacy-auto'
  | 'manual-fallback'
  | 'manual';

interface EffectiveSlippageResolution {
  slippageBps: number;
  source: EffectiveSlippageSource;
  autoPreferenceEnabled: boolean;
  accountSimulationVerified: boolean;
}
```

解析规则：

1. 自动关闭：直接返回用户手动值和 `manual`，不得启动账户模拟。
2. 自动开启且账户模拟 ready，或兼容执行上下文正在/等待重验且存在 last-known-good：返回
   `accountAutoSlippageBps` 和 `account-simulation`。
3. 当前 identity 没有成功缓存、账户模拟失败/不适用，且当前
   `resolveAutoSlippageState(...).available=true`：返回既有自动
   值和 `legacy-auto`。
4. 两级自动来源均不可用：返回已保存手动值和 `manual-fallback`；不把自动开关持久化为关闭。
5. `manual-fallback` 是明确的降级状态，不得伪装成自动计算成功。

## 6. 快照与身份隔离

建议新增只存在于内存的版本化快照：

```ts
interface AccountAwareOutputSnapshot {
  schemaVersion: 1;
  status: 'ready';
  chainId: number;
  account: `0x${string}`;
  swapExecutor: `0x${string}`;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: string;
  feeMode: number;
  routeHash: `0x${string}`;
  recipient: `0x${string}`;
  seedQuoteKey: string;
  feeConfigVersion: string;
  allowanceContextKey: string;
  allowanceRevision: number;
  quotedAmountOut: string;
  simulatedAmountOut: string;
  dynamicDeductionBps: number;
  marketBufferBps: number;
  accountAutoSlippageBps: number;
  observedBlockNumber?: string;
  createdAt: number;
}
```

实际类型可依现有代码命名微调，但以下字段必须进入 identity：

```text
chainId + account + swapExecutor + tokenIn + tokenOut + amountIn + feeMode
+ routeHash + recipient + seedQuoteKey + feeConfigVersion
+ allowanceContextKey + allowanceRevision
+ quotedAmountOut
```

`allowanceContextKey` 和 `allowanceRevision` 必须直接取当前 ready 的
`SwapAllowanceSnapshot`。账户模拟层不保存第二份 raw allowance、不维护自己的 allowance
revision，也不调用 `readErc20Allowance()`；它只校验现有快照的 `allowance >= requiredAmount`。
Native 输入沿用现有“无需 allowance”的分支，并使用稳定的 native readiness identity。

失效规则：

- 切链、切账户、切币、换向、金额变化、Route 变化、recipient 变化立即失效。
- allowance mode/revision、fee mode/config 或 SwapExecutor identity 变化立即失效。
- 只有固定 Route 报价刷新导致 `quotedAmountOut` 变化、其余账户/金额/Route/recipient/allowance
  上下文均一致时，可把旧快照降级为 last-known-good bps；必须按当前 quote 重建 FinalQuote，旧
  snapshot identity 不能冒充新结果。
- 页面隐藏可停止刷新；恢复后兼容执行上下文的 last-known-good 可继续提交，同时由原 refresh lane
  静默重验。
- 快照 freshness 建议使用当前链现有 executable freshness；同时最多跨一个新区块。若实现时
  无法无额外轮询取得可靠 block number，则使用 `2 × expectedBlockTimeMs` 且上限 30 秒，
  并在最终 `eth_estimateGas` 前要求当前 identity 完全一致。
- stale 快照只在 identity 完全一致时保留，可继续驱动 effective slippage、已派生 FinalQuote 和
  最终提交；identity/allowance revision 变化必须立即失效。
- 不写入 IndexedDB/localStorage，刷新页面后重新模拟。
- 自动滑点关闭时立即使快照失效并取消其写回资格；重新开启后必须重新模拟。

## 7. 报价、模拟与提交状态机

### 7.1 建议状态

```text
idle
ineligible
waiting_quote
waiting_balance
waiting_allowance
simulating
ready
stale
unavailable
blocked
```

状态含义：

| 状态 | 行为 |
| --- | --- |
| `idle/ineligible` | 不发起账户模拟；自动模式继续解析既有自动滑点或手动候补 |
| `waiting_quote` | 等待同上下文固定 Route/executable quote |
| `waiting_balance` | 不模拟，不允许越过余额门禁 |
| `waiting_allowance` | 只开放现有授权动作，不构造 Swap |
| `simulating` | 后台执行，不改写交易按钮或详情文案；有 last-known-good 时可直接提交，无缓存时等待当前 in-flight |
| `ready` | 发布账户模拟自动滑点，由统一公式生成 FinalQuote |
| `stale` | 兼容执行上下文保留 last-known-good bps，后台静默重验并允许用当前 quote 重建后提交 |
| `unavailable` | 有兼容执行上下文 last-known-good 时继续使用并按冷却重试；从未成功时才解析既有自动/手动候补 |
| `blocked` | 模拟成功但实际到账为零，或账户模拟自动滑点超过 80% |

### 7.2 正常 allowance 已满足

```text
用户输入金额
  → 现有自动滑点先形成 seed slippage，并完成 debounce/固定 Route quote
  → 余额与 allowance readiness
  → 后台用户上下文 eth_call
  → 计算 accountAutoSlippageBps
  → 生成 AccountAwareOutputSnapshot
  → 有效滑点来源切换为 account-simulation
  → 现有统一公式按 Q 和有效滑点生成 amountOutMin / FinalQuote
  → 用户点击后只消费现有快照
  → 最终 eth_estimateGas
  → 钱包发送真实 Swap
```

### 7.3 首次授权或额度不足

真实账户模拟需要链上 allowance 已满足。额度不足时：

1. 不执行会确定失败的账户模拟。
2. 按现有精准/无限授权模式展示授权动作。
3. 用户明确签署授权并等待 receipt success。
4. 强制复查 allowance，revision 更新。
5. 自动开始账户实际到账模拟。
6. 模拟成功则采用账户模拟自动滑点；模拟失败则完成既有自动/手动候补解析。
7. 有效滑点来源明确且 FinalQuote ready 后开放 Swap。

只要本次交易需要账户模拟且当前额度不足，就不能把 `[approve, swap]` 直接组成 EIP-5792
原子批次，因为批准前无法可靠模拟批准后的用户态 Swap。该情形首期降级为“先授权、再模拟、
再交易”。实现时不得清空用户的全局 Gas Saving 偏好，只给当前 trade context 标记
`requiresAccountSimulationAfterApproval`，让现有 CTA/submit runtime 走分步授权 intent；
receipt 成功后复用 `refreshSwapAllowanceFromApproveTx()`、现有 readiness revision 和
`rebuildAfterApproval()` 链路，再启动模拟。如果 allowance 已足够且批次中没有授权步骤，普通
单笔 Swap 行为不变。

建议只派生运行态 `atomicApprovalBatchEligible = batchGasSavingEnabled &&
!requiresAccountSimulationAfterApproval`，并把它送入现有 CTA action model 与 RouteFi submit
runtime。这样只改变当前交易是否可原子合并，不修改设置页开关，也不会让 UI 仍显示单一批量
交易按钮却在 runtime 内偷偷走分步授权。

这不是新建一套授权流程。现有 `needApprove`、精准/无限 approval decision、reset step、pending
去重、receipt 跟踪、授权后快照刷新和 CTA 布局全部保留。账户模拟只增加“本上下文暂不允许
approve+swap 原子合并”的前置条件，且授权完成后不得自动替用户发送 Swap。

### 7.4 点击期间

按钮点击不得创建新的模拟 RPC：

- `ready`：立即消费当前执行上下文快照。
- `simulating`：有兼容执行上下文 last-known-good 时立即消费缓存；首次模拟没有缓存时只等待已经启动的
  promise，ready 后自动继续同一次提交会话。
- `stale`：触发现有后台 refresh revision，但点击会话直接消费兼容执行上下文缓存，不等待最新快照。
- `unavailable`：有兼容执行上下文 last-known-good 时继续消费缓存并按冷却重试；没有成功缓存时才立即按
  “既有自动滑点 → 手动候补”完成本次来源解析。
- 账户、金额、Route、recipient 或 allowance 上下文变化：取消提交意图，不能让旧响应继续；
  固定 Route 仅 `Q` 变化时允许复用 bps，但必须按当前 quote 重建 FinalQuote。

上述等待必须接入现有 `SubmitAttempt.waitingDependencies` 和
`swap-submit-readiness.ts`。页面不得新增 `simulationSubmitting` 一类并行提交状态，也不得在
CTA click handler 直接调用模拟函数。

### 7.5 手动滑点

用户明确关闭自动滑点后，不得启动账户模拟或用模拟值覆盖手动设置：

- 自动开关关闭时取消尚未开始的调度，并让已有 in-flight 响应失去写回资格。
- 页面不展示旧账户模拟值，直接以用户保存/本次选择的手动滑点生成报价和最小接收。
- 不自动增大用户手动滑点，不替用户确认高风险交易。
- 最终仍由 `eth_estimateGas` 阻止不可执行参数。

当自动开关仍开启，但账户模拟和既有自动滑点都失败时，使用用户已保存的手动值只是本次
运行态候补，不修改用户偏好。此时来源为 `manual-fallback`，CTA 必须明确显示实际滑点。

### 7.6 Exact Output

首期不把一次 Exact Input 模拟误用于 Exact Output。账户动态税 Exact Output 需要根据目标
到账反求输入，通常需要有界迭代模拟，复杂度和 RPC 成本显著更高。

首期发现动态税证据且用户主动编辑接收数量时：

- 不声明已有精确账户动态保护；
- 提示“该代币存在账户动态扣除，请改用固定支付数量”；
- 提供切换到 Exact Input 的现有交互，不自动修改或提交金额。

后续如需要第二阶段，应单独评审“按目标到账有界求解输入金额”，不得在本计划首期偷偷加入
无限循环或合约内逐档尝试。

## 8. 调度、并发与性能

账户模拟是报价后的附加 RPC，不得进入品牌 Loading 或首屏静态闭包。

调度必须复用 `useSwapRefreshEffect`、`swap-refresh-runtime` 和 `globalRefreshScheduler`。账户
模拟以 `simulationDirtyKey/simulationReadyKey`（最终命名可随现有风格调整）加入同一个 Swap
refresh lane，在当前 quote、余额和 allowance readiness 完成后运行；不得新增第二个周期
scheduler、第二套 visibility listener 或独立页面 effect 状态机。

调度要求：

1. 只有自动滑点开关开启时才允许加载和调用模拟 runtime；手动模式的模拟网络请求数必须为零。
2. 复用现有金额输入 100ms trailing debounce，不为每次键盘事件立即请求。
3. 只有固定 Route、余额和 allowance ready 后才通过现有 lazy refresh runtime 加载模拟 domain。
4. 同 identity 共享 in-flight promise；不同金额复用 `latestSwapAsyncContextRef` 的 latest-wins
   语义，迟到响应丢弃。
5. 每个 chain/account 同时最多一个账户模拟；新请求可取代旧结果，但不让旧结果回写。
6. Handler 当前价 tick 不应无条件重启模拟；只有执行 quote/Route、identity 或 freshness 到期时
   才刷新。
7. 页面不可见、金额无效、自动模式关闭或进入钱包签名阶段时暂停新模拟；自动模式关闭还要
   递增 revision，禁止已发请求回写。
8. transport fallback 串行执行，不向多个 RPC 并发泄露同一未签名交易意图。
9. last-known-good 只用于兼容执行上下文、自动模式仍开启时的展示和提交；fixed Route 仅 `Q`
   刷新时必须按当前 quote 重建 FinalQuote。freshness 到期只触发后台重验，不再作为提交门禁。
   账户、金额、Route、recipient 或 allowance revision 变化仍立即失效，最终
   `eth_estimateGas` 继续承担发送前链上可执行校验；后台重验不得改变普通 CTA 文案。
10. 新增的 domain 模拟函数由现有 `swap-refresh-runtime` lazy 边界加载，不得静态进入 App 壳、
    Solana 或首屏品牌 chunk；不增加独立 hook/runtime 入口。
11. 实施后重新测量首笔报价与 CTA ready 时间；账户模拟不计入基础 Route 报价首字节，但应单独
    记录 `quote-ready → account-simulation-ready` 延迟。

建议新增性能观测字段，只进入本地测量和测试，不写生产日志：

```text
accountSimulationEligibleAt
accountSimulationStartedAt
accountSimulationReadyAt
accountSimulationEndpointAttempts
accountSimulationOutcome
```

## 9. UI 与交互规格

### 9.1 交易详情

账户模拟适用时只调整最终执行相关展示：

| 字段 | 展示规则 |
| --- | --- |
| 滑点 | 模拟成功显示 `12.01%（自动）`；该值就是当前有效自动滑点 |
| 税率 | 保留现有 Handler/第三方买、卖、转税率 pills，不把它们伪装成用户态最终税率 |
| 代币交易附加税 | 仅当前身份存在成功只读模拟快照时在“税率”下方显示；值为 `max(0, 账户模拟自动滑点 - 既有模拟税率自动滑点)`，既有税率来源不可用时只减同一市场缓冲；同身份 last-known-good 可继续展示，blocked/从未成功/不适用时隐藏 |
| 最小接收数量 | 使用现有共享公式按正常报价和当前有效滑点计算，不直接读取模拟快照；FST 的执行专用额外缓冲仍只存在于最终 calldata |
| 状态 | 首次模拟和 freshness 重验均在后台进行，不在交易按钮或详情中显示模拟 loading；兼容执行上下文重验保持 last-known-good 展示 |

内部仍分别维护来源、账户动态扣除和市场缓冲，用于计算、降级、提交 identity 与诊断。详情不展示
来源、原始 `Q/A` 或账户动态扣除原值，只展示扣除既有模拟税率滑点后的“代币交易附加税”；该名称不能
改成“利润税”。tooltip 固定为“由此代币项目方收取，可能是根据盈利/持仓时间/交易金额/交易场景
额外收取，实际税率可能动态变化，具体以代币项目方说明为准。”

### 9.2 CTA

- `simulating`：保持既有普通 CTA 文案，不因后台模拟自动切换 loading；有兼容执行上下文
  last-known-good 时用户主动提交直接消费缓存，没有缓存时才由既有 `waitingDependencies` 等待
  已启动任务。
- 当前 identity 没有成功缓存、账户模拟失败但既有自动滑点可用：使用既有 CTA 规则，不要求
  用户再次点击；已有缓存的重验失败继续使用账户模拟 CTA。
- 两级自动来源都不可用、正在使用 `manual-fallback`，且不存在更高优先级状态时：按钮文案
  必须为“以 XXX% 滑点执行交易”，其中 `XXX%` 来自用户已保存手动值的现有格式化函数，
  例如“以 0.5% 滑点执行交易”。
- 当前有效滑点达到现有 10% 告警阈值：复用 warning 背景；账户模拟/既有自动来源继续使用
  “滑点较高，继续交易”，`manual-fallback` 仍显示明确滑点值的文案。
- 超过 80%：禁用并显示“动态扣除过高，无法建立最低保护”。
- 模拟确定性或 transport 失败：记录统一分类，不暴露 RPC URL、完整 calldata 或内部地址；
  没有成功缓存时 UI 立即进入既有自动/手动候补；已有兼容执行上下文缓存时继续使用，不显示
  虚假 `0%` 或永久卡在 loading。
- allowance 不足：继续优先显示现有授权 CTA，不被模拟状态覆盖。

CTA 文案仍遵守既有优先级：连接钱包、切换网络、余额不足、授权、报价、提交中和硬
错误均高于 `manual-fallback` 文案；只有交易已经可执行时才显示“以 XXX% 滑点执行交易”。

### 9.3 设置与偏好

- 不新增新的持久化开关，继续使用现有“自动滑点”。
- 账户模拟得出的 bps 不写入用户手动滑点偏好。
- 切换到手动模式后，用户原来保存的手动值保持不变。
- 重新开启自动模式时重新模拟，不复用上次账户或金额结果。
- `manual-fallback` 只改变本次运行态有效滑点，不关闭持久化自动开关；后续金额、Route 或
  freshness 变化仍可重新尝试账户模拟。

## 10. 错误与安全边界

| 场景 | 处理 |
| --- | --- |
| 余额不足 | 立即停止，不模拟、不估 Gas |
| allowance 不足 | 复用现有分步授权；仅当前需授权后模拟的 context 禁止 approve+swap 原子批次 |
| `simulatedAmountOut = 0` | 标记 blocked，不允许 `minOut=0` |
| 账户模拟自动滑点 > 80% | 标记 blocked，不通过 clamp 或较低候补值静默放行 |
| `INSUFFICIENT_OUTPUT` 且诊断 minOut 已为 1 | 不继续降低诊断值；标记 unavailable；有兼容执行上下文缓存则保留，否则回退既有自动逻辑 |
| 其他代币/adapter 确定性 revert | 使用现有错误解析且不换 RPC；账户模拟 unavailable；有兼容执行上下文缓存则保留，否则回退 |
| 网络、超时、限流、GasCap | endpoint 串行 fallback 全失败后，有兼容执行上下文缓存则保留，否则回退既有自动逻辑 |
| 返回 ABI 无法解码 | 当前链/版本能力 unavailable；有兼容执行上下文缓存则保留，否则回退既有自动逻辑 |
| recipient 变化 | 旧快照立即失效并重新模拟 |
| 账户或网络变化 | 取消 in-flight 结果写回和提交意图 |
| 模拟后链上状态变化 | 短 freshness + 1% 缓冲 + 最终 `eth_estimateGas` |
| 用户切换手动滑点 | 取消/忽略账户模拟，直接使用用户手动值 |
| 既有自动滑点也 unavailable | 使用用户手动值并显示“以 XXX% 滑点执行交易” |

除“成功解码但实际到账为零”或“成功结果推导出的自动滑点超过 80%”外，所有只读模拟错误都
归入 `unavailable`；兼容执行上下文有 last-known-good 时继续使用缓存，没有时才执行降级。不得因为
RPC/ABI/合约 revert 把可由现有逻辑继续尝试的交易
直接锁死。降级后的真实交易仍必须通过最终 `eth_estimateGas`，因此回退不等于保证成交。

实现必须从类型上隔离模拟与发送：

- 模拟模块只依赖只读 RPC 接口。
- 不接受 Wallet Client、`sendTransaction` 回调或签名函数。
- 诊断 `userMinOut=1` 只在模拟模块内部构造，不能进入 `FinalQuote.swapTx`。
- 模拟模块只发布账户自动滑点 bps；FinalQuote 必须使用统一 Exact Input 公式计算
  `amountOutMin > 0`，并验证有效滑点来源、数值和 identity 一致。
- 测试必须断言模拟流程从不调用 `eth_sendTransaction`、`wallet_sendCalls` 或签名方法。

## 11. 预计代码落点

复用审计后，首期核心能力仍只有“请求/计算模型”和“懒加载只读模拟”两项。实际实现为避免
把 viem/RPC runtime 带回 SwapPage 静态闭包，并避免 FinalQuote 与模拟之间产生循环依赖，按
轻重边界拆分：

```text
src/ecosystems/evm/domains/routefi/onchain/
├─ account-aware-output.ts              # eligibility、identity、快照和 Q/A 纯计算
├─ account-aware-output-simulation.ts   # 懒加载，只构造并执行 Swap eth_call
└─ quote-shape.ts                       # FinalQuote 与模拟共享的轻量 raw quote guard
```

未新增 `use-account-aware-output-effect.ts`、allowance reader 或第二套提交状态机。轻量模型由
页面和自动滑点 resolver 复用，RPC/in-flight 只存在于 refresh runtime 动态加载的模拟文件中。

现有位置的计划变化：

| 位置 | 计划变化 |
| --- | --- |
| `routefi/onchain/abi.ts` | 只复用现有 `SWAP_EXECUTOR_ABI`；原则上无需修改 |
| `routefi/onchain/quote-rpc-client.ts` | 将现有 direct-call input 最小扩展为可选 `account/value/gas`，继续复用同一 endpoint 顺序、串行 fallback、冷却和错误分类 |
| `page/auto-slippage.ts` | 扩展当前 `resolveAutoSlippageState()`，统一解析账户模拟、既有自动、手动候补和手动模式，并返回 source metadata |
| `SwapPage.tsx` | 只保留轻量状态接线；分别派生 `seed/quoteSlippageBps` 与 `effectiveSlippageBps`，不放入 RPC、bps 公式或授权业务逻辑 |
| `use-selection-orchestrator-effect.ts`、`selection-orchestrator-runtime.ts` 及调用方 | Route 发现改用 seed/quote slippage，禁止把模拟后 effective slippage 重新送入 Route key |
| `swap-refresh-runtime.ts` / `use-swap-refresh-effect.ts` | 在现有 Swap refresh lane 增加模拟 dirty/ready key、in-flight 与 readiness 接线；不新建 scheduler/hook |
| `routefi-onchain-quote-source.ts`、Route/quote cache | 复用现有固定 Route、request key、claim 与 executable snapshot；只暴露/消费稳定 seed identity，不建新缓存 |
| `swap-submit-quote-key.ts`、`buildSwapTradeContextKey()` | 前者明确接收 quote/seed slippage 以校验 executable quote；后者最小扩展 effective slippage source/value 与 simulation digest，不能用 effective 值反推 quote key 或另建平行执行 key |
| `swap-routefi-submit-readiness.ts`、`swap-submit-readiness.ts` | 将 simulating/ready/fallback 接入现有 `waitingDependencies`，不把 unavailable 变成永久门禁 |
| `final-quote.ts`、`submit-policy.ts` | 最小导出/抽取现有纯 `buildSwapTx()` 供模拟复用；FinalQuote 消费 `effectiveSlippageBps`，继续复用共享公式与 FST submit policy，不新增最小接收实现 |
| `swap-routefi-submit-runtime.ts` | 复用现有分步授权、pending/receipt/刷新和最终 `eth_estimateGas`；消费运行态 `atomicApprovalBatchEligible`，只为“授权后才能模拟”的上下文禁用 approve+swap 原子合并 |
| CTA action model、`SwapSubmitAction.tsx` / `SwapPanel.tsx` | 与 runtime 消费同一个 `atomicApprovalBatchEligible`，复用现有授权布局、单一语义按钮和 `submitText` 通道；只为手动候补增加“以 XXX% 滑点执行交易”，后台模拟不占用 CTA 文案 |
| `QuoteDetails.tsx`、`additional-token-tax.ts` | 在按需详情 chunk 中展示有效自动滑点、统一最小接收，以及成功模拟快照派生的“代币交易附加税”；不展示模拟来源、原始 Q/A 或动态扣除原值，不重复计算执行值，也不扩大 SwapPage 首屏静态闭包 |
| i18n | 保留用户实际可见的降级/阻断文案和“代币交易附加税”说明，复用现有百分比格式化能力 |

明确不改造或不新增的部分：

- 不新建 allowance reader、allowance store、approval planner、pending approval tracker。
- 不新建 Route cache、quote cache、余额 cache、钱包 client 或发送 client。
- 不把 `eth_call` 塞进 Handler 测税 coordinator；它与账户模拟的身份和降级语义不同。
- 不让 `account-aware-output-simulation.ts` 依赖钱包发送模块。
- 不改动用户自动滑点开关的持久化格式，也不持久化模拟结果。

### 11.1 避免滑点反馈循环

账户模拟自动滑点依赖当前 Route 报价，不能把派生出的新滑点再次当作 Route 发现输入而无限
触发“报价 → 模拟 → 改滑点 → 报价”。实现需要明确区分：

```text
seedSlippageBps            # 取得固定 Route/Q 时使用的既有自动值或手动候补
accountAutoSlippageBps     # 根据 Q、A 和 100 bps 得出的账户模拟自动滑点
effectiveSlippageBps       # 按三级来源解析后，页面和执行共同使用的基础滑点
sharedAmountOutMin         # 统一公式根据 Q/effectiveSlippageBps 计算的共享展示值
submitAmountOutMin         # 现有 submit policy 生成；普通 Route 等于共享值，FST 保留既有额外缓冲
```

现有自动滑点解析器先给出 `seedSlippageBps`，用于获得固定 Route 和基准报价 `Q`；账户模拟
成功后把 `accountAutoSlippageBps` 发布为新的运行态有效自动滑点，但保持本轮 Route/Q 冻结，
只让统一公式重建 FinalQuote。当前代码中需要特别修正三个接线点：

1. `pollingQuoteContext` 和 `useSelectionOrchestratorEffect` 必须使用 seed/quote slippage；目前后者
   消费 `effectiveSlippageBps`，直接沿用会触发 Route 重新发现。
2. `buildExpectedSwapSubmitQuoteKey()` 必须用 seed/quote slippage 校验当前 executable quote；
   不能继续只接收一个含义不明确的 `slippageBps`。
3. FinalQuote 与 submit policy 使用 effective slippage；执行快照额外绑定 source、value 和
   simulation digest，但不能把这些字段混入当前 quote request key。

只有金额、Route、账户等真实 identity 变化才重新报价与模拟，不能仅因模拟发布了新滑点而
再次调用 `quoteBest*`。若某个 adapter 的 Route 发现确实依赖最终滑点，则该 adapter 在完成
单独的有界重报价设计前不得启用本能力。

## 12. 测试计划

优先扩展现有 `exact-input-min-receive`、`routefi-onchain-final-quote`、
`swap-allowance-snapshot`、`swap-allowance-readiness`、`swap-submit-readiness`、
`swap-action-model`、`swap-panel`、`use-swap-submit` 和 `swap-submit-runtime` 测试；仅新增模拟
RPC 与 Q/A 纯计算的专属测试文件。不得为 allowance、CTA 或提交会话再建立一套平行测试夹具。

### 12.1 纯计算单元测试

- `Q = A` 时只剩 1% 市场缓冲。
- 普通税币只扣基础税时，账户动态扣除 bps 与 100 bps 按新自动滑点规则相加。
- BSC 样本数据得到 `11.01%` 动态扣除、`12.01%` 自动滑点，并由统一公式得到
  `0.003534928324142652` 最小接收。
- `A > Q` 时动态扣除为零，账户模拟自动滑点为 1%。
- `A = 0`、`Q = 0` 被拒绝。
- 动态扣除 ceil 与最终最小接收 floor 边界不会低估保护。
- 账户模拟自动滑点恰好 80% 可进入既有高风险流程；超过 80% 被阻止。
- Handler 税率不会在模拟结果上重复叠加。
- 当前 identity 从未成功模拟时，模拟失败优先使用 `legacy-auto`；其 `available=false` 时使用
  `manual-fallback`。已有 last-known-good 时不得降级。
- 普通 Route 的 calldata 最小接收使用 `S`；FST Route 仍只由现有 submit policy 使用
  `S + 1000 bps`，模拟模块不重复叠加。

### 12.2 身份与状态机测试

- chain/account/token/amount/route/recipient 任一变化使旧快照失效。
- allowance revision 变化后必须重新模拟。
- 相同 identity 共享 in-flight，不重复请求。
- 快速输入 `1 → 10 → 100` 只有最后结果可以写回。
- 页面隐藏、切模式和断开钱包会停止新请求。
- 自动滑点关闭时从不发起 `eth_call`，已有响应也不能写回；重新开启后发起新模拟。
- stale 值可以展示；兼容执行上下文直接按当前 quote 重建 FinalQuote 并提交，重验完成后按新值
  再次重建。
- 点击发生在 simulating 时，有 last-known-good 则直接提交，否则只等待已有任务；两者都不新增 RPC。
- 账户模拟直接复用现有 allowance context/revision；金额变化只比较 raw allowance，不新增读取。

### 12.3 RPC 与错误测试

- 只发 `eth_call`，显式 `from`、`to`、`value`、固定 Route 和 `userMinOut=1`。
- 不进入 Multicall/Batch，不调用任何钱包发送接口。
- transport/GasCap 可串行 fallback，确定性 revert 不换节点。
- ABI 解码失败、空 revert、token custom error 和 RouteFi error 正确分类。
- 没有成功缓存时，模拟失败后进入既有自动逻辑；既有自动也不可用时进入手动候补，不永久
  loading。已有兼容执行上下文 last-known-good 时，暂时失败继续使用缓存。
- allowance 不足不会启动必失败模拟。
- Native input 带正确 `value`，ERC-20 input 的 `value=0`。

### 12.4 组件与提交测试

- 模拟中和 stale 重验不改变普通 CTA，不新增详情 loading；ready、unavailable、blocked 状态正确。
- ready 后有效滑点和最小接收一致；详情不显示来源、原始 Q/A 或动态扣除原值，并在税率下方显示正确的“代币交易附加税”差值。
- 10% 阈值复用现有 warning CTA。
- 自动/手动切换不会覆盖手动偏好。
- `manual-fallback` 可执行时显示“以 0.5% 滑点执行交易”等实际值，且高优先级 CTA 可覆盖它。
- FinalQuote 使用解析后的原始 bps 和统一 bigint 公式，不从格式化百分比反算。
- 最终 `eth_estimateGas` 仍执行，失败不拉起钱包。
- 需要新授权时不会发起 `[approve, swap]` 动态税批次。
- 分步授权 receipt 成功后复用现有 allowance 刷新与 readiness 重建，随后开始模拟且不自动发送
  Swap。
- seed quote key 不随账户模拟产生的 effective slippage 变化，不触发第二轮 Route 发现；执行
  identity 仍能拒绝 source/value/digest 不一致的旧结果。

### 12.5 主网只读与人工验收

首期以 BSC 样本合约完成：

1. 完整 EIP-55、bytecode、源码页和 SwapExecutor capability 复核。
2. 连接具有样本余额和 allowance 的测试钱包。
3. 分别输入小额、中额和 MAX，确认无需配置公式即可得到账户动态保护。
4. 确认只读模拟不弹钱包、不产生交易 hash、不改变余额与 allowance。
5. 确认模拟值随账户/价格状态变化，而不是写死 `12.01%`。
6. 普通 Route 确认 calldata `amountOutMin` 与界面最小接收一致；FST Route 确认界面仍使用共享
   值，而 calldata 只由既有 submit policy 应用一次 `+1000 bps`。
7. 关闭自动滑点后确认不再产生账户模拟请求；模拟故障时依次验证既有自动和手动候补。
8. 在用户另行明确授权真实小额交易后，验证最终 `eth_estimateGas` 和实际 receipt；只读计划
   本身不构成发送交易授权。

## 13. 实施顺序

### P0：规则与计算

1. 增加账户自动滑点计算纯函数；模拟类型/identity 与模拟 domain 就近维护，不预建平行模块。
2. 扩展现有自动滑点解析器，固化三级自动来源与手动模式语义。
3. 明确 seed slippage、account auto slippage 与 effective slippage 的边界。
4. 将 selection、quote request key 与 submit expected quote key 接线统一到 seed slippage，
   FinalQuote 保持消费 effective slippage。
5. 完成纯计算、来源降级、FST 既有策略、上限和 identity 单测。
6. 更新 `project-rules.md`，为报价准备阶段增加受控的用户态 Swap `eth_call` 例外；点击
   路径仍禁止新增独立读取。

### P1：BSC 只读 runtime

1. 增加只读 `swapExactInputWithRoute` 模拟 domain，并复用现有 ABI。
2. 最小扩展 `callRouteFiRpcWithFailover()` 的 direct-call 参数，复用 endpoint fallback、错误解析
   和公共读取 client。
3. 在现有 Swap refresh lane 接入模拟 dirty/ready、in-flight 和 latest-wins，不增加独立 hook。
4. 直接消费现有余额与 allowance snapshot；复用授权 receipt 后刷新与 readiness 重建。
5. 使用 mock RPC 和 BSC 主网样本完成只读验证，并按 Route family 验证返回值确为 recipient
   净到账。

### P2：FinalQuote 与 CTA

1. FinalQuote 消费统一解析后的 `effectiveSlippageBps`，并复用现有最小接收公式。
2. executable quote 继续按 seed key 校验；提交 identity 另纳入滑点来源、数值与账户模拟
   digest。
3. 模拟中点击只等待已启动任务；失败后自动完成两级 fallback。
4. 接入 `manual-fallback` CTA 实际滑点文案与既有状态优先级。
5. 动态税需授权时通过现有 approval decision/CTA/runtime 拆分 approve 与 swap，禁止不可靠
   批次且不改用户 Gas Saving 偏好。
6. 保留最终 `eth_estimateGas` 和现有错误恢复动作。

### P3：UI、i18n 与性能

1. 展示有效自动滑点和统一公式计算的最小接收；来源、动态扣除只保留在内部模型。
2. 接入 10% warning 与 80% hard limit。
3. 完成全部语言 key、组件测试、移动端和旧设备回归。
4. 测量首笔报价、模拟附加延迟、bundle 和首屏 runtime。

### P4：BSC 验收与逐链扩展

1. 完成 BSC 自动化与人工只读验收。
2. 真实小额写入只在用户另行明确授权后执行。
3. 按 chain、SwapExecutor runtime/config 和 Route family 确认返回值语义，同时验证 RPC
   `eth_call`、GasCap 和 allowance 行为。
4. 全链 kill switch 之外，再只对通过门禁的 Route family 启用 capability；未通过的粒度保留
   旧流程并明确不可验证状态。

## 14. 验收标准

- [x] 未配置样本代币地址或利润税公式，也能按当前钱包算出动态到账。
- [x] BSC 已验证样本在相近链上状态下得出约 12.01% 的账户模拟自动滑点，而不是现有
      7.97%。
- [x] 模拟结果随账户、金额、Route 和 recipient 变化，旧结果不能提交。
- [x] 模拟模块只产出自动滑点 bps；`amountOutMin` 继续由正常报价、有效滑点和现有统一公式
      生成，无 Handler 税率重复叠加；FST 执行专用额外缓冲仍只由现有 submit policy 处理。
- [x] 成功只读模拟快照存在时，“税率”下方显示账户模拟自动滑点减既有模拟税率滑点所得的
      “代币交易附加税”；blocked、从未成功或不适用时隐藏，tooltip 使用约定文案。
- [x] 模拟不弹钱包、不产生交易、不改变余额/allowance。
- [x] 只有自动滑点开启时才发起账户模拟；切到手动后请求停止且迟到结果不能写回。
- [ ] 首次授权严格执行“授权确认 → 模拟 → Swap”。
- [x] allowance 检测、精准/无限授权、pending/receipt 恢复与授权后复查全部复用现有快照链路，
      模拟流程没有额外 allowance RPC 或第二份授权状态机。
- [x] 点击路径不新增余额、allowance、Gas Price 或独立模拟 RPC。
- [x] 当前有效滑点超过 10% 使用 warning；账户模拟值超过 80% 阻止自动提交。
- [x] 兼容执行上下文已成功模拟后，freshness 到期、fixed Route `Q` 刷新或暂时失败继续使用缓存，
      按当前 quote 重建 FinalQuote 且提交不等待新模拟快照；
      identity/allowance revision 变化和新 blocked 结果仍立即失效。
- [x] 当前 identity 从未成功模拟时，失败回退既有自动滑点；其也 unavailable 时使用已保存手动
      值，CTA 显示“以 XXX% 滑点执行交易”。
- [x] 降级不会把 minOut 降为零，不把既有自动或手动候补伪装成账户模拟成功。
- [x] 普通 common-token、手动滑点、内盘、V2 子币、Wrap 和 Liquidity 无回归。
- [x] 账户模拟值发布后不改变 seed quote key、不重新触发 Route 发现；旧 simulation digest 不能
      进入新执行上下文。
- [x] 最终 `eth_estimateGas`、错误解析和钱包确认边界保持有效。
- [x] lint、单测、构建、RPC 配置、i18n、首屏边界与相关 E2E 全部通过。
- [x] BSC 真实网页只读验收完成；任何真实写入均有独立用户确认和记录。

## 15. 风险与回滚

| 风险 | 控制 |
| --- | --- |
| 模拟增加报价后延迟 | eligible-only、debounce、in-flight 共享、latest-wins、lazy runtime |
| RPC 看到未签名交易意图 | 只使用当前配置节点，fallback 串行，不发送签名数据 |
| 模拟与下一块状态不同 | 短 freshness、1% buffer、最终 `eth_estimateGas` |
| allowance 不足无法模拟 | 复用现有分步授权与 receipt 后复查；当前 context 禁用 approve+swap 批次，不使用 state override |
| 恶意代币返回极低到账 | 0 输出和 >80% hard block，不自动放宽到底 |
| 返回值不等于 recipient 增量 | 按 chain + SwapExecutor runtime/config + Route family 验收，不通过的粒度单独回退 |
| 派生滑点触发报价循环 | seed/effective slippage 分离，冻结本轮 Route/Q，只重建 FinalQuote |
| 高频输入压垮 RPC | trailing debounce、单账户单 in-flight、旧响应丢弃 |
| 新 domain 影响首屏 | 通过现有 swap-refresh lazy 边界加载，执行 bundle/首屏门禁 |
| 平行状态机产生竞态 | 复用 allowance snapshot、SubmitAttempt、Swap refresh 和 CTA action model，不建立第二套流程 |
| 模拟与既有自动均失败 | 使用已保存手动值，保留自动偏好并用 CTA 明示本次执行滑点 |

回滚同时支持链级 kill switch 与 Route-family capability：关闭对应范围的账户模拟后恢复当前
Handler/第三方自动滑点和现有 FinalQuote，不回滚数据库、不迁移用户偏好、不更换合约地址。
由于本方案不部署新合约，也不改变授权 spender，回滚不需要链上操作。

## 16. 文档维护

本计划已完成首期代码实施，但在 BSC 真实网页只读样本验收前不宣称生产上线。当前维护规则：

1. 把用户态模拟、快照身份、授权顺序和安全上限写入 `project-rules.md`。
2. 更新 `routefi-onchain-integration.md` 的 Exact Input 构造和 Handler 能力边界。
3. 在 `frontend-reuse-guide.md` 登记模拟 domain 与现有 Swap refresh runtime、FinalQuote、CTA 的
   复用接线。
4. 在 `project-status.md` 记录已启用链和真实验收结论。
5. 如首笔报价或 bundle 基线变化，更新 `performance-budget.md` 最近一次可复现结果。
6. 自动化无法覆盖的真实钱包验证写入 `manual-verification/`，完成后汇总结论并删除清单。
7. BSC 真实网页样本与发布验收完成后删除本计划，由 Git 历史保留设计过程。

## 17. 2026-08-14 实施记录

已完成：

- 账户模拟复用正式 calldata 构造、现有 ABI、RouteFi RPC failover、allowance snapshot/revision、
  FinalQuote、refresh lane、SubmitAttempt 与单一 CTA，不存在平行授权或提交实现。
- 模拟固定使用当前账户、recipient、Route、金额、fee mode、原生币 value、显式
  `12,000,000` gas、`batch:false` 与诊断性 `userMinOut=1`；结果只派生 bps，不直接写
  `amountOutMin`。
- seed slippage 继续生成 quote/Route key；账户模拟只更新 effective slippage、FinalQuote、详情
  与提交保护身份，因此不会因模拟结果再次发现 Route。
- 额度不足时继续使用原授权按钮与 receipt 恢复，当前交易禁用 `[approve, swap]` 原子批次；
  用户的 Gas Saving 偏好不被改写。
- 快照 freshness 取 `clamp(2 × expectedBlockTime, 15s, 30s)`。15 秒下限避免 BSC 配置中的极短
  区块时间令模拟结果在 UI/钱包交互前即失效；到期或 15 秒负结果冷却结束后由同一 refresh
  lane 重试。
- 自动优先级为“账户模拟 → 既有自动 → 已保存手动值”；最后一级 CTA 显示
  “以 XXX% 滑点执行交易”。交易详情显示最终有效滑点、最小接收和成功快照派生的“代币交易附加税”，
  不显示模拟来源、原始 Q/A 或动态扣除原值。
- 自动化覆盖纯计算、边界、eligibility、诊断 calldata/RPC 参数、来源降级、FinalQuote/CTA、
  allowance 后两阶段准备、seed/effective 分离和提交 readiness。

本地真实网页已使用 BSC 样本
`0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a` 卖出到 USDT 验证：当前连接钱包在输入
`1` 与 `100` 时内部账户动态扣除均为 `11.08%`，界面显示账户模拟自动滑点 `12.08%`，高滑点
warning 正常；全程未弹签名、未发送交易，页面无项目自身 console error。15 秒 freshness 到期
重验期间继续显示兼容执行上下文的 last-known-good `12.08%` 并保持普通 CTA，后台静默刷新；
提交 readiness 直接消费缓存，不等待最新快照，也不回落到旧 `7.97%` 或频繁显示模拟 loading。

本次静默刷新改动完成后再次用同一网页与输入 `1` 回归，当前链上结果为 `12.49%（自动）`；
连续 18 秒、每 500ms 共 36 次采样均保持“滑点较高，继续交易”，未出现模拟 loading；当时详情中
没有来源或动态扣除项。现行展示规则仅新增成功快照派生的“代币交易附加税”，仍不暴露来源、原始 Q/A
或动态扣除原值。项目自身 console error 为零。数值随账户和链上状态变化，不作为固定
断言；自动化与人工验收固定断言的是 last-known-good、CTA 稳定性、兼容执行上下文缓存可提交、
固定 Route 仅 `Q` 刷新时按当前 quote 重建 FinalQuote，以及关键执行上下文变化后的严格失效门禁。

本次缓存提交修正后，同一页面输入 `1` 的新结果在 `12.55%`、`12.53%` 间随成功重验正常更新；
连续 37 秒共 74 次采样未出现 Handler `7.97%` 回退，交易按钮始终 enabled 且保持高滑点 CTA，
没有模拟 loading、来源/原始 Q/A 诊断项或项目自身 console error。现行版本会在成功快照存在时显示
“代币交易附加税”；浏览器回归未点击交易按钮、未拉起钱包。

仍待发布前人工验收：生产构建复核、recipient 变化、自动开关、需要新授权时的“授权确认 →
重模拟 → Swap”以及用户另行授权的真实小额交易。剩余清单见
`docs/manual-verification/bsc-account-aware-output.md`。
