# MomoSwap V1 Validation Report

Date: 2026-06-02

## Automated Verification

- `npm run test:unit`: passed, 41 files / 145 tests.
- `npm run test:e2e`: passed, 15 tests.
- `npm run build`: passed.
- Real GoPlus risk check in dev browser: passed. The risk panel displays `low` instead of `unknown` when GoPlus returns token security data.
- Real GeckoTerminal USD price check in dev browser: passed. `GET /simple/networks/bsc/token_price/...` returns 200 and USD valuation renders in the swap panel.

## Real Backend Check

Backend base URL in dev: `/api` proxied to `http://192.168.31.119:8080`.

Verified:

- `POST /v1/client-session`: available.
- `GET /v1/tokens?chainId=56`: available.

Previously observed backend response when RPC provider was unavailable:

```json
{
  "error": {
    "message": "feeBps quote failed: NO_RPC_PROVIDER_AVAILABLE",
    "code": "QUOTE_CALL_FAILED"
  }
}
```

## Frontend Fix

The frontend previously displayed nested backend errors as `[object Object]`.

Fixed behavior:

- Extracts nested `error.message`.
- Extracts nested `error.code`.
- UI now displays `feeBps quote failed: NO_RPC_PROVIDER_AVAILABLE`.

Risk panel fix:

- Uses the official GoPlus endpoint shape: `/api/v1/token_security/{chain_id}?contract_addresses=...`.
- Development and production env files set `VITE_RISK_API_BASE_URL=https://api.gopluslabs.io/api/v1`.

USD valuation fix:

- GeckoTerminal token prices are fetched independently from RouteFi preview.
- Missing output quote no longer produces a fake `$0` receive valuation.
- If RouteFi preview fails, the payment-side USD valuation can still render from the user's typed amount.

Preview note display fix:

- Backend `preview.warnings` are not rendered in user-facing quote details.
- Backend quote mechanics such as unsigned preview, bucketed preview, fast route, route memory, final re-quote, desired-output preview, and healthy-state `antiAbuse...` fields stay internal.
- User-facing risk display comes from the dedicated GoPlus risk panel and explicit RouteFi errors, not raw backend warning strings.
- Quote source/cache status fields are removed from the user-facing details panel.

V1.1 shell foundation:

- Added hash routes for swap, liquidity, portfolio, and history.
- Added a reusable app header with navigation, network selector, language toggle, theme toggle, and wallet action.
- Added local static asset manifest for chain, token, and wallet icons.
- Replaced supported chain/native icons with authorized local assets and added Pancake/Uniswap pool icons for DEX display.
- Replaced MetaMask, TokenPocket, OKX, and Binance wallet icons with authorized local wallet assets.
- Added light/dark/system theme foundation.
- Added zh-CN/en-US i18n foundation for the new shell components.

Frontend quote performance:

- Preview debounce reduced to `200ms`.
- Preview requests now use `AbortController` so stale amount changes can cancel old requests.
- Preview quotes use a short in-memory cache for immediate repeat display.
- Cached/stale previews are display-only until a fresh backend response confirms the current input.
- GeckoTerminal prices and GoPlus risk data now use in-memory TTL caches and do not block RouteFi preview.
- Added E2E coverage for delayed preview responses and rapid input changes.

V1.2 optimistic quote upgrade:

- Added seed quote prefetch after token selection.
- Added local UI-only quote estimation from the latest seed or confirmed quote rate.
- Added amount-box confirmation spinner while RouteFi preview confirms the latest input.
- Local estimated amounts keep normal input styling, and background preview no longer changes the main CTA into a loading state.
- Estimated quotes remain non-executable; final submission silently refreshes a confirmed RouteFi preview before requesting the signed quote.
- Stored only the selected wallet id in localStorage and restored authorized wallets on reload through `eth_accounts`.

V1.3 token selector upgrade:

- Added a Pancake-style token selector with search, network strip, popular tokens, selected state, and footer actions.
- Added a reusable `TokenAvatar` component for token logo, default question-mark fallback, and bottom-right chain badge.
- Reused `TokenAvatar` in the swap amount token buttons and custom token management list.
- Token selector, import token, and manage token dialogs now use zh-CN/en-US i18n keys.
- Added E2E coverage for token search, selected state, custom token fallback avatar, import hint, and mobile viewport usability.

V1.3.1 dialog foundation:

- Added a reusable `BaseDialog` component for backdrop, panel, header, scroll body, close button, Escape handling, and focus restoration.
- Migrated token selector, import token, manage token, network, wallet, and swap settings dialogs to `BaseDialog`.
- Dialogs now close when the user clicks the backdrop while panel clicks remain interactive.
- Dialog body scrolling is preserved but the visible scrollbar is hidden.
- Mobile dialogs render as bottom sheets with a small handle and `85dvh` max height.

