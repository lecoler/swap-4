# Auto Slippage Unavailable Suspension Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task.

**Goal:** 当 EVM 当前方向税率 unavailable 时临时使用手动滑点并正确展示暂停状态，税率恢复后按已保存偏好自动恢复自动滑点。

**Architecture:** 保留 `autoSlippageEnabled` 作为唯一持久化偏好，新增纯函数计算 `{ slippageBps, available }`，由 SwapPage 派生 `autoSlippageActive`。报价和提交只消费 active 后的有效滑点；设置弹窗同时接收 enabled 与 active，在暂停时保留自动选中状态并显示说明。

**Tech Stack:** TypeScript 5、Preact、Vitest、Testing Library、项目 key-only i18n、pnpm。

**执行状态（2026-07-12）：** 已完成。纯函数运行态、设置弹窗暂停提示、SwapPage 有效滑点接入、回归测试和文档同步均已落地；最终验证结果记录在本文末尾，本文已归档到 completed。

---

## 计划审查结论

- 当前 `resolveAutoSlippageBps` 已在无税率时回退手动值，但 UI 始终使用持久化偏好展示“自动”，状态语义不完整。
- `autoSlippageTaxDetails` 用于轮询期间保留同币对最近一次有效税率；明确收到 `status='unavailable'` 时必须压过该缓存，避免继续使用旧税率。
- `status='failed'` 但 `buyTaxBps !== null` 仍属于当前方向可用，不得因后续阶段失败暂停。
- Solana 动态滑点独立于 EVM Handler，本计划不修改 Solana。
- 当前主工作区有静态 Banner 的未提交改动，且与 `SwapPage.tsx`、i18n 和 `swap-page.test.tsx` 重叠；本计划在隔离 worktree 完成并提交，收尾时不得覆盖或提交这些外部改动。

### Task 1: 定义自动滑点运行时状态

**Files:**
- Modify: `tests/unit/auto-slippage.test.ts`
- Modify: `src/ecosystems/evm/features/swap/page/auto-slippage.ts`

**Step 1: 写失败测试**

新增 `resolveAutoSlippageState` 测试：

```ts
expect(resolveAutoSlippageState({
  fallbackBps: 50,
  currentHandlerTaxDetails: unavailable,
  cachedHandlerTaxDetails: previousSuccess,
})).toEqual({ slippageBps: 50, available: false });
```

并覆盖：

- 当前结果 `failed` 但 `buyTaxBps=250` 时为 `{ 350, true }`。
- 当前结果为 `null` 时允许复用 cached success，保证轮询 loading 不闪回。
- 当前结果从 unavailable 变为 success 时恢复 `{ tax + 100, true }`。
- Handler 与内盘税率均不可用时返回手动值和 `available=false`。

**Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/auto-slippage.test.ts`

Expected: FAIL，`resolveAutoSlippageState` 尚不存在。

**Step 3: 最小实现**

新增：

```ts
export interface AutoSlippageState {
  slippageBps: number;
  available: boolean;
}
```

解析优先级：

1. 当前 Handler `status='unavailable'`：立即返回 fallback/false。
2. 当前 Handler 存在：仅使用其非 null `buyTaxBps`，不回看旧缓存。
3. 当前 Handler 为 null：可使用 cached Handler 的非 null `buyTaxBps`。
4. 无 Handler 税率时尝试内盘税率文本。
5. 无任何税率来源时 fallback/false。

保留 `resolveAutoSlippageBps` 兼容包装，避免扩大无关改动。

**Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/auto-slippage.test.ts`

Expected: PASS。

### Task 2: 设置弹窗展示临时暂停状态

**Files:**
- Modify: `tests/unit/swap-settings-dialog.test.tsx`
- Modify: `src/shared/components/swap/SwapSettingsDialogView.tsx`
- Modify: `src/ecosystems/evm/components/SwapSettingsDialog.tsx`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts`

**Step 1: 写失败测试**

渲染：

```tsx
<SwapSettingsDialog
  autoSlippageEnabled
  autoSlippageActive={false}
  ...
/>
```

断言：

- 自动按钮仍为 active，表示偏好保留。
- 显示 `测税暂不可用，当前临时使用手动滑点。`。
- 点击手动预设仍调用 `onAutoSlippageChange(false)`。
- `autoSlippageActive=true` 或未传时不显示暂停提示，兼容现有 EVM/Solana 调用。

**Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/swap-settings-dialog.test.tsx`

Expected: FAIL，active prop 和提示尚不存在。

**Step 3: 最小实现**

- 在 wrapper/view props 增加可选 `autoSlippageActive`。
- `autoSlippageEnabled` 继续控制自动按钮选中。
- `autoSlippageEnabled && autoSlippageActive === false` 时在滑点选项下显示：

```text
Tax unavailable. Using manual slippage temporarily.
```

