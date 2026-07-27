# Swap 授权、重置授权与交易按钮拆分计划

更新时间：2026-07-27

状态：方案已按最终审查意见补全，等待执行。

本文只记录待实施的前端开发方案，不改变当前生产行为，也不授权发送 Approve、Swap、
EIP-5792 批量或其他链上写入。实施完成后应删除本计划，并把最终规则归入
`project-rules.md`、`project-status.md`、`frontend-reuse-guide.md` 和
`routefi-onchain-integration.md`。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../legacy-device-compatibility.md`](../legacy-device-compatibility.md)
- [`swap-allowance-cache-invalidation-plan.md`](swap-allowance-cache-invalidation-plan.md)

## 1. 背景与目标

当前普通 Swap 已能把 Approve 与 Swap 分成多次钱包请求，但页面底部仍只渲染一个 CTA，
由 `approveReady`、`readyToSwap` 等状态切换同一个按钮的文案和行为。授权检查、授权提交、
授权确认与交易准备共享同一视觉入口，容易让用户误解当前点击会执行授权还是交易。

本计划目标：

1. “节省 Gas”关闭时，把重置授权、目标授权和交易拆成职责独立的按钮。
2. 普通 ERC-20 显示独立授权按钮和独立交易按钮。
3. 使用 `reset-to-zero` 策略的代币显示三个按钮：第一行并排显示“重置授权”和“授权”，
   第二行显示占满整行的“交易”。
4. 普通路径中每次按钮点击最多发送一笔链上交易，不自动串联下一步。
5. 只有开启“节省 Gas”且钱包原子批量能力可用时，隐藏独立授权操作，只显示一个交易按钮。
6. 保留严格 allowance 快照、上下文隔离、迟到结果保护、Gas、报价、余额和交易跟踪规则。

## 2. 已冻结的产品规则

### 2.1 普通 ERC-20 布局

不采用 `reset-to-zero` 策略的 ERC-20：

```text
┌────────────────────────────────┐
│           授权 TOKEN            │
└────────────────────────────────┘
┌────────────────────────────────┐
│              交易               │
└────────────────────────────────┘
```

- 授权操作单独占一行。
- 交易按钮始终位于授权操作下方并占满一行。
- 授权未满足时交易按钮可见但禁用。
- 授权满足后，授权按钮显示“已授权”并禁用，交易按钮才可提交。

### 2.2 reset-to-zero 代币布局

采用 `reset-to-zero` 策略的代币固定显示三按钮布局：

```text
┌───────────────┐ ┌───────────────┐
│    重置授权    │ │   授权 TOKEN    │
└───────────────┘ └───────────────┘
┌─────────────────────────────────┐
│               交易               │
└─────────────────────────────────┘
```

- “重置授权”和“授权”在第一行等宽并排。
- “交易”在第二行占满整行。
- 当前 allowance 为 0 时仍保留重置按钮位置，显示“无需重置”并禁用，避免布局跳动。
- 当前 allowance 非零且授权计划要求先清零时，“重置授权”可点击，“授权”显示
  “请先重置”并禁用。
- 只有 receipt 成功且真实 allowance 复查为 0 后，才允许点击目标授权。
- 目标授权成功不会自动发起交易。

### 2.3 节省 Gas

开启“节省 Gas”且钱包原子批量能力可用时，只显示一个占满整行的交易按钮：

```text
┌─────────────────────────────────┐
│               交易               │
└─────────────────────────────────┘
```

点击前已由后台 readiness 按当前 ready allowance snapshot 选择提交编排：

```text
无需授权步骤：普通单笔 swap
需要直接授权：EIP-5792 [approve(target), swap]
需要先清零：EIP-5792 [approve(0), approve(target), swap]
```

- 无授权步骤时即使 Gas Saving 开启也继续走现有普通单笔 Swap，不为单个 call 调用
  `wallet_sendCalls`；Gas Saving 只改变存在授权步骤时的提交编排，不改变单笔交易语义。
- 存在授权步骤的批量继续使用现有 EIP-5792 `wallet_sendCalls` 能力。
- 钱包不支持原子批量、能力检查失败或能力失效时，强制关闭“节省 Gas”，恢复普通双按钮或
  三按钮布局。
- “强制关闭”指立即关闭当前 effective 状态并写回用户偏好；本次点击不得静默降级为单笔
  Approve 或 Swap，也不得拉起新的钱包请求。页面恢复普通布局后由用户重新确认对应按钮。
- 能力检查中保持单交易按钮并显示准备状态；检查明确失败后显示本地化提示，不暴露钱包地址、
  RPC 或原始错误。能力在检查通过后、发送前失效时按同一规则处理。
- 实施时统一设置说明与执行文档的标准表述。当前 UI 使用 EIP-7702 文案，而执行和文档使用
  EIP-5792；建议面向用户统一描述为“钱包原子批量交易”，避免把授权交易和 Swap
  描述成一笔普通链上交易。

### 2.4 不需要授权的流程

以下流程只显示交易按钮：

- 原生币输入；
- Native Wrap/Unwrap；
- 其他没有 ERC-20 allowance 的交易来源。

Liquidity 授权、授权管理弹层和撤销授权不在本计划范围内。

## 3. 按钮状态矩阵

### 3.1 普通 ERC-20

| 状态 | 授权按钮 | 交易按钮 |
| --- | --- | --- |
| allowance 检查中 | “检查授权中”，禁用 | “交易”，禁用 |
| allowance 不足 | “授权 TOKEN”，可点击 | “请先授权”，禁用 |
| 精准授权额度超出允许范围 | “更新授权 TOKEN”，可点击 | “请先授权”，禁用 |
| 授权提交中 | “授权中”，loading | 禁用 |
| 等待授权确认 | “等待授权确认”，loading | 禁用 |
| 授权满足 | “已授权”，禁用 | “交易”，可点击 |
| 授权失败 | “重新授权 TOKEN”，可点击 | 禁用 |

### 3.2 reset-to-zero 代币

| 状态 | 重置授权按钮 | 授权按钮 | 交易按钮 |
| --- | --- | --- | --- |
| allowance 检查中 | “检查中”，禁用 | “检查中”，禁用 | 禁用 |
| allowance 已为 0 | “无需重置”，禁用 | “授权 TOKEN”，可点击 | 禁用 |
| allowance 非零且需要更新 | “重置授权”，可点击 | “请先重置”，禁用 | 禁用 |
| 重置提交中 | “重置中”，loading | 禁用 | 禁用 |
| 等待重置确认 | “等待重置确认”，loading | 禁用 | 禁用 |
| 重置复查为 0 | “已重置”，禁用 | “授权 TOKEN”，可点击 | 禁用 |
| 重置失败或复查仍非 0 | “重新重置”，可点击 | 禁用 | 禁用 |
| 目标授权提交中 | 禁用 | “授权中”，loading | 禁用 |
| 等待目标授权确认 | 禁用 | “等待授权确认”，loading | 禁用 |
| 目标授权满足 | “无需重置”，禁用 | “已授权”，禁用 | “交易”，可点击 |

网络不一致、余额不足、无有效金额、收款地址非法、报价不可用等公共门禁继续优先应用；
授权区和交易区必须保持各自职责明确，不能恢复为单按钮轮换授权与交易。

### 3.3 全局渲染与门禁优先级

按钮区域按以下顺序解析，命中上层后不再渲染下层写入按钮：

1. 未连接钱包：只显示“连接钱包”。
2. 已连接钱包但网络不一致：只显示“网络不一致”禁用按钮。
3. 未选择完整币对、金额无效、余额不足、recipient 非法、报价或 executable context 不可用：
   保持当前应有的双按钮或三按钮布局，但所有链上写入按钮禁用；交易按钮显示最具体的公共
   阻断原因，授权按钮保持职责文案，不得绕过无效上下文提前授权。
4. 任一写入请求处于构造、钱包确认或尚未取得 txHash 的阶段：使用页面级全局互斥，保持当前
   布局，只有对应按钮显示 loading，其他写入按钮全部禁用，避免同时拉起两个钱包请求。
5. 已取得 txHash 后，普通单笔 Swap 按现有逻辑结束提交入口并写入交易记录，不在本计划新增持久化
   Trade pending 锁；approval receipt/unknown 只锁定相同 `AllowanceContextKey + stepKind`，
   EIP-5792 batch receipt/unknown 继续由现有 batch tracking 锁定。旧上下文继续后台跟踪，但不得
   冻结用户切换后的无关币对、账户或网络；相同 allowance context 和步骤禁止重复广播。
6. 以上门禁均未命中后，再按当前 ready、context-matched allowance snapshot 和授权计划开放重置、
   授权或交易按钮。

原生币、Native Wrap/Unwrap 等无 allowance 流程不执行 allowance read，只应用连接、网络、
表单、余额、recipient、报价和交易自身门禁。

## 4. 提交意图与状态模型

### 4.1 明确提交意图

新增显式提交意图：

```ts
type SwapSubmitIntent =
  | 'resetApproval'
  | 'approve'
  | 'swap';
