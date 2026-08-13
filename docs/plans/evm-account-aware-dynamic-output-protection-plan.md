# EVM RouteFi 账户动态税与实际到账保护开发计划

更新时间：2026-08-14

状态：方案已确认并等待实施；尚未修改前端业务代码、合约、ABI、测试或生产配置。

首期范围：先在 BSC Mainnet（Chain ID `56`）完成 RouteFi Exact Input，实现保持现有
EVM RouteFi runtime 共享；BSC 验收稳定后再按链级只读能力逐链启用。Solana、内盘、
`evm-v2-child`、流动性和 RouteFi Exact Output 不纳入首期。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../manual-verification/README.md`](../manual-verification/README.md)

## 0. 结论

本计划不识别、反编译或维护每种代币的动态税公式，也不把账户动态税计算放进当前
Handler。统一解法是：在用户输入金额、固定 Route、余额和 allowance 已准备好后，用当前
连接钱包作为 `from`，对最终 `SwapExecutor.swapExactInputWithRoute` 执行一次只读
`eth_call`。调用使用实际交易参数，但把诊断性 `userMinOut` 设为 `1`，直接取得该账户在
当前链上状态下的模拟实际到账 `A`。

最终保护不再使用“Handler 税率 + 1%”简单相加，而是：

```text
Q = 当前固定 Route 的正常报价
A = 当前钱包通过同一 SwapExecutor、同一 Route、同一金额得到的模拟实际到账
B = 市场波动缓冲，自动模式首期仍为 100 bps

保护基准 = min(Q, A)
amountOutMin = floor(保护基准 × (10000 - B) / 10000)
账户动态扣除 bps = ceil(max(0, Q - A) × 10000 / Q)
综合自动保护 bps = ceil((Q - amountOutMin) × 10000 / Q)
```

执行 calldata 直接使用计算所得的精确 `amountOutMin`；综合自动保护 bps 只用于界面展示、
风险状态和快照身份，禁止再从四舍五入后的百分比反推 `amountOutMin`。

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

Handler 结果不再作为符合本计划触发条件的 Exact Input 最终 `amountOutMin` 唯一依据。

### 1.2 BSC 已验证样本

已验证样本合约：
[`0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a`](https://bscscan.com/address/0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a#code)。
该地址已通过 EIP-55、BSC 非空 runtime 和 BscScan 已验证源码核对。

2026-08-14 使用当时网页连接的钱包和既有 allowance，对卖出 `100` 枚、接收 USDT 的固定
Route 进行只读验证，观测到：

```text
正常 Route 报价 Q       = 0.004017420529767761
账户模拟实际到账 A     = 0.003575482428334170
账户动态扣除            ≈ 11.00%
A 再保留 1% 市场缓冲后 = 0.003539727604050828
综合自动保护            ≈ 11.90%
```

同一时段用 `1` 枚和当时全部余额交叉验证，综合自动保护均约为 `11.89%`。这只是该钱包、
该金额范围和当时链上状态的验收记录，不应硬编码为代币静态税率或回归测试固定结果。

## 2. 目标与非目标

### 2.1 首期目标

1. 对 BSC RouteFi Exact Input 的自定义/税币交易，以当前连接账户模拟真实到账。
2. 不配置代币白名单、函数选择器或专属计算公式即可覆盖账户动态扣除。
3. 自动模式使用模拟实际到账生成最终 `amountOutMin`，避免重复叠加 Handler 税率。
4. 金额、账户、链、Route、recipient、fee mode 或 allowance 变化后，旧结果不能提交。
5. 模拟在报价准备阶段后台执行；点击按钮只消费已准备快照，不新增独立 `eth_call`。
6. 首次授权时先完成授权并等待 receipt，再模拟实际到账，然后才开放 Swap。
7. 保留最终 `eth_estimateGas` 作为发送前的链上可执行门禁。
8. 模拟失败时不静默把 `amountOutMin` 降为零，也不把 Handler 的低税率伪装成已验证结果。
9. 对动态扣除、市场缓冲和综合自动保护分别建模，避免 UI 把全部损耗误称为市场滑点。
10. 不改变普通代币、手动滑点、内盘、V2 子币、Native Wrap 和 Liquidity 行为。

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
- 不把本次 BSC 样本的 `11.90%` 写成固定配置。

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
3. 钱包已连接且网络与页面 chain 一致。
4. `amountIn > 0`，当前固定 Route 和 executable quote 已存在。
5. 自动滑点已开启。
6. 当前币对至少一侧不是当前链 common token，或者 Handler/第三方在当前方向报告正税率。
7. 输入余额已解析且足够。
8. ERC-20 输入的 allowance 已足够；Native 输入不需要 allowance，但必须具有足够余额。

第 6 条使未知自定义代币即使 Handler 测得 `0%` 也会进入模拟，从而避免再次依赖“先识别
税种”。两侧均为受信 common token 且没有税率证据时继续使用现有轻量路径，避免给主流币
交易增加无意义 RPC。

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

首期直接解码现有 `swapExactInputWithRoute` 的 `uint256 amountOut`。现有 RouteFi
SwapExecutor 已把最终输出作为返回值，首期不增加新 ABI。

如果后续发现某条链的 SwapExecutor 返回值不等于 recipient 实际余额增量，该链不得启用此
能力，必须先通过合约/adapter 验收确认，不能由前端猜测修正。

### 5.3 计算规则

建议新增纯函数：

```ts
interface AccountAwareProtectionInput {
  quotedAmountOut: bigint;
  simulatedAmountOut: bigint;
  marketBufferBps: number;
  maxProtectionBps: number;
}

