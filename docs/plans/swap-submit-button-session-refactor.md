# Swap 交易按钮与提交会话重构开发计划

更新时间：2026-07-21  
状态：待执行  
实施范围：BSC/EVM Swap 主按钮、提交状态、钱包按钮复用  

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
- 点击后可以等待已经启动并按上下文注册的 readiness Promise。
- 非批量 RouteFi 点击阶段只允许执行最终 `eth_estimateGas`、钱包授权和钱包交易请求。
- executable quote 必须与当前 chain、钱包、币对、方向、金额、滑点和 fee config 完全匹配。
- Quote 在 `approveReady`、`approvalPending` 和 `swapReady` 阶段继续刷新。
- 只有正在构造或发送交易的阶段暂停 Quote。
- 页面同一时刻只能挂载一个交易按钮，不使用 CSS 隐藏多个真实按钮。
- CTA 容器高度固定，切换按钮不得造成布局跳动。
- 现有交易参数、GasLimit 余量、Gas Price 冻结、错误分类和 receipt 跟踪行为保持不变。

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
立即切换 preparing
  ↓
浏览器渲染 Loading
  ↓
异步加载提交模块
  ↓
等待已有 Readiness / Handler Tax / Executable Quote
  ↓
校验冻结上下文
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

### 5.1 QuotePhase

新增独立报价状态：

```ts
type QuotePhase =
  | 'idle'
  | 'searching'
  | 'displayReady'
  | 'executableReady'
  | 'unavailable';
```

状态职责：

| 状态 | 含义 |
| --- | --- |
| `idle` | 没有有效金额或尚未开始报价 |
| `searching` | 正在获取当前上下文报价 |
| `displayReady` | 已有缓存、本地估算或仅展示报价 |
| `executableReady` | 已有当前上下文可执行快照 |
| `unavailable` | 本轮报价明确失败 |

Quote runtime 只能修改 `QuotePhase` 和报价数据，不能再修改提交状态。

### 5.2 SubmitPhase

新增独立提交状态：

```ts
type SubmitPhase =
  | 'idle'
  | 'preparing'
  | 'approveReady'
  | 'approving'
  | 'approvalPending'
  | 'swapReady'
  | 'batchSubmitting'
  | 'swapSubmitting'
  | 'failed';
```

| 状态 | 含义 | CTA Loading |
| --- | --- | --- |
| `idle` | 没有提交会话 | 否 |
| `preparing` | 已点击，等待依赖或构造交易 | 是 |
| `approveReady` | 等待用户点击授权 | 否 |
| `approving` | 正在请求钱包授权 | 是 |
| `approvalPending` | 授权已发送，等待确认 | 是 |
| `swapReady` | 授权完成，等待确认 Swap | 否 |
| `batchSubmitting` | 原子批量交易处理中 | 是 |
| `swapSubmitting` | Gas 估算、钱包确认或广播中 | 是 |
| `failed` | 当前提交失败 | 否 |

### 5.3 状态隔离规则

- Quote runtime 禁止调用 `setSubmitPhase()`。
- Submit runtime 禁止伪造 `QuotePhase`。
- Quote 刷新成功只能更新 preview、quote result、quote key 和 `QuotePhase`。
- 活跃且上下文匹配的 `SubmitSession` 具有最高 CTA 展示优先级。
- 每个异步边界返回后都必须再次校验 session 和上下文。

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

1. 当前上下文是否存在活跃 SubmitSession。
2. 当前 SubmitSession 是否处于 loading 阶段。
3. 钱包是否连接。
4. 是否已选择输入、输出代币。
5. 金额格式是否合法且大于零。
6. 输入币余额是否明确不足。
7. Quote 是否明确不可用。
8. 是否没有任何展示报价且仍在搜索。
9. readiness 是否明确失败。
10. 是否已具备授权、批量或 Swap 条件。
11. readiness 或 executable quote 是否仍在准备。
12. 默认可提交状态。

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

### 8.2 WalletAccountButton

该组件只表达“钱包已经连接”，负责展示钱包图标、压缩地址和移动端末四位地址，点击后打开钱包详情。它不与 `ConnectWalletButton` 合并，因为两者点击语义不同。

### 8.3 Header 统一

1. 保留 EVM `AppHeader` 作为 view-model adapter。
2. EVM adapter 计算 chain、network mismatch、wallet label/icon 和 mobile label。
3. 实际 Header 布局统一交给 shared `AppHeaderView`。
4. `AppHeaderView` 根据 `wallet.connected` 渲染连接按钮或账户按钮。
5. Solana 继续使用同一个 `AppHeaderView`。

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

### 10.1 数据结构

```ts
interface SubmitSession {
  id: number;
  contextKey: string;
  startedAt: number;
  abortController: AbortController;
}
```

Session 只存在于当前页面内存，不持久化。

### 10.2 contextKey

必须包含：

- chainId
- wallet account
- tokenIn/tokenOut
- editedSide
- 用户主动输入金额
- 有效滑点
- fee mode
- fee config
- QuoteEngine identity
- 当前 Swap mode

