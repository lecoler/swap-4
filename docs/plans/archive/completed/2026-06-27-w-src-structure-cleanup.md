# Src Structure Cleanup And SwapPage Modularization Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 `src` 整理成“通用壳层 + features + domains + shared/state/utils”的清晰结构，并把超大的 `SwapPage.tsx` 拆成可维护的页面编排和业务 hooks。

**Architecture:** 采用分阶段迁移，不一次性大搬家。第一阶段先记录目录边界；第二阶段先把跨 feature 的纯工具和全局服务放到稳定位置，再整理 domains/shared/app shell；第三阶段整理 swap/liquidity feature；第四阶段拆 `SwapPage.tsx` 大文件；最后再考虑将 `src/tests` 迁到根目录 `tests/unit`。迁移期间使用短期 route wrapper 保持路由 import 稳定，但不为所有旧目录制造长期 re-export 兼容层；每个阶段独立验证和提交。

**Tech Stack:** Preact, TypeScript, Vite, Vitest, pnpm, viem, existing global refresh scheduler, existing QuoteSource / aggregate3 swap architecture.

---

## Confirmed Direction

参考图 1 的简洁目录风格，但不直接照搬成纯 `components/config/contexts/hooks/pages/state/style/utils/views/wallet`，原因是本项目存在明确 Web3/Swap 领域模块。如果把 `routefi`、`handler`、`quotes`、`rpc`、`tokens` 等塞进 `utils`，目录表面变少，业务边界反而更差。

目标采用混合结构：

```text
src/
  app/                 应用入口组合、全局 shell、provider 组装
    layout/            AppShell/AppHeader 等应用壳层
  assets/              静态资源
  components/          跨 feature UI 组件
  config/              链配置、环境配置
  contexts/            跨页面 Context
  hooks/               跨 feature hooks
  pages/               路由入口 wrapper，尽量轻
  state/               跨页面全局状态
  styles/              全局样式
  utils/               无业务含义的纯工具

  features/
    swap/
    liquidity/

  domains/
    handler/
    history/
    market/
    quotes/
    risk/
    routefi/
    rpc/
    tokens/
    tx/
    wallet/

  shared/
    compat/
    debug/
    errors/
    format/
    i18n/
    scheduler/
    settings/
    theme/
```

`pages` 与 `views` 不同时存在。当前项目已有 `pages`，继续保留 `pages` 作为路由入口；不新增 `views`。

## Current Pain Points

- `src/pages/swap/SwapPage.tsx` 约 113KB，页面 UI、selection、swap-refresh、mode init、post-tx、submit、risk、gas、settings 全部混在一个文件。
- `src/swap/` 同时放通用金额工具、状态机、quote 展示、selection 编排、mode aggregate、post-tx refresh、allowance readiness。
- `src/swap/amount.ts` 和 `src/swap/slippage.ts` 已被 `liquidity`、`components`、`market`、`quotes` 等跨 feature 使用，不能再归入 swap feature 私有目录。
- `src/quotes/internal/` 同时放内盘 contracts、mapper、quote source、pool resolver、trade plan。
- `src/wallet/` 同时放钱包连接、交易提交、gas 设置、balance、allowance、hooks。
- `src/layout`、`src/i18n`、`src/theme` 是全局服务，但当前仍作为 top-level peer；目标结构需要明确归属到 `app/layout`、`shared/i18n`、`shared/theme`。
- `src/tests/` 在 `src` 下有 127 个测试文件，目录浏览噪音较大；但迁移测试路径会触发大量 import 调整，放到最后。

## Non-Goals

- 不改变 Swap 行为、RPC 调用策略、aggregate3 调度、allowance cache 语义。
- 不引入新框架、新状态库、新路径别名插件。
- 不把所有领域代码强行塞到 `utils`。
- 不在同一个提交中同时移动大量目录和重写业务逻辑。
- 不删除测试模式旧兜底路径，除非另有独立计划确认。
- 不让 `features/liquidity` 依赖 `features/swap`；跨 feature 纯函数必须进入 `utils/*` 或 `shared/*`。
- 不为了省事给所有旧目录新增长期 barrel wrapper；wrapper 只允许用于 `pages/*` 路由入口，且必须在最终清理中复查。

## Execution Rules

- 每个任务完成后至少运行任务指定的测试；高风险任务必须运行 `pnpm test:unit` 和 `pnpm build`。
- 使用 `git mv` 移动文件，保留 Git history。
- 大范围 import 替换后必须用 `rg "old/path"` 搜索确认无残留。
- 每个阶段单独提交，避免难以回滚。
- 拆 `SwapPage.tsx` 时优先抽纯函数和 hook，不改 UI DOM 结构。
- 只在需要真实空目录时添加 `.gitkeep`；默认不为没有代码的目录制造空文件。

---

## Target Swap Feature Layout

最终 `features/swap` 建议结构：

