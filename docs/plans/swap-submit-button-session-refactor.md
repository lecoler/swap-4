# Swap 交易按钮与提交会话重构开发计划

更新时间：2026-07-21  
状态：执行中（分支：`refactor/swap-submit-session-buttons`）
实施范围：BSC/EVM Swap 主按钮、提交状态、钱包按钮复用  

## 执行进度（2026-07-21）

- 已完成阶段 0–7：建立基线、语义动作模型、多按钮唯一渲染、固定 CTA slot、`SubmitAttempt` 会话、既有 readiness 等待，以及 RouteFi/其他模式接入。
- 已完成阶段 9：抽取共享钱包按钮，Header、EVM Swap 与 Solana Swap 已复用同一呈现和无障碍契约。
- 已完成阶段 10 的自动化部分：全量单元测试、lint、生产构建、严格首屏预算和 23 项 E2E 均通过；未触发真实钱包签名或真实资金交易。
- 阶段 8 的 runtime 拆分已完成：native-wrap/内盘等非 RouteFi 流程迁入 `swap-standard-submit-runtime.ts`，RouteFi 授权、原子批量、Gas 预估/fallback 与跟踪迁入 `swap-routefi-submit-runtime.ts`；两者均为按需 chunk，原入口从 939 行降至 468 行。
- BSC 主网已两次完成“BNB 预填金额 → 导入 BULLA → 首次点击立即 loading → 拉起钱包确认页 → 用户拒签 → loading 退出”的非广播验证。第二次严格按先填 `0.0001 BNB`、再用完整合约地址导入的顺序执行；导入未清空金额，首个展示报价出现后第一次点击即进入禁用的“准备交易中”，钱包取消后保留输入和报价、恢复可点击“交易”并显示“用户已取消”。钱包 `4001` 拒签 E2E 同步固定该恢复路径且不产生交易记录。
- 剩余工作：阶段 8 继续删除 `resolveSubmitState` 与旧 `SwapStatus` CTA 兼容分支；完成后再关闭计划并删除本文件及 docs 索引入口。

## 1. 背景

当前 EVM Swap 使用一套混合状态同时描述询价、授权和交易提交，主按钮再通过集中式条件判断决定文案、禁用和 loading。该结构存在以下问题：

1. 导入新代币后，即使界面已经出现展示报价，executable quote、Handler 测税或 readiness 仍可能在后台准备。
2. 用户第一次点击时，部分异步步骤先于稳定的提交 loading 展示，表现为按钮短暂无反应。
3. Quote 刷新可以继续写入混合状态，迟到的报价结果可能覆盖 `finalLoading`。
4. 钱包、表单阻断、报价、授权、批量交易和 Swap 提交的判断集中在同一个按钮状态解析器内，修改风险高。
5. Header、Swap 和交易记录存在语义相同但实现分散的连接钱包按钮。

本计划通过“多个语义按钮 + 唯一条件渲染 + 独立提交会话”解决上述问题。仅拆分 JSX 不能解决异步状态覆盖，因此按钮组件、Quote/Submit 状态隔离和 `SubmitSession` 必须作为同一项重构交付。

## 2. 目标

### 2.1 核心目标

1. 用户导入新代币、看到报价后，第一次点击交易按钮立即出现 loading。
2. 同一次点击自动等待 executable quote、Handler 测税和已经启动的 readiness，不要求再次点击。
3. Quote 刷新不能覆盖交易中的 loading。
4. 将单一复杂按钮拆成多个语义按钮，由 Preact 条件渲染唯一按钮。
5. 将连接钱包按钮提升为共享组件，在 Header、Swap 和交易记录复用。
6. 将大型提交 runtime 按 session、preflight、模式、授权、Gas 和跟踪职责拆分。
7. 保持授权、批量交易、Native Wrap、内盘交易和 Solana 已验证行为不变。

### 2.2 非目标

- 不调整 RouteFi 报价周期、路径发现、QuoteRate 或 Route 缓存策略。
- 不修改 Handler 合约、ABI 或链上调用参数。
- 不增加 balance、allowance、`eth_gasPrice` 或 wallet capability 请求。
- 不修改最终 Gas 估算和公共 RPC fallback 策略。
- 不改变普通授权后需要再次确认 Swap 的现有交互。
- 不顺带重构流动性页面。
- 不引入新框架、状态库或第三方依赖。

## 3. 必须保持的项目约束

- 项目继续使用 Preact、TypeScript、Vite 和 pnpm。
- UI 继续复用现有 `Button`、`LoadingInline`、国际化和 CSS 体系。
- RouteFi 点击事件不得重新读取 balance、allowance、`eth_gasPrice` 或 wallet capability。
- readiness 预取仍必须在用户点击前启动；提交意图按钮可以在已有读取处于 in-flight 时点击，真正进入钱包授权、批量或 Swap 前必须取得全部同资源 key 的 ready 快照。
- 点击只允许认领现有 readiness snapshot/in-flight，不得通过 `ensure*`、`load*` 或 `refresh*` 新建 balance、allowance、`eth_gasPrice` 或 capability 请求。
- 非批量 RouteFi 点击阶段只允许执行最终 `eth_estimateGas`、钱包授权和钱包交易请求。
- executable quote 必须与当前 chain、钱包、币对、方向、金额、滑点和 fee config 完全匹配。
- Quote 在等待依赖、`approveReady`、`approvalPending` 和 `swapReady` 阶段继续刷新。
- 只有认领原子执行快照后正在构造或发送交易的阶段暂停 Quote；等待 executable quote 时不得暂停 Quote。
- 页面同一时刻只能挂载一个交易按钮，不使用 CSS 隐藏多个真实按钮。
- CTA 容器高度固定，切换按钮不得造成布局跳动。
- 现有交易参数、GasLimit 余量、Gas Price 冻结、错误分类和 receipt 跟踪行为保持不变。
- 真实钱包请求发出前允许取消；请求发出后只能使 UI session 失效，已经返回的 hash/batchId 仍必须进入通知、历史和 receipt 跟踪。

