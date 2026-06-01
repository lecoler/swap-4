# MomoSwap V1.1 App Shell UI Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Upgrade MomoSwap from a single swap screen into a lightweight static DApp shell with a reusable Header, hash routing, theme switching, i18n foundation, and local asset manifest for chain/token/wallet icons.

**Architecture:** Keep the app static and Preact-based. Add an application shell around the existing swap flow, move global controls such as network, wallet, language, and theme into the Header, and keep heavy future pages as lightweight placeholders until their business logic is ready.

**Tech Stack:** Preact, TypeScript, Vite, CSS variables, local hash router, local typed i18n resources, local SVG/static asset manifest, Vitest, Playwright.

---

## Scope

### In Scope

- Add `AppShell` and a reusable `AppHeader`.
- Add hash routes for `#/swap`, `#/liquidity`, `#/portfolio`, and `#/history`.
- Keep Swap as the only fully functional page.
- Add placeholder pages for future modules.
- Add light / dark / system theme support.
- Add zh-CN / en-US i18n foundation without a heavy React binding.
- Add local static asset manifest for chains, tokens, and wallets.
- Refactor the current network selector into a Pancake-style button + dialog.
- Keep existing wallet connection and token selection behavior working.
- Add succinct Simplified Chinese comments in new non-obvious code.

### Out of Scope

- Do not add shadcn/ui, Tailwind, RainbowKit, Web3Modal, or WalletConnect in V1.1.
- Do not directly scrape PancakeSwap or muskswap assets.
- Do not implement real liquidity management business logic yet.
- Do not add remote image loading for user-imported tokens.

## Asset Policy

- Chain icons should come from licensed/public metadata sources such as `ethereum-lists/chains`, or from official chain brand assets where available.
- Token icons should prefer `trustwallet/assets` when license and path are clear.
- Wallet icons should prefer official brand assets; otherwise use a local neutral placeholder.
- Every asset must have a fallback so the UI never depends on a remote image.

## Task 1: Plan and Baseline

**Files:**
- Create: `docs/plans/2026-06-01-momoswap-v1-1-app-shell-ui.md`

**Steps:**

1. Save this plan.
2. Run `git status --short`.
3. Review current `src/app/App.tsx`, `src/ui/Header.tsx`, `src/ui/SwapPage.tsx`, and `src/styles/index.css`.

## Task 2: Local Asset Manifest

**Files:**
- Create: `src/assets/asset-manifest.ts`
- Create SVG placeholders under `src/assets/chains`, `src/assets/tokens`, `src/assets/wallets`, and `src/assets/fallback`.
- Test: `src/tests/asset-manifest.test.ts`

**Steps:**

1. Add local SVG placeholders for supported chains and core wallets.
2. Add typed manifest helpers:
   - `getChainAsset(chainId)`
   - `getTokenAsset(chainId, address)`
   - `getWalletAsset(walletId)`
3. Add tests for exact lookup and fallback behavior.
4. Run `npm run test:unit`.

## Task 3: Theme Foundation

**Files:**
- Create: `src/theme/theme.ts`
- Test: `src/tests/theme.test.ts`
- Modify: `src/styles/index.css`

**Steps:**

1. Add `ThemeMode = 'system' | 'light' | 'dark'`.
2. Add localStorage read/write helpers.
3. Add `applyTheme(mode)` to set `html[data-theme]`.
4. Add CSS variable blocks for light and dark themes.
5. Add tests for mode persistence and system fallback.
6. Run `npm run test:unit`.

## Task 4: I18n Foundation

**Files:**
- Create: `src/i18n/index.ts`
- Create: `src/i18n/locales/zh-CN.ts`
- Create: `src/i18n/locales/en-US.ts`
- Test: `src/tests/i18n.test.ts`

**Steps:**

1. Add `Locale = 'zh-CN' | 'en-US'`.
2. Add typed translation resources.
3. Add `t(key, params?)`, `setLocale(locale)`, and `getLocale()`.
4. Add simple interpolation for values such as wallet names and chain names.
5. Add tests for fallback, interpolation, and persistence.
6. Run `npm run test:unit`.

## Task 5: Hash Router and App Shell

**Files:**
- Create: `src/app/routes.ts`
- Create: `src/app/router.ts`
- Create: `src/layout/AppShell.tsx`
- Create: `src/layout/AppHeader.tsx`
- Modify: `src/app/App.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/router.test.ts`

**Steps:**

1. Add route definitions for swap, liquidity, portfolio, and history.
2. Add a tiny hash router helper.
3. Move the existing header responsibility out of `SwapPage`.
4. Pass global `chainId`, wallet state, theme, and locale through `AppShell`.
5. Keep `SwapPage` focused on swap content and dialogs.
6. Add placeholder future pages.
7. Run `npm run test:unit`.

## Task 6: Pancake-Style Header Controls

**Files:**
- Create: `src/ui/NetworkDialog.tsx`
- Modify: `src/layout/AppHeader.tsx`
- Modify: `src/ui/WalletDialog.tsx`
- Modify: `src/styles/index.css`
- E2E: update `e2e/swap-exact-input.spec.ts`

**Steps:**

1. Replace the native chain `<select>` with a chain pill button.
2. Add a network dialog listing supported chains with icons.
3. Add theme and language buttons in the Header.
4. Restyle wallet button and wallet dialog as a card grid.
5. Keep injected wallet detection unchanged.
6. Run `npm run test:e2e`.

## Task 7: Verification and Budget

**Files:**
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**Steps:**

1. Run `npm run check`.
2. Run `npm run test:e2e`.
3. Verify the app in a browser at desktop and mobile widths.
4. Update bundle size in the performance budget.
5. Update validation report.
6. Commit the completed V1.1 foundation.

## Acceptance Criteria

- `#/swap` loads the existing swap experience.
- Header contains navigation, network selector, language toggle, theme toggle, and wallet action.
- Network selector uses a dialog instead of a native select.
- Future routes render placeholder pages without breaking static deployment.
- Theme mode persists across reloads.
- Locale persists across reloads.
- All new non-obvious code contains concise Simplified Chinese comments.
- Unit tests and E2E tests pass.
- Production build remains comfortably under the existing initial JS budget.

## Execution Progress

Updated: 2026-06-01

- [x] Plan saved in `docs/plans`.
- [x] Local static asset manifest added for chains, native tokens, pool icons, wallets, and fallbacks.
- [x] Theme foundation added with `system / light / dark`.
- [x] i18n foundation added with `zh-CN / en-US`.
- [x] Hash router added for `#/swap`, `#/liquidity`, `#/portfolio`, and `#/history`.
- [x] AppShell and reusable Header added.
- [x] Native chain select replaced with a Pancake-style network button and dialog.
- [x] Wallet dialog restyled into a card grid.
- [x] Placeholder pages added for future modules.
- [x] `npm run check` passed.
- [x] `npm run test:e2e` passed.
- [x] Authorized assets copied from `D:\items\.tmp\musk-swap3.0\apps\web\public\images`.
- [x] Wallet icons copied from `D:\items\.tmp\musk-swap3.0\apps\web\public\images\wallets`.

Remaining follow-up work:

- [ ] Translate the legacy Swap page strings into i18n keys.
- [ ] Replace remaining Gate/Injected wallet placeholders if matching approved source files are provided.
- [ ] Add full liquidity management business flow in a future plan.
- [ ] Add optional WalletConnect as a lazy-loaded V2 feature if required.
