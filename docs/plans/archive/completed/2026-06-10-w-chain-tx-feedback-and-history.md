# Chain Transaction Feedback And History Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 统一链上交易成功后的页面数据刷新、全局交易结果提示和历史记录展示。

**Architecture:** 第一阶段先在流动性页面补齐交易成功后的显式刷新，避免用户添加、撤出或领取收益后继续看到旧仓位数据。第二阶段新增全局交易提示层，复用 `getBlockExplorerTxUrl`、`CopyIconButton` 和现有主题样式展示 hash、状态和区块浏览器跳转。第三阶段将当前 `TradeHistoryDialog` 从“兑换历史”升级为“链上历史”，统一记录 Swap、授权、添加流动性、撤出流动性、领取收益、销毁仓位等请求。

**Tech Stack:** Preact、TypeScript、Vitest、Vite、localStorage、现有钱包/流动性交易工具。

---

## 参考文档

- `docs/frontend-reuse-guide.md`
  - 优先复用 `Button`、`BaseDialog`、`CopyIconButton`、`TxToast`、`TradeHistoryDialog`。
  - 流动性页面优先复用 `useLiquidityPoolLookup`、`useLiquidityPositionLookup`、`useLiquidityTokenBalances`、`useLiquiditySubmit`。
  - 链上交易优先复用 `src/wallet/transactions.ts`、`src/liquidity/liquidity-transactions.ts`。
- `docs/project-status.md`
  - 当前已实现交易 hash 展示、区块浏览器跳转、本地交易历史。
  - 当前流动性页面展示 V2/V3 添加、撤出、领取和部分空仓位清理；V4 / Pancake Infinity 流动性管理已废弃并移除，不再作为后续恢复入口。
- `docs/performance-budget.md`
  - 新增全局提示组件和历史弹层改造后必须重新执行 `pnpm run build` 并同步 gzip 体积。

## 当前问题

1. 流动性添加、撤出、领取收益提交成功后，页面数据不会稳定主动刷新，用户可能短时间看到旧余额、旧仓位、旧可领取收益。
2. 历史背景：早期交易结果提示分散，Swap 使用局部进度提示，流动性页面使用局部 `actionStatus/actionHash`，体验不统一；当前 Swap 已收敛到全局 `TxToast`。
3. 当前 `TradeHistoryDialog` 以“交易历史”为中心，主要记录 Swap，不适合承载所有链上请求。
4. 后续 EIP-5792 批量交易、流动性授权、领取收益等都需要统一展示 hash、状态和跳转。

## 设计原则

- 页面按钮 loading、表单错误、禁用原因仍由页面本地控制。
- 全局提示层只负责链上请求结果反馈，不替代业务表单状态。
- 成功后的数据刷新优先做成 hook 显式 `reload`，不要依赖改变输入状态触发副作用。
- 历史记录存储保持本地 localStorage，先不引入后端。
- 代码注释使用简体中文，只在非显而易见的刷新、批量交易、状态衔接处添加。
- 分模块提交，避免一次提交堆积 UI、存储、流动性逻辑和文档。

---

## Task 1: 为流动性查询 hooks 增加显式刷新能力

**Files:**
- Modify: `src/liquidity/use-liquidity-pool-lookup.ts`
- Modify: `src/liquidity/use-liquidity-position-lookup.ts`
- Modify: `src/liquidity/use-liquidity-token-balances.ts`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写失败测试**

在流动性页面测试中覆盖：

- 添加流动性成功后重新调用池子查询、仓位查询和余额读取。
- 撤出流动性成功后重新调用仓位查询和余额读取。
- v3 领取收益成功后重新调用仓位查询和余额读取。

测试重点不验证链上真实结果，只验证成功提交后触发刷新入口。

**Step 2: 运行测试确认失败**

```bash
pnpm run test:unit -- src/tests/liquidity-page.test.tsx -t "refreshes liquidity data"
```

Expected: FAIL，因为 hooks 当前没有统一 reload 能力。

**Step 3: 实现 hook reload**

建议返回结构增加：