## 4. 目标架构

```text
钱包状态 ─┐
表单状态 ─┤
报价状态 ─┼─> resolveSwapAction() ─> SwapAction
Readiness ─┤                              │
提交会话 ─┘                              ▼
                                  SwapSubmitAction
                                           │
                                条件渲染唯一真实按钮
```

点击后的主流程：

```text
用户点击
  ↓
同步创建 SubmitSession
  ↓
立即切换 waitingDependencies
  ↓
浏览器渲染 Loading
  ↓
异步加载提交模块
  ↓
等待已有 Readiness / Handler Tax / Executable Quote（Quote 调度保持运行）
  ↓
原子认领 ExecutionSnapshot 并校验上下文
  ↓
切换 buildingTransaction 并暂停 Quote
  ↓
Approve / Batch / Swap
  ↓
钱包确认
  ↓
获得交易 Hash
  ↓
CTA 退出 Loading，Receipt 转入后台跟踪
```

## 5. 状态模型拆分

### 5.1 QuoteActionSnapshot

不新增与 preview、quote key 重复的可写 `QuotePhase`。按钮层从现有报价事实派生只读快照，避免形成第二套报价状态源：

```ts
interface QuoteActionSnapshot {
  displayStatus: 'empty' | 'loading' | 'ready' | 'unavailable';
  displayContextKey?: string;
  hasExecutableSnapshot: boolean;
  executableQuoteKey?: string;
  isDisplayFresh: boolean;
  sourceStatus?: 'launched' | 'tradingUnavailable' | 'rateLimited' | 'error';
}
```

派生规则：

- `displayStatus` 只描述用户当前看到的报价，不赋予执行权限。
- `hasExecutableSnapshot` 继续同时校验 expected/current/executable/result key、preview 和 source。
- `isDisplayFresh` 只驱动后台刷新；3000ms freshness 到期不得清除 matching executable snapshot。
- `displayContextKey` 与当前用户输入上下文不匹配时，不得用于启用提交意图。
- 内盘 `launched`、`tradingUnavailable`、限流和错误状态必须保留专用业务语义。

Quote runtime 继续负责 preview、quote result 和 key；它禁止写入 SubmitAttempt 状态。

### 5.2 SubmitAttemptState

提交状态使用携带 sessionId/contextKey 的判别联合，而不是裸枚举：

```ts
type SubmitAttemptState =
  | { phase: 'idle' }
  | { phase: 'waitingDependencies'; sessionId: number; intent: SubmitIntent; deadline: number }
  | { phase: 'buildingTransaction'; sessionId: number; snapshot: ExecutionSnapshot }
  | { phase: 'approveReady'; sessionId: number; snapshot: ExecutionSnapshot }
  | { phase: 'approving'; sessionId: number; snapshot: ExecutionSnapshot }
  | { phase: 'approvalPending'; sessionId: number; snapshot: ExecutionSnapshot; txHash: `0x${string}` }
  | { phase: 'swapReady'; sessionId: number; snapshot: ExecutionSnapshot }
  | { phase: 'batchSubmitting'; sessionId: number; snapshot: ExecutionSnapshot }
  | { phase: 'swapSubmitting'; sessionId: number; snapshot: ExecutionSnapshot }
  | { phase: 'failed'; sessionId: number; error: SubmitFailure };
```

### 5.3 CTA 与 Quote 调度矩阵

| Submit phase | CTA Loading | Quote 调度 | 是否接受点击 |
| --- | --- | --- | --- |
| `idle` | 否 | 开启 | 由表单/报价决定 |
| `waitingDependencies` | 是 | 开启 | 否，防重复 |
| `buildingTransaction` | 是 | 暂停 | 否 |
| `approveReady` | 否 | 开启 | 是，推进同一 session |
| `approving` | 是 | 暂停 | 否 |
| `approvalPending` | 是 | 开启 | 否 |
| `swapReady` | 否 | 开启 | 是，推进同一 session |
| `batchSubmitting` | 是 | 暂停 | 否 |
| `swapSubmitting` | 是 | 暂停 | 否 |
| `failed` | 否 | 开启 | 按 failure recovery 决定 |

### 5.4 状态隔离规则

- Quote runtime 禁止调用 `setSubmitAttempt()`。
- Submit runtime 可以请求统一 Quote 协调器确保期望 key 被调度，但不得直接写 Quote 成功状态。
- 活跃且上下文匹配的 SubmitAttempt 具有最高 CTA 展示优先级。
- SubmitAttempt 的每次 transition 必须同时校验 `sessionId`，迟到任务不得覆盖新 session。
- 每个异步边界返回后都必须校验 session、用户意图上下文和不可取消临界点。
- 钱包请求返回 hash/batchId 后，即使 UI session 已失效，也必须记录真实交易并继续 receipt 跟踪。

## 6. SwapAction 联合类型

新增纯展示决策模型：

