# First Screen ABI Runtime Trim Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Reduce the `/swap` first-screen `App` chunk by keeping Handler tax ABI, internal quote helper ABI, and quote registry runtime code out of the initial bundle.

**Architecture:** Keep first-screen modules as light orchestration shells. Split large ABI arrays by call path, move quote registry creation behind runtime loaders, and add bundle-string regression checks so runtime-only contract methods cannot be statically pulled back into `App`.

**Tech Stack:** Preact, TypeScript, Vite, Vitest, viem, Multicall3 `aggregate3` / `aggregate3Value`.

---

## Background

Current build baseline from `docs/performance-budget.md`:

- `assets/App-*.js`: `394.45KB` minified / `120.86KB gzip`.
- Vite still warns because `chunkSizeWarningLimit` is intentionally `350KB`.
- First-screen timing is acceptable: desktop FCP about `76ms`, mobile FCP about `80ms`, 500ms BSC RPC count is `0`.

Known issue discovered before this plan:

- `useHandlerTaxEffect()` could leave tax loading stuck when a tax run was cancelled before its 300ms debounce completed and the next render reused the same tax run key.
- The fix must remain covered by `tests/unit/use-handler-tax-effect.test.tsx`.
- ABI/runtime work in this plan must not reintroduce stuck tax loading or extra amount-input tax loops.

The current target is not to hide the warning by raising `chunkSizeWarningLimit`; the target is to remove runtime-only ABI and quote source code from the first-screen graph.

---

## Acceptance Criteria

- `pnpm run check` passes.
- `pnpm run build` passes.
- `pnpm run measure:first-screen` shows 500ms BSC RPC count remains `0`.
- `App` chunk gzip decreases from `120.86KB`; first target `<= 115KB`, stretch target `<= 110KB`.
- `App` chunk minified size should move toward `< 350KB`; if it remains above `350KB`, document the remaining static symbols.
- Latest `dist/assets/App-*.js` must not contain:
  - `simulateTokenTaxes`
  - `TaxSimulationResult`
  - `tryBuy`
  - `trySell`
  - `estimateBuyByBudget`
  - `estimateSell`
- Tax loading must settle after quote refresh churn:
  - `pnpm vitest run tests/unit/use-handler-tax-effect.test.tsx`
  - no infinite `Checking tax` state after amount input.
- Common token tax remains `0%` without calling Handler tax simulation.
- Internal pool mode init / amount-refresh behavior remains unchanged.

---

## Task 1: Add Bundle Symbol Regression Check

**Files:**

- Create: `scripts/assert-first-screen-runtime-boundary.mjs`
- Modify: `package.json`
- Modify: `docs/performance-budget.md`

**Step 1: Write the script**

Create a Node script that:

- Locates the newest `dist/assets/App-*.js`.
- Reads the minified App chunk.
- Scans for forbidden runtime-only symbols:
  - `simulateTokenTaxes`
  - `TaxSimulationResult`
  - `tryBuy`
  - `trySell`
  - `estimateBuyByBudget`
  - `estimateSell`
- Prints a clear report of found / missing symbols.
- Exits non-zero only when `--strict` is passed.

Keep the first version non-strict by default so it can be used during the migration without blocking intermediate commits.

**Step 2: Add npm script**

Add:

```json
"check:first-screen-runtime": "node scripts/assert-first-screen-runtime-boundary.mjs"
```

Do not add it to `pnpm run check` until the following ABI split tasks are complete.

**Step 3: Verify current baseline**

Run:

```bash
pnpm run build
pnpm run check:first-screen-runtime
```

Expected before ABI split:

- The script reports at least some forbidden symbols in `App`.
- Build still succeeds.

**Step 4: Document baseline**

Update `docs/performance-budget.md` with a short note under current optimization status:

- Runtime boundary scan exists.
- It is non-strict until ABI split is complete.

---

## Task 2: Split Handler ABI by Call Path

**Files:**

- Create: `src/domains/handler/handler-detect-abi.ts`
- Create: `src/domains/handler/handler-price-abi.ts`
- Create: `src/domains/handler/handler-tax-abi.ts`
- Modify: `src/domains/handler/handler-pool-types.ts`
- Modify: `src/domains/handler/handler-prices.ts`
- Modify: `src/domains/handler/handler-tax.ts`
- Modify: `tests/unit/handler-tax.test.ts`
- Modify if needed: `tests/unit/swap-page.test.tsx`
- Delete or keep as test-only compatibility: `src/domains/handler/handler-abi.ts`