```

组件入口由单一 `onSubmit()` 调整为：

```ts
onResetApproval()
onApprove()
onSwap()
```

底层可统一调用：

```ts
submit('resetApproval')
submit('approve')
submit('swap')
```

`SubmitAttempt` 记录 `intent`，控制器不再通过 `approveReady`、`readyToSwap` 或
`approveTxs` 数组位置反推用户意图。三个入口在构造、钱包确认和取得 txHash 前共享页面级提交
互斥锁；广播后的 approval receipt/unknown 只锁定相同 allowance context 和步骤，EIP-5792
batch 由现有 tracking 负责，普通单笔 Swap 不在本计划新增持久化锁。

控制器接口调整为：

```ts
start(intent: SwapSubmitIntent): number;
ready(intent: SwapSubmitIntent, phase: SubmitAttemptReadyPhase): void;
```

非 idle 状态至少记录：

```ts
interface ActiveSubmitAttempt {
  phase: SubmitAttemptPhase;
  intent: SwapSubmitIntent;
  sessionId: number;
  contextKey: string;
  startedAt: number;
}
```

`intent` 必须参与 session 身份判断。相同上下文的 `resetApproval`、`approve` 和 `swap` 不能复用
同一个活跃 session；Gas Saving 批量仍属于 `swap` intent。旧的 `approveReady`、`readyToSwap`
等 `SwapStatus` 不再作为用户意图的事实源；迁移完成后，`SwapStatus` 只承载报价/业务可用性和
交易提交兼容状态，授权步骤由 `ApprovalPlan + SubmitAttempt` 唯一决定。

### 4.2 拆分视图动作

现有单一 `SwapAction` 拆分为：

```ts
interface SwapActions {
  resetApproval: ResetApprovalAction;
  approval: ApprovalAction;
  trade: TradeAction;
}
```

建议动作类型：

```ts
type ResetApprovalAction =
  | { kind: 'hidden' }
  | { kind: 'checking' }
  | { kind: 'notRequired' }
  | { kind: 'required' }
  | { kind: 'submitting' }
  | { kind: 'pending' }
  | { kind: 'completed' }
  | { kind: 'failed' };