```text
src/features/swap/
  page/
    SwapPage.tsx
    swap-page-constants.ts
    swap-page-types.ts
    use-swap-selection.ts
    use-swap-refresh.ts
    use-swap-mode-init.ts
    use-post-tx-refresh.ts
    use-swap-submit.ts
    use-token-risk.ts

  core/
    nonce.ts
    quote-mode.ts
    seed-amount.ts

  quote/
    quote-cache.ts
    quote-display.ts
    quote-estimate.ts
    quote-mapping.ts

  orchestration/
    selection-read-items.ts
    swap-mode-orchestrator.ts
    post-tx-refresh.ts

  modes/
    routefi/
      routefi-mode-init.ts
      routefi-amount-refresh.ts
    fourmeme/
      fourmeme-mode.ts
    flap/
      flap-mode.ts
    openfour/
      openfour-mode.ts

  tx/
    allowance-readiness.ts
    submit-state.ts
    swap-machine.ts
```

跨 feature 已确认复用的文件不要放入 `features/swap/core`：

```text
src/shared/amount.ts                   金额 parse/format/ratio；保留 i18n 校验错误
src/shared/settings/slippage.ts        swap/liquidity 共用滑点设置
```

`src/pages/swap/SwapPage.tsx` 在迁移期可以先保留为：

```ts
export * from '../../features/swap/page/SwapPage';
export { default } from '../../features/swap/page/SwapPage';
```

这样路由层暂时不用一起改。

---

## Task 1: Baseline Safety And Structure Charter

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Test: none

**Step 1: Record the target directory charter**

Add a short "Src 目录边界" section to `docs/frontend-reuse-guide.md`:

```markdown
## Src 目录边界

- `features/*` 放页面级业务闭环，例如 swap/liquidity。
- `domains/*` 放可被多个 feature 复用的业务领域能力，例如 wallet/tokens/routefi/handler/rpc。
- `app/layout/*` 放 AppShell/AppHeader 等应用壳层。
- `shared/*` 放无具体业务页面归属的基础设施，例如 debug/errors/scheduler/compat/i18n/theme/settings。
- `utils/*` 只放无业务含义的纯函数；不得把合约、报价、钱包逻辑塞入 utils。
- `pages/*` 只做路由入口 wrapper，复杂业务应下沉到 `features/*/page`。
- `features/*` 之间禁止互相 import；跨 feature 复用逻辑必须上移到 `domains/*`、`shared/*` 或 `utils/*`。
```

**Step 2: Run baseline verification**

Run:

```bash
pnpm test:unit
pnpm build
pnpm run check:prod-logs
git diff --check
```

Expected:

- Unit tests pass.
- Build passes.
- Production bundle is free of dev event log markers.
- `git diff --check` has no whitespace errors.

**Step 3: Commit**

```bash
git add docs/frontend-reuse-guide.md docs/project-status.md
git commit -m "docs: define src structure boundaries"
```

---

## Task 2: Create App, Domains And Shared Layers

**Files:**
- Move: `src/layout/**` -> `src/app/layout/**`
- Move: `src/i18n/**` -> `src/shared/i18n/**`
- Move: `src/theme/**` -> `src/shared/theme/**`
- Move: `src/swap/amount.ts` -> `src/shared/amount.ts`
- Move: `src/swap/slippage.ts` -> `src/shared/settings/slippage.ts`
- Move: `src/handler/**` -> `src/domains/handler/**`
- Move: `src/history/**` -> `src/domains/history/**`
- Move: `src/market/**` -> `src/domains/market/**`
- Move: `src/quotes/**` -> `src/domains/quotes/**`
- Move: `src/risk/**` -> `src/domains/risk/**`
- Move: `src/routefi/**` -> `src/domains/routefi/**`
- Move: `src/rpc/**` -> `src/domains/rpc/**`
- Move: `src/tokens/**` -> `src/domains/tokens/**`
- Move: `src/tx/**` -> `src/domains/tx/**`
- Move: `src/wallet/**` -> `src/domains/wallet/**`
- Move: `src/compat/**` -> `src/shared/compat/**`
- Move: `src/debug/**` -> `src/shared/debug/**`
- Move: `src/errors/**` -> `src/shared/errors/**`
- Move: `src/format/**` -> `src/shared/format/**`
- Move: `src/scheduler/**` -> `src/shared/scheduler/**`
- Modify: all imports, dynamic imports and `vi.mock` paths referencing old paths
- Test: full unit tests

**Step 1: Move cross-feature shared helpers first**

These two files are used by swap, liquidity, components, market and quotes. Move them before feature moves so later tasks do not create `features/liquidity -> features/swap` imports:

```bash
New-Item -ItemType Directory -Force -Path src\shared, src\shared\settings | Out-Null
git mv src\swap\amount.ts src\shared\amount.ts
git mv src\swap\slippage.ts src\shared\settings\slippage.ts
```

Update imports, dynamic imports and mocks.

Keep the internal `i18n` import inside `src/shared/amount.ts` pointing to the still-existing `src/i18n` during this step. Update it to `./i18n` only after Step 2 moves `src/i18n` into `src/shared/i18n`.

Run:

```bash
pnpm test:unit src/tests/amount.test.ts src/tests/liquidity-page.test.tsx src/tests/liquidity-v2-adapter.test.ts src/tests/liquidity-v3-adapter.test.ts src/tests/swap-settings-dialog.test.tsx
pnpm build
```

Expected: PASS and no liquidity/components/domains file imports from `features/swap`.

**Step 2: Move app shell and global infrastructure**

```bash
New-Item -ItemType Directory -Force -Path src\app\layout, src\shared | Out-Null
git mv src\layout\AppShell.tsx src\app\layout\AppShell.tsx
git mv src\layout\AppHeader.tsx src\app\layout\AppHeader.tsx
git mv src\i18n src\shared\i18n
git mv src\theme src\shared\theme
```

Update imports in `src/app/App.tsx`, components and tests.

Run:

```bash
pnpm test:unit src/tests/app-shell.test.tsx src/tests/app-shell-liquidity-lazy.test.tsx src/tests/app-header.test.tsx src/tests/i18n.test.ts src/tests/theme.test.ts src/tests/swap-settings-dialog.test.tsx
pnpm build
```

Expected: PASS.

**Step 3: Move one domain group at a time**

Use `git mv`, not copy/delete:

```bash
New-Item -ItemType Directory -Force -Path src\domains | Out-Null
git mv src\handler src\domains\handler
git mv src\rpc src\domains\rpc
```

After each small batch, update imports and run:

```bash
pnpm test:unit src/tests/handler-prices.test.ts src/tests/read-multicall.test.ts src/tests/aggregate-read-plan.test.ts
pnpm build
```

Expected: PASS.

**Step 4: Continue remaining domains**

Move the rest in small batches:

```bash
git mv src\wallet src\domains\wallet
git mv src\tokens src\domains\tokens
git mv src\routefi src\domains\routefi
git mv src\quotes src\domains\quotes
git mv src\market src\domains\market
git mv src\risk src\domains\risk
git mv src\tx src\domains\tx
git mv src\history src\domains\history
```

For each batch, update imports and run targeted tests that mention the moved area.

**Step 5: Move remaining shared infrastructure**

```bash
git mv src\compat src\shared\compat
git mv src\debug src\shared\debug
git mv src\errors src\shared\errors
git mv src\format src\shared\format
git mv src\scheduler src\shared\scheduler
```

Update imports.

**Step 6: Search for old path remnants**

Run:

```bash
rg "from ['\"]\\.\\./(handler|wallet|tokens|routefi|quotes|rpc|market|risk|tx|history|debug|errors|scheduler|format|compat|layout|i18n|theme|swap/amount|swap/slippage)" src
rg "src/(handler|wallet|tokens|routefi|quotes|rpc|market|risk|tx|history|debug|errors|scheduler|format|compat|layout|i18n|theme|swap/amount|swap/slippage)" docs src
rg "features/swap" src/liquidity src/domains src/components
```

Expected:

- No stale import path that should have moved.
- Docs references intentionally updated or noted.
- Last search has no output; swap feature internals must not be imported by liquidity/domains/components.

**Step 7: Run full verification**

Run:

```bash
pnpm test:unit
pnpm build
pnpm run check:prod-logs
git diff --check
```

Expected: PASS. Build should not introduce dynamic/static import warnings beyond the known large chunk warning.

**Step 8: Commit**

```bash
git add src docs
git commit -m "refactor: move shared domains under domains and shared"
```

---

## Task 3: Move Liquidity Into Feature Boundary

**Files:**
- Move: `src/liquidity/**` -> `src/features/liquidity/**`
- Move or wrap: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: imports in liquidity adapters/components/page/tests
- Test: liquidity tests and full build

**Step 1: Move liquidity implementation**

```bash
New-Item -ItemType Directory -Force -Path src\features | Out-Null
git mv src\liquidity src\features\liquidity
```

**Step 2: Keep route wrapper stable**

If `src/pages/liquidity/LiquidityPage.tsx` contains implementation, move implementation to:

```text
src/features/liquidity/page/LiquidityPage.tsx
```

Then replace route wrapper with:

```ts
export * from '../../features/liquidity/page/LiquidityPage';
export { default } from '../../features/liquidity/page/LiquidityPage';
```

If the moved implementation has no default export, add it without changing the existing named export:

```ts
export default LiquidityPage;
```

If the current page is already a thin wrapper, only update imports.

**Step 3: Update imports**

Run:

```bash
rg "liquidity/" src docs
```

Update references from `src/liquidity` to `src/features/liquidity`.

**Step 4: Run verification**

Run:

```bash
pnpm test:unit src/tests/liquidity-page.test.tsx src/tests/liquidity-*.test.ts src/tests/v3-*.test.ts
pnpm build
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src docs
git commit -m "refactor: move liquidity into feature boundary"
```

---

## Task 4: Move Swap Helpers Into Feature Subfolders

**Files:**
- Move: `src/swap/nonce.ts` -> `src/features/swap/core/nonce.ts`
- Move: `src/swap/quote-mode.ts` -> `src/features/swap/core/quote-mode.ts`
- Move: `src/swap/seed-amount.ts` -> `src/features/swap/core/seed-amount.ts`
- Move: `src/swap/quote-cache.ts` -> `src/features/swap/quote/quote-cache.ts`
- Move: `src/swap/quote-display.ts` -> `src/features/swap/quote/quote-display.ts`
- Move: `src/swap/quote-estimate.ts` -> `src/features/swap/quote/quote-estimate.ts`
- Move: `src/swap/quote-mapping.ts` -> `src/features/swap/quote/quote-mapping.ts`
- Move: `src/swap/selection-read-items.ts` -> `src/features/swap/orchestration/selection-read-items.ts`
- Move: `src/swap/swap-mode-orchestrator.ts` -> `src/features/swap/orchestration/swap-mode-orchestrator.ts`
- Move: `src/swap/post-tx-refresh.ts` -> `src/features/swap/orchestration/post-tx-refresh.ts`
- Move: `src/swap/routefi-mode-init.ts` -> `src/features/swap/modes/routefi/routefi-mode-init.ts`
- Move: `src/swap/routefi-amount-refresh.ts` -> `src/features/swap/modes/routefi/routefi-amount-refresh.ts`
- Move: `src/swap/fourmeme-mode.ts` -> `src/features/swap/modes/fourmeme/fourmeme-mode.ts`
- Move: `src/swap/flap-mode.ts` -> `src/features/swap/modes/flap/flap-mode.ts`
- Move: `src/swap/openfour-mode.ts` -> `src/features/swap/modes/openfour/openfour-mode.ts`
- Move: `src/swap/allowance-readiness.ts` -> `src/features/swap/tx/allowance-readiness.ts`
- Move: `src/swap/submit-state.ts` -> `src/features/swap/tx/submit-state.ts`
- Move: `src/swap/swap-machine.ts` -> `src/features/swap/tx/swap-machine.ts`
- Move: `src/swap/token-selection.ts` -> `src/features/swap/core/token-selection.ts`
- Modify: imports in SwapPage, quotes, routefi final quote, tests

Do not move `src/shared/amount.ts` or `src/shared/settings/slippage.ts` into `features/swap`; those are intentionally shared by swap, liquidity, components, market and quotes.

**Step 1: Move only core and quote helpers first**

Run:

```bash
New-Item -ItemType Directory -Force -Path src\features\swap\core, src\features\swap\quote | Out-Null
git mv src\swap\nonce.ts src\features\swap\core\nonce.ts
git mv src\swap\quote-mode.ts src\features\swap\core\quote-mode.ts
git mv src\swap\seed-amount.ts src\features\swap\core\seed-amount.ts
git mv src\swap\token-selection.ts src\features\swap\core\token-selection.ts
git mv src\swap\quote-cache.ts src\features\swap\quote\quote-cache.ts
git mv src\swap\quote-display.ts src\features\swap\quote\quote-display.ts
git mv src\swap\quote-estimate.ts src\features\swap\quote\quote-estimate.ts
git mv src\swap\quote-mapping.ts src\features\swap\quote\quote-mapping.ts
```

Update imports.

Run:

```bash
pnpm test:unit src/tests/quote-*.test.ts src/tests/swap-page.test.tsx
pnpm build
```

Expected: PASS.

**Step 2: Move orchestration and modes**

Run:

```bash
New-Item -ItemType Directory -Force -Path src\features\swap\orchestration, src\features\swap\modes\routefi, src\features\swap\modes\fourmeme, src\features\swap\modes\flap, src\features\swap\modes\openfour | Out-Null
git mv src\swap\selection-read-items.ts src\features\swap\orchestration\selection-read-items.ts
git mv src\swap\swap-mode-orchestrator.ts src\features\swap\orchestration\swap-mode-orchestrator.ts
git mv src\swap\post-tx-refresh.ts src\features\swap\orchestration\post-tx-refresh.ts
git mv src\swap\routefi-mode-init.ts src\features\swap\modes\routefi\routefi-mode-init.ts
git mv src\swap\routefi-amount-refresh.ts src\features\swap\modes\routefi\routefi-amount-refresh.ts
git mv src\swap\fourmeme-mode.ts src\features\swap\modes\fourmeme\fourmeme-mode.ts
git mv src\swap\flap-mode.ts src\features\swap\modes\flap\flap-mode.ts
git mv src\swap\openfour-mode.ts src\features\swap\modes\openfour\openfour-mode.ts
```

Update imports.

Run:

```bash
pnpm test:unit src/tests/selection-read-items.test.ts src/tests/swap-mode-orchestrator.test.ts src/tests/routefi-mode-init.test.ts src/tests/routefi-amount-refresh.test.ts src/tests/fourmeme-mode.test.ts src/tests/flap-mode.test.ts src/tests/openfour-mode.test.ts src/tests/post-tx-refresh.test.ts
pnpm build
```

Expected: PASS.

**Step 3: Move transaction state helpers**

Run:

```bash
New-Item -ItemType Directory -Force -Path src\features\swap\tx | Out-Null
git mv src\swap\allowance-readiness.ts src\features\swap\tx\allowance-readiness.ts
git mv src\swap\submit-state.ts src\features\swap\tx\submit-state.ts
git mv src\swap\swap-machine.ts src\features\swap\tx\swap-machine.ts
```

Update imports in:

- `src/domains/routefi/onchain/final-quote.ts`
- `src/domains/quotes/internal/internal-trade-plan.ts`
- `src/pages/swap/SwapPage.tsx`
- Tests importing these helpers

Run:

```bash
pnpm test:unit src/tests/allowance-readiness.test.ts src/tests/submit-state.test.ts src/tests/swap-machine.test.ts src/tests/internal-trade-plan.test.ts src/tests/routefi-onchain-final-quote.test.ts src/tests/swap-page.test.tsx
pnpm build
```

Expected: PASS.

**Step 4: Remove empty `src/swap`**

Run:

```bash
Get-ChildItem src\swap -Force
```

Expected: directory missing or empty. If empty and tracked only by no files, no action needed.

**Step 5: Commit**

```bash
git add src docs
git commit -m "refactor: group swap helpers by feature boundary"
```

---

## Task 5: Move Swap Page Into Feature Page Wrapper

**Files:**
- Move: `src/pages/swap/SwapPage.tsx` -> `src/features/swap/page/SwapPage.tsx`
- Create: `src/pages/swap/SwapPage.tsx`
- Modify: imports in tests and app route if needed
- Test: swap page tests

**Step 1: Move implementation**

Run:

```bash
New-Item -ItemType Directory -Force -Path src\features\swap\page | Out-Null
git mv src\pages\swap\SwapPage.tsx src\features\swap\page\SwapPage.tsx
```

**Step 2: Create route wrapper**

Create `src/pages/swap/SwapPage.tsx`:

```ts
export * from '../../features/swap/page/SwapPage';
export { default } from '../../features/swap/page/SwapPage';
```

This preserves existing named exports such as `isPricePoolKindsReadyForSwap`. If `SwapPage` does not currently have a default export, add one in the moved implementation:

```ts
export default SwapPage;
```

**Step 3: Update imports**

Update tests to import either the route wrapper or the feature implementation. Prefer route wrapper for behavior tests:

```ts
import { SwapPage } from '../pages/swap/SwapPage';
```

**Step 4: Run verification**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx
pnpm build
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src
git commit -m "refactor: move swap page implementation into feature"
```

---

## Task 6: Extract SwapPage Constants And Types

**Files:**
- Create: `src/features/swap/page/swap-page-constants.ts`
- Create: `src/features/swap/page/swap-page-types.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Extract constants**

Move constants such as:

- `USE_DIRECT_SWAP_AGGREGATE`
- `POST_TX_REFRESH_INTERVAL_MS`
- local storage keys
- scheduler interval labels
- default UI timing values

into `swap-page-constants.ts`.

Example:

```ts
export const USE_DIRECT_SWAP_AGGREGATE = import.meta.env.MODE !== 'test';
export const POST_TX_REFRESH_INTERVAL_MS = 1500;
```

**Step 2: Extract local types**

Move page-local interfaces such as:

- `InternalModeInitState`
- `PostTxRefreshSnapshot`
- `SwapRefreshResult`
- small event/result types that are not reused outside page orchestration

into `swap-page-types.ts`.

**Step 3: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx
pnpm build
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/features/swap/page/SwapPage.tsx src/features/swap/page/swap-page-constants.ts src/features/swap/page/swap-page-types.ts
git commit -m "refactor: extract swap page constants and types"
```

---

## Task 7: Extract Pure SwapPage Helper Functions

**Files:**
- Create: `src/features/swap/page/swap-page-helpers.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Create or Modify: `src/tests/swap-page-helpers.test.ts`

**Step 1: Write tests for pure helpers**

Identify pure helper functions currently inside `SwapPage.tsx`, for example:

- `buildKnownHandlerPoolKinds`
- readiness key builders
- internal mode state predicates
- quote freshness predicates
- token pair comparison helpers

Add tests before moving them:

```ts
import { describe, expect, it } from 'vitest';
import { buildKnownHandlerPoolKinds } from '../features/swap/page/swap-page-helpers';

describe('swap page helpers', () => {
  it('keeps known handler pool kinds by lower-case token address', () => {
    const result = buildKnownHandlerPoolKinds([
      { chainId: 56, address: '0x1111111111111111111111111111111111111111', symbol: 'A', decimals: 18 },
    ], undefined, {
      '0x1111111111111111111111111111111111111111': 'routefi',
    });

    expect(result).toEqual({
      '0x1111111111111111111111111111111111111111': 'routefi',
    });
  });
});
```

**Step 2: Verify failing or import-missing test**

Run:

```bash
pnpm test:unit src/tests/swap-page-helpers.test.ts
```

Expected: FAIL until helper is exported.

**Step 3: Move pure helpers**

Move the helper implementation from `SwapPage.tsx` into `swap-page-helpers.ts` without changing logic.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page-helpers.test.ts src/tests/swap-page.test.tsx
pnpm build
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/features/swap/page/SwapPage.tsx src/features/swap/page/swap-page-helpers.ts src/tests/swap-page-helpers.test.ts
git commit -m "refactor: extract pure swap page helpers"
```

---

## Task 8: Extract Swap Selection Hook

**Files:**
- Create: `src/features/swap/page/use-swap-selection.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Identify selection responsibilities**

Move only the effects and state related to:

- `runSelectionOrchestrator`
- selection pool kind state
- selection metadata writeback
- native-wrap mode detection result
- routefi init bootstrap trigger
- internal mode match assignment

Do not move submit or refresh scheduler in this task.

**Step 2: Create hook API**

Target hook signature:

```ts
export function useSwapSelection(input: {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  account?: Address;
  tokenSelectionReady: boolean;
  activeAmount: string;
  slippageBps: number;
  onMetadataResolved: (metadata: Record<string, TokenMetadataInfo>) => void;
  onQuoteBlockingMessage: (message: string) => void;
}): {
  activeSwapMode: SwapMode;
  activeInternalMatch?: InternalPoolMatch;
  selectionPoolKinds: Record<string, HandlerPoolKind>;
  selectionReadyKey: string;
  runSelectionNow: () => void;
}
```

Adjust exact fields to match current page needs; do not introduce a new global store.

**Step 3: Move selection effects**

Move code from `SwapPage.tsx` into the hook, preserving dependency arrays.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/swap-mode-orchestrator.test.ts
pnpm build
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/features/swap/page/use-swap-selection.ts src/features/swap/page/SwapPage.tsx
git commit -m "refactor: extract swap selection hook"
```

---

## Task 9: Extract Swap Refresh Hook

**Files:**
- Create: `src/features/swap/page/use-swap-refresh.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Identify refresh responsibilities**

Move:

- `swap-refresh` scheduler registration
- RouteFi aggregate amount refresh
- internal mode aggregate amount refresh
- quote/price/balance/readiness dirty refresh orchestration
- debounce/runNow glue

Do not move submit logic in this task.

**Step 2: Create hook API**

Target shape:

```ts
export function useSwapRefresh(input: {
  enabled: boolean;
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  account?: Address;
  activeAmount: string;
  quoteSide: SourceQuoteSide;
  activeSwapMode: SwapMode;
  activeInternalMatch?: InternalPoolMatch;
  internalModeInitState: InternalModeInitState;
  selectionPoolKinds: Record<string, HandlerPoolKind>;
  onQuoteResult: (result: QuoteResult) => void;
  onPrices: (prices: Record<string, number>) => void;
  onBalances: (balances: { payBalance?: string; receiveBalance?: string }) => void;
  onError: (error: unknown) => void;
}): {
  runNow: () => void;
}
```

**Step 3: Move code and keep logs**

Ensure existing `swap-refresh tick:start/end/error` dev event logs remain unchanged.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/routefi-amount-refresh.test.ts src/tests/fourmeme-mode.test.ts src/tests/flap-mode.test.ts src/tests/openfour-mode.test.ts
pnpm build
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/features/swap/page/use-swap-refresh.ts src/features/swap/page/SwapPage.tsx
git commit -m "refactor: extract swap refresh hook"
```

---

## Task 10: Extract Internal Mode Init Hook

**Files:**
- Create: `src/features/swap/page/use-swap-mode-init.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Move mode init responsibilities**

Move:

- `fourmeme:init`
- `flap:init`
- `openfour:init`
- allowance cache writeback from init aggregate
- raised-token correction from init result
- init completion state
- init末尾触发 amount-refresh bootstrap

**Step 2: Preserve correction semantics**

The hook must preserve:

- BNB/WBNB equivalence via `getWrappedNative`
- existing internal mode exit/correction logic
- no extra Handler detect when direct aggregate mode is active

**Step 3: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/fourmeme-mode.test.ts src/tests/flap-mode.test.ts src/tests/openfour-mode.test.ts
pnpm build
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/features/swap/page/use-swap-mode-init.ts src/features/swap/page/SwapPage.tsx
git commit -m "refactor: extract swap mode init hook"
```

---

## Task 11: Extract Post-Tx Refresh Hook

**Files:**
- Create: `src/features/swap/page/use-post-tx-refresh.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `src/tests/post-tx-refresh.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Move post-tx refs and scheduler**

Move:

- `postTxRefreshPendingRef`
- `postTxRefreshHandleRef`
- `postTxRefreshDebounceTimerRef`
- `postTxRefreshSnapshotRef`
- post-tx scheduler registration
- `refreshBalancesAfterSubmittedSwap` internals if possible

**Step 2: Keep public function small**

Hook should expose:

```ts
export function usePostTxRefresh(input: { ... }): {
  triggerPostTxRefresh: (wallet: WalletState, swapHash?: Address, notificationId?: string) => void;
}
```

**Step 3: Run tests**

Run:

```bash
pnpm test:unit src/tests/post-tx-refresh.test.ts src/tests/swap-page.test.tsx
pnpm build
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/features/swap/page/use-post-tx-refresh.ts src/features/swap/page/SwapPage.tsx
git commit -m "refactor: extract post transaction refresh hook"
```

---

## Task 12: Extract Swap Submit Hook

**Files:**
- Create: `src/features/swap/page/use-swap-submit.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/internal-trade-plan.test.ts`
- Test: `src/tests/routefi-onchain-final-quote.test.ts`

**Step 1: Move submit responsibilities**

Move:

- final quote construction
- approve / swap submit flow
- EIP-5792 batch submit decision
- fast swap mode submit variant
- `writeApprovedAllowanceFromTx`
- transaction notification calls
- success reset behavior

Do not change calldata construction or allowance rules.

**Step 2: Hook API**

Target:

```ts
export function useSwapSubmit(input: {
  chainId: number;
  wallet: WalletState | undefined;
  quoteResult: QuoteResult | undefined;
  preview: PreviewQuote | undefined;
  settings: {
    batchEnabled: boolean;
    fastSwapEnabled: boolean;
    gasSpeed: GasSpeedSelection;
  };
  onSubmittedSuccess: (hash?: Address, notificationId?: string) => void;
  onError: (error: unknown) => void;
}): {
  submit: () => Promise<void>;
  approving: boolean;
  swapping: boolean;
}
```

Adjust exact signature to avoid passing excessive state; prefer passing small derived objects.

**Step 3: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/internal-trade-plan.test.ts src/tests/routefi-onchain-final-quote.test.ts
pnpm build
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/features/swap/page/use-swap-submit.ts src/features/swap/page/SwapPage.tsx
git commit -m "refactor: extract swap submit hook"
```

---

## Task 13: Extract Token Risk Hook

**Files:**
- Create: `src/features/swap/page/use-token-risk.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Move risk state and effects**

Move:

- GoPlus token risk loading
- risk cache read/write
- token risk summary state
- risk dialog trigger state if it is page-local

**Step 2: Keep UI component props unchanged**

`SwapPanel` and `TokenRiskDialog` props should not change unless necessary.

**Step 3: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/token-risk*.test.ts
pnpm build
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/features/swap/page/use-token-risk.ts src/features/swap/page/SwapPage.tsx
git commit -m "refactor: extract swap token risk hook"
```

---

## Task 14: Clean Up SwapPage After Hook Extraction

**Files:**
- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `docs/frontend-reuse-guide.md`
- Test: full unit tests

**Step 1: Measure file size**

Run:

```bash
(Get-Content src\features\swap\page\SwapPage.tsx | Measure-Object -Line).Lines
```

Target:

- `SwapPage.tsx` under 600 lines if practical.
- Any hook over 500 lines should be reviewed for a second split.

**Step 2: Remove dead imports and dead refs**

Run:

```bash
pnpm build
rg "TODO|temporary|compat wrapper" src\features\swap\page
```

Remove only confirmed dead code. Do not remove test-mode fallback behavior.

**Step 3: Update docs**

Update `docs/frontend-reuse-guide.md` with:

- `features/swap/page/use-swap-selection.ts`
- `features/swap/page/use-swap-refresh.ts`
- `features/swap/page/use-swap-mode-init.ts`
- `features/swap/page/use-post-tx-refresh.ts`
- `features/swap/page/use-swap-submit.ts`

**Step 4: Run full verification**

Run:

```bash
pnpm test:unit
pnpm build
pnpm run check:prod-logs
git diff --check
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src docs
git commit -m "refactor: simplify swap page composition"
```

---

## Task 15: Optional Move Tests Out Of Src

**Files:**
- Move: `src/tests/**` -> `tests/unit/**`
- Modify: `vitest.config.ts`
- Modify: `tsconfig.json`
- Modify: test imports
- Test: full unit tests

This task is optional but recommended after code moves are stable. It makes `src` much cleaner, but touches many files.

**Step 1: Move tests**

Run:

```bash
New-Item -ItemType Directory -Force -Path tests | Out-Null
git mv src\tests tests\unit
```

**Step 2: Update Vitest and TypeScript config**

Change:

```ts
include: ['src/tests/**/*.test.ts', 'src/tests/**/*.test.tsx'],
```

to:

```ts
include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
```

Also update `tsconfig.json` so `pnpm build` still type-checks moved tests:

```json
"include": ["src", "tests/unit", "vite.config.ts", "vitest.config.ts", "playwright.config.ts", "e2e"]
```

**Step 3: Update imports**

Most tests currently import source files via `../...`. After moving, imports should become `../../src/...`.

Use careful mechanical replacement and then inspect manually:

```bash
rg "from '../" tests\unit
rg "from \"../" tests\unit
```

Do not bulk replace mock paths without reading affected files.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit
pnpm build
```