```ts
{
  loading,
  error,
  result,
  reload,
}
```

实现方式：

- 在 hook 内增加 `refreshNonce`。
- `reload` 只递增 nonce。
- 查询 effect 依赖加入 `refreshNonce`。

示意：

```ts
// 手动刷新 nonce 用于链上交易成功后强制重新读取当前查询条件。
const [refreshNonce, setRefreshNonce] = useState(0);
const reload = () => setRefreshNonce((value) => value + 1);
```

**Step 4: 运行 hook/页面测试**

```bash
pnpm run test:unit -- src/tests/liquidity-page.test.tsx
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/liquidity/use-liquidity-pool-lookup.ts src/liquidity/use-liquidity-position-lookup.ts src/liquidity/use-liquidity-token-balances.ts src/tests/liquidity-page.test.tsx
git commit -m "feat: add liquidity query reload hooks"
```

---

## Task 2: 流动性交易成功后刷新页面数据

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写失败测试**

覆盖以下路径：

- `submitAddLiquidity` 成功后触发刷新。
- `submitRemoveLiquidity` 成功后触发刷新。
- `submitCollectFees` 成功后触发刷新。
- 100% 撤出后如果触发空仓位 burn，也要在最终成功后刷新。

**Step 2: 实现页面刷新聚合**

在 `LiquidityPage` 中封装：

```ts
// 链上操作成功后刷新当前页面依赖数据，避免继续展示旧余额、旧仓位和旧收益。
const refreshLiquidityView = async () => {
  await Promise.allSettled([
    reloadPool(),
    reloadPosition(),
    reloadBalances(),
  ]);
};
```

接入点：

- 添加流动性主交易成功后。
- 撤出流动性主交易成功后。
- 领取收益交易成功后。
- 销毁仓位交易成功后。

**Step 3: 判断是否等待交易确认**

优先策略：

- 已经使用 `submitLiquidityTxAndWait` 的路径，确认后刷新。
- 仅返回 hash 的路径，先刷新一次；如果真实链上有明显延迟，后续再补 receipt wait 或定时二次刷新。

**Step 4: 验证**

```bash
pnpm run test:unit -- src/tests/liquidity-page.test.tsx
pnpm run check
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/pages/liquidity/LiquidityPage.tsx src/tests/liquidity-page.test.tsx
git commit -m "fix: refresh liquidity data after transactions"
```

---

## Task 3: 新增全局链上交易提示层

**Files:**
- Create: `src/tx/tx-notifications.ts`
- Create: `src/tx/use-tx-notifications.ts`
- Create: `src/components/TxToast.tsx`
- Modify: `src/layout/AppShell.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/tx-notifications.test.ts`
- Test: `src/tests/tx-toast.test.tsx`

**Step 1: 设计数据结构**

```ts
export type TxNotificationStatus = 'submitting' | 'submitted' | 'success' | 'failed';

export interface TxNotification {
  id: string;
  chainId: number;
  title: string;
  description?: string;
  txHash?: `0x${string}`;
  status: TxNotificationStatus;
  createdAt: number;
}
```

**Step 2: 写通知存储测试**

覆盖：

- 新增通知。
- 更新状态和 hash。
- 自动保留最新 N 条内存通知。
- 点击关闭后移除通知。

**Step 3: 实现 hook**

`useTxNotifications` 提供：

- `notifyTxSubmitting`
- `notifyTxSubmitted`
- `notifyTxSuccess`
- `notifyTxFailed`
- `dismissTxNotification`

**Step 4: 实现 `TxToast`**

UI 要求：

- 使用当前主题变量，适配明暗色。
- 展示标题、状态、短 hash。
- 有 hash 时使用 `getBlockExplorerTxUrl(chainId, txHash)` 跳转。
- 复用 `CopyIconButton` 复制 hash。
- 移动端底部浮层，桌面端右上角。

**Step 5: 接入 `AppShell`**

`AppShell` 作为全局壳渲染 `TxToast`，后续页面通过 props 或共享 hook 推送通知。

**Step 6: 验证**