type ApprovalAction =
  | { kind: 'hidden' }
  | { kind: 'checking' }
  | { kind: 'blockedByReset' }
  | { kind: 'required' }
  | { kind: 'submitting' }
  | { kind: 'pending' }
  | { kind: 'approved' }
  | { kind: 'failed' };

type TradeAction =
  | { kind: 'hidden' }
  | { kind: 'blocked' }
  | { kind: 'ready' }
  | { kind: 'preparing' }
  | { kind: 'submitting' }
  | { kind: 'batchSubmitting' }
  | { kind: 'failed' };
```

这些 union 只表达语义状态。统一 presenter 根据 `kind`、公共阻断原因、token symbol 和 warning
生成 `label`、`disabled`、`loading`、`aria-busy`；三个组件不得各自重新推断 allowance 或提交
阶段。连接钱包和网络不一致由 3.3 的顶层门禁处理，不混入三个交易 Action。

## 5. 授权计划结构

当前 `FinalQuote` 主要用 `approveTxs` 的顺序表达：

```text
[resetTx, targetTx]
```

UI 和提交控制器不得通过数组下标、calldata 解码或 token symbol 猜测步骤类型。建议给
授权计划增加明确步骤：

```ts
interface ApprovalStepDecision {
  kind: 'reset' | 'approve';
  amount: bigint;
}

interface ApprovalPlan {
  strategy: 'direct' | 'reset-to-zero';
  status: 'satisfied' | 'action-required';
  reason?: 'insufficient' | 'exceeds-precision-range';
  currentAllowance: bigint;
  requiredAmount: bigint;
  targetAmount: bigint;
  steps: readonly ApprovalStepDecision[];
}

