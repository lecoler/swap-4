# Swap 授权、重置授权与交易按钮拆分计划

更新时间：2026-07-27

状态：方案已确认，等待执行。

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

点击后按当前真实 allowance 选择：

```text
[swap]
[approve(target), swap]
[approve(0), approve(target), swap]
```

- 批量继续使用现有 EIP-5792 `wallet_sendCalls` 能力。
- 钱包不支持原子批量、能力检查失败或能力失效时，强制关闭“节省 Gas”，恢复普通双按钮或
  三按钮布局。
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
`approveTxs` 数组位置反推用户意图。三个入口共享同一个提交互斥锁；任一钱包请求进行中时，
其他写入按钮全部禁用。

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
  | { kind: 'blocked' }
  | { kind: 'ready' }
  | { kind: 'preparing' }
  | { kind: 'submitting' }
  | { kind: 'batchSubmitting' }
  | { kind: 'failed' };
```

## 5. 授权计划结构

当前 `FinalQuote` 主要用 `approveTxs` 的顺序表达：

```text
[resetTx, targetTx]
```

UI 和提交控制器不得通过数组下标、calldata 解码或 token symbol 猜测步骤类型。建议给
授权计划增加明确步骤：

```ts
interface ApprovalStep {
  kind: 'reset' | 'approve';
  amount: bigint;
  tx: TxPayload;
}