```bash
pnpm run test:unit -- src/tests/tx-notifications.test.ts src/tests/tx-toast.test.tsx
pnpm run check
```

**Step 7: 提交**

```bash
git add src/tx/tx-notifications.ts src/tx/use-tx-notifications.ts src/components/TxToast.tsx src/layout/AppShell.tsx src/styles/index.css src/tests/tx-notifications.test.ts src/tests/tx-toast.test.tsx
git commit -m "feat: add global transaction toast"
```

---

## Task 4: 将 Swap 和流动性交易接入全局提示

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/layout/AppShell.tsx`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写接入测试**

覆盖：

- Swap 提交成功后出现 toast，包含 hash 和区块浏览器链接。
- 流动性添加成功后出现 toast。
- 流动性撤出成功后出现 toast。
- 领取收益成功后出现 toast。
- 失败时出现失败 toast。

**Step 2: 接入 Swap**

在 Swap 交易提交路径中，当授权、普通兑换、批量交易返回 hash 时推送通知。

**Step 3: 接入流动性**

在 `runTrackedLiquiditySubmit` 或具体 submit 函数中推送通知。

建议先在具体 submit 函数接入，避免 `useLiquiditySubmit` 过早承担跨业务职责。

**Step 4: 保留页面内状态**

第一阶段曾暂时保留页面内局部状态，避免一次改动过大；当前 Swap 的局部 hash 展示已移除，链上反馈统一由全局 `TxToast` 承接。

**Step 5: 验证**

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx src/tests/liquidity-page.test.tsx
pnpm run check
```

**Step 6: 提交**

```bash
git add src/pages/swap/SwapPage.tsx src/pages/liquidity/LiquidityPage.tsx src/layout/AppShell.tsx src/tests/swap-page.test.tsx src/tests/liquidity-page.test.tsx
git commit -m "feat: show transaction toast for chain actions"
```

---

## Task 5: 将交易历史升级为链上历史

**Files:**
- Modify or Move: `src/history/trade-history.ts` -> `src/history/tx-history.ts`
- Modify: `src/components/TradeHistoryDialog.tsx`
- Modify: `src/layout/AppShell.tsx`
- Modify: `src/components/SwapPanel.tsx`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/trade-history.test.ts`
- Test: `src/tests/trade-history-dialog.test.tsx`

**Step 1: 设计历史记录结构**

```ts
export type TxHistoryType =
  | 'swap'
  | 'approve'
  | 'add-liquidity'
  | 'remove-liquidity'
  | 'collect-yield'
  | 'burn-position';

export type TxHistoryStatus = 'submitted' | 'success' | 'failed';

export interface TxHistoryRecord {
  id: string;
  chainId: number;
  wallet: string;
  type: TxHistoryType;
  status: TxHistoryStatus;
  title: string;
  description?: string;
  txHash?: `0x${string}`;
  createdAt: number;
}
```

**Step 2: 保持兼容**

如果当前 localStorage key 是 `w:tx-history:*`，优先保留 key，不强制迁移旧记录。读取时对旧字段做兼容归一化。

当前口径更新：项目尚未正式上线，品牌和 localStorage key 已统一为 `W` / `w.*` / `w:*`；本历史计划不要求兼容旧 `momo` / `momoswap` 命名导致的本地数据，也不应新增旧 key 迁移或 fallback 读取。

**Step 3: 改弹层标题和入口**

文案建议：

- `交易历史` -> `历史记录`
- `No trade history yet` -> `No history yet`
- 中文：`暂无历史记录`

入口 icon 可暂时沿用，后续再换图标。

**Step 4: 接入所有链上请求**

记录范围：

- Swap 授权。
- Swap 交易。
- EIP-5792 批量交易。
- 添加流动性。
- 撤出流动性。
- 领取收益。
- 销毁仓位。

**Step 5: 验证**

```bash
pnpm run test:unit -- src/tests/trade-history.test.ts src/tests/trade-history-dialog.test.tsx
pnpm run test:unit -- src/tests/swap-page.test.tsx src/tests/liquidity-page.test.tsx
pnpm run check
```

**Step 6: 提交**

```bash
git add src/history src/components/TradeHistoryDialog.tsx src/layout/AppShell.tsx src/components/SwapPanel.tsx src/i18n/locales src/tests
git commit -m "feat: expand trade history to chain action history"
```

---

## Task 6: 文档、性能预算和计划状态同步

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/performance-budget.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/plans/archive/completed/2026-06-10-w-chain-tx-feedback-and-history.md`