interface ApprovalDecisionSnapshot {
  plan: ApprovalPlan;
  allowanceRevision: number;
  allowanceContextKey: string;
  approvalDecisionKey: string;
}
```

`strategy` 表示代币长期授权策略，不表示本次一定需要重置。已满足 allowance 的 ERC-20 仍生成
`status: 'satisfied'`、`steps: []` 的计划；reset-to-zero 代币在 allowance 为 0 时保持
`strategy: 'reset-to-zero'`，但本次步骤只包含目标 `approve`。只有
`status: 'action-required'` 时 `reason` 才存在。

`FinalQuote.approval` 增加 `decision: ApprovalDecisionSnapshot`，并在 ERC-20 allowance 已满足时
继续保留完整 approval 元数据，使 UI 能稳定派生“已授权”与“无需重置”。原生币不创建
`approval`。后台 allowance 预检必须同时保存 `satisfied` 与 `action-required` 决策，不能继续在
`needApprove === false` 时清空授权决策，也不能仅保存 `allowanceReady: boolean`。

`ApprovalPlan` 和 `ApprovalDecisionSnapshot` 是只描述授权语义的不可变决策，不保存
`TxPayload`、Gas、nonce 或完整 Swap calldata。普通点击在同步校验当前 decision 的
revision/context 后，只为当前 intent 即时生成对应的一笔授权交易；EIP-5792 在发送前按
`plan.steps` 即时生成 `[reset?, approve?, swap]`。现有 `approveTx`、`approveTxs` 仅作为迁移期
执行产物，不得成为 UI、控制器或周期 allowance 刷新的事实源，也不得跨 decision revision 复用。
`observedAt` 只属于底层 allowance snapshot；周期核对额度未变化时可以只更新时间而不重建
decision，因此不得把 `observedAt` 复制进 `ApprovalDecisionSnapshot` 或用于提交匹配。

`reset-to-zero` 策略继续只按 chainId 和完整 token 地址配置，不按 symbol、name 或
Token List 显示文本推断。

## 6. 三个独立流程

### 6.1 重置授权

1. 捕获 chain、account、token、spender、金额、授权模式、报价和配置 revision。
2. 构造交易前同步校验当前 allowance snapshot 必须为 ready、revision/context 完整匹配；不得在
   点击路径新增 allowance RPC。snapshot 为 stale/unknown 时停止执行并触发后台刷新。
3. 使用该 snapshot 重新计算当前授权计划。
4. 仅当计划第一步明确为 `reset` 且 allowance 非零时发送 `approve(spender, 0)`。
5. 每次点击只发送这一笔交易。
6. Receipt 成功后强制复查真实 allowance。
7. 只有复查结果为 0，才把重置状态标记为完成并开放目标授权。
8. 上下文已变化时只记录原交易结果，不得写入新上下文按钮状态。
9. 重置交易沿用当前来源的 Gas override、估算、低 fee 和 RPC fallback 规则，但不得提前估算
   目标授权或 Swap Gas。

### 6.2 目标授权

1. 构造交易前同步校验当前 allowance snapshot 必须为 ready、revision/context 完整匹配；不得在
   点击路径新增 allowance RPC。snapshot 为 stale/unknown 时停止执行并触发后台刷新。
2. 如果新计划仍要求 `reset`，停止执行，不拉起钱包，并恢复“请先重置”状态。
3. 按精准或无限授权模式重新计算 target。
4. 只发送 `approve(spender, target)`。
5. Receipt 成功后复查真实 allowance并重建交易。
6. 只有当前策略满足时才显示“已授权”并开放交易。
7. 目标授权沿用当前来源的 Gas override、估算、低 fee 和 RPC fallback 规则；不得因为同一计划
   尚有后续 Swap 就自动发送下一笔交易。

### 6.3 交易

1. 构造交易前同步校验当前 allowance snapshot 必须为 ready、revision/context 完整匹配；不得在
   点击路径新增 allowance RPC。snapshot 为 stale/unknown 时停止执行并触发后台刷新。
2. 校验 chain、account、token、spender、revision、mode、required amount 和 recipient。
3. snapshot 表明 allowance 不满足时不执行 Swap、不进行最终 Gas 估算、不拉起钱包；snapshot
   满足时，普通非批量 Swap 和 EIP-5792 的纯 `[swap]` 批次继续执行既有最终 Gas 预估，由预估
   作为链上执行状态变化的最后一道无钱包拦截。
4. 根据新授权计划恢复“重置授权”或“授权”按钮。
5. allowance 满足后才执行现有 executable quote、余额、Gas、calldata 和提交门禁。

### 6.4 普通单笔与 EIP-5792 批量预检边界

- `plan.steps=[]` 时直接走普通单笔 Swap，沿用最终 Gas 预估、`eth_sendTransaction`、交易记录和
  错误处理；不得为了 Gas Saving 把单个 Swap 包装成 `wallet_sendCalls`。
- `[approve(target), swap]` 与 `[approve(0), approve(target), swap]` 中，Swap 依赖同一原子批次
  前序授权后的状态；前端不得在当前 allowance 不足的链上状态下要求该独立 Swap 先通过必然失败的
  Gas 预估。
- 包含授权动作的批次由钱包原子批量能力管理整批模拟/估算；发送前仍同步校验 ready decision 的
  revision/context，并即时构造全部 calls，但不新增 allowance RPC。
- 钱包不支持、能力失效、整批预检或构造失败时，不得静默发送其中一部分；按第 2.3 节关闭
  Gas Saving，恢复普通布局，由用户重新选择操作。

### 6.5 Receipt、错误与未知状态

- 钱包在广播前拒绝：回到对应可点击状态，不创建 pending 记录。
- receipt 明确 reverted：标记对应步骤失败，显示可重试文案，不得刷新成已完成。
- 已广播但 receipt 查询超时或 RPC 状态未知：保持 pending，禁止重发相同上下文和步骤。
- receipt 成功但 allowance 复查失败：保持 unknown/pending，不能显示“已重置”或“已授权”。
- reset receipt 成功但 allowance 仍非 0：标记验证失败，只开放重新重置。
- approve receipt 成功但 allowance 仍不满足当前计划：根据最新真实 allowance 回到 reset 或
  approve 步骤。
- RouteFi 与 standard/internal 必须统一检查 receipt 的 success/reverted 结果，不能只等待 Promise
  resolve。错误映射和通知继续复用现有实现。

交易历史继续使用现有 `type: 'approve'`，重置步骤通过本地化标题“重置授权交易”和持久化的
`stepKind: 'reset'` 区分，不为本计划扩展公共 TradeRecord 类型。

## 7. 上下文与并发安全

底层 allowance 身份、授权决策和交易执行必须使用三层不同的 key，不能把稳定身份与会变化的
required amount、snapshot revision 混成同一个 key。

`AllowanceContextKey` 只描述真实 allowance 的稳定链上身份：

```text
chainId
account
token
spender
token/config revision
```

`ApprovalDecisionKey` 在 `AllowanceContextKey` 基础上增加：

```text
source / swap mode
approval mode
required amount
allowance snapshot revision
```

`TradeContextKey` 在 `ApprovalDecisionKey` 基础上增加：

```text
tokenOut
quote side
recipient
slippage
quote/executable key
```

`token/config revision` 必须对应当前 Token List revision 与实际决定 spender/Handler/Router 的链级
配置 revision，不得使用模糊的组件 render 序号。所有地址进入 key 前统一转为 lowercase，金额
统一使用最小单位十进制字符串。底层 snapshot 缓存、receipt 强制刷新和项目内撤销通知只使用
`AllowanceContextKey`；按钮和授权提交消费 `ApprovalDecisionKey`；Swap 执行消费
`TradeContextKey`。

要求：

- 金额、代币、方向、账户、网络、spender 或精准授权模式变化后立即废弃旧授权决策与交易步骤；
  recipient 或 slippage 变化只废弃 TradeContext，不改变已广播授权交易的跟踪归属。
- stale/unknown allowance 不能显示“已重置”或“已授权”。
- 每个 ERC-20 写入按钮点击时只同步校验 ready snapshot 的 revision/context，不新增 allowance RPC；
  stale/unknown/读取失败状态不得消费旧快照，必须触发后台刷新并保持按钮禁用。
- 迟到的重置或授权结果不得开放新上下文的授权或交易按钮。
- 项目内其他页面撤销或改变 allowance 后必须立即失效并刷新当前 context；外部页面变化在本站从
  后台恢复时刷新，刷新完成后必须退回对应授权步骤。
- recipient、slippage 或 tokenOut 变化不会改变已广播授权交易本身的跟踪归属，但会立即废弃旧
  TradeContext；原授权 receipt 按稳定的 `AllowanceContextKey` 定位并强制刷新真实 allowance，
  不要求广播时的 `ApprovalDecisionKey` 或 `TradeContextKey` 仍匹配。刷新后必须按当前
  ApprovalDecision/TradeContext 重新构造按钮和交易决策，旧 key 不能直接开放当前按钮。
- Quote 与 Handler 当前价继续在 `waitingDependencies`、授权就绪和 receipt 等待阶段刷新；
  只有构造或发送交易的阶段按现有规则暂停。

Quote 刷新改变 required amount、source、spender 或 executable key 时创建新的 decision/trade key，
不得把旧 pending 状态迁移到新决策。spender 或 token/config revision 改变时同时切换
`AllowanceContextKey`；只有 required amount、source 或 executable key 改变时继续复用相同底层
allowance snapshot，但必须重建授权/交易决策。旧 receipt 到达后按其原
`AllowanceContextKey` 强制刷新真实值，再按当前 key 重新计算按钮；不得自动发送下一步。

“已重置”只用于当前 session 内、matching reset receipt 成功且复查为 0 后的反馈；页面恢复、上下文
变化或没有 matching receipt 时，allowance 为 0 统一显示“无需重置”。目标授权成功后按真实
allowance 派生“无需重置 / 已授权”。

## 8. Pending 跟踪与恢复

建立来源无关的 Swap 授权 pending 记录，RouteFi、internal 和后续接入的直连来源共同复用；不能
只扩展当前 RouteFi 专用条目。记录至少包含：

```ts
interface PendingSwapApprovalSubmission {
  schemaVersion: 1;
  stepKind: 'reset' | 'approve';
  chainId: number;
  account: Address;
  token: Address;
  spender: Address;
  approvalMode: SwapApprovalMode;
  requiredAmount: string;
  targetAmount: string;
  txHash: `0x${string}`;
  tx: TxPayload;
  allowanceContextKey: string;
  approvalDecisionKey: string;
  tradeContextKey: string;
  createdAt: number;
}
```

- 新存储 key 固定为 `w.swapApprovalSubmission.v1:{chainId}:{accountLowercase}`，不得覆盖或复用
  RouteFi 专用 key。
- 每个链/账户最多保留 20 条，按 `createdAt` 新到旧排列；超过 24 小时的记录视为过期并清理。
- 读取时忽略 schema、链、账户、地址、哈希或数值字段非法的条目，并在下次成功写入时清理；
  localStorage 不可用或单条损坏不得阻断当前页面，其对应链上状态仍可由页面恢复刷新重新核对。
- 广播成功后立即持久化；receipt 得到明确终态并完成 allowance 复查后删除。
- 刷新页面或重新连接同一账户/链时恢复通知与 receipt 跟踪。
- 恢复结果始终可以更新交易记录；allowance 复查使用记录中的稳定 `allowanceContextKey` 定位，
  不要求广播时的 `approvalDecisionKey` 或 `tradeContextKey` 仍匹配。当前按钮必须再使用当前
  ApprovalDecision/TradeContext 重新派生，不得用旧 key 直接开放按钮。
- 旧 `w.routefiSubmission.v1` 继续只读取其已支持的 RouteFi approval/batch 数据；新增来源无关存储
  不原地误解旧结构。迁移稳定后再单独清理旧 schema。
- 相同 `allowanceContextKey + stepKind` 的 pending/unknown 步骤不得重复广播，即使期间 required
  amount、approval mode 或 allowance revision 已变化也必须等待旧步骤终态；calldata/target
  作为恢复校验信息，但不能代替稳定语义去重键。
- EIP-5792 batch 继续由现有 RouteFi/通用 batch tracking 负责，但成功后必须失效并刷新对应
  allowance context。

## 9. 预计代码改动

主要入口：

- `src/ecosystems/evm/features/swap/components/SwapPanel.tsx`
- `src/ecosystems/evm/features/swap/components/submit/SwapSubmitAction.tsx`
- `src/ecosystems/evm/features/swap/components/submit/SwapTransactionButtons.tsx`
- `src/ecosystems/evm/features/swap/tx/swap-action-model.ts`
- `src/ecosystems/evm/features/swap/tx/swap-submit-attempt.ts`
- `src/ecosystems/evm/features/swap/page/use-swap-submit.ts`
- `src/ecosystems/evm/features/swap/page/use-swap-submit-attempt.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-controller.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-routefi-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-standard-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-async-context.ts`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/ecosystems/evm/domains/wallet/swap-approval-mode.ts`
- `src/ecosystems/evm/domains/wallet/swap-allowance-snapshot.ts`
- `src/ecosystems/evm/domains/wallet/transactions.ts`
- `src/ecosystems/evm/domains/routefi/types.ts`
- RouteFi 现有 pending tracking、恢复 runtime 与新增来源无关的 Swap approval tracking
- `src/ecosystems/evm/features/swap/tx/swap-machine.ts`，或在实施中明确其仅保留报价兼容状态
- RouteFi 与 internal final quote 构造入口
- `src/styles/components.css`
- 简中、繁中和英文国际化模块

