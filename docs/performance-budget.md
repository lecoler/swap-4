# MomoSwap V1 Performance Budget

## Current Build

Measured with `npm run build`.

| Asset | Transfer |
|---|---:|
| `dist/index.html` | 0.31KB gzip |
| CSS | 5.47KB gzip |
| Entry JS | 6.42KB gzip |
| App JS | 112.67KB gzip |
| Async CCIP JS | 1.35KB gzip |
| Favicon PNG | 3.57KB |

## Budget

| Item | Target | Status |
|---|---:|---|
| Initial JS | <= 150KB gzip | Pass |
| Initial CSS | <= 30KB gzip | Pass |
| Chart library | none | Pass |
| Wallet UI kit | none | Pass |
| WalletConnect initial bundle | none | Pass |
| Remote web fonts | none | Pass |

## Notes

- `viem` is the dominant bundle cost but keeps wallet and transaction handling explicit.
- WalletConnect and exchange wallet SDKs are intentionally excluded from the initial bundle.
- Quote debounce target is `200ms`, with `AbortController` used to cancel stale preview requests.
- Preview quotes use a short `2500ms` in-memory cache for instant repeat display, but cached previews are not executable until a fresh backend response confirms the current intent.
- V1.2 seed quotes run after token selection and feed local UI-only estimates so amount input can update in under one frame.
- V1.3.2 token selector added compact addresses, copy controls, wallet-balance sorting, and inline import while keeping the initial JS under the 150KB gzip budget.
- V1.3.3 polished the token selector fallback avatar, address formatting, copy fallback, and management back navigation while keeping the initial JS under budget.
- Balance display now uses a shared compact number formatter, so long token balances do not widen swap controls or token rows.
- Token selector balances are no longer visually truncated by CSS ellipsis; the formatter owns numeric shortening.
- V1.3.5 token selector ERC20 balances use Multicall3 batch reads with a single-token fallback, and balance rows show a compact inline loading state while pending.
- V1.4 UI polish adds a technology light/dark color system, CSS-only dialog/card motion, and zh-CN/zh-TW/en-US copy without adding a UI kit, wallet UI kit, remote fonts, or animation library.
- V1.4.1 fix pass replaces text chevrons with CSS icons, changes language switching to a dropdown, improves mobile header density, and adds length-based amount input sizing while keeping the initial JS under budget.
- V1.4.2 adds a reusable select control, mobile bottom navigation, connected-wallet logo display, and a wallet details/disconnect dialog while keeping the initial JS under budget.
- V1.4.3 replaces manage-token text removal with a CSS icon button, adds safe hover space for management rows, and tightens typography scale while keeping the initial JS under budget.
- V1.4.4 uses the provided `1024x1024` MomoSwap logo only as a source image, generates small local PNG variants for the topbar and favicon, and keeps the original `1.43MB` raster out of production.
- V1.4.5 extracts shared USD/address/token-address UI helpers and adds CSS fallbacks for older modern browser kernels while keeping CSS and JS budgets passing.
- V1.4.6 adds a runtime browser capability guard and dynamically loads the Web3 app only after required features such as `BigInt` are available.
- V1.5 moves GoPlus risk into the main swap card as a visible expandable prompt, removes risk-based transaction interception, and adds a local wallet/chain-scoped history dialog without adding a UI kit or external storage dependency.
- GeckoTerminal prices use a `60s` in-memory cache, and GoPlus risk payloads use a `5min` in-memory cache.
- GeckoTerminal and GoPlus calls happen after quote/detail activity and do not block the initial shell.
