# CSS Primitives Reuse Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task.

**Goal:** 建立一套小而稳定的全局 CSS primitives，让布局、间距、卡片、字段、状态文本等高频样式优先复用，减少后续页面重复写新的局部 CSS。

**Architecture:** 保留当前 `src/styles/index.css` 作为首屏全局样式入口，新增 `src/styles/primitives.css` 承载通用 primitive，并通过 `index.css` 顶部 `@import` 引入。全局只放真正跨页面复用的低层能力，Swap / Liquidity 等业务视觉仍保留在 feature CSS 或组件 CSS 中，避免把大量业务样式重新塞回首屏。

**Tech Stack:** Preact、TypeScript、Vite CSS code splitting、CSS custom properties、现有全局 CSS，不引入 Tailwind / UnoCSS / CSS-in-JS / 新 UI 框架。

---

## 2026-06-28 Final Review

本计划已执行并归档。最终审查确认：

| 项目 | 结果 |
| --- | --- |
| 代码落地 | 已新增 `src/styles/primitives.css`，并由 `src/styles/index.css` 统一引入。 |
| 复用范围 | 共享弹层、按钮、金额框、下拉和流动性低风险结构已复用 `w-*` primitives，保留业务语义类。 |
| 清理范围 | 已清理对应重复 CSS、无用类型/参数和旧兼容残留；未引入新 CSS 框架或依赖。 |
| 文档同步 | 已同步 `docs/frontend-reuse-guide.md`、`docs/performance-budget.md`、`docs/project-status.md` 和 `docs/plans/README.md`。 |
| 自动化验证 | 已通过 `pnpm run check`、`pnpm run check:prod-logs`、`pnpm audit --prod`、`pnpm exec tsc --noEmit --noUnusedLocals --noUnusedParameters`、`git diff --check`。 |
| 浏览器验收 | 未完成真实钱包环境验收：Chrome/Playwright 工具当时只暴露 `about:blank`，未能连接用户已打开的项目标签页；按用户要求未打开新标签页。 |

后续如需补做视觉/钱包环境验收，必须先让调试工具连接到用户已打开的项目标签页，再在同一标签内检查 `/swap` 和 `/liquidity`。不得新开标签页替代验收。

## Background

当前项目已经有一部分全局复用：

- 主题 token：`--bg`、`--panel`、`--line`、`--text`、`--muted`、`--accent`、`--radius`、`--motion-fast` 等。
- 组件样式：`.app-button`、`.select-control-*`、`.dialog-*`、`.amount-box`、`.token-button`、`.route-loading`。
- 路由级拆分：`src/features/liquidity/liquidity.css` 已从全局 CSS 拆出，只在 `/liquidity` 路由加载。

当前不足：

- `src/features/liquidity/liquidity.css` 仍有大量重复的 `display: grid/flex`、`gap`、`padding`、`border`、`border-radius`。
- `src/styles/index.css` 内也有少量可沉淀为 primitive 的通用结构，例如 field、card、muted text、row/header/action 区。
- `docs/frontend-reuse-guide.md` 目前记录了组件和逻辑复用，但缺少“CSS 复用红线”和 primitive 清单，后续开发容易继续重复写局部样式。

## Non-Goals

- 不引入 Tailwind、UnoCSS、CSS Modules、CSS-in-JS 或新的 UI 框架。
- 不做全站视觉重设计。
- 不把所有 feature CSS 都全局化。全局 CSS 会进入首屏，只抽高频通用 primitive。
- 不一次性重写所有 CSS。先迁移低风险、语义稳定、复用明显的重复块。
- 不用 utility class 替代所有语义类；业务元素仍保留 `.swap-*` / `.liquidity-*` 等语义类。

## Target Primitive Set

新增 `src/styles/primitives.css`，只放以下 `w-` 前缀类，避免和业务类冲突：