不得引入新框架或依赖。共享 Button、loading、通知、receipt 跟踪、allowance snapshot、
Gas override、EIP-5792 和错误映射继续复用。

### 9.1 与 allowance 缓存计划的实施边界

[`swap-allowance-cache-invalidation-plan.md`](swap-allowance-cache-invalidation-plan.md) 是本计划的
前置依赖；其 snapshot API、stale/force refresh、Handler 共享周期、页面恢复刷新和 Gas Saving
定向失效必须先落地，或与本计划在同一开发阶段完成后再接入按钮和提交控制器。

缓存计划负责：

- allowance snapshot 的读取、revision、in-flight 去重、周期核对与事件驱动失效；
- 项目内授权管理撤销、页面恢复和 Gas Saving 切换后的刷新；
- receipt/batch 终态触发 allowance stale/refresh 的公共入口。

本计划负责：

- `ApprovalPlan`、`ApprovalDecisionSnapshot` 与按钮动作的纯派生；
- reset、approve、swap submit intent、互斥范围和执行入口分离；
- 来源无关 approval pending 的持久化、恢复及其与 snapshot 公共刷新入口的衔接；
- 普通流程与 EIP-5792 批量对同一授权决策的消费规则。

两个计划不得分别实现第二套 allowance timer、页面恢复监听器或 snapshot 存储。实施合并时先完成
公共缓存入口，再由本计划的 receipt/pending runtime 调用。