V1.3.2 token selector list upgrade:

- Replaced `热门代币` with `常用代币` chips that only show token avatar and symbol.
- Moved token management into the selector title bar as a gear action.
- Removed footer import/manage actions from the selector.
- Added inline address-search import results with metadata preview and direct import.
- Token rows now show symbol, compact contract address, copy-address control, and connected-wallet balance.
- Token ordering now follows wallet balance descending, imported tokens newest first, then backend token order.
- Manage Tokens dialog now shows compact addresses with copy controls and supports clearing all custom tokens from the title bar.
- Added E2E coverage for balances, compact address copy, inline import, manage entry, all-remove, and mobile selector layout.

V1.3.3 token selector polish:

- Updated the default token fallback avatar to the latest light-gray question-mark style.
- Unified compact contract addresses to keep the first 6 and last 8 characters.
- Strengthened `CopyIconButton` with Clipboard API plus textarea fallback copy behavior.
- Added a back action from Manage Tokens to the previous token selector page.
- Management rows now place the compact contract address directly under the token symbol.
- Address-search import results no longer show the generic `未找到代币` empty state when an import candidate is available.
- `全部移除` now clears custom tokens immediately without a second browser confirmation.
- Added unit and E2E coverage for the new copy fallback, back navigation, address format, and import empty-state behavior.

V1.3.4 balance display polish:

- Added a shared compact number formatter based on the referenced `formatNum` behavior.
- Swap amount boxes and token selector balances now use the shared balance display formatter.
- Very small balances use subscript zero-count notation to avoid long decimal strings stretching rows.
- Contract address text and copy controls now align on the vertical center line.
- Token selector balances are no longer capped with CSS ellipsis; formatted values render without visual truncation.
- Added unit coverage for normal, sub-unit, zero, empty, and invalid numeric display values.

V1.3.5 multicall balance upgrade:

- Verified the collected Multicall3 contract addresses with `eth_getCode` for Ethereum, Sepolia, BSC, BSC Testnet, Base, X Layer, PGP, and PGP_NEW before implementation.
- Configured current supported app chains with Multicall3 metadata for viem.
- Token selector ERC20 balances now use viem `publicClient.multicall` with `allowFailure: true`.
- Native token balances still use `getBalance`, because they are not ERC20 `balanceOf` calls.
- Multicall failures fall back to the previous single-token balance reader so the selector remains usable when an RPC limits aggregate calls.
- Added a reusable inline loading component and display it in balance cells while wallet balances are pending.
- Extended unit coverage for multicall config, batch balance loading, fallback behavior, inline loading, and selector pending/loaded balance states.
- Extended E2E RPC mocks to support Multicall3 aggregate balance responses.

V1.4 UI polish:

- Added `zh-TW` Traditional Chinese locale and changed language switching to cycle through `zh-CN`, `zh-TW`, and `en-US`.
- Added i18n keys for new swap, wallet, network, and common dialog copy so new UI text is not hardcoded.
- Replaced the theme variables with a technology-oriented light/dark palette using teal, blue, and small gold accents.
- Added CSS-only dialog fade/pop, mobile bottom-sheet motion, card hover, selected, focus-visible, and reduced-motion handling.
- Polished the swap panel amount boxes, token pill controls, switch button, quick amount buttons, and CTA states without changing quote or submit logic.
- Polished token selector search, common-token chips, token rows, inline import states, manage-token dialog, and balance-loading presentation.
- Polished network and wallet dialogs with clearer selected/current states, status tags, note cards, and responsive card layouts.
- Added unit coverage for Traditional Chinese i18n, network dialog, wallet dialog, and the updated dialog close label.
- Verified `npm run check` passed with 34 test files / 121 tests and build passed.
- Verified `npm run test:e2e` passed with 12 Playwright tests.

V1.4.1 Transit reference UI fix pass:

- Fixed common-token chip hover/focus clipping by giving the horizontal chip row safe vertical padding while preserving hidden scrollbars.
- Replaced visible text chevrons with CSS-drawn chevron icons in token and network/language selectors.
- Added amount input length classes so long values reduce font size instead of forcing every digit into the control.
- Improved mobile header layout so brand and key actions stay on the first row, with navigation chips on a compact horizontal second row.
- Replaced the language cycle button with a language dropdown showing Simplified Chinese, Traditional Chinese, and English.
- Added AppHeader unit coverage for language selection and CSS chevron usage.
- Verified `npm run check` passed with 35 test files / 123 tests and build passed.
- Verified `npm run test:e2e` passed with 12 Playwright tests.