```ts
type SwapAction =
  | { kind: 'connectWallet'; label: string }
  | { kind: 'selectToken'; label: string }
  | { kind: 'enterAmount'; label: string }
  | { kind: 'invalidAmount'; label: string }
  | { kind: 'insufficientBalance'; label: string }
  | { kind: 'quoteSearching'; label: string }
  | { kind: 'quoteUnavailable'; label: string }
  | { kind: 'readinessFailed'; label: string }
  | { kind: 'launched'; label: string }
  | { kind: 'tradingUnavailable'; label: string }
  | { kind: 'rateLimited'; label: string }
  | { kind: 'failed'; label: string; retryable: boolean }
  | { kind: 'submitIntent'; label: string; warning: boolean }
  | { kind: 'preparing'; label: string }
  | { kind: 'approve'; label: string }
  | { kind: 'approving'; label: string }
  | { kind: 'approvalPending'; label: string }
  | { kind: 'confirmSwap'; label: string; warning: boolean }
  | { kind: 'batchSubmitting'; label: string }
  | { kind: 'swapSubmitting'; label: string };
```

`resolveSwapAction()` 按以下顺序判断：

1. 当前上下文是否存在活跃 SubmitAttempt。
2. 当前 SubmitAttempt 是否处于 loading、approveReady 或 swapReady 阶段。
3. 钱包是否连接。
4. 是否已选择输入、输出代币。
5. 金额格式是否合法且大于零。
6. 输入币余额是否明确不足。
7. 内盘是否已 launched 或 trading unavailable。
8. Quote 是否限流、明确不可用或发生可展示错误。
9. 是否没有任何当前上下文展示报价且仍在搜索。
10. readiness 是否明确失败。
11. 是否已具备授权、批量或 Swap 条件。
12. readiness 或 executable quote 是否仍在准备。
13. Native Wrap/Unwrap 或其他模式的自定义提交文案。
14. 默认可提交状态。

该函数必须保持纯函数，不触发状态更新、网络请求、动态 import 或钱包操作。

## 7. 多按钮组件设计

建议目录：

```text
src/ecosystems/evm/features/swap/components/submit/
├── SwapSubmitAction.tsx
├── SwapActionButton.tsx
├── SwapBlockedButtons.tsx
└── SwapTransactionButtons.tsx
```

### 7.1 SwapActionButton

作为 Swap CTA 的私有基础组件，统一处理：

- 复用 shared `Button`。
- `swap-cta` 和 warning 样式。
- `block`、`size`、`loading`。
- `aria-label`、`aria-busy`。
- `type="button"`。

### 7.2 阻断类按钮

放入 `SwapBlockedButtons.tsx`：

- `SelectTokenButton`
- `EnterAmountButton`
- `InvalidAmountButton`
- `InsufficientBalanceButton`
- `QuoteSearchingButton`
- `QuoteUnavailableButton`
- `ReadinessFailedButton`
- `LaunchedButton`
- `TradingUnavailableButton`
- `RateLimitedButton`
- `SubmitFailedButton`

这些组件只接收显示数据，不自行读取 Swap 上下文。

### 7.3 交易类按钮

放入 `SwapTransactionButtons.tsx`：

- `SubmitIntentButton`
- `PreparingSwapButton`
- `ApproveTokenButton`
- `ApprovingButton`
- `ApprovalPendingButton`
- `ConfirmSwapButton`
- `BatchSubmittingButton`
- `SwapSubmittingButton`

### 7.4 SwapSubmitAction

`SwapSubmitAction` 根据 `SwapAction.kind` 使用 `switch` 返回唯一按钮。每个分支只允许挂载一个真实 `<button>`，不得预先挂载全部按钮再通过 CSS 控制显隐。

多个组件切换会替换按钮 DOM。CTA slot 必须记录切换前焦点是否位于按钮内：loading 阶段只通过 `aria-live` 宣告状态，不抢夺焦点；进入新的 `approveReady`/`swapReady` 可操作按钮时，仅在原焦点位于 CTA 的情况下把焦点转移到新按钮。

## 8. 共享钱包按钮

建议新增：

```text
src/shared/components/wallet/
├── ConnectWalletButton.tsx
├── WalletAccountButton.tsx
└── types.ts
```

### 8.1 ConnectWalletButton

该组件只表达“当前未连接钱包”：

```ts
interface ConnectWalletButtonProps {
  label: string;
  layout: 'compact' | 'block';
  loading?: boolean;
  className?: string;
  onConnect: () => void;
}
```

计划复用位置：

| 位置 | 布局 |
| --- | --- |
| EVM Header | `compact` |
| Solana Header | `compact` |
| EVM Swap | `block` |
| Solana Swap | `block` |
| 交易记录空状态 | `block` |

共享范围只包含按钮呈现与无障碍契约，不统一钱包发现/连接行为：Header 和 Solana Swap 继续打开钱包选择弹层；EVM Swap 默认保留当前 `connectWallet()` 行为，除非另有产品决定。`onConnect` 由调用方注入，shared 组件不得检测 provider、选择钱包或发起账户请求。

### 8.2 WalletAccountButton

该组件只表达“钱包已经连接”，负责展示钱包图标、压缩地址和移动端末四位地址，点击后打开钱包详情。它不与 `ConnectWalletButton` 合并，因为两者点击语义不同。

### 8.3 Header 统一

1. 保留 EVM `AppHeader` 作为 view-model adapter。
2. EVM adapter 计算 chain、network mismatch、wallet label/icon 和 mobile label。
3. 实际 Header 布局统一交给 shared `AppHeaderView`。
4. `AppHeaderView` 根据 `wallet.connected` 渲染连接按钮或账户按钮。
5. Solana 继续使用同一个 `AppHeaderView`。