### 10.3 同步创建

点击处理函数不再承担完整异步流程：

```ts
const handleSubmit = () => {
  const session = beginSubmitSession(currentSnapshot);
  if (!session) return;
  void continueSubmitSession(session);
};
```

`beginSubmitSession()` 必须同步执行：

1. 检查是否已有活跃 session。
2. 生成当前 context key。
3. 写入 session ref，立即锁定重复点击。
4. 清空上一次提交错误。
5. 设置 `SubmitPhase = 'preparing'`。
6. 返回 session。

动态 `import()`、Handler 测税、Quote 等全部放入 `continueSubmitSession()`，保证 loading 状态在任何异步等待前写入。

### 10.4 取消条件

以下任一内容变化必须使旧 session 失效：

- 钱包断开或账户变化
- chainId 变化
- tokenIn/tokenOut 变化
- 输入方向变化
- 用户主动金额变化
- 滑点变化
- fee config 变化
- Swap mode 变化

取消后调用 `abortController.abort()`、清除 session ref，并阻止迟到 Promise 写入提交状态或弹出旧上下文错误。

## 11. Readiness 状态化

将现有布尔 readiness 调整为：

```ts
type ReadinessState<T> =
  | { status: 'idle' }
  | { status: 'loading'; contextKey: string; promise: Promise<T> }
  | { status: 'ready'; contextKey: string; value: T }
  | { status: 'failed'; contextKey: string; message: string };
```

覆盖：

- balance readiness
- allowance readiness
- Gas Price readiness
- wallet capability readiness

| Readiness | CTA 行为 |
| --- | --- |
| `idle` | 阻止提交，说明预取未启动 |
| `loading` | 允许表达提交意图，点击后显示 preparing 并等待已有 Promise |
| `ready` | 直接消费当前快照 |
| `failed` | 阻止提交并显示明确原因 |
| context 不匹配 | 不得消费旧值 |

`waitForExistingReadiness()` 只能读取 ready 快照、等待已经注册的 Promise、响应 AbortSignal、检查 context key 和处理失败；不得主动调用任何 RPC。

## 12. 导入新代币专项流程

1. 自定义代币 metadata/pool-kind 探测完成。
2. 当前币对切换完成。
3. 清空旧 executable key。
4. 保留用户已经输入的 BNB 金额。
5. 立即启动新上下文 Quote。
6. 同时启动新上下文 readiness 预取。
7. 获得展示报价后允许用户点击提交意图。
8. 点击后同步进入 `preparing`。
9. executable quote 尚未到达时等待当前上下文 Quote。
10. Quote 到达后同一个 session 自动继续，不要求第二次点击。
11. Quote 超时或失败时结束 session，显示明确错误。

沿用现有 executable quote 的 15 秒等待上限，不因本次重构额外延长等待时间。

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

### 14.2 PreparingSwapButton

从用户点击开始，覆盖：

- 动态模块加载
- 等待已有 readiness
- 等待 Handler 测税
- 等待 executable quote
- 冻结 RouteFi Route
- 生成最终交易参数

它必须在任何异步操作之前出现。

### 14.3 ApprovingButton 与 ApprovalPendingButton

- `ApprovingButton`：从准备调用钱包授权开始，持续到钱包返回 hash。
- `ApprovalPendingButton`：从授权 hash 返回开始，持续到 receipt 确认。

### 14.4 BatchSubmittingButton

覆盖批量能力调用、钱包确认和 batch hash 获取。

### 14.5 SwapSubmittingButton

覆盖最终 `eth_estimateGas`、允许的公共 RPC fallback、钱包确认和获得交易 hash。

### 14.6 退出 Loading

以下情况退出 loading：

- 用户拒绝钱包请求
- 依赖失败或超时
- session 上下文失效
- 获得 Swap 交易 hash
- 授权完成并进入需要再次点击的 `swapReady`

Swap receipt 继续后台跟踪，不让 CTA 长时间保持 loading。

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
- 明确 loading 延迟或消失对应的状态写入点。

### 阶段 1：建立新类型和纯状态模型

工作内容：

- 新增 `QuotePhase`、`SubmitPhase` 和 `SwapAction`。
- 新增 `resolveSwapAction()`。
- 为所有 action 优先级编写纯函数测试。

验收：

- 所有输入组合只返回一个 action。
- 提交状态优先级不受 Quote 状态影响。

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

- 新增 session ref 和 context key。
- 点击同步创建 session。
- 重复点击在 ref 层立即阻断。
- 接入取消和过期保护。
- 动态 import 移到 session 创建之后。

验收：

- 第一次点击后的下一次渲染立即显示 loading。
- unresolved Promise 期间 spinner 始终存在。
- 连续点击只执行一次。
- context 变化后旧流程无法写回。

### 阶段 5：接入 Readiness 等待

工作内容：

- readiness 改为四态模型。
- 暴露已有 Promise 或订阅能力。
- 新增 `waitForExistingReadiness()`。
- 保证点击不发起 readiness RPC。