interface AccountAwareProtectionResult {
  protectedBaseline: bigint;
  amountOutMin: bigint;
  dynamicDeductionBps: number;
  effectiveProtectionBps: number;
  exceedsMaximum: boolean;
}
```

计算要求：

1. `quotedAmountOut <= 0` 或 `simulatedAmountOut <= 0` 直接不可执行。
2. `protectedBaseline = min(quotedAmountOut, simulatedAmountOut)`，不依赖模拟中的额外奖励。
3. `amountOutMin` 向下取整，为实际保护边界。
4. 动态扣除和综合保护 bps 向上取整，避免展示与风险判断低估 1 bps。
5. 执行始终使用 `amountOutMin` bigint，禁止用 bps 再算一次。
6. 模拟值已经包含全部实际税费，不得再叠加 Handler、GoPlus、Honeypot 或 0.8% UI 偏移。
7. 自动市场缓冲首期复用 `AUTO_SLIPPAGE_EXTRA_BPS = 100`。
8. 综合保护超过现有 `MAX_SLIPPAGE_BPS = 8000` 时不做 clamp 后继续交易，而是标记
   `exceedsMaximum` 并阻止自动提交。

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
  quoteKey: string;
  feeConfigVersion: string;
  allowanceRevision: number;
  quotedAmountOut: string;
  simulatedAmountOut: string;
  protectedAmountOutMin: string;
  dynamicDeductionBps: number;
  marketBufferBps: number;
  effectiveProtectionBps: number;
  observedBlockNumber?: string;
  createdAt: number;
}
```

实际类型可依现有代码命名微调，但以下字段必须进入 identity：

```text
chainId + account + swapExecutor + tokenIn + tokenOut + amountIn + feeMode
+ routeHash + recipient + quoteKey + feeConfigVersion + allowanceRevision
```

失效规则：

- 切链、切账户、切币、换向、金额变化、Route 变化、recipient 变化立即失效。
- allowance mode/revision、fee mode/config 或 SwapExecutor identity 变化立即失效。
- 页面隐藏可停止刷新，但过期快照不得在恢复后直接提交。
- 快照 freshness 建议使用当前链现有 executable freshness；同时最多跨一个新区块。若实现时
  无法无额外轮询取得可靠 block number，则使用 `2 × expectedBlockTimeMs` 且上限 30 秒，
  并在最终 `eth_estimateGas` 前要求当前 identity 完全一致。
- stale 快照可短暂保留为低强调展示，但不得生成 calldata 或开放最终提交。
- 不写入 IndexedDB/localStorage，刷新页面后重新模拟。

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
| `idle/ineligible` | 继续现有普通流程 |
| `waiting_quote` | 等待同上下文固定 Route/executable quote |
| `waiting_balance` | 不模拟，不允许越过余额门禁 |
| `waiting_allowance` | 只开放现有授权动作，不构造 Swap |
| `simulating` | 显示“正在模拟实际到账”，提交意图可等待当前 in-flight |
| `ready` | 生成带动态 `amountOutMin` 的 FinalQuote |
| `stale` | 后台重新模拟，旧值不能提交 |
| `unavailable` | 自动保护不可验证；保留错误与重试，不静默回退 |
| `blocked` | 实际到账为零、综合保护超 80% 或确定性高风险错误 |