**Step 1: 更新复用指南**

新增或更新：

- `TxToast`
- `useTxNotifications`
- `tx-history`
- `TradeHistoryDialog` 改为历史记录弹层

**Step 2: 更新项目状态**

同步：

- 交易提交：全局提示已接入。
- 交易历史：已升级为链上历史。
- 流动性页面：交易成功后主动刷新。

**Step 3: 更新性能预算**

运行：

```bash
pnpm run build
```

按输出同步 `docs/performance-budget.md`。

**Step 4: 标记计划状态**

在本文件尾部追加执行记录，并在 `docs/plans/README.md` 中将本计划状态更新为“已执行”。

**Step 5: 最终检查**

```bash
pnpm run check
git diff --check
```

**Step 6: 提交**

```bash
git add docs/frontend-reuse-guide.md docs/project-status.md docs/performance-budget.md docs/plans/README.md docs/plans/archive/completed/2026-06-10-w-chain-tx-feedback-and-history.md
git commit -m "docs: document chain transaction feedback plan"
```

---

## 风险点和取舍

- 是否等待 receipt：等待确认可保证刷新准确，但会让按钮 loading 更久。建议先对关键刷新路径使用已有 wait 工具，普通路径提交后刷新一次，必要时后续加二次刷新。
- 全局 toast 已承接提交 hash、复制、区块浏览器跳转和 receipt 后的成功/失败状态；页面内 `TxProgress` 局部 hash 展示已移除，避免和全局上链提示重复。
- 历史记录升级当时提到的兼容旧记录，仅限 `w:tx-history:*` 内部字段结构；当前未上线阶段不为旧 `momo` / `momoswap` 品牌 key 保留数据兼容。
- EIP-5792 批量交易可能只有 batch id 或最终 hash，历史记录应允许 `txHash` 暂缺，拿到最终 hash 后再更新。
- 新增 toast 和历史能力可能增加 `App` 主 chunk。实现时优先保持弹层懒加载，toast 本身要轻量。

## 建议提交分组

1. `feat: add liquidity query reload hooks`
2. `fix: refresh liquidity data after transactions`
3. `feat: add global transaction toast`
4. `feat: show transaction toast for chain actions`
5. `feat: expand trade history to chain action history`
6. `docs: sync chain transaction feedback docs`

## 验收标准

- 添加流动性成功后，页面余额、仓位和池子状态会重新读取。
- 撤出流动性成功后，预计获得、仓位、余额会重新读取。
- 领取收益成功后，可领取收益和余额会重新读取。
- 所有链上请求成功或失败都有统一提示。
- 提示中的 hash 可复制、可跳转区块浏览器。
- 历史记录弹层能展示 Swap、授权、添加流动性、撤出流动性、领取收益、销毁仓位。
- `pnpm run check` 通过。
- `docs/frontend-reuse-guide.md`、`docs/project-status.md`、`docs/performance-budget.md` 和计划索引已同步。

## Execution Log

- 2026-06-10: 创建计划文档，等待确认后执行。
- 2026-06-10: 已完成 Task 1/2，流动性池子、仓位、余额 hooks 支持手动刷新，添加/撤出/领取/清理成功后触发页面数据刷新。
- 2026-06-10: 已完成 Task 3/4，新增全局 `TxToast` 和交易通知 store，并接入 Swap、授权、批量交易和流动性链上动作。
- 2026-06-10: 已完成 Task 5，历史记录弹层升级为链上历史，覆盖 Swap、授权、批量交易、流动性添加/撤出/领取/清理等记录。
- 2026-06-10: 已完成 Task 6，复用指南、项目状态、性能预算和计划索引已同步。