Header 现有按钮没有 `app-button` class；改用 shared `Button` 前必须验证并补齐 class contract，防止 PC/移动端尺寸、connected 样式、hover/focus 和文本截断发生变化。

## 9. SwapPanelView 改造

将 shared `SwapPanelView` 改为接收 action slot：

```ts
interface SwapPanelViewProps {
  submitAction: ComponentChildren;
}
```

布局固定为：

```tsx
<div class="swap-submit-slot" aria-live="polite" aria-atomic="true">
  {props.submitAction}
</div>
```

CSS 要求：

```css
.swap-submit-slot {
  margin-top: 10px;
  min-height: 50px;
  width: 100%;
}

.swap-submit-slot > .swap-cta {
  margin-top: 0;
}
```

迁移要求：

- EVM 传入 `<SwapSubmitAction />`。
- Solana 传入现有简单提交按钮，不引入 EVM 状态模型。
- shared view 不再负责 `submitText`、`submitDisabled`、`submitLoading` 和 `onSubmit`。

## 10. SubmitSession 设计

### 10.1 用户意图与执行快照

```ts
interface SubmitIntent {
  chainId: number;
  account: `0x${string}`;
  tokenIn: Token;
  tokenOut: Token;
  editedSide: EditedSide;
  activeAmount: string;
  swapMode: SwapMode;
  userSlippagePreferenceRevision: number;
}

interface SubmitSession {
  id: number;
  intent: SubmitIntent;
  intentContextKey: string;
  startedAt: number;
  deadline: number;
  abortController: AbortController;
  irreversible: boolean;
}

interface ExecutionSnapshot {
  sessionId: number;
  intentContextKey: string;
  expectedQuoteKey: string;
  preview: PreviewQuote;
  quoteResult: QuoteResult;
  route?: RouteFiOnchainRoute;
  balance: bigint;
  allowance?: bigint;
  atomicBatchSupported?: boolean;
  gasPriceWei: string;
  finalQuote: FinalQuote;
}

interface SubmitFailure {
  code: string;
  message: string;
  recovery: 'retryDependencies' | 'approveReady' | 'approvalPending' | 'swapReady' | 'reset';
}
```

Session 只存在于当前页面内存，不持久化。

### 10.2 上下文身份

`intentContextKey` 只绑定用户主动意图：

- chainId
- wallet account
- tokenIn/tokenOut
- editedSide
- 用户主动输入金额
- 当前 Swap mode
- 用户手动滑点偏好 revision

有效滑点、fee mode/config、QuoteEngine identity 和 Handler tax evidence 用于现有 canonical expected quote key/执行快照，不直接作为用户意图取消条件。必须复用 `buildExpectedSwapSubmitQuoteKey()` 和现有配置来源，不得新增平行的 Quote key 算法。

同一 session 内允许：

- 被动预估金额随 Quote 更新。
- Handler 测税应用后有效滑点变化。
- 因上述有效滑点变化重新派生 expected quote key 并继续等待。

用户主动修改金额、币对、编辑方向、手动滑点偏好、钱包、链或 Swap mode 时取消 session。

### 10.3 同步创建

点击处理函数不再承担完整异步流程：

```ts
const handleSubmit = () => {
  const session = beginSubmitSession(captureSubmitIntent());
  if (!session) return;
  void continueSubmitSession(session);
};
```

`beginSubmitSession()` 必须同步执行：

1. 检查是否已有活跃 session。
2. 生成当前 context key。
3. 写入 session ref，立即锁定 loading phase 的重复点击。
4. 清空上一次提交错误。
5. 设置 `SubmitAttemptState.phase = 'waitingDependencies'`。
6. 返回 session。

动态 `import()`、Handler 测税、Quote 等全部放入 `continueSubmitSession()`。continuation 在 session 状态写入后不得执行重同步工作，并必须立即进入异步边界，保证浏览器先渲染 loading；组件测试要断言 spinner DOM 已出现，不能只断言 setter 被调用。

### 10.4 Session 推进与重复点击

- `waitingDependencies`、`buildingTransaction`、`approving`、`approvalPending`、`batchSubmitting`、`swapSubmitting` 拒绝重复点击。
- `approveReady` 点击推进同一个 session 到 `approving`。
- 授权成功后保留同一个 session identity，释放授权前冻结的 Route/ExecutionSnapshot，按最新 allowance、有效滑点和 Quote 重新认领 Swap `ExecutionSnapshot`，再进入 `swapReady`。
- `swapReady` 点击推进同一个 session 到 `swapSubmitting`。
- 用户拒绝、明确失败、超时或交易提交完成后进入 terminal transition 并清理 session。
- approval receipt 状态未知时保持 `approvalPending`，保留恢复入口，不得误回 `approveReady` 引导重复授权。

### 10.5 取消条件

以下任一内容变化必须使旧 session 失效：

- 钱包断开或账户变化
- chainId 变化
- tokenIn/tokenOut 变化
- 输入方向变化
- 用户主动金额变化
- 用户手动滑点偏好变化
- fee config 变化
- Swap mode 变化

取消后调用 `abortController.abort()`、清除 UI session ref，并阻止迟到任务覆盖新状态或弹出旧上下文错误。

### 10.6 不可取消临界点

