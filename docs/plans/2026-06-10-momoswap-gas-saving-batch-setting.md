# MomoSwap Gas Saving Batch Setting Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在设置弹层新增默认关闭、全局持久化的“节省 Gas”开关，控制 Swap 和流动性流程是否使用已实现的原子批量交易。

**Architecture:** 复用现有 `Tooltip`、`HelpCircleIcon`、`SwapSettingsDialog` 和 `submitAtomicBatchIfAvailable`。钱包支持检测复用 `supportsAtomicBatch`，它通过 `wallet_getCapabilities` 判断当前账号与链是否支持 atomic batch；设置开关只在支持时可操作，不支持时强制关闭并禁用整项。

**Tech Stack:** Preact、TypeScript、Vitest、Vite、EIP-1193、EIP-5792 `wallet_getCapabilities` / `wallet_sendCalls`、现有交易提交流程。

---

## 产品口径

- 设置项名称：`节省 Gas`。
- 默认值：关闭。
- 作用范围：全局设置，影响 Swap 和流动性页面所有支持“授权 + 主交易”合并提交的链上操作。
- Tooltip 文案：

```text
基于EIP-7702标准，将授权和交易合并成一个交易请求。

无需支付多次gas，只需支付一次，节省gas。
```

- 不支持状态：
  - 当前无钱包或钱包能力检测失败时，按“不支持”处理。
  - 当前钱包环境不支持批量交易时，整项禁用，项名和开关呈 disabled 状态。
  - 问号图标仍可查看说明。
  - 问号右侧显示 `当前钱包环境不支持`。
  - 开关展示为关闭，并将持久化值写回关闭，避免后续继续尝试批量交易。

## 当前代码依据

- `docs/frontend-reuse-guide.md` 已记录 `Tooltip`、`HelpCircleIcon`、`SwapSettingsDialog` 和 `submitAtomicBatchIfAvailable`。
- `docs/project-status.md` 已记录 EIP-5792 已实现钱包能力判断。
- `src/wallet/eip5792.ts` 已有 `supportsAtomicBatch(state)`，通过 `wallet_getCapabilities` 判断 `atomic.status` 为 `supported` 或 `ready`。
- `src/wallet/tx-batch.ts` 已有 `submitAtomicBatchIfAvailable(state, txs, { allowBatch, gasOverrides })`，其中 `allowBatch === false` 会跳过批量提交。
- `src/pages/swap/SwapPage.tsx` 当前在需要授权时主动检测 `supportsAtomicBatch` 并决定是否走批量提交。
- `src/pages/liquidity/LiquidityPage.tsx` 当前授权 + 主交易时直接调用 `submitAtomicBatchIfAvailable`。

## Task 1: 新增全局持久化工具

**Files:**
- Create: `src/wallet/batch-settings.ts`
- Test: `src/tests/batch-settings.test.ts`

**Step 1: Write the failing test**

覆盖：
- 默认返回 `false`。
- 存 `true` 后可读取为 `true`。
- 非法 storage 值回退 `false`。
- 存 `false` 后读取为 `false`。

**Step 2: Run test to verify it fails**

Run:

```bash
npm run test:unit -- src/tests/batch-settings.test.ts
```

Expected: FAIL，因为文件尚不存在。

**Step 3: Write minimal implementation**

实现建议：

```ts
type BatchSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

const GAS_SAVING_BATCH_STORAGE_KEY = 'momoswap.gasSavingBatch.v1';

function resolveStorage(storage?: BatchSettingsStorage): BatchSettingsStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function getStoredGasSavingBatchEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  return targetStorage?.getItem(GAS_SAVING_BATCH_STORAGE_KEY) === 'true';
}

export function storeGasSavingBatchEnabled(enabled: boolean, storage?: BatchSettingsStorage): void {
  // 节省 Gas 是全局交易偏好，不按链拆分，所有支持批量交易的链上操作统一读取。
  resolveStorage(storage)?.setItem(GAS_SAVING_BATCH_STORAGE_KEY, enabled ? 'true' : 'false');
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
npm run test:unit -- src/tests/batch-settings.test.ts
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/wallet/batch-settings.ts src/tests/batch-settings.test.ts
git commit -m "feat: add gas saving batch preference"
```