当前有效 [`../project-rules.md`](../project-rules.md) 仍保留“每个 `SubmitAttempt` 构造交易前强制
读取真实 allowance”的旧规则，与本计划及缓存计划冻结的点击零 allowance RPC 规则冲突。计划阶段
不提前修改生产规则；实施完成的同一提交必须原子删除/替换该旧句，写入 ready snapshot、事件刷新、
条件周期刷新和最终 Gas 预估的新规则，不得让两套规则同时存在。该文档更新是完成门禁，不是可选
清理项。

本计划当前实际运行范围只包括 RouteFi、已存在的 internal source、原生币和 Native Wrap/Unwrap。
直连 V2 Router 尚由 `bsc-v2-child-token-routing-plan.md` 负责开发；本计划只保证 ApprovalPlan、
spender 和按钮接口不写死 RouteFi/BSC，使该来源后续可以接入，不创建虚构 runtime，也不以尚未
实现的 V2 交易阻塞本计划完成。

## 10. 实施顺序

1. 先落地或同步合并 allowance 缓存计划的公共 snapshot 失效、刷新和共享周期入口。
2. 冻结 `ApprovalPlan`、`ApprovalDecisionSnapshot`、Allowance/ApprovalDecision/Trade 三层 key、
   Submit intent 和 pending schema，并增加单测。