- 钱包请求发出前：允许真正取消等待和构造任务。
- 钱包请求发出但尚无 hash/batchId：不能保证取消钱包 UI，只能让页面 session 失效并校验迟到结果。
- 获得 hash/batchId 后：必须标记 `irreversible=true`；即使用户切币、切链或离开当前表单，也必须记录通知、交易历史和后台 receipt，不得丢弃已发送交易。
- 任何地址继续使用现有 `Address`/`0x${string}` 类型和标准化工具，不截断、猜测或在提交逻辑中新硬编码地址。

## 11. Readiness 状态化

UI 只使用可序列化 snapshot，不把 Promise 存入 Preact state：

```ts
type ReadinessState<T> =
  | { status: 'idle' }
  | { status: 'loading'; resourceKey: string }
  | { status: 'ready'; resourceKey: string; value: T }
  | { status: 'failed'; resourceKey: string; message: string };
```

覆盖：

- balance readiness
- allowance readiness
- Gas Price readiness
- wallet capability readiness

| Readiness | CTA 行为 |
| --- | --- |
| `idle` | 阻止提交，说明预取未启动 |
| `loading` | 允许表达提交意图，点击后显示 `waitingDependencies` 并等待已有 Promise |
| `ready` | 直接消费当前快照 |
| `failed` | 阻止提交并显示明确原因 |
| resource key 不匹配 | 不得消费旧值 |

每类 readiness 继续使用现有独立资源身份：

- balance：chain/account/token；
- allowance：chain/account/token/spender，金额变化只比较 raw allowance；
- capability：walletId/account/chain；
- Gas Price：walletId/account/chain，并冻结设置弹层的当前档位/值。

Promise 继续保存在各 domain cache 的 `inFlight` Map。实现只补充只读 `getPending*()`、`waitForPending*()` 或 subscribe API；`waitForExistingReadiness()` 只能读取 ready snapshot、认领已注册 Promise、响应 AbortSignal、检查 resource key 和处理失败，不得调用 `ensure*`、`load*` 或 `refresh*` 创建请求。

全部依赖 ready 后必须在一次同步步骤中创建 `ExecutionSnapshot`，同时复核 expected/current/executable/result key 和所有 resource key。原子认领成功后才进入 `buildingTransaction` 并暂停 Quote。

## 12. 导入新代币专项流程

1. 自定义代币 metadata/pool-kind 探测完成。
2. 当前币对切换完成。
3. 清空旧 executable key。
4. 保留用户已经输入的 BNB 金额。
5. 立即启动新上下文 Quote。
6. 同时启动新上下文 readiness 预取。
7. 获得展示报价后允许用户点击提交意图。
8. 点击后同步进入 `waitingDependencies`，CTA 立即 loading，Quote 调度保持运行。
9. executable quote 尚未到达时等待当前上下文 Quote。
10. Quote 到达后同一个 session 自动继续，不要求第二次点击。
11. Quote 超时或失败时结束 session，显示明确错误。

沿用现有从点击开始计算的单一 15 秒端到端 deadline；Handler Tax 注册、结果应用和 executable quote 共享该 deadline，不得分别各等待 15 秒。期望 quote key 同一 session 只通过统一协调器主动调度一次。

## 13. 提交 runtime 拆分

建议目录：

```text
src/ecosystems/evm/features/swap/page/submit/
├── use-swap-submit-session.ts
├── swap-submit-session.ts
├── swap-submit-context.ts
├── swap-submit-preflight.ts
├── swap-submit-readiness.ts
├── swap-submit-controller.ts
├── routefi-submit.ts
├── internal-submit.ts
├── native-wrap-submit.ts
├── approval-submit.ts
├── batch-submit.ts
├── gas-estimation.ts
└── receipt-tracking.ts
```

| 模块 | 职责 |
| --- | --- |
| `swap-submit-session` | session 创建、锁、取消和清理 |
| `swap-submit-context` | context key 生成与匹配 |
| `swap-submit-preflight` | 钱包、币对、金额、余额纯校验 |
| `swap-submit-readiness` | 等待已有 readiness |
| `swap-submit-controller` | 按 mode 调度流程 |
| `routefi-submit` | 测税、Quote 和 RouteFi calldata |
| `internal-submit` | FourMeme/OpenFour/Flap |
| `native-wrap-submit` | Wrap/Unwrap |
| `approval-submit` | ERC-20 授权 |
| `batch-submit` | EIP-5792 原子批量 |
| `gas-estimation` | 钱包估算和允许的 RPC fallback |
| `receipt-tracking` | hash、通知、历史和后台确认 |

拆分过程中不改变交易参数；旧 runtime 在所有调用迁移完成后一次性删除，避免长期保留双轨逻辑。

## 14. Loading 生命周期

### 14.1 QuoteSearchingButton

有有效金额、没有任何非零展示报价且 Quote 正在请求时展示。它属于报价 loading，按钮保持禁用。

### 14.2 PreparingSwapButton（waitingDependencies）

从用户点击开始，覆盖：

- 动态模块加载
- 等待已有 readiness
- 等待 Handler 测税
- 等待当前有效滑点对应的 executable quote

它必须在任何异步操作之前出现，同时保持 Quote 和 Handler 调度运行。

### 14.3 BuildingTransactionButton

原子 `ExecutionSnapshot` 认领完成后进入，覆盖 Route 冻结、final quote/calldata 构造和进入钱包请求前的最终校验。该阶段开始暂停 Quote。

### 14.4 ApprovingButton 与 ApprovalPendingButton