Expected: PASS, and test files remain covered by TypeScript type checking after the move.

**Step 5: Commit**

```bash
git add tests vitest.config.ts tsconfig.json src
git commit -m "refactor: move unit tests out of src"
```

---

## Task 16: Final Documentation And Browser Validation

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/README.md`
- Optional Modify: `docs/archive/temporary/temp-dev-event-timer-aggregate3.md` if moved paths affect archived temporary event notes

**Step 1: Update docs**

Update docs to reflect:

- New `src/app/layout/*`, `src/features/*`, `src/domains/*`, `src/shared/*` and `src/utils/*` structure.
- `SwapPage` is now a light composition layer.
- Swap aggregate3 docs point to moved files.
- Shared helpers now live at `src/shared/amount.ts` and `src/shared/settings/slippage.ts`.
- `src/tests` migration status if Task 15 was executed.

**Step 2: Run full verification**

Run:

```bash
pnpm test:unit
pnpm build
pnpm run check:prod-logs
git diff --check
```

Expected: PASS.

**Step 3: Browser smoke test**

Start dev server:

```bash
pnpm dev --host 127.0.0.1
```

Use current Chrome or Playwright to verify:

- App loads without console errors.
- Swap page BNB -> USDT default pair renders.
- Entering `0.001` triggers quote refresh and updates receive amount.
- Dev console still shows `selection:start/end` and `aggregate3:start/end` in development.
- Liquidity route still loads.

**Step 4: Commit**

```bash
git add docs src tests vitest.config.ts
git commit -m "docs: document src structure migration"
```

---

## Risk Checklist

| Risk | Mitigation |
| --- | --- |
| Import path churn breaks dynamic chunks | Run `pnpm build` after every move batch; avoid adding path alias plugin |
| Moving tests causes many broken relative imports | Defer test move to optional final phase |
| `SwapPage` hook extraction changes effect timing | Extract one effect group at a time; run `src/tests/swap-page.test.tsx` after each hook |
| Dev event logs disappear after moves | Run `pnpm run check:prod-logs` and browser dev smoke test |
| aggregate3 behavior changes accidentally | Keep mode/orchestration logic unchanged; only move files before behavior refactors |
| Re-export wrappers hide stale paths forever | Add final cleanup step to remove wrappers after all imports are updated |
| Moving shared helpers under `features/swap` creates feature dependency inversion | Move `amount.ts` to `src/shared` and `slippage.ts` to `src/shared/settings`; verify `features/liquidity` does not import `features/swap` |
| Route wrappers drop named exports used by tests or helpers | Use `export * from ...` plus default export, not only `export { Component }` |
| Moving tests out of `src` removes build-time type checking | Update both `vitest.config.ts` and `tsconfig.json`; verify with `pnpm build` |

## Completion Criteria

- `src` top level no longer has `swap`, `liquidity`, `handler`, `routefi`, `quotes`, `rpc`, `tokens`, `wallet`, `market`, `risk`, `tx`, `history`, `layout`, `i18n`, `theme` as mixed peer directories.
- `src/swap/amount.ts` and `src/swap/slippage.ts` no longer exist; they are available at `src/shared/amount.ts` and `src/shared/settings/slippage.ts`.
- `src/features/liquidity`, `src/domains` and `src/components` do not import from `src/features/swap`.
- `src/features/swap/page/SwapPage.tsx` is a composition layer rather than a 100KB+ all-in-one file.
- Swap high-frequency aggregate3 behavior remains unchanged.
- If Task 15 is executed, moved tests still run via Vitest and are still type-checked by `pnpm build`.
- `pnpm test:unit`, `pnpm build`, `pnpm run check:prod-logs`, and `git diff --check` pass.
- Docs reflect the new structure.
