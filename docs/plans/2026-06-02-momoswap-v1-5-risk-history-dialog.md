# MomoSwap V1.5 Risk And History Dialog Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 GoPlus 风险检测做成主交易流程内的明显提示卡，并将交易记录做成弹层而不是独立页面。

**Architecture:** 风险提示保持纯展示，不拦截交易、不二次确认；交易记录先使用本地 `localStorage`，按链与钱包隔离保存。导航里的“记录”不再跳转 `#/history`，而是打开 `TradeHistoryDialog` 弹层，桌面和移动端复用 `BaseDialog` 的响应式行为。

**Tech Stack:** Preact + TypeScript + Vite；现有 `BaseDialog`、`CopyIconButton`、`TokenAvatar`、`asset-manifest`、`localStorage` 工具模式；测试使用 Vitest + Playwright。

---

## Hard Requirements

- 风险检测只提示，不阻断交易。
- 任何风险等级都不做二次确认。
- History 不做独立页面，统一使用弹层。
- 交易记录 V1.5 先做本地持久化，不依赖后端。
- 代码新增注释使用简体中文。

## Current Code Findings

- GoPlus 已经接入：`src/ui/SwapPage.tsx` 会请求 `GoPlusClient` 并传给 `TokenRiskPanel`。
- 当前 `TokenRiskPanel` 在右侧详情栏，不在主 swap 卡片内，视觉弱。
- 当前 `SwapPage.submit()` 里有 `critical` 风险的 `confirm` 拦截，需要删除。
- 当前 `#/history` 在 `AppShell` 中渲染 `PlaceholderPage`。
- 当前交易提交成功只设置 `txHash` / `txStatus`，没有持久化交易记录。

---

### Task 1: Risk Status Card

**Files:**
- Create: `src/ui/RiskStatusCard.tsx`
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/risk-status-card.test.tsx`

**Step 1: Write component test**

Test cases:
- `low` renders `未发现主要风险`
- `unknown` renders `风险数据不可用`
- clicking the card toggles detail display
- buy/sell tax and flags render in detail mode

Run:
`npm run test:unit -- src/tests/risk-status-card.test.tsx`

Expected before implementation:
FAIL because `RiskStatusCard` does not exist.

**Step 2: Implement component**

Component behavior:
- Props: `risk?: TokenRiskSummary`
- Severity label mapping:
  - `low`: `未发现主要风险`
  - `medium`: `存在注意风险`
  - `high`: `高风险代币`
  - `critical`: `高风险代币`
  - `unknown`: `风险数据不可用`
- Show source text: `GoPlus`
- Expand details inline with button state.

**Step 3: Replace weak panel placement**

- Add `risk?: TokenRiskSummary` prop to `SwapPanel`.
- Render `RiskStatusCard` between receive `AmountBox` and submit button.
- Remove `<TokenRiskPanel risk={risk} />` from the right side in `SwapPage`.
- Keep `TokenRiskPanel.tsx` only if still needed; otherwise delete it after tests confirm no imports.

**Step 4: Remove trading intercept**

In `src/ui/SwapPage.tsx`, delete:
`if (risk?.severity === 'critical' && !confirm(...)) return;`

No replacement confirmation should be added.

**Step 5: Verify**

Run:
`npm run test:unit -- src/tests/risk-status-card.test.tsx src/tests/swap-page.test.tsx`

Expected:
PASS.

---

### Task 2: Trade History Storage

**Files:**
- Create: `src/history/trade-history.ts`
- Test: `src/tests/trade-history.test.ts`

**Step 1: Write storage tests**

Test cases:
- builds key by `chainId` + lowercase wallet
- prepends newest record
- limits to 50 records
- reads empty list safely
- clear removes current wallet records only

Run:
`npm run test:unit -- src/tests/trade-history.test.ts`

Expected before implementation:
FAIL because module does not exist.

**Step 2: Implement model**

Fields:
- `id`
- `chainId`
- `wallet`
- `status`
- `tokenInSymbol`
- `tokenOutSymbol`
- `amountIn`
- `amountOut`
- `routeLabel?`
- `txHash?`
- `riskSeverity?`
- `createdAt`

Use `localStorage`; follow existing safe storage patterns from custom token storage.

**Step 3: Verify**

Run:
`npm run test:unit -- src/tests/trade-history.test.ts`

Expected:
PASS.

---

### Task 3: Trade History Dialog

**Files:**
- Create: `src/ui/TradeHistoryDialog.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/trade-history-dialog.test.tsx`

**Step 1: Write dialog tests**

Test cases:
- empty state renders `当前没有交易记录`
- record row shows token pair, amount, status, compact hash
- copy button exists when txHash exists
- clear button calls `onClear`

Run:
`npm run test:unit -- src/tests/trade-history-dialog.test.tsx`

Expected before implementation:
FAIL because component does not exist.

**Step 2: Implement dialog**

Use `BaseDialog`.

Desktop/mobile behavior:
- Desktop: centered dialog.
- Mobile: inherited bottom-sheet behavior from `BaseDialog`.

UI:
- Header: `交易记录`
- Header action: `清空`
- Empty state: icon-style light placeholder + `当前没有交易记录`
- Rows:
  - status badge
  - `amountIn tokenInSymbol -> amountOut tokenOutSymbol`
  - route / chain
  - timestamp
  - txHash compact + copy

**Step 3: Verify**

Run:
`npm run test:unit -- src/tests/trade-history-dialog.test.tsx`

Expected:
PASS.

---

### Task 4: Header History Opens Dialog

**Files:**
- Modify: `src/layout/AppHeader.tsx`
- Modify: `src/layout/AppShell.tsx`
- Test: `src/tests/app-header.test.tsx`

**Step 1: Write tests**

Test:
- clicking desktop `记录` calls `onOpenHistory`
- mobile history item should also be a button/dialog trigger, not hash navigation

Run:
`npm run test:unit -- src/tests/app-header.test.tsx`

Expected before implementation:
FAIL until new prop exists.

**Step 2: Implement header behavior**

- Add prop `onOpenHistory`.
- For route id `history`, render button instead of anchor.
- Preserve active styling only for real active routes.
- Mobile bottom nav uses same behavior.

**Step 3: AppShell dialog state**

- Add `historyOpen` state.
- Pass `onOpenHistory`.
- Remove `history` route placeholder from normal render path, or redirect hash `#/history` back to swap and open dialog.
- Render `TradeHistoryDialog`.