验收：

- readiness loading 时允许接收提交意图。
- 点击后等待已有任务。
- readiness 失败能退出 loading。
- RPC spy 证明点击没有新增相关读取。

### 阶段 6：迁移 RouteFi 提交

工作内容：

- 接入 Handler Tax 等待。
- 接入 executable quote 等待。
- 接入 final quote 和 Route 冻结。
- 接入 approve、batch 和 swap。
- 每次 await 后校验 session。

验收：

- 导入新代币后第一次点击自动继续。
- Quote 刷新不能关闭 CTA loading。
- 15 秒超时正确退出。
- final calldata 使用当前上下文 Quote。

### 阶段 7：迁移其他交易模式

工作内容：

- Native Wrap/Unwrap。
- FourMeme、OpenFour、Flap。
- ERC-20 普通授权。
- 授权后第二次确认流程。

验收：

- 所有既有模式通过原测试。
- RouteFi readiness 不被错误应用到其他模式。

### 阶段 8：拆分旧 runtime 并清理

工作内容：

- 拆分大型 runtime。
- 删除旧 `resolveSubmitState`。
- 删除不再使用的混合 `SwapStatus`。
- 删除旧 loading 推导和重复 controller。

验收：

- 项目只有一套提交状态事实源。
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

验收：

- 长期文档只描述最终行为。
- lint、单元测试、构建和 E2E 全部通过。

## 16. 测试计划

### 16.1 单元测试

重点调整或新增：

- `tests/unit/swap-action-model.test.ts`
- `tests/unit/swap-machine.test.ts`
- `tests/unit/swap-panel.test.tsx`
- `tests/unit/use-swap-submit.test.tsx`
- `tests/unit/swap-submit-runtime.test.ts`
- `tests/unit/swap-allowance-readiness.test.ts`
- `tests/unit/app-header.test.tsx`
- `tests/unit/app-header-view.test.tsx`
- `tests/unit/solana-swap-page.test.tsx`
- `tests/unit/shared-shell-ui.test.tsx`

核心断言：

1. 每种状态只渲染一个按钮。
2. 点击同步进入 preparing。
3. deferred Quote Promise 不能让 loading 消失。
4. deferred readiness Promise 可以被同一 session 等待。
5. 点击不会触发 readiness RPC。
6. 重复点击只运行一次 controller。
7. 旧 session 无法覆盖新上下文。
8. 钱包拒绝后恢复正确可点击按钮。
9. 授权确认后显示 `ConfirmSwapButton`。
10. 获得 Swap hash 后 CTA 退出 loading。

### 16.2 组件与无障碍测试

- 按钮文案、disabled、loading 和 warning 样式。
- `aria-busy`、`aria-live` 和 `aria-atomic`。
- Header compact 与 Swap block 布局。
- PC 和移动端钱包 label。
- 任意状态下 CTA slot 只有一个 `<button>`。

### 16.3 浏览器测试

使用 Control Chrome：

1. 连接 BSC 钱包。
2. 提前填写 BNB 金额。
3. 导入新代币。
4. 展示报价出现后立即点击。
5. 确认按钮立即变为 `Preparing trade`。
6. 确认钱包弹窗出现前 spinner 不消失。
7. 快速双击只弹出一次钱包请求。
8. preparing 时修改金额，确认旧流程取消。
9. 拒绝钱包请求，确认按钮恢复。
10. 重新执行授权和 Swap 完整流程。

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
src/ecosystems/evm/features/swap/tx/swap-submit-phase.ts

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

## 19. Git 提交计划

建议拆成四个可独立审查的提交：

1. `refactor(ui): add reusable wallet and swap action buttons`
2. `refactor(swap): split quote and submit action state`
3. `refactor(swap): add cancellable submit sessions`
4. `test(docs): cover first-click submit flow and update rules`

每个提交前运行对应专项测试；最终提交前运行 `pnpm run check:full`。不提交构建 ZIP、临时报告、浏览器录屏和测试缓存。

## 20. 最终验收标准

- [ ] 导入新代币后第一次点击立即显示 loading。
- [ ] 同一次点击可以等待 executable quote 并继续。
- [ ] 不需要第二次点击启动原本第一次点击的交易。
- [ ] Quote 更新不能覆盖提交 loading。
- [ ] CTA 区域始终只有一个真实按钮。
- [ ] 重复点击不会重复发送交易。
- [ ] 金额、币对、钱包或链变化会取消旧 session。
- [ ] 点击不会新增 balance、allowance、Gas Price 或 capability 读取。
- [ ] 授权、批量、Swap、Native 和内盘流程无回归。
- [ ] Header、Swap 和交易记录复用共享连接钱包按钮。
- [ ] Solana 已验证行为保持不变。
- [ ] TypeScript、ESLint、单元测试、构建和 E2E 全部通过。
- [ ] 当前事实文档同步更新。
- [ ] 改动按提交计划进入 Git。