3. 改造 RouteFi/internal final quote 与后台 allowance 预检，使 satisfied/action-required 都有稳定
   授权决策快照。
4. 给 `SubmitAttempt` 增加明确 `intent`，实现钱包请求阶段的页面级互斥、广播后的 approval/batch
   context 级锁，并完成旧 `SwapStatus` 职责收敛；普通单笔 Swap 不新增持久化 pending 锁。
5. 实现来源无关的 reset/approve pending 记录、receipt 终态检查和 allowance 复查。
6. 拆分 `onResetApproval`、`onApprove`、`onSwap` 入口及三个 controller 命令。
7. 分离 RouteFi 与 standard/internal runtime 的重置、目标授权和交易流程。
8. 把单一 `SwapAction` 拆成三个纯派生动作，实现普通 ERC-20 双按钮和 reset-to-zero 三按钮布局。
9. 保留 Gas Saving 单按钮和 EIP-5792 原子批量路径，按第 6.4 节让无授权步骤走普通单笔 Swap，
   只有包含授权步骤时进入原子批量。
10. 接入所有错误、receipt、pending 恢复、Quote 刷新和 stale context 处理。
11. 更新国际化、旧设备兼容样式和无障碍状态。
12. 完成单元、组件、页面和 E2E 回归。
13. 更新当前规则、状态、复用指南和 RouteFi 文档；必须原子替换 `project-rules.md` 中点击强制
    读取 allowance 的旧规则。
14. 删除本计划和已完成的关联缓存计划，并提交最终实现。

## 11. 测试矩阵

### 11.1 动作模型与组件

- 普通 ERC-20 检查中、需授权、授权中、已授权和失败状态。
- reset-to-zero 三按钮始终保持两行布局。
- allowance 为 0 时显示“无需重置”。
- allowance 非零且需更新时只开放重置按钮。
- 重置 receipt 成功但 allowance 仍非 0 时不开放授权。
- 精准授权超出范围时进入更新授权或重置流程。
- 已满足 allowance 的 ERC-20 生成 `steps=[]` 并稳定显示“已授权”。
- reset-to-zero 代币覆盖 allowance=0、已满足、额度不足和精准额度过高四种情况。
- 交易按钮只在授权策略满足时开放。
- Gas Saving 开启后只存在一个交易按钮。
- 原生币和 Wrap/Unwrap 不显示授权按钮。
- 网络不一致、余额不足、无报价和非法 recipient 的公共门禁。

### 11.2 提交流程

- 重置点击只发送 `approve(0)`。
- 重置成功不自动发送目标授权。
- 目标授权点击只发送 `approve(target)`。
- 目标授权成功不自动发送 Swap。
- 用户在授权钱包弹窗中取消后不创建 pending，按钮恢复为“授权 XXX”，交易保持禁用；再次授权
  可以正常拉起钱包且不得出现由旧 SubmitAttempt 导致的“交易超时”。
- 交易点击只发送 Swap。
- 目标授权前发现 allowance 又变为非零时重新要求重置。
- 授权成功后停留超过多个 Handler/allowance 周期，按钮保持与真实 allowance 一致；点击交易不
  增加 allowance RPC，并使用当前 executable calldata 完成最终 Gas 预估。
- 页面恢复刷新发现 allowance 被外部撤销时退回授权步骤；若撤销发生在 UI 检查之后，最终 Gas
  预估拦截且不拉起 Swap。
- stale/unknown allowance snapshot 不消费旧快照，点击不新增 allowance RPC，并触发后台刷新。
- ready snapshot 的 revision/context 不匹配时不得执行，最终 Gas 预估发现 allowance 已变化时不
  拉起钱包交易请求。
- reset/approve receipt reverted、receipt 未知、receipt 成功但 allowance 复查失败。
- reset 成功但复查仍非 0 时只开放重新重置。
- 每个普通点击最多发送一笔 approve。
- 当前 decision 无授权步骤时即使 Gas Saving 开启也只发送普通单笔 Swap，执行最终 Gas 预估且
  不调用 `wallet_sendCalls`；有授权步骤时才即时构造 EIP-5792
  `[reset?, approve?, swap]`，且不要求依赖前序 allowance 的独立 Swap 先通过必然失败的预估。
- 精准授权 + Gas Saving 批量成功并消耗 allowance 后，关闭 Gas Saving 保留表单、失效旧
  decision 并刷新 allowance，普通布局必须退回授权步骤，不能消费批量前快照发送 Swap。
- RouteFi 与内盘使用各自真实 spender；接口测试验证未来来源可注入 spender，不执行尚未实现的
  V2 Router 交易。