**Step 1: Create method-specific ABI files**

`handler-detect-abi.ts` contains only:

- `detectTokenPoolTypes(address[])`

`handler-price-abi.ts` contains only:

- `getTokenPrices(PriceRequest[])`

`handler-tax-abi.ts` contains only:

- `simulateTokenTaxes(TaxSimulationRequest)`
- `TaxSimulationResult` custom error

**Step 2: Update pool type code**

In `handler-pool-types.ts`:

- Replace `handlerAbi` with `handlerDetectAbi`.
- Update `HandlerPoolClient` type to use `typeof handlerDetectAbi`.
- Ensure `buildHandlerDetectPoolTypesReadItem()` encodes/decodes with only `handlerDetectAbi`.

**Step 3: Update price code**

In `handler-prices.ts`:

- Replace `handlerAbi` with `handlerPriceAbi`.
- Ensure `buildHandlerPriceReadItem()` and `loadHandlerTokenPrices()` encode/decode only `getTokenPrices`.

**Step 4: Update tax code**

In `handler-tax.ts`:

- Replace `handlerAbi` with `handlerTaxAbi` only for:
  - `simulateTokenTaxes`
  - `decodeTaxSimulationData()`
- Keep `QUOTE_ENGINE_ABI` separate for tax expected-out quote.

**Step 5: Update tests**

Existing tests that decode aggregate items may import `handlerAbi`. Replace with the specific ABI required by the item:

- `handlerDetectAbi` for `handler.detectTokenPoolTypes`
- `handlerTaxAbi` for tax simulation errors

Do not keep `handlerAbi` as a broad import in test helpers unless the file is explicitly marked test-only and excluded from production imports.

**Step 6: Verify**

Run:

```bash
pnpm vitest run tests/unit/handler-tax.test.ts tests/unit/swap-page.test.tsx
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- Handler behavior tests pass.
- `simulateTokenTaxes` and `TaxSimulationResult` should disappear from `App` unless another static dependency still pulls `handler-tax.ts`.

---

## Task 3: Split FourMeme ABI by Init / Quote / Trade

**Files:**

- Create: `src/domains/quotes/internal/fourmeme-init-abi.ts`
- Create: `src/domains/quotes/internal/fourmeme-quote-abi.ts`
- Create: `src/domains/quotes/internal/fourmeme-trade-abi.ts`
- Modify: `src/domains/quotes/internal/fourmeme-contracts.ts`
- Modify: `src/features/swap/modes/fourmeme/fourmeme-mode.ts`
- Modify: `src/domains/quotes/internal/fourmeme-quote-source.ts`
- Modify: `src/domains/quotes/internal/internal-trade-plan.ts`
- Modify tests: `tests/unit/fourmeme-quote-source.test.ts`, `tests/unit/swap-page.test.tsx`

**Step 1: Split ABI exports**

- `fourmeme-init-abi.ts`
  - `_tokenInfos(address)`
- `fourmeme-quote-abi.ts`
  - `tryBuy(address,uint256,uint256)`
  - `trySell(address,uint256)`
- `fourmeme-trade-abi.ts`
  - `buyToken`
  - `buyTokenAMAP`
  - `sellToken`

Keep `getFourMemeContracts()` in `fourmeme-contracts.ts` or move to a small `internal-contract-addresses.ts` if that avoids importing ABI files.

**Step 2: Update mode init / amount-refresh**

- `fourmeme:init` uses `fourmeme-init-abi.ts`.
- `fourmeme:amount-refresh` uses `fourmeme-init-abi.ts` and `fourmeme-quote-abi.ts` only.
- Trade construction uses `fourmeme-trade-abi.ts`.

**Step 3: Preserve behavior**

- FourMeme init still reads `_tokenInfos`.
- FourMeme amount-refresh still uses `_tokenInfos` plus `tryBuy` / `trySell`.
- FourMeme sell exactOut remains based on `_tokenInfos.lastPrice`; `lastPrice <= 0` is treated as `0`.

**Step 4: Verify**

Run:

```bash
pnpm vitest run tests/unit/fourmeme-quote-source.test.ts tests/unit/swap-page.test.tsx
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- FourMeme tests pass.
- `tryBuy` / `trySell` no longer appear in `App`.

---

## Task 4: Split OpenFour ABI by Init / Quote / Trade