- `ApprovingButton`：从准备调用钱包授权开始，持续到钱包返回 hash。
- `ApprovalPendingButton`：从授权 hash 返回开始，持续到 receipt 确认。
- `approvalPending` 期间 Quote 继续刷新；receipt 未知时保持 pending，并保留恢复入口。

### 14.5 BatchSubmittingButton

覆盖批量能力调用、钱包确认和 batch hash 获取。

### 14.6 SwapSubmittingButton

覆盖最终 `eth_estimateGas`、允许的公共 RPC fallback、钱包确认和获得交易 hash。

### 14.7 退出 Loading

以下情况退出 loading：

- 用户拒绝钱包请求
- 依赖失败或超时
- session 上下文失效
- 获得 Swap 交易 hash
- 授权完成并进入需要再次点击的 `swapReady`

Swap receipt 继续后台跟踪，不让 CTA 长时间保持 loading。

### 14.8 失败恢复

- 模块加载失败、依赖超时：回到按当前 Quote 派生的可重试 action。
- allowance changed/not ready：只标记对应 allowance resource stale，由现有非点击预取路径复查。
- balance stale：只触发既有 dirty refresh，不能在同次点击补读。
- approval reverted：进入 failed，允许重新授权；approval receipt unknown 保持 pending。
- insufficient output/Gas 失败后的 Handler Tax retry：复用当前 session 和剩余/新定义的恢复 deadline，重新等待有效滑点 Quote，不重复测税。
- 用户拒绝钱包：回到 `approveReady` 或 `swapReady`，保留已认领 snapshot 是否可继续由当前上下文复核决定。

## 15. 开发阶段

### 阶段 0：建立行为基线

工作内容：

- 检查 Git 工作区。
- 运行现有 submit state、SwapPanel、useSwapSubmit 和 runtime 测试。
- 使用 pnpm 启动开发环境。
- 使用 Control Chrome 复现导入新代币后的首次点击问题。
- 记录按钮文案、状态写入时序和 RPC 数量。

验收：

- 自动化测试能够稳定描述当前缺陷。
- 明确区分 readiness 导致按钮不可点击，以及 Quote 写回覆盖 submit loading 两个根因。
- 现有“setter 收到 finalLoading”测试不算完成，必须在集成 DOM 中复现 spinner 被覆盖或按钮不可点击。

### 阶段 1：建立新类型和纯状态模型

工作内容：

- 新增派生 `QuoteActionSnapshot`、`SubmitAttemptState`、`SubmitIntent`、`ExecutionSnapshot` 和 `SwapAction`。
- 新增 `resolveSwapAction()`。
- 为所有 action 优先级编写纯函数测试。
- 建立 Submit phase 与 Quote 调度矩阵、失败恢复表和不可取消临界点测试。

验收：

- 所有输入组合只返回一个 action。
- 提交状态优先级不受 Quote 状态影响。
- `waitingDependencies` 不暂停 Quote，`buildingTransaction` 才暂停 Quote。
- 自动滑点更新和被动金额变化不会取消 session。

### 阶段 2：实现多按钮组件

工作内容：

- 新增基础、阻断和交易按钮。
- 新增 `SwapSubmitAction`。
- 增加固定 CTA slot。

验收：

- 任意状态 DOM 只有一个 CTA 按钮。
- 尺寸、颜色、warning 和 loading 与现有 UI 一致。
- 状态切换不产生布局跳动。

### 阶段 3：改造 SwapPanelView

工作内容：

- shared view 改为接收 `submitAction`。
- EVM 接入 `SwapSubmitAction`。
- Solana 传入原有简单按钮。
- 更新 shared shell UI 测试。

验收：

- EVM 使用多按钮。
- Solana 行为和视觉不变。
- shared view 不再理解 EVM 提交状态。

### 阶段 4：实现 SubmitSession

工作内容：

- 新增 session ref、SubmitIntent 和 canonical context key。
- 点击同步创建 session。
- 重复点击在 ref 层立即阻断。
- 接入取消和过期保护。
- 定义 approveReady/swapReady 推进同一个 session 和不可取消临界点。
- 动态 import 移到 session 创建之后。

验收：

- 第一次点击后的下一次渲染立即出现 spinner DOM。
- unresolved Promise 期间 spinner 始终存在。
- 连续点击只执行一次。
- context 变化后旧流程无法写回。

### 阶段 5：接入 Readiness 等待

工作内容：

- UI readiness 改为不含 Promise 的四态 snapshot。
- 在现有 domain inFlight cache 上暴露只读 pending/subscribe 能力。
- 新增 `waitForExistingReadiness()`。
- 保证点击不发起 readiness RPC。

验收：

- readiness loading 时允许接收提交意图。
- 点击后等待已有任务。
- readiness 失败能退出 loading。
- RPC spy 证明点击没有新增相关读取。
- balance、allowance、capability 和 Gas Price 使用各自稳定 resource key，不因金额变化重复读取 raw allowance。

### 阶段 6：迁移 RouteFi 提交

工作内容：

- 接入 Handler Tax 等待。
- 接入 executable quote 等待。
- 接入 final quote 和 Route 冻结。
- 所有依赖 ready 后原子创建 `ExecutionSnapshot`，再暂停 Quote。
- 接入 approve、batch 和 swap。
- 每次 await 后校验 session。

验收：

- 导入新代币后第一次点击自动继续。
- Quote 刷新不能关闭 CTA loading。
- 15 秒超时正确退出。
- final calldata 使用当前上下文 Quote。
- Handler Tax 引起有效滑点变化时同一 session 继续并只调度一次新 key Quote。

### 阶段 7：迁移其他交易模式