### 7.2 正常 allowance 已满足

```text
用户输入金额
  → 现有 debounce/固定 Route quote
  → 余额与 allowance readiness
  → 后台用户上下文 eth_call
  → 计算 amountOutMin
  → 生成 AccountAwareOutputSnapshot
  → FinalQuote 直接消费 protectedAmountOutMin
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
6. 模拟 ready 后才开放 Swap。

只要本次交易需要账户模拟且当前额度不足，就不能把 `[approve, swap]` 直接组成 EIP-5792
原子批次，因为批准前无法可靠模拟批准后的用户态 Swap。该情形首期降级为“先授权、再模拟、
再交易”。如果 allowance 已足够且批次中没有授权步骤，普通单笔 Swap 行为不变。

### 7.4 点击期间

按钮点击不得创建新的模拟 RPC：

- `ready`：立即消费同 identity 快照。
- `simulating`：记录提交意图，只等待已经启动的 promise；ready 后自动继续同一次提交会话。
- `stale/unavailable`：触发现有后台 refresh revision，点击会话等待后台重新注册的任务。
- identity 变化：取消提交意图，不能让旧响应继续。

### 7.5 手动滑点

用户明确关闭自动滑点后，不得用模拟值覆盖手动设置：

- 可继续在后台模拟并显示“当前账户预计动态扣除”，供风险判断。
- 手动 `amountOutMin` 高于模拟可实现到账时，显示“当前手动滑点可能不足”。
- 不自动增大用户手动滑点，不替用户确认高风险交易。
- 最终仍由 `eth_estimateGas` 阻止不可执行参数。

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

调度要求：

1. 复用现有金额输入 100ms trailing debounce，不为每次键盘事件立即请求。
2. 只有固定 Route、余额和 allowance ready 后才动态加载模拟 runtime。
3. 同 identity 共享 in-flight promise；不同金额只保留 latest-wins，迟到响应丢弃。
4. 每个 chain/account 同时最多一个账户模拟；新请求可取代旧结果，但不让旧结果回写。
5. Handler 当前价 tick 不应无条件重启模拟；只有执行 quote/Route、identity 或 freshness 到期时
   才刷新。
6. 页面不可见、金额无效、模式切换或进入钱包签名阶段时暂停新模拟。
7. transport fallback 串行执行，不向多个 RPC 并发泄露同一未签名交易意图。
8. last-known-good 只用于同 identity 的短暂展示，不能延长执行 freshness。
9. 新 runtime 通过现有 EVM lazy 边界加载，不得静态进入 App 壳、Solana 或首屏品牌 chunk。
10. 实施后重新测量首笔报价与 CTA ready 时间；账户模拟不计入基础 Route 报价首字节，但应单独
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

账户模拟适用时增加或调整以下展示：

| 字段 | 展示规则 |
| --- | --- |
| 滑点 | `11.90%（自动）`；取综合自动保护，不再展示 Handler 基础税 + 1% |
| 税率 | 保留现有 Handler/第三方买、卖、转税率 pills，不把它们伪装成用户态最终税率 |
| 账户动态扣除 | 模拟 ready 后显示本次方向的实际差值，如 `11.00%` |
| 市场波动保护 | 需要说明时显示 `1.00%`，可放 Tooltip，避免重复占行 |
| 最小接收数量 | 直接展示快照的 `protectedAmountOutMin` |
| 状态 | 模拟中显示小型 loading，不清空已有正常报价和路径 |

`账户动态扣除` 是“正常 Route 报价与用户模拟实际到账的差”，可能包含多种代币机制，不能
统一文案为“利润税”。

### 9.2 CTA

- `simulating`：显示“正在模拟实际到账”。
- 综合自动保护达到现有 10% 告警阈值：复用 warning 背景和“滑点较高，继续交易”。
- 超过 80%：禁用并显示“动态扣除过高，无法建立最低保护”。
- 模拟确定性失败：展示统一解析后的短错误，不暴露 RPC URL、完整 calldata 或内部地址。
- 模拟 transport 失败：保留重试入口和已有报价，不显示虚假 `0%`。
- allowance 不足：继续优先显示现有授权 CTA，不被模拟状态覆盖。

### 9.3 设置与偏好

- 不新增新的持久化开关，继续使用现有“自动滑点”。
- 账户模拟得出的 bps 不写入用户手动滑点偏好。
- 切换到手动模式后，用户原来保存的手动值保持不变。
- 重新开启自动模式时重新模拟，不复用上次账户或金额结果。

## 10. 错误与安全边界

| 场景 | 处理 |
| --- | --- |
| 余额不足 | 立即停止，不模拟、不估 Gas |
| allowance 不足 | 先授权；禁止 approve+swap 动态模拟批次 |
| `simulatedAmountOut = 0` | 标记 blocked，不允许 `minOut=0` |
| 综合保护 > 80% | 标记 blocked，不通过 clamp 静默放行 |
| `INSUFFICIENT_OUTPUT` 且诊断 minOut 已为 1 | 视为无有效输出或 Route 异常，不继续降低 |
| 代币/adapter 确定性 revert | 使用现有 RouteFi 合约错误解析，不换 RPC |
| 网络、超时、限流、GasCap | 按现有 endpoint 顺序串行 fallback |
| 返回 ABI 无法解码 | 当前链/版本能力 unavailable，禁止自动保护 |
| recipient 变化 | 旧快照立即失效并重新模拟 |
| 账户或网络变化 | 取消 in-flight 结果写回和提交意图 |
| 模拟后链上状态变化 | 短 freshness + 1% 缓冲 + 最终 `eth_estimateGas` |
| 用户切换手动滑点 | 不覆盖其设置，只给出账户模拟风险提示 |

实现必须从类型上隔离模拟与发送：

- 模拟模块只依赖只读 RPC 接口。
- 不接受 Wallet Client、`sendTransaction` 回调或签名函数。
- 诊断 `userMinOut=1` 只在模拟模块内部构造，不能进入 `FinalQuote.swapTx`。
- FinalQuote 必须校验 `protectedAmountOutMin > 0`，并验证其来自同 identity ready 快照。
- 测试必须断言模拟流程从不调用 `eth_sendTransaction`、`wallet_sendCalls` 或签名方法。

## 11. 预计代码落点

文件名可按实施时实际结构微调，但职责不能重新塞回 `SwapPage.tsx`：

```text
src/ecosystems/evm/domains/routefi/onchain/
├─ account-aware-output-simulation.ts   # 构造并执行只读 Swap eth_call
├─ account-aware-output-protection.ts   # bigint 保护值纯计算
├─ account-aware-output-identity.ts     # 快照 key、匹配和失效
└─ account-aware-output-types.ts        # 状态与快照类型