```css
.w-stack {
  display: grid;
  gap: var(--w-gap, 12px);
}

.w-row {
  align-items: center;
  display: flex;
  gap: var(--w-gap, 8px);
  min-width: 0;
}

.w-row-between {
  align-items: center;
  display: flex;
  gap: var(--w-gap, 12px);
  justify-content: space-between;
  min-width: 0;
}

.w-cluster {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: var(--w-gap, 8px);
}

.w-card {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--w-radius, 14px);
  padding: var(--w-pad, 12px);
}

.w-card-muted {
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: var(--w-radius, 14px);
  padding: var(--w-pad, 12px);
}

.w-field {
  display: grid;
  gap: var(--w-gap, 6px);
  min-width: 0;
}

.w-label {
  color: var(--muted);
  font-size: 12px;
  font-weight: 720;
}

.w-muted {
  color: var(--muted);
}

.w-hint {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
  margin: 0;
}

.w-truncate {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.w-break {
  min-width: 0;
  overflow-wrap: anywhere;
}
```

Spacing customization uses CSS variables, not dozens of utility classes:

```tsx
<div class="w-stack liquidity-action-section" style={{ '--w-gap': '10px' }}>
```

If TypeScript complains about custom CSS variables in `style`, add a tiny local helper type in the component only when needed:

```ts
type CssVars = Record<`--${string}`, string>;
```

Do not add a shared helper just for style typing unless it appears in at least 3 files.

## Migration Rules

Use primitives when all of these are true:

1. The style is layout/spacing/surface/text behavior, not feature-specific branding.
2. The same pattern appears at least 3 times across `index.css` / `liquidity.css` / component styles.
3. Applying the primitive does not require changing DOM structure.
4. The primitive does not force a route-specific CSS chunk back into global CSS.

Keep feature CSS when any of these are true:

1. The selector encodes business meaning, e.g. `.liquidity-remove-slider`, `.v3-simple-range-modes`, `.swap-route-*`.
2. The style only appears once or twice.
3. The style includes complex pseudo-elements, media queries, protocol icons, or state-specific visuals.
4. Moving it global would increase first-screen CSS without clear reuse.

## Task 1: Baseline Audit

**Files:**
- Read: `src/styles/index.css`
- Read: `src/features/liquidity/liquidity.css`
- Read: `docs/frontend-reuse-guide.md`
- Read: `docs/performance-budget.md`

**Step 1: Count current CSS sizes**

Run:

```bash
pnpm run build
```

Expected:

- Build passes.
- Record current `assets/index-*.css` gzip.
- Record current `assets/LiquidityPage-*.css` gzip.

**Step 2: Identify first-pass migration candidates**

Run:

```bash
rg -n "display: grid|display: flex|gap: 8px|gap: 10px|gap: 12px|padding: 12px|border: 1px solid var\\(--line\\)|border-radius: 14px" src/styles/index.css src/features/liquidity/liquidity.css
```

Expected:

- Pick only low-risk repeated patterns.
- Do not migrate slider, token pair plus icon, V3 range modes, or route-specific visuals in the first pass.

**Step 3: Write an implementation note**

Add a short temporary checklist in the PR/session notes, not in repo:

- Candidate selectors to migrate.
- Selectors intentionally skipped.
- Baseline CSS gzip numbers.

No commit for this task.

## Task 2: Add CSS Primitive Layer

**Files:**
- Create: `src/styles/primitives.css`
- Modify: `src/styles/index.css`

**Step 1: Create `src/styles/primitives.css`**

Add only the approved `w-` primitives from “Target Primitive Set”.

**Step 2: Import primitives from global CSS entry**

At the very top of `src/styles/index.css`, add:

```css
@import './primitives.css';
```

Expected:

- Vite keeps a single initial global CSS output for `/swap`.
- No JSX changes yet.

**Step 3: Verify build**

Run:

```bash
pnpm run build
```

Expected:

- Build passes.
- `assets/index-*.css` may grow slightly before migration. This is acceptable for this task only.

**Step 4: Commit**

```bash
git add src/styles/primitives.css src/styles/index.css
git commit -m "style: add shared css primitives"
```

## Task 3: Migrate Low-Risk Global CSS Patterns