工作内容：

- Native Wrap/Unwrap。
- FourMeme、OpenFour、Flap。
- ERC-20 普通授权。
- 授权后第二次确认流程。
- 保留 launched、tradingUnavailable、rateLimited、error 和模式自定义文案。

验收：

- 所有既有模式通过原测试。
- RouteFi readiness 不被错误应用到其他模式。
- approval receipt unknown、用户拒绝和恢复路径与现有语义一致。

### 阶段 8：拆分旧 runtime 并清理

工作内容：

- 拆分大型 runtime。
- 删除旧 `resolveSubmitState`。
- 让旧 `SwapStatus` 不再控制 CTA；只有 launched/tradingUnavailable/rateLimited/error 等来源状态都迁入派生 `QuoteActionSnapshot` 后，才删除不再使用的混合成员或整个类型。
- 删除旧 loading 推导和重复 controller。

验收：

- 项目只有一套 SubmitAttempt 状态事实源，Quote 事实继续来自现有 preview/result/key/source status。
- Quote 和 Submit 状态不再混合。
- 不保留旧状态兼容分支。

### 阶段 9：钱包按钮复用

工作内容：

- 新增连接按钮和账户按钮。
- `AppHeaderView` 使用共享按钮。
- EVM Header 改为 view-model adapter。
- Swap、Solana 和交易记录接入共享连接按钮。

验收：

- 未连接状态使用同一组件。
- 已连接 Header 使用账户按钮。
- PC、移动端钱包地址和图标保持不变。

### 阶段 10：文档与完整验证

工作内容：

- 更新 `project-rules.md`。
- 更新 `frontend-reuse-guide.md`。
- 更新 `project-status.md`。
- 增加真实钱包人工验收项。
- 执行全部自动化验证。
- 执行 submit runtime preload、bundle report 和首屏 runtime 边界检查。
- 全部验收完成后删除本计划文件及 `docs/README.md` 的待执行入口，最终行为归入长期文档并由 Git 历史保留计划。

验收：

- 长期文档只描述最终行为。
- lint、单元测试、构建、E2E、bundle 和首屏边界全部通过。

## 16. 测试计划

### 16.1 单元测试

重点调整或新增：

- `tests/unit/swap-action-model.test.ts`
- `tests/unit/swap-machine.test.ts`
- `tests/unit/swap-panel.test.tsx`
- `tests/unit/use-swap-submit.test.tsx`
- `tests/unit/swap-submit-runtime.test.ts`
- `tests/unit/swap-runtime-preload.test.ts`
- `tests/unit/swap-quote-status-helpers.test.ts`
- `tests/unit/swap-allowance-readiness.test.ts`
- `tests/unit/app-header.test.tsx`
- `tests/unit/app-header-view.test.tsx`
- `tests/unit/solana-swap-page.test.tsx`
- `tests/unit/shared-shell-ui.test.tsx`

核心断言：

1. 每种状态只渲染一个按钮。
2. 点击后 spinner DOM 同步进入 `waitingDependencies`。
3. deferred Quote Promise 不能让 loading 消失。
4. deferred readiness Promise 可以被同一 session 等待。
5. 点击不会触发 readiness RPC。
6. 重复点击只运行一次 controller。
7. 旧 session 无法覆盖新上下文。
8. 钱包拒绝后恢复正确可点击按钮。
9. 授权确认后显示 `ConfirmSwapButton`。
10. 获得 Swap hash 后 CTA 退出 loading。
11. `waitingDependencies` 保持 Quote 调度，`buildingTransaction` 暂停 Quote。
12. Handler Tax 改变有效滑点时 session 不取消，只请求一次新 expected key。
13. 被动预估金额变化不取消，用户主动金额变化取消。
14. approveReady 与 swapReady 能推进同一个 session，不受重复点击锁拦截。
15. receipt unknown 保持 approvalPending；已经获得 hash 的迟到结果仍写入跟踪。
16. launched、tradingUnavailable、rateLimited、Native Wrap/Unwrap 文案保持。
17. 3000ms freshness 到期不清除 matching executable snapshot。
18. runtime 拆分后 preload Promise 去重且没有把钱包交易 runtime 带回首屏。

### 16.2 组件与无障碍测试

- 按钮文案、disabled、loading 和 warning 样式。
- `aria-busy`、`aria-live` 和 `aria-atomic`。
- Header compact 与 Swap block 布局。
- PC 和移动端钱包 label。
- 任意状态下 CTA slot 只有一个 `<button>`。
- 从 loading 进入 `approveReady`/`swapReady` 时，仅在原焦点位于 CTA 的情况下转移焦点。

### 16.3 浏览器测试

使用 Control Chrome：

1. 连接 BSC 钱包。
2. 提前填写 BNB 金额。
3. 导入新代币。
4. 展示报价出现后立即点击。
5. 确认按钮立即变为 `Preparing trade`。
6. 确认钱包弹窗出现前 spinner 不消失。
7. 快速双击只弹出一次钱包请求。
8. `waitingDependencies` 时修改金额，确认旧流程取消。
9. 拒绝钱包请求，确认按钮恢复。
10. 自动化默认只验证到钱包请求参数和用户拒绝，不自动确认授权或 Swap。

真实 BSC 主网验收单独执行：必须由用户再次明确授权，逐笔核对网络、完整地址、代币、金额、spender、calldata 摘要和 Gas，使用最小资金，并由用户在钱包原生 UI 中手工确认。获得 hash 后记录 receipt；没有当次明确授权时不得发送真实交易。