V1.4.2 mobile navigation and wallet details:

- Added reusable `SelectControl` and applied it to the language selector.
- Converted mobile navigation into a fixed bottom navigation bar while desktop keeps the top navigation.
- Connected wallet action now displays the wallet logo and compact address.
- Clicking an already connected wallet now opens a wallet details dialog instead of reconnecting.
- Wallet details dialog shows wallet identity, address copy action, current chain, and a disconnect action.
- Disconnect clears the persisted wallet id and local wallet state.
- Added unit coverage for `SelectControl`, wallet details dialog, and connected wallet header display.
- Verified `npm run check` passed with 37 test files / 126 tests and build passed.
- Verified `npm run test:e2e` passed with 12 Playwright tests.

V1.4.3 manage-token action and typography polish:

- Replaced the Manage Tokens row text removal action with an icon-only button while preserving the accessible `移除` label.
- Added safe padding around the management token list so hover/focus motion and selected styling are not clipped by the dialog body.
- Tightened the global typography scale for navigation, dialog labels, token metadata, detail rows, CTA text, and amount inputs to better match the compact Muskswap-style density.
- Added unit coverage for the icon removal action.
- Verified `npm run check` passed with 37 test files / 127 tests and build passed.
- Verified `npm run test:e2e` passed with 12 Playwright tests.

V1.4.4 brand logo update:

- Used the provided `1024x1024`, `1.43MB` logo only as a source image.
- Generated a `160x160` topbar PNG (`7.89KB`) and a `96x96` favicon PNG (`3.57KB`) from the source image.
- Replaced the topbar text-only brand mark with the optimized local image logo.
- Added the optimized favicon through `public/logo.png`.
- Kept the root `logo.png` ignored by git so the large source file does not enter the production repository or build output.
- Added AppHeader unit coverage for the rendered brand image.
- Verified `npm run check` passed with 37 test files / 128 tests and build passed.
- Verified `npm run build` no longer emits the original `1.43MB` root logo after switching favicon href to the public asset path.

V1.4.5 modularization and browser compatibility audit:

- Extracted `formatUsdAmount` so amount boxes and USD valuation use one formatting path without relying on `Intl/toLocaleString` options.
- Extracted `compactWalletAddress` so Header and wallet details share the same wallet address display rule.
- Added reusable `TokenAddressLine` for compact token contract address plus copy action in selector, import preview, and manage-token rows.
- Added CSS fallback declarations before `color-mix()` and `dvh` usage so older modern browser kernels keep usable base styling.
- Documented the browser compatibility boundary and rollout plan in `docs/plans/2026-06-02-momoswap-code-modularization-browser-compat.md`.
- Verified `npm run check` passed with 37 test files / 130 tests and build passed.
- Verified `npm run test:e2e` passed with 12 Playwright tests.

V1.4.6 runtime browser support guard:

- Added runtime capability detection for `BigInt`, `fetch`, `Promise`, `URL`, `AbortController`, and `crypto.getRandomValues`.
- Changed the app entry to render an unsupported-browser message before dynamically importing the Web3 app, so browsers without `BigInt` do not parse app modules that contain bigint syntax.
- Added localized unsupported-browser copy for Simplified Chinese, Traditional Chinese, and English based on browser language.
- Added unit coverage for support detection and unsupported-browser rendering.
- Added E2E coverage that simulates missing `BigInt` and verifies the main trading app does not boot.
- Verified `npm run check` passed with 38 test files / 133 tests and build passed.
- Verified `npm run test:e2e` passed with 13 Playwright tests.

V1.5 risk card and history dialog:

- Moved GoPlus token risk into an expandable card inside the main swap panel so users can see the risk state before submitting.
- Removed risk-based transaction interception and browser confirmation; risk information is display-only according to the updated product requirement.
- Added wallet/chain-scoped local trade history storage with a 50-record cap.
- Changed desktop and mobile History navigation to open a dialog instead of navigating to a standalone page.
- Successful swap submissions now write a local submitted record with token pair, amounts, route label, tx hash, risk severity, wallet, and chain.
- Added zh-CN, zh-TW, and en-US copy for the new risk card and trade history dialog.
- Added E2E coverage for History empty state, submitted swap history display, and the new risk-card expand flow.
- Verified `npm run check` passed with 41 test files / 145 tests and build passed.
- Verified `npm run test:e2e` passed with 15 Playwright tests.

## Boundary

`NO_RPC_PROVIDER_AVAILABLE` is a backend RPC/fee quote provider issue when it appears. The frontend can display it clearly and keep third-party USD/risk data working, but cannot complete preview/final quote until the backend RPC provider is available.