- Exact Input、Exact Output、精准授权和无限授权。
- 输入金额、切币、切链、切账户、切授权模式和 recipient 变化时拒绝迟到结果。
- spender、source、required amount 或 executable key 刷新变化时拒绝旧计划写回。
- 同时快速点击两个写入按钮时只有一个请求取得互斥锁。
- pending 重置、授权和批量交易恢复，且 reset 不得恢复成目标 approve。
- 页面刷新后恢复 standard/internal approval pending。
- pending 存储覆盖 24 小时 TTL、每链/账户 20 条上限、非法条目清理以及与
  `w.routefiSubmission.v1` 的隔离。
- 修改 required amount、approval mode、recipient、slippage 或 tokenOut 后，旧授权 receipt 仍按
  稳定 `AllowanceContextKey` 刷新 allowance，但必须按当前 `ApprovalDecisionKey` 和
  `TradeContextKey` 重新派生按钮。
- allowance revision 变化后，旧 approval pending 仍按 `AllowanceContextKey + stepKind` 阻止
  重复广播；旧上下文 pending 获得 txHash 后不冻结新 allowance context。
- 普通单笔 Swap 取得 txHash 后按现有交易记录流程结束提交入口，不创建本计划的持久化 trade
  pending；approval 和 EIP-5792 batch unknown 分别由通用 approval tracking 与现有 batch
  tracking 恢复。
- Gas Saving 能力发送前失效时不广播、不静默降级，关闭设置并恢复普通布局。
- 原生币和 Wrap/Unwrap 不执行 allowance read。

### 11.3 布局与兼容

- 430px Swap 面板、窄屏和旧移动浏览器布局。
- 两个授权按钮等宽，长 token symbol 不撑破容器。
- 交易按钮始终独占一行。
- loading、disabled、`aria-busy`、焦点顺序和屏幕阅读器文案。
- 明暗主题、警告滑点交易按钮和错误区回归。

### 11.4 验证命令

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm run test:unit
pnpm run build
pnpm run check:css-compat
pnpm run check:i18n
pnpm run test:e2e
```

自动化通过后，使用 Chrome 进行只读 UI 与钱包能力验收。真实 Approve、Swap 和原子批量
仍须由用户按链、资产、数量、spender 和费用逐笔确认。

## 12. 完成定义

- Gas Saving 关闭时，普通 ERC-20 授权与交易不再复用一个 CTA。
- reset-to-zero 代币稳定显示“重置授权 + 授权”第一行和“交易”第二行。
- 三个按钮各自只触发对应的一步，普通流程不自动串联。
- `ApprovalPlan` 和 `ApprovalDecisionSnapshot` 不保存 TxPayload；授权单笔与 EIP-5792 calls
  在提交前按当前 revision/context 即时生成，不能跨 revision 复用。
- allowance 使用稳定 `AllowanceContextKey`，授权决策使用包含 source/mode/required/revision 的
  `ApprovalDecisionKey`，Swap 使用 `TradeContextKey`；receipt 刷新和 pending 去重不得使用会随
  snapshot revision 改变的 key。
- 每个 ERC-20 写入入口只消费 ready、revision/context 完整匹配的 allowance snapshot，点击不新增
  allowance RPC；已知链上写入、项目内撤销、页面恢复和 Gas Saving 切换等失效/刷新触发规则由
  `swap-allowance-cache-invalidation-plan.md` 落地，最终 Gas 预估保留链上执行兜底。
- 旧上下文、迟到 receipt 和外部 allowance 变化不能错误开放后续按钮。
- 钱包请求阶段使用页面级互斥；广播后 approval pending 只锁定相同 allowance context/step，
  EIP-5792 batch 继续由现有 tracking 负责，普通单笔 Swap 不新增持久化 pending 锁，且均不得冻结
  用户切换后的无关上下文。
- 来源无关 approval pending 使用固定新 key、24 小时 TTL、20 条上限和损坏数据隔离；allowance
  复查按稳定 AllowanceContext 定位，按钮始终按当前 ApprovalDecision/TradeContext 重算。
- Gas Saving 开启且能力可用时只显示一个交易按钮，并保留现有 EIP-5792 原子批量。
- Gas Saving 开启但无需授权时走普通单笔 Swap；只有存在授权步骤时使用 EIP-5792 原子批量。
- 原生币、Wrap/Unwrap、RouteFi 和现有内盘行为正确；接口未写死来源或 spender，可供后续直连
  V2 Router 计划接入。
- 不影响 Liquidity、授权管理弹层、交易记录、Gas、报价和首屏运行时边界。
- lint、TypeScript、单元测试、构建、CSS/i18n 门禁和 E2E 全部通过。
- `project-rules.md` 中点击强制读取 allowance 的旧规则已在同一实施提交中原子替换，不存在
  与本计划相反的有效规则。
- 最终行为写入当前有效文档，本计划在实施完成后删除。