### 16.4 网络请求检查

点击前后确认：

- balance 无新增读取。
- allowance 无新增读取。
- `eth_gasPrice` 无新增读取。
- wallet capability 无新增探测。
- 只出现允许的 final `eth_estimateGas` 和钱包调用。

## 17. 验证命令

开发过程中的最小验证：

```bash
pnpm run lint
pnpm run test:unit
```

专项测试：

```bash
pnpm exec vitest run tests/unit/swap-action-model.test.ts
pnpm exec vitest run tests/unit/swap-panel.test.tsx
pnpm exec vitest run tests/unit/use-swap-submit.test.tsx
pnpm exec vitest run tests/unit/swap-submit-runtime.test.ts
pnpm exec vitest run tests/unit/swap-runtime-preload.test.ts
pnpm exec vitest run tests/unit/swap-quote-status-helpers.test.ts
```

性能与运行时边界：

```bash
pnpm run build
pnpm run report:bundle
pnpm run check:first-screen-runtime
```

发布前完整验证：

```bash
pnpm run check:full
```

## 18. 计划改动文件

### 18.1 新增文件

```text
src/shared/components/wallet/ConnectWalletButton.tsx
src/shared/components/wallet/WalletAccountButton.tsx
src/shared/components/wallet/types.ts

src/ecosystems/evm/features/swap/components/submit/SwapSubmitAction.tsx
src/ecosystems/evm/features/swap/components/submit/SwapActionButton.tsx
src/ecosystems/evm/features/swap/components/submit/SwapBlockedButtons.tsx
src/ecosystems/evm/features/swap/components/submit/SwapTransactionButtons.tsx

src/ecosystems/evm/features/swap/tx/swap-action-model.ts
src/ecosystems/evm/features/swap/tx/swap-submit-attempt.ts

src/ecosystems/evm/features/swap/page/submit/*
```

### 18.2 主要修改文件

```text
src/shared/components/AppHeaderView.tsx
src/shared/components/swap/SwapPanelView.tsx
src/shared/components/swap/types.ts
src/shared/transaction-records/TransactionRecordsPage.tsx

src/ecosystems/evm/layout/AppHeader.tsx
src/ecosystems/evm/features/swap/components/SwapPanel.tsx
src/ecosystems/evm/features/swap/page/SwapPage.tsx
src/ecosystems/evm/features/swap/page/use-swap-submit.ts
src/ecosystems/evm/features/swap/page/swap-submit-controller.ts
src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts

src/ecosystems/evm/domains/wallet/allowance-readiness.ts
src/ecosystems/evm/domains/wallet/balance-readiness.ts
src/ecosystems/evm/domains/wallet/wallet-capabilities-cache.ts
src/ecosystems/evm/domains/wallet/wallet-gas-price.ts

src/ecosystems/solana/pages/SolanaSwapPage.tsx
src/styles/components.css

docs/project-rules.md
docs/frontend-reuse-guide.md
docs/project-status.md
```

### 18.3 计划删除或退役

全部调用迁移后删除：

```text
src/ecosystems/evm/features/swap/tx/submit-state.ts
```

`swap-machine.ts` 是否删除取决于迁移后是否仍有 Quote 状态使用，不在调用未清理时提前删除。

计划完成后同时删除本计划文件和 `docs/README.md` 中的待执行计划入口；最终规则进入 `project-rules.md`、`project-status.md` 和 `frontend-reuse-guide.md`。

## 19. Git 提交计划

建议拆成四个可独立审查的提交：

1. `docs: harden swap submit refactor plan`
2. `test(swap): cover submit loading races and session transitions`
3. `refactor(swap): add submit attempts and semantic action buttons`
4. `refactor(swap): claim readiness and execution snapshots`
5. `refactor(swap): split submit runtime by transaction phase`
6. `refactor(ui): reuse wallet action buttons`
7. `test(docs): verify submit refactor and publish final rules`

每个提交前运行对应专项测试；最终提交前运行 `pnpm run check:full`。不提交构建 ZIP、临时报告、浏览器录屏和测试缓存。

## 20. 最终验收标准

- [ ] 导入新代币后第一次点击立即显示 loading。
- [ ] 同一次点击可以等待 executable quote 并继续。
- [ ] 不需要第二次点击启动原本第一次点击的交易。
- [ ] Quote 更新不能覆盖提交 loading。
- [ ] CTA 区域始终只有一个真实按钮。
- [ ] 重复点击不会重复发送交易。
- [ ] 金额、币对、钱包或链变化会取消旧 session。
- [ ] Handler Tax 引起的有效滑点变化和被动金额变化不会取消旧 session。
- [ ] 等待 Quote 时调度保持运行，认领 ExecutionSnapshot 后才暂停。
- [ ] 授权后第二次确认可以推进同一个 session。
- [ ] 点击不会新增 balance、allowance、Gas Price 或 capability 读取。
- [ ] 授权、批量、Swap、Native 和内盘流程无回归。
- [ ] Header、Swap 和交易记录复用共享连接钱包按钮。
- [ ] Solana 已验证行为保持不变。
- [ ] TypeScript、ESLint、单元测试、构建和 E2E 全部通过。
- [ ] Runtime preload、bundle report 和首屏边界检查通过。
- [ ] 未经用户当次明确授权，不执行任何真实主网签名或交易。
- [ ] 当前事实文档同步更新。
- [ ] 完成后删除待执行计划及 docs 索引入口。
- [ ] 改动按提交计划进入 Git。