**Step 4: Verify**

Run:
`npm run test:unit -- src/tests/app-header.test.tsx`

Expected:
PASS.

---

### Task 5: Record Swap Submission

**Files:**
- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/layout/AppShell.tsx` if records are lifted
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write tests**

Test:
- successful submit stores a local trade record
- critical risk does not call `confirm`

Run:
`npm run test:unit -- src/tests/swap-page.test.tsx`

Expected before implementation:
FAIL.

**Step 2: Implement write**

On successful `submitFinalQuote` result:
- create trade record
- use current token symbols and amounts
- save `swapHash`
- save `risk?.severity`
- status initially `submitted`

If no wallet, no write.

**Step 3: Refresh dialog records**

After write:
- either lift records to AppShell
- or emit a callback `onTradeRecorded`
- V1.5 recommended: pass `onTradeRecorded` from AppShell to SwapPage and reload records for current wallet.

**Step 4: Verify**

Run:
`npm run test:unit -- src/tests/swap-page.test.tsx src/tests/trade-history.test.ts`

Expected:
PASS.

---

### Task 6: E2E

**Files:**
- Create or modify: `e2e/trade-history.spec.ts`
- Modify existing risk E2E if needed.

**Step 1: Add E2E**

Scenarios:
- open history dialog from header, see empty state
- submit a mocked swap, open history, see tx hash
- critical risk still allows submit without browser confirm

Run:
`npm run test:e2e`

Expected:
PASS.

---

### Task 7: Docs And Final Verification

**Files:**
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**Step 1: Run full checks**

Run:
`npm run check`

Expected:
PASS.

Run:
`npm run test:e2e`

Expected:
PASS.

**Step 2: Update docs**

Record:
- unit test count
- E2E count
- build sizes
- V1.5 risk card and history dialog summary

**Step 3: Commit**

```bash
git add .
git commit -m "feat: add risk card and trade history dialog"
```

---

## Execution Status

- [x] Added the main swap-panel GoPlus risk card.
- [x] Removed risk-based transaction interception and browser confirmation.
- [x] Added wallet/chain-scoped local trade history storage.
- [x] Added the History dialog and changed desktop/mobile History navigation to open the dialog.
- [x] Recorded successful submitted swaps into local history.
- [x] Added zh-CN, zh-TW, and en-US copy for new risk/history UI.
- [x] Added unit coverage for risk card, trade history storage, trade history dialog, header history action, and submitted trade recording.
- [x] Added E2E coverage for risk-card expansion and History dialog empty/submitted states.
- [x] Updated `docs/performance-budget.md` and `docs/v1-validation-report.md`.

Latest verification:

- `npm run check`: passed, 41 test files / 145 tests; build passed.
- `npm run test:e2e`: passed, 15 Playwright tests.