**Files:**
- Modify: `src/styles/index.css`
- Modify: components only when their markup can safely add primitive classes:
  - `src/components/BaseDialog.tsx`
  - `src/components/Button.tsx`
  - `src/components/AmountBox.tsx`
  - `src/components/SelectControl.tsx`

**Step 1: Migrate only obvious structural wrappers**

Examples:

- Existing rows that only do `display: flex; align-items: center; gap`.
- Existing stacks that only do `display: grid; gap`.
- Existing muted helper text that only does color/font-size/line-height.

Do not remove semantic classes. Add primitives alongside them:

```tsx
<div class="amount-meta w-row-between">
```

Then remove duplicated declarations from `.amount-meta` only if the primitive fully covers them.

**Step 2: Avoid specificity regressions**

Do not replace component state selectors such as:

- `.amount-box:focus-within`
- `.select-control.open .select-control-trigger`
- `.dialog-backdrop`
- `.app-button-primary:hover`

**Step 3: Run targeted tests**

Run:

```bash
pnpm vitest run tests/unit/amount-box.test.tsx tests/unit/app-shell.test.tsx
pnpm run build
```

Expected:

- Tests pass.
- Build passes.
- No visual class name regressions in core controls.

**Step 4: Commit**

```bash
git add src/styles/index.css src/components
git commit -m "style: reuse css primitives in shared controls"
```

## Task 4: Migrate Low-Risk Liquidity CSS Patterns

**Files:**
- Modify: `src/features/liquidity/liquidity.css`
- Modify as needed:
  - `src/features/liquidity/page/LiquidityPage.tsx`
  - `src/features/liquidity/components/AddLiquidityPanel.tsx`
  - `src/features/liquidity/components/RemoveLiquidityCard.tsx`
  - `src/features/liquidity/components/V3SimpleRangeSelector.tsx`

**Step 1: Migrate structural cards and rows**

Good candidates:

- `.liquidity-position-summary`
- `.liquidity-action-card`
- `.liquidity-initial-price-preview`
- `.liquidity-range-summary`
- `.liquidity-split-summary`
- `.liquidity-remove-receive`
- simple heading rows that only align and space children

Keep semantic classes and add primitives:

```tsx
<section class="liquidity-action-card w-card-muted w-stack">
```

Then remove duplicated declarations from `.liquidity-action-card` only when covered by primitives.

**Step 2: Do not migrate complex controls in this pass**

Skip:

- `.liquidity-remove-slider`
- `.liquidity-pair-plus`
- `.v3-simple-range-modes`
- `.v3-simple-range-custom`
- `.liquidity-price-card`
- dark-theme state overrides
- media queries

**Step 3: Browser check in existing project tab**

Use the already-open Chrome project tab. Do not open a new tab.

Check:

1. `/swap` still loads and wallet environment remains available.
2. Navigate within the same tab to `/liquidity`.
3. Manage tab renders.
4. Add tab renders.
5. No console `error` / `warn`.
6. Return to `/swap`.

**Step 4: Run targeted tests**

Run:

```bash
pnpm vitest run tests/unit/liquidity-page.test.tsx tests/unit/amount-box.test.tsx
pnpm run build
```

Expected:

- Tests pass.
- Build passes.
- `assets/LiquidityPage-*.css` should not grow materially. Small changes are acceptable if duplication is reduced.

**Step 5: Commit**

```bash
git add src/features/liquidity src/styles/index.css
git commit -m "style: reuse css primitives in liquidity views"
```

## Task 5: Document CSS Reuse Rules

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/performance-budget.md`
- Modify: `docs/project-status.md`

**Step 1: Update `docs/frontend-reuse-guide.md`**

Add a new section after “复用红线”:

```markdown
## CSS 复用规则