## Task 2: 新增批量能力设置 hook

**Files:**
- Create: `src/wallet/use-batch-settings.ts`
- Test: `src/tests/use-batch-settings.test.tsx`

**Step 1: Write the failing test**

覆盖：
- 默认关闭。
- 钱包支持 atomic batch 时可打开并持久化。
- 钱包不支持或检测失败时，`gasSavingEnabled` 为 `false`，`gasSavingDisabled` 为 `true`，并持久化关闭。
- 钱包或链切换时重新检测。

**Step 2: Run test to verify it fails**

Run:

```bash
npm run test:unit -- src/tests/use-batch-settings.test.tsx
```

Expected: FAIL。

**Step 3: Write minimal implementation**

实现建议：
- 输入：`wallet?: WalletState`、`storage?: Pick<Storage, 'getItem' | 'setItem'>`。
- 输出：
  - `gasSavingEnabled`
  - `gasSavingSupported`
  - `gasSavingChecking`
  - `gasSavingDisabled`
  - `onGasSavingChange(enabled: boolean)`
- 内部复用 `supportsAtomicBatch(wallet)`。
- 无钱包、检测失败、不支持时：强制 `gasSavingEnabled=false`，`gasSavingDisabled=true`。
- 支持时：从 storage 恢复用户选择。

**Step 4: Run test to verify it passes**

Run:

```bash
npm run test:unit -- src/tests/use-batch-settings.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/wallet/use-batch-settings.ts src/tests/use-batch-settings.test.tsx
git commit -m "feat: detect gas saving batch availability"
```

## Task 3: 设置弹层新增“节省 Gas”开关

**Files:**
- Modify: `src/components/SwapSettingsDialog.tsx`
- Modify: `src/styles/index.css`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/swap-settings-dialog.test.tsx`

**Step 1: Write the failing test**

覆盖：
- 设置弹层显示 `节省 Gas`，位置建议放在深色模式下方、默认交易速度上方。
- Tooltip 使用 `HelpCircleIcon`，hover 后显示 EIP-7702 说明文案并保留换行。
- 支持时，点击 switch 调用 `onGasSavingChange(true)`。
- 不支持时，整项带 disabled 样式，switch disabled 且 `aria-checked=false`，显示 `当前钱包环境不支持`。

**Step 2: Run test to verify it fails**

Run:

```bash
npm run test:unit -- src/tests/swap-settings-dialog.test.tsx
```

Expected: FAIL。

**Step 3: Write minimal implementation**

实现建议：
- `SwapSettingsDialogProps` 新增：
  - `gasSavingEnabled: boolean`
  - `gasSavingDisabled: boolean`
  - `gasSavingUnsupported?: boolean`
  - `onGasSavingChange: (enabled: boolean) => void`
- 使用 `role="switch"` 的按钮，复用现有 theme switch 的视觉语言或抽取共享 switch 样式。
- Tooltip 内容用翻译 key：
  - `settings.gasSavingTitle`
  - `settings.gasSavingHelpLabel`
  - `settings.gasSavingHelp`
  - `settings.gasSavingUnsupported`
- `Tooltip` 当前接收 `ComponentChildren`，可传字符串；若需要显示空行，给 `.tooltip-popover` 增加 `white-space: pre-line`，确保 `\n\n` 正常展示。
- 添加简体中文注释说明：不支持批量交易时禁用整项，避免用户开启后仍走拆分交易产生误解。

**Step 4: Run test to verify it passes**

Run:

```bash
npm run test:unit -- src/tests/swap-settings-dialog.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/components/SwapSettingsDialog.tsx src/styles/index.css src/i18n/locales src/tests/swap-settings-dialog.test.tsx
git commit -m "feat: add gas saving setting control"
```

## Task 4: 接入 Swap 页面

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write the failing test**

覆盖：
- 钱包支持 atomic batch 但设置关闭时，`needApprove` 流程不调用批量交易，进入拆分授权流程。
- 钱包支持 atomic batch 且设置开启时，继续走现有批量提交。
- 设置弹层传入正确 props，可切换并持久化。

**Step 2: Run test to verify it fails**

Run:

```bash
npm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: FAIL。