**Files:**

- Create: `src/domains/quotes/internal/openfour-init-abi.ts`
- Create: `src/domains/quotes/internal/openfour-quote-abi.ts`
- Create: `src/domains/quotes/internal/openfour-trade-abi.ts`
- Modify: `src/domains/quotes/internal/openfour-contracts.ts`
- Modify: `src/features/swap/modes/openfour/openfour-mode.ts`
- Modify: `src/domains/quotes/internal/openfour-quote-source.ts`
- Modify: `src/domains/quotes/internal/internal-trade-plan.ts`
- Modify tests: `tests/unit/openfour-quote-source.test.ts`, `tests/unit/swap-page.test.tsx`

**Step 1: Split ABI exports**

- `openfour-init-abi.ts`
  - `tokens(address)`
  - `tokenPhase()`
  - `getCurveLiquiditySnapshot(address)`
- `openfour-quote-abi.ts`
  - `estimateBuy`
  - `estimateBuyByBudget`
  - `estimateSell`
- `openfour-trade-abi.ts`
  - `buy`
  - `buyByBudget`
  - `sell`

Keep constants `OPEN_FOUR_OPTIONS` and `OPEN_FOUR_PROOF` in a tiny constants file or in `openfour-contracts.ts` if importing it does not pull ABI arrays.

**Step 2: Update mode init / amount-refresh**

- `openfour:init` uses `openfour-init-abi.ts`.
- `openfour:amount-refresh` uses `openfour-quote-abi.ts` and cached init runtime.
- Trade plan uses `openfour-trade-abi.ts`.

**Step 3: Preserve behavior**

- OpenFour init still reads `tokens(mainToken)`, `tokenPhase()`, and `getCurveLiquiditySnapshot(mainToken)`.
- OpenFour sell exactOut remains based on snapshot `lastPrice`; `lastPrice <= 0` is treated as `0`.

**Step 4: Verify**

Run:

```bash
pnpm vitest run tests/unit/openfour-quote-source.test.ts tests/unit/swap-page.test.tsx
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- OpenFour tests pass.
- `estimateBuyByBudget` and `estimateSell` no longer appear in `App`.

---

## Task 5: Split Flap ABI by Init / Quote / Trade

**Files:**

- Create: `src/domains/quotes/internal/flap-init-abi.ts`
- Create: `src/domains/quotes/internal/flap-quote-abi.ts`
- Create: `src/domains/quotes/internal/flap-trade-abi.ts`
- Modify: `src/domains/quotes/internal/flap-contracts.ts`
- Modify: `src/features/swap/modes/flap/flap-mode.ts`
- Modify: `src/domains/quotes/internal/flap-quote-source.ts`
- Modify: `src/domains/quotes/internal/internal-trade-plan.ts`
- Modify tests: `tests/unit/flap-quote-source.test.ts`, `tests/unit/swap-page.test.tsx`

**Step 1: Split ABI exports**

- `flap-init-abi.ts`
  - `getTokenV7(address)`
- `flap-quote-abi.ts`
  - `quoteExactInput`
- `flap-trade-abi.ts`
  - `swapExactInput`

**Step 2: Preserve behavior**

- Flap init caches the first `getTokenV7(mainToken)` value.
- Flap amount-refresh reuses cached quote token address and updates token state.
- Flap exactOut remains unsupported and receive input stays readonly.

**Step 3: Verify**

Run:

```bash
pnpm vitest run tests/unit/flap-quote-source.test.ts tests/unit/swap-page.test.tsx
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- Flap tests pass.
- Flap quote/trade ABI does not enter `App`.

---

## Task 6: Move Quote Registry Creation Behind Runtime Loader

**Files:**

- Create: `src/features/swap/page/quote-registry-runtime.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `src/features/swap/page/swap-refresh-runtime.ts`
- Modify: `src/features/swap/page/swap-submit-runtime.ts`
- Modify: `src/features/swap/page/swap-page-types.ts` if needed
- Modify tests: `tests/unit/swap-page.test.tsx`

**Step 1: Create runtime registry module**

`quote-registry-runtime.ts` should export a cached getter:

```ts
let registry: QuoteSourceRegistry | undefined;