src/ecosystems/evm/features/swap/page/
├─ account-aware-output-runtime.ts      # latest-wins、in-flight、状态机
└─ use-account-aware-output-effect.ts   # 调度接线与生命周期
```

现有位置的计划变化：

| 位置 | 计划变化 |
| --- | --- |
| `auto-slippage.ts` | 区分市场缓冲、Handler fallback 与账户模拟综合保护 |
| `routefi-onchain-quote-source.ts` | 暴露稳定的 quote/Route identity，不形成滑点反馈循环 |
| `swap-refresh-runtime.ts` | 在 quote、余额、allowance ready 后调度模拟 |
| `swap-routefi-submit-readiness.ts` | 把账户模拟 ready/stale 纳入 CTA readiness |
| `final-quote.ts` | Exact Input 优先消费精确 `protectedAmountOutMin` |
| `swap-submit-quote-key.ts` | 纳入账户模拟 revision/digest，避免旧快照提交 |
| `swap-routefi-submit-runtime.ts` | 点击只消费 ready 快照，最终保留 `eth_estimateGas` |
| `QuoteDetails.tsx` | 展示账户动态扣除和综合自动保护 |
| i18n | 增加模拟中、动态扣除、超上限、手动不足等英文 key 与全部语言翻译 |

### 11.1 避免滑点反馈循环

账户模拟的综合保护值依赖当前 Route 报价，不能再把该综合值作为新的 Route 发现输入导致
反复报价。实现需要明确区分：

```text
marketSlippageBps          # Quote/Route 的市场缓冲，自动模式为 100
effectiveProtectionBps     # 根据 Q、A、buffer 得到的展示与风险值
protectedAmountOutMin      # FinalQuote 真正使用的 bigint
```

Route/quote identity 使用 market buffer；最终执行 identity 再加入账户模拟 digest。模拟值变化
只能更新 FinalQuote，不得无条件触发新的 `quoteBest*` 循环。

## 12. 测试计划

### 12.1 纯计算单元测试

- `Q = A` 时只剩 1% 市场缓冲。
- 普通税币只扣基础税时，使用复合后的准确综合保护，不简单相加。
- BSC 样本数据计算得到约 `11.90%` 和精确 `amountOutMin`。
- `A > Q` 时保护基准最多使用 `Q`。
- `A = 0`、`Q = 0` 被拒绝。
- bigint floor/ceil 边界不会低估 1 bps。
- 综合保护恰好 80% 可进入既有高风险流程；超过 80% 被阻止。
- Handler 税率不会在模拟结果上重复叠加。

### 12.2 身份与状态机测试

- chain/account/token/amount/route/recipient 任一变化使旧快照失效。
- allowance revision 变化后必须重新模拟。
- 相同 identity 共享 in-flight，不重复请求。
- 快速输入 `1 → 10 → 100` 只有最后结果可以写回。
- 页面隐藏、切模式和断开钱包会停止新请求。
- stale 值可以展示但不能构建 FinalQuote。
- 点击发生在 simulating 时只等待已有任务，不新增 RPC。

### 12.3 RPC 与错误测试

- 只发 `eth_call`，显式 `from`、`to`、`value`、固定 Route 和 `userMinOut=1`。
- 不进入 Multicall/Batch，不调用任何钱包发送接口。
- transport/GasCap 可串行 fallback，确定性 revert 不换节点。
- ABI 解码失败、空 revert、token custom error 和 RouteFi error 正确分类。
- allowance 不足不会启动必失败模拟。
- Native input 带正确 `value`，ERC-20 input 的 `value=0`。

### 12.4 组件与提交测试

- 模拟中、ready、unavailable、blocked 文案与 loading 正确。
- ready 后滑点、动态扣除和最小接收一致。
- 10% 阈值复用现有 warning CTA。
- 自动/手动切换不会覆盖手动偏好。
- FinalQuote 使用快照 bigint，不使用格式化百分比反算。
- 最终 `eth_estimateGas` 仍执行，失败不拉起钱包。
- 需要新授权时不会发起 `[approve, swap]` 动态税批次。

### 12.5 主网只读与人工验收

首期以 BSC 样本合约完成：

1. 完整 EIP-55、bytecode、源码页和 SwapExecutor capability 复核。
2. 连接具有样本余额和 allowance 的测试钱包。
3. 分别输入小额、中额和 MAX，确认无需配置公式即可得到账户动态保护。
4. 确认只读模拟不弹钱包、不产生交易 hash、不改变余额与 allowance。
5. 确认模拟值随账户/价格状态变化，而不是写死 `11.90%`。
6. 确认 `amountOutMin` 与界面最小接收完全一致。
7. 在用户另行明确授权真实小额交易后，验证最终 `eth_estimateGas` 和实际 receipt；只读计划
   本身不构成发送交易授权。

## 13. 实施顺序

### P0：规则与计算

1. 增加类型、identity 和 bigint 保护计算纯函数。
2. 明确 market buffer 与 effective protection 的双层语义。
3. 完成纯计算、上限和 identity 单测。
4. 更新 `project-rules.md`，为报价准备阶段增加受控的用户态 Swap `eth_call` 例外；点击
   路径仍禁止新增独立读取。

### P1：BSC 只读 runtime

1. 增加只读 `swapExactInputWithRoute` 模拟客户端。
2. 接入 endpoint fallback、错误解析和 latest-wins。
3. 接入余额/allowance readiness 与授权后自动恢复。
4. 使用 mock RPC 和 BSC 主网样本完成只读验证。

### P2：FinalQuote 与 CTA

1. FinalQuote 消费 `protectedAmountOutMin`。
2. 提交 identity 纳入账户模拟 digest。
3. 模拟中点击只等待已启动任务。
4. 动态税需授权时拆分 approve 与 swap，禁止不可靠批次。
5. 保留最终 `eth_estimateGas` 和现有错误恢复动作。

### P3：UI、i18n 与性能

1. 展示账户动态扣除、综合自动保护和精确最小接收。
2. 接入 10% warning 与 80% hard limit。
3. 完成全部语言 key、组件测试、移动端和旧设备回归。
4. 测量首笔报价、模拟附加延迟、bundle 和首屏 runtime。

### P4：BSC 验收与逐链扩展

1. 完成 BSC 自动化与人工只读验收。
2. 真实小额写入只在用户另行明确授权后执行。
3. 逐链确认 SwapExecutor 返回值、RPC `eth_call`、GasCap 和 allowance 行为。
4. 只对通过门禁的链启用 capability；失败链保留旧流程并明确不可验证状态。

## 14. 验收标准

- [ ] 未配置样本代币地址或利润税公式，也能按当前钱包算出动态到账。
- [ ] BSC 已验证样本在相近链上状态下显示约 11.9%，而不是现有 7.97%。
- [ ] 模拟结果随账户、金额、Route 和 recipient 变化，旧结果不能提交。
- [ ] 自动 `amountOutMin` 直接来自模拟到账和 1% buffer，无 Handler 税率重复叠加。
- [ ] 模拟不弹钱包、不产生交易、不改变余额/allowance。
- [ ] 首次授权严格执行“授权确认 → 模拟 → Swap”。
- [ ] 点击路径不新增余额、allowance、Gas Price 或独立模拟 RPC。
- [ ] 综合保护超过 10% 使用 warning；超过 80% 阻止自动提交。
- [ ] 模拟失败不会把 minOut 降为零或伪装为已验证自动滑点。
- [ ] 普通 common-token、手动滑点、内盘、V2 子币、Wrap 和 Liquidity 无回归。
- [ ] 最终 `eth_estimateGas`、错误解析和钱包确认边界保持有效。
- [ ] lint、单测、构建、RPC 配置、i18n、首屏边界与相关 E2E 全部通过。
- [ ] BSC 真实网页只读验收完成；任何真实写入均有独立用户确认和记录。

## 15. 风险与回滚

| 风险 | 控制 |
| --- | --- |
| 模拟增加报价后延迟 | eligible-only、debounce、in-flight 共享、latest-wins、lazy runtime |
| RPC 看到未签名交易意图 | 只使用当前配置节点，fallback 串行，不发送签名数据 |
| 模拟与下一块状态不同 | 短 freshness、1% buffer、最终 `eth_estimateGas` |
| allowance 不足无法模拟 | 先授权并等 receipt，不使用未知 state override |
| 恶意代币返回极低到账 | 0 输出和 >80% hard block，不自动放宽到底 |
| 返回值不等于 recipient 增量 | 每链 capability 验收，不通过则不启用 |
| 派生滑点触发报价循环 | market buffer 与 effective protection 分离 |
| 高频输入压垮 RPC | trailing debounce、单账户单 in-flight、旧响应丢弃 |
| 新 runtime 影响首屏 | EVM Quote 后 lazy import，执行 bundle/首屏门禁 |

回滚以链级 capability flag 为单位：关闭账户模拟后恢复当前 Handler/第三方自动滑点和现有
FinalQuote，不回滚数据库、不迁移用户偏好、不更换合约地址。由于本方案不部署新合约，也不
改变授权 spender，回滚不需要链上操作。

## 16. 文档维护

本计划处于未实施状态，不应在 `project-status.md` 宣称功能已上线。实施完成后：

1. 把用户态模拟、快照身份、授权顺序和安全上限写入 `project-rules.md`。
2. 更新 `routefi-onchain-integration.md` 的 Exact Input 构造和 Handler 能力边界。
3. 在 `frontend-reuse-guide.md` 登记模拟 domain、runtime、FinalQuote 和 CTA 接线。
4. 在 `project-status.md` 记录已启用链和真实验收结论。
5. 如首笔报价或 bundle 基线变化，更新 `performance-budget.md` 最近一次可复现结果。
6. 自动化无法覆盖的真实钱包验证写入 `manual-verification/`，完成后汇总结论并删除清单。
7. 全部实施和验收完成后删除本计划，由 Git 历史保留设计过程。