**Step 3: Write minimal implementation**

实现建议：
- 在 `SwapPage` 中引入 `useBatchSettings({ wallet: activeWallet })`。
- 设置弹层 props 接入 `gasSavingEnabled`、`gasSavingDisabled`、`gasSavingUnsupported`、`onGasSavingChange`。
- `resolvedFinalQuote.needApprove` 分支改为：
  - 如果 `gasSavingEnabled` 为 `false`，直接 `setStatus('approveReady')`。
  - 如果 `gasSavingEnabled` 为 `true`，再调用现有批量提交流程。
- 保留现有能力检测兜底，避免 hook 状态和提交瞬间钱包状态不一致。

**Step 4: Run test to verify it passes**

Run:

```bash
npm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "feat: gate swap batch submission by setting"
```

## Task 5: 接入流动性页面

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`
- Test: `src/tests/tx-batch.test.ts`

**Step 1: Write the failing test**

覆盖：
- 设置关闭时，流动性授权 + 主交易不会调用 `wallet_sendCalls`，改走现有 pending approval 流程。
- 设置开启且钱包支持时，仍可批量提交。
- 设置弹层从流动性页面入口打开时，同样显示并可控制全局开关。

**Step 2: Run test to verify it fails**

Run:

```bash
npm run test:unit -- src/tests/liquidity-page.test.tsx src/tests/tx-batch.test.ts
```

Expected: FAIL。

**Step 3: Write minimal implementation**

实现建议：
- 在 `LiquidityPage` 中引入 `useBatchSettings({ wallet: props.wallet })`。
- 设置弹层传入同一组 props。
- 所有 `submitAtomicBatchIfAvailable` 调用统一传 `{ allowBatch: gasSavingEnabled, gasOverrides }`。
- 如果已有显式拆分授权流程，保持原回退路径不变。

**Step 4: Run test to verify it passes**

Run:

```bash
npm run test:unit -- src/tests/liquidity-page.test.tsx src/tests/tx-batch.test.ts
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/pages/liquidity/LiquidityPage.tsx src/tests/liquidity-page.test.tsx src/tests/tx-batch.test.ts
git commit -m "feat: gate liquidity batch submission by setting"
```

## Task 6: 文档、体积和最终验证

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify if build output changes: `docs/performance-budget.md`

**Step 1: Update docs**

同步：
- `docs/frontend-reuse-guide.md` 的交易工具表，补充全局“节省 Gas”偏好与 hook。
- `docs/project-status.md` 的交易设置和 EIP-5792 状态。
- `docs/plans/README.md` 将本计划标记为已执行。
- 如构建体积变化，更新 `docs/performance-budget.md`。

**Step 2: Run full verification**

Run:

```bash
npm run check
```

Expected:
- Vitest 全部通过。
- TypeScript 通过。
- Vite build 通过。
- 性能预算仍通过。

**Step 3: Commit**

```bash
git add docs src
git commit -m "docs: update gas saving batch setting records"
```

## 执行顺序建议

1. 先做持久化工具与 hook，确保“默认关闭 + 不支持强制关闭”是纯逻辑可测的。
2. 再做设置弹层 UI，复用 `Tooltip`，避免重复实现轻弹层。
3. 最后接入 Swap 和流动性页面，降低交易路径改动风险。
4. 每个任务完成即提交，避免一次积累过多未提交改动。