export function getSwapQuoteRegistry(): QuoteSourceRegistry {
  registry ??= createDefaultQuoteSourceRegistry();
  return registry;
}
```

This file is loaded only from runtime chunks, not directly by `SwapPage`.

**Step 2: Remove static registry from `SwapPage`**

Delete:

```ts
import { createDefaultQuoteSourceRegistry } from '../../../domains/quotes/default-quote-source-registry';
const quoteRegistry = createDefaultQuoteSourceRegistry();
```

Do not replace it with another static registry import.

**Step 3: Update refresh runtime**

`swap-refresh-runtime.ts` should call `getSwapQuoteRegistry()` only in the fallback `refreshQuote()` path that still uses `requestQuoteFromRegistry()`.

Direct aggregate paths should stay as-is:

- RouteFi amount-refresh uses `buildRouteFiAmountRefreshPlan()`.
- Internal amount-refresh uses mode direct aggregate builders.

**Step 4: Update submit runtime**

`swap-submit-runtime.ts` should call `getSwapQuoteRegistry()` only when it needs to refresh a stale executable preview through `requestQuoteFromRegistry()`.

**Step 5: Verify**

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- `SwapPage` no longer statically imports quote registry.
- NativeWrap / RouteFi source registry code does not enter first-screen App unless still pulled by another path.

---

## Task 7: Tighten Swap Helper Dependency Islands

**Files:**

- Create if needed: `src/features/swap/page/swap-quote-status-helpers.ts`
- Create if needed: `src/features/swap/page/swap-internal-mode-helpers.ts`
- Create if needed: `src/features/swap/page/swap-tax-token-helpers.ts`
- Modify: `src/features/swap/page/swap-page-helpers.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify runtime files importing `swap-page-helpers.ts`
- Modify tests: `tests/unit/swap-page-helpers.test.ts`, `tests/unit/swap-page.test.tsx`

**Step 1: Split helpers by dependency weight**

Keep first-screen helpers light:

- display / address helpers stay separate.
- internal mode helpers should not be imported by first-screen modules unless needed.
- tax token helper must not import `handler-tax.ts`.

**Step 2: Remove broad helper imports from runtime files**

Runtime chunks should import only the helper they need, not the whole `swap-page-helpers.ts` barrel.

**Step 3: Verify**

Run:

```bash
pnpm vitest run tests/unit/swap-page-helpers.test.ts tests/unit/swap-page.test.tsx
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- No behavior change.
- Fewer shared helper dependencies are hoisted into `App`.

---

## Task 8: Make Runtime Boundary Check Strict

**Files:**

- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Modify: `package.json`
- Modify: `docs/performance-budget.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`

**Step 1: Enable strict check**

After forbidden symbols disappear from `App`, update:

```json
"check:first-screen-runtime": "node scripts/assert-first-screen-runtime-boundary.mjs --strict"
```

Add it to `check` after `build` or as a separate documented command.

Recommended order:

```json
"check": "pnpm run test:unit && pnpm run check:i18n && pnpm run build && pnpm run check:first-screen-runtime"
```

**Step 2: Update docs**

Update:

- `docs/performance-budget.md`
  - new `App` chunk gzip/minified sizes
  - whether 350KB warning remains
  - runtime boundary scan result
- `docs/frontend-reuse-guide.md`
  - ABI split rule
  - do not import broad ABI barrels from first-screen modules
  - quote registry must stay runtime-only
- `docs/project-status.md`
  - first-screen performance row
- `docs/plans/README.md`
  - move this plan to completed after execution

**Step 3: Final verification**

Run:

```bash
pnpm run check
pnpm run measure:first-screen
```

Expected:

- All tests pass.
- Build passes.
- First-screen 500ms BSC RPC remains `0`.
- Runtime boundary scan is strict and passing.

---

## Do Not Do

- Do not raise `build.chunkSizeWarningLimit` to hide the warning.
- Do not introduce a CSS/JS compression dependency for this plan; Vite build already minifies production assets.
- Do not add compatibility layers for old module names. This project is not online yet.
- Do not reintroduce `selection-prewarm`; selection is handled by the current selection orchestrator.
- Do not move Handler tax into ordinary `aggregate3`; tax simulation requires `aggregate3Value`.
- Do not make wallet provider a public read RPC source.

---

## Suggested Commit Order

1. `test: cover handler tax loading cancellation`
2. `perf: add first screen runtime boundary scan`
3. `perf: split handler abi by call path`
4. `perf: split internal pool abis by runtime path`
5. `perf: load swap quote registry at runtime`
6. `refactor: tighten swap helper dependency islands`
7. `docs: update first screen performance budget`