| 能力 | 必须复用 | 不要重新实现 |
| --- | --- | --- |
| 布局堆叠 | `.w-stack` | 不要重复写只包含 `display: grid` + `gap` 的局部类 |
| 水平行 | `.w-row` / `.w-row-between` | 不要重复写只包含 flex align/gap/space-between 的局部类 |
| 自然换行按钮组 | `.w-cluster` | 不要重复写 flex wrap + gap |
| 普通卡片 | `.w-card` / `.w-card-muted` | 不要重复写 panel/background/border/radius/padding |
| 字段结构 | `.w-field` / `.w-label` | 不要重复写 label + input 的基础 grid/gap |
| 说明文本 | `.w-hint` / `.w-muted` | 不要每个页面单独写 muted 12px hint |
| 文本溢出 | `.w-truncate` / `.w-break` | 不要重复写 ellipsis 或 anywhere |
```

Add rules:

- New page or component must first check primitives before adding layout/spacing CSS.
- Feature-specific styles stay in feature CSS.
- Do not add new global primitive unless it appears in at least 3 places.
- Do not add one-off utility classes.

**Step 2: Update `docs/performance-budget.md`**

Record:

- Updated `assets/index-*.css` gzip.
- Updated `assets/LiquidityPage-*.css` gzip.
- Note that primitive layer exists and must stay small.

**Step 3: Update `docs/project-status.md`**

Update the “首屏性能” or UI/style status sentence only if CSS output changed.

**Step 4: Commit**

```bash
git add docs/frontend-reuse-guide.md docs/performance-budget.md docs/project-status.md
git commit -m "docs: document css primitive reuse rules"
```

## Task 6: Full Verification

**Files:**
- No intended file changes.

**Step 1: Run complete check**

```bash
pnpm run check
pnpm run check:prod-logs
pnpm audit --prod
git diff --check
```

Expected:

- All tests pass.
- TypeScript passes.
- Production build passes.
- Production log scan passes.
- No audit vulnerabilities.
- No whitespace errors.

**Step 2: Browser validation**

Use the existing Chrome project tab, not a new tab.

If the browser automation tool only exposes `about:blank` or cannot see the user's existing project tab, mark browser validation as blocked and record the limitation. Do not open a new tab/window to replace the wallet-context validation.

Checklist:

- Existing wallet environment remains visible.
- `/swap` renders.
- `/liquidity` renders.
- Switching between Manage/Add tabs works.
- No console `error` / `warn`.
- Return existing tab to `/swap` before finishing.

**Step 3: Final docs/index cleanup**

After implementation is complete:

1. Move this plan to `docs/plans/archive/completed/2026-06-28-w-css-primitives-reuse.md`.
2. Update `docs/plans/README.md`:
   - remove this file from “当前待执行计划”;
   - add it to completed plans with a short result summary.
3. Ensure `docs/frontend-reuse-guide.md` contains the CSS reuse table.

**Step 4: Final commit**

```bash
git add docs/plans docs/frontend-reuse-guide.md docs/performance-budget.md docs/project-status.md
git commit -m "docs: archive css primitive reuse plan"
```

## Acceptance Criteria

- `src/styles/primitives.css` exists and contains only `w-` prefixed global primitives.
- `src/styles/index.css` imports primitives and remains the single global style entry.
- High-frequency layout/card/text repetition in shared controls and low-risk liquidity views is reduced.
- Feature-specific visuals remain in feature CSS.
- No new CSS framework or dependency is introduced.
- `docs/frontend-reuse-guide.md` clearly instructs future developers to reuse CSS primitives before adding repeated layout/spacing CSS.
- `pnpm run check` passes.
- `pnpm run check:prod-logs` passes.
- `pnpm audit --prod` passes.
- Existing Chrome project tab validation is attempted without opening a new tab. If tooling cannot see the existing project tab, the limitation is recorded instead of opening a new tab/window.

## Risk Controls

- Keep semantic classes when adding primitives, so JS tests and future selectors do not lose context.
- Migrate only low-risk repeated patterns first.
- Do not move route-only styles back into global CSS.
- Watch `assets/index-*.css` gzip. If it grows by more than 1KB gzip after primitives + migration, stop and reassess before committing.
- Browser validation must use the user's existing project tab to preserve wallet provider state; if that tab is not visible to tooling, record the blocked state and stop browser validation.