- 增加简体、繁体翻译，不新增样式文件，复用 `slippage-hint` 状态样式。

**Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/swap-settings-dialog.test.tsx`

Expected: PASS。

### Task 3: 接入 SwapPage 有效滑点和详情状态

**Files:**
- Modify: `tests/unit/swap-page.test.tsx`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`

**Step 1: 写失败测试**

新增 unavailable 集成用例：

- 开启自动偏好后让 Handler batch 返回 `status='unavailable'`。
- 输入有效金额并等待测税结果。
- 断言 quote context 使用已保存手动滑点。
- 断言交易详情不显示“（自动）”。
- 打开设置后自动按钮仍选中并显示暂停提示。
- 断言 `w:swap-auto-slippage:v1 === '1'`，手动滑点缓存未被自动值覆盖。

恢复行为由同一纯状态计算补充回归：unavailable 后输入 success 立即得到 `available=true` 和 `tax + 100`，SwapPage 不维护额外恢复开关。

**Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/auto-slippage.test.ts tests/unit/swap-settings-dialog.test.tsx tests/unit/swap-page.test.tsx`

Expected: FAIL，当前详情和设置仍只看 enabled。

**Step 3: 最小实现**

- 用 `resolveAutoSlippageState` 替换 SwapPage 的单值计算。
- 传入当前 Handler result 与同币对 cached result，确保明确 unavailable 优先。
- 派生：

```ts
const autoSlippageActive = autoSlippageEnabled && autoSlippageState.available;
const effectiveSlippageBps = autoSlippageActive
  ? autoSlippageState.slippageBps
  : manualSlippageBps;
```

- `QuoteDetails.slippageAuto` 使用 active。
- `SwapSettingsDialog` 同时传 enabled 与 active。
- 不修改 `updateAutoSlippageEnabled` 和 manual storage 写入规则。

**Step 4: 运行专项测试确认通过**

Run: `pnpm vitest run tests/unit/auto-slippage.test.ts tests/unit/swap-settings-dialog.test.tsx tests/unit/quote-details.test.tsx tests/unit/swap-page.test.tsx`

Expected: PASS。

### Task 4: 更新并归档文档

**Files:**
- Modify: `docs/project-rules.md`
- Modify: `docs/project-status.md`
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/plans/archive/completed/2026-06-28-w-auto-slippage-from-tax.md`
- Modify: `docs/frontend-reuse-guide.md`
- Move after completion: `docs/plans/2026-07-12-auto-slippage-unavailable-suspension.md` → `docs/plans/archive/completed/2026-07-12-auto-slippage-unavailable-suspension.md`

**Step 1: 修正文档口径**

- 明确自动偏好与当前 active 状态分离。
- unavailable 临时使用手动滑点，不写缓存；恢复后自动恢复。
- 历史自动滑点计划增加后续范围声明，避免“始终显示自动”误导。

**Step 2: 完成后归档并维护索引**

- 记录测试结果和提交状态。
- 移入 completed 并更新计划索引。

### Task 5: 全量验证与提交

**Files:**
- Verify all changed files

**Step 1: 运行全量检查**

Run: `pnpm run check`

Expected: unit、i18n、TypeScript、Vite build、生产日志和首屏边界全部通过。

**Step 2: 审查范围**

Run: `git diff --check && git status --short`

Expected: 只包含本计划文件，无静态 Banner 或其他外部改动。

**Step 3: 提交**

```bash
git add src/ecosystems/evm/features/swap/page/auto-slippage.ts src/ecosystems/evm/features/swap/page/SwapPage.tsx src/shared/components/swap/SwapSettingsDialogView.tsx src/ecosystems/evm/components/SwapSettingsDialog.tsx src/shared/i18n/locales/zh-CN-app.ts src/shared/i18n/locales/zh-TW-app.ts tests/unit/auto-slippage.test.ts tests/unit/swap-settings-dialog.test.tsx tests/unit/swap-page.test.tsx docs
git commit -m "fix: suspend auto slippage when tax is unavailable"
```

## 执行结果

- 新增 `resolveAutoSlippageState()`，明确区分持久化自动偏好与当前测税可用状态；显式 `unavailable` 会压过同币对旧缓存。
- `SwapPage` 的 preview、final quote、提交和交易明细统一使用 `autoSlippageActive` 派生的有效滑点。
- 设置弹窗在暂停期间保持 Auto 选中，并显示“测税暂不可用，当前临时使用手动滑点。”；用户仍可主动切换到手动预设。
- 单元测试覆盖 unavailable、部分成功、缓存复用、恢复、设置 UI 和页面集成。
- `pnpm run check` 通过：177 个测试文件、1003 个测试全部通过；i18n key、TypeScript、Vite production build、生产日志扫描和首屏 runtime 边界检查均通过。