interface ApprovalPlan {
  strategy: 'direct' | 'reset-to-zero';
  reason: 'insufficient' | 'exceeds-precision-range';
  targetAmount: bigint;
  steps: readonly ApprovalStep[];
}
```

`FinalQuote.approval` 增加 `plan`。现有 `approveTxs` 在迁移期间保留给 EIP-5792 批量提交，
但由结构化步骤生成，不能成为 UI 状态的事实源。

`reset-to-zero` 策略继续只按 chainId 和完整 token 地址配置，不按 symbol、name 或
Token List 显示文本推断。

## 6. 三个独立流程

### 6.1 重置授权

1. 捕获 chain、account、token、spender、金额、授权模式、报价和配置 revision。
2. 构造交易前强制读取真实 allowance。
3. 重新计算当前授权计划。
4. 仅当计划第一步明确为 `reset` 且 allowance 非零时发送 `approve(spender, 0)`。
5. 每次点击只发送这一笔交易。
6. Receipt 成功后强制复查真实 allowance。
7. 只有复查结果为 0，才把重置状态标记为完成并开放目标授权。
8. 上下文已变化时只记录原交易结果，不得写入新上下文按钮状态。

### 6.2 目标授权

1. 构造交易前再次强制读取真实 allowance。
2. 如果新计划仍要求 `reset`，停止执行，不拉起钱包，并恢复“请先重置”状态。
3. 按精准或无限授权模式重新计算 target。
4. 只发送 `approve(spender, target)`。
5. Receipt 成功后复查真实 allowance并重建交易。
6. 只有当前策略满足时才显示“已授权”并开放交易。

### 6.3 交易

1. 构造交易前再次强制读取真实 allowance。
2. 校验 chain、account、token、spender、revision、mode、required amount 和 recipient。
3. allowance 不满足时不执行 Swap，不进行最终 Gas 估算，不拉起交易钱包请求。
4. 根据新授权计划恢复“重置授权”或“授权”按钮。
5. allowance 满足后才执行现有 executable quote、余额、Gas、calldata 和提交门禁。

## 7. 上下文与并发安全

按钮状态和授权结果至少按以下字段隔离：

```text
chainId
account
token
spender
token/config revision
approval mode
required amount
recipient
quote/executable key
```

要求：

- 金额、代币、方向、账户、网络、spender、精准授权模式或 recipient 变化后立即废弃旧步骤。
- stale/unknown allowance 不能显示“已重置”或“已授权”。
- 每个按钮点击在构造交易前都强制读取真实 allowance，读取失败不得消费旧快照。
- 迟到的重置或授权结果不得开放新上下文的授权或交易按钮。
- 用户在其他页面撤销或改变 allowance 后点击交易，必须退回对应授权步骤。
- Quote 与 Handler 当前价继续在 `waitingDependencies`、授权就绪和 receipt 等待阶段刷新；
  只有构造或发送交易的阶段按现有规则暂停。

## 8. 预计代码改动

主要入口：

- `src/ecosystems/evm/features/swap/components/SwapPanel.tsx`
- `src/ecosystems/evm/features/swap/components/submit/SwapSubmitAction.tsx`
- `src/ecosystems/evm/features/swap/components/submit/SwapTransactionButtons.tsx`
- `src/ecosystems/evm/features/swap/tx/swap-action-model.ts`
- `src/ecosystems/evm/features/swap/tx/swap-submit-attempt.ts`
- `src/ecosystems/evm/features/swap/page/use-swap-submit.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-controller.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-routefi-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-standard-submit-runtime.ts`
- `src/ecosystems/evm/domains/wallet/swap-approval-mode.ts`
- `src/ecosystems/evm/domains/routefi/types.ts`
- RouteFi 与 internal final quote 构造入口
- `src/styles/components.css`
- 简中、繁中和英文国际化模块

不得引入新框架或依赖。共享 Button、loading、通知、receipt 跟踪、allowance snapshot、
Gas override、EIP-5792 和错误映射继续复用。

## 9. 实施顺序

1. 给授权计划增加结构化 `reset`/`approve` 步骤及单元测试。
2. 给 `SubmitAttempt` 增加明确 `intent`，保留统一互斥和上下文 key。
3. 把单一 `SwapAction` 拆成重置、授权和交易三个派生动作。
4. 实现普通 ERC-20 双按钮和 reset-to-zero 三按钮布局。
5. 拆分 `onResetApproval`、`onApprove`、`onSwap` 入口。
6. 分离普通 RouteFi 与 standard runtime 的重置、目标授权和交易流程。
7. 保留 Gas Saving 单按钮和 EIP-5792 原子批量路径。
8. 接入所有错误、receipt、pending 恢复和 stale context 处理。
9. 更新国际化、旧设备兼容样式和无障碍状态。
10. 完成单元、组件、页面和 E2E 回归。
11. 更新当前规则、状态、复用指南和 RouteFi 文档。
12. 删除本计划并提交最终实现。

## 10. 测试矩阵

### 10.1 动作模型与组件

- 普通 ERC-20 检查中、需授权、授权中、已授权和失败状态。
- reset-to-zero 三按钮始终保持两行布局。
- allowance 为 0 时显示“无需重置”。
- allowance 非零且需更新时只开放重置按钮。
- 重置 receipt 成功但 allowance 仍非 0 时不开放授权。
- 精准授权超出范围时进入更新授权或重置流程。
- 交易按钮只在授权策略满足时开放。
- Gas Saving 开启后只存在一个交易按钮。
- 原生币和 Wrap/Unwrap 不显示授权按钮。
- 网络不一致、余额不足、无报价和非法 recipient 的公共门禁。

### 10.2 提交流程

- 重置点击只发送 `approve(0)`。
- 重置成功不自动发送目标授权。
- 目标授权点击只发送 `approve(target)`。
- 目标授权成功不自动发送 Swap。
- 交易点击只发送 Swap。
- 目标授权前发现 allowance 又变为非零时重新要求重置。
- 交易前发现 allowance 被外部撤销时不拉起 Swap。
- 每个普通点击最多发送一笔 approve。
- EIP-5792 根据真实计划提交 `[reset?, approve?, swap]`。
- RouteFi、内盘和后续直连 V2 Router 使用各自真实 spender。
- Exact Input、Exact Output、精准授权和无限授权。
- 输入金额、切币、切链、切账户、切授权模式和 recipient 变化时拒绝迟到结果。
- pending 重置、授权和批量交易恢复。

### 10.3 布局与兼容

- 430px Swap 面板、窄屏和旧移动浏览器布局。
- 两个授权按钮等宽，长 token symbol 不撑破容器。
- 交易按钮始终独占一行。
- loading、disabled、`aria-busy`、焦点顺序和屏幕阅读器文案。
- 明暗主题、警告滑点交易按钮和错误区回归。

### 10.4 验证命令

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

## 11. 完成定义

- Gas Saving 关闭时，普通 ERC-20 授权与交易不再复用一个 CTA。
- reset-to-zero 代币稳定显示“重置授权 + 授权”第一行和“交易”第二行。
- 三个按钮各自只触发对应的一步，普通流程不自动串联。
- 每个入口构造交易前都强制读取真实 allowance。
- 旧上下文、迟到 receipt 和外部 allowance 变化不能错误开放后续按钮。
- Gas Saving 开启且能力可用时只显示一个交易按钮，并保留现有 EIP-5792 原子批量。
- 原生币、Wrap/Unwrap、RouteFi、内盘和后续直连 V2 Router 行为正确。
- 不影响 Liquidity、授权管理弹层、交易记录、Gas、报价和首屏运行时边界。
- lint、TypeScript、单元测试、构建、CSS/i18n 门禁和 E2E 全部通过。
- 最终行为写入当前有效文档，本计划在实施完成后删除。
