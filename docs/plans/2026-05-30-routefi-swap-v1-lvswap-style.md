# RouteFi Swap V1 Lvswap-Style Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a static, lightweight RouteFi V1 swap frontend whose swap trading panel is comparable to lvswap: editable pay/receive amounts, protocol display, route details, slippage/min-max protection, custom token management, wallet balance, wallet compatibility for major exchange/mobile wallets, and full approve/swap execution.

**Architecture:** The frontend is a static single-page EVM DApp. RouteFi remains the authority for route selection, quote signing, calldata generation, slippage protection, anti-abuse, and final wallet transaction payloads. The UI may display DEX/protocol/route information returned by RouteFi, but V1 must not let users manually select underlying pools or construct route calldata.

**Tech Stack:** Vite static build, Preact, TypeScript, viem for EIP-1193 injected wallet and read/send transaction flows, a small custom wallet provider selector, plain CSS with CSS variables, unit and E2E tests exposed through package scripts.

---

## Source Inputs

- Backend guide: `D:/items/swap-4/RouteFi_Frontend_Integration_Guide.html`
- Product reference: `https://lvswap.app/?in=USDT&out=0x924fa68a0fc644485b8df8abfa0a41c2e7744444`
- USD valuation source: GeckoTerminal DEX API `https://www.geckoterminal.com/dex-api`
- Token risk source: GoPlus Token Security API `https://docs.gopluslabs.io/reference/tokensecurityusingget_1`
- Current docs checked:
  - Vite: static HTML entry and build behavior
  - Preact: component rendering and hooks
  - viem: EIP-1193 provider, wallet client, public client, contract reads
  - GeckoTerminal: public REST API for on-chain token price data
  - GoPlus: `GET /api/v1/token_security/{chain_id}` with `contract_addresses`
  - EIP-1193: injected provider `request`, `accountsChanged`, and `chainChanged`
  - Wallet compatibility references: MetaMask provider API, TokenPocket Ethereum Provider API, OKX EVM Provider API

## V1 Scope

### Required Swap Features

- Static HTML production build.
- Desktop and mobile swap page.
- Header with brand, chain selector, wallet button.
- Wallet connection must support common injected EVM wallet environments:
  - MetaMask / 小狐狸.
  - TokenPocket / TP 钱包.
  - OKX Wallet / OKX 交易所 Web3 钱包.
  - Binance App Web3 Wallet / 币安交易所 App 内 Web3 钱包打开页面后连接.
  - Gate Wallet / Gate 交易所 Web3 钱包.
- Swap tab only; no limit order.
- Pay amount input.
- Receive amount input.
- EXACT_INPUT quote when user edits pay amount.
- EXACT_OUTPUT quote when user edits receive amount.
- Token selector for pay and receive token.
- Custom token import and Manage Tokens.
- Wallet balance display for both selected tokens.
- 25%, 50%, 75%, MAX quick amount buttons.
- Swap direction button.
- Slippage setting.
- DEX/protocol type display.
- Route path display.
- Price display derived from quote.
- USD valuation through GeckoTerminal token price data.
- Estimated price impact / quote impact derived from RouteFi quote and GeckoTerminal USD prices.
- Minimum received for EXACT_INPUT.
- Maximum spent for EXACT_OUTPUT.
- Expected received / expected spent.
- Quote source, freshness, and expiration.
- Token risk check through GoPlus Token Security.
- Buy/sell tax display from GoPlus when available.
- Risk flags such as honeypot, blacklist, proxy, mintable, pausable, hidden owner, and anti-whale flags when available.
- Backend warnings and route risk display.
- Approve + swap transaction flow.
- Transaction progress stepper.
- Rate limit, no-route, expired quote, chain mismatch, and wallet rejection handling.

### Explicit V1 Non-Goals

- Limit orders.
- K-line chart or chart provider integration.
- Liquidity page.
- Buying records / points / airdrops.
- New listings / ads.
- Notifications.
- Solana.
- WalletConnect initial bundle.
- Full QR-code remote wallet connection. V1 focuses on wallets that inject an EVM provider into the current browser/webview. If a target exchange wallet only supports QR or SDK-only connection in a given environment, defer that path or lazy-load it after user action.
- Manual pool selection.
- Manual calldata construction.
- Exact lvswap-style lock/renounced monitor. V1 replaces this with GoPlus risk checks and does not claim precise lock/renounced status unless GoPlus returns enough data.

## Backend Support Matrix

| UI Feature | Backend Support | V1 Decision |
|---|---|---|
| Pay amount input | `amountIn`, `quoteSide=EXACT_INPUT` | Build |
| Receive amount input | `amountOut`, `quoteSide=EXACT_OUTPUT` | Build |
| EXACT_OUTPUT semantics | Desired-output only; final uses exact-input + min output | Build with clear copy |
| Token list | `GET /v1/tokens?chainId=...` | Build |
| Custom token import | No metadata endpoint; quote accepts token address | Build local import; trade only if preview succeeds |
| DEX/protocol display | `route.label`, `route.protocols` | Build display only |
| Route path | `route.path` | Build |
| Slippage | `slippageBps`, `amountOutMin`, `maxAmountIn` | Build |
| Minimum received | `amountOutMin` | Build |
| Maximum spent | `maxAmountIn` in EXACT_OUTPUT | Build |
| Expected output | `expectedAmountOut` | Build |
| Quote source/freshness | `source`, `cacheStatus`, `expiresAt`, `ttlMs` | Build |
| Warnings/risk | `warnings`, `route.riskLevel`, anti-abuse fields | Build |
| Price impact | Not in RouteFi; can estimate with GeckoTerminal USD prices | Build as estimated quote impact |
| USD value | Not in RouteFi; GeckoTerminal simple token price can provide USD price | Build |
| Pool depth | No reserve/liquidity fields | Reserve UI; hide or show `--` |
| Buy/sell tax | Not in RouteFi; GoPlus returns `buy_tax` / `sell_tax` when available | Build |
| Token security/risk flags | Not in RouteFi; GoPlus Token Security returns token risk fields | Build |
| Lock/renounced monitor | Not directly supported; GoPlus may expose owner/holder-related fields | Replace with risk panel |
| Approve/swap | `needApprove`, `approveTx`, `swapTx` | Build |
| MetaMask / 小狐狸 | EIP-1193 injected provider | Build |
| TokenPocket / TP | EIP-1193-style provider, commonly `window.ethereum` or TokenPocket namespace | Build with device QA |
| OKX Wallet | OKX EVM provider and/or injected EIP-1193 provider | Build with device QA |
| Binance App Web3 Wallet | Depends on Binance in-app Web3 provider injection | Build detection and QA; no heavy SDK in initial bundle |
| Gate Wallet | Depends on Gate in-app/extension EVM provider injection | Build detection and QA; no heavy SDK in initial bundle |

## Performance Budget

- Initial JS transfer target: `<= 150KB gzip`; hard cap `<= 220KB gzip`.
- Initial CSS transfer target: `<= 30KB gzip`.
- Initial requests target: `<= 30`.
- No remote web fonts.
- No chart library.
- No listings/records/liquidity chunks.
- GeckoTerminal and GoPlus clients should load with quote/details flow, not block initial shell render.
- Token logos lazy-loaded or symbol fallback.
- WalletConnect deferred to later version.
- Wallet provider detection code target: `<= 8KB gzip`.
- No wallet UI kit in initial bundle unless later measurements prove it stays under budget.

## Proposed File Structure

```text
index.html
package.json
tsconfig.json
vite.config.ts
src/
  main.tsx
  app/App.tsx
  app/app-state.ts
  config/chains.ts
  config/env.ts
  routefi/client.ts
  routefi/types.ts
  routefi/errors.ts
  market/geckoterminal.ts
  market/price-cache.ts
  market/usd-valuation.ts
  risk/goplus.ts
  risk/token-risk.ts
  swap/amount.ts
  swap/quote-mode.ts
  swap/swap-machine.ts
  swap/quote-mapping.ts
  swap/nonce.ts
  tokens/custom-tokens.ts
  tokens/token-metadata.ts
  wallet/eip1193.ts
  wallet/providers.ts
  wallet/wallet-types.ts
  wallet/wallet-launch.ts
  wallet/balances.ts
  wallet/transactions.ts
  ui/Header.tsx
  ui/SwapPage.tsx
  ui/SwapPanel.tsx
  ui/AmountBox.tsx
  ui/TokenSelector.tsx
  ui/ImportTokenDialog.tsx
  ui/ManageTokensDialog.tsx
  ui/SwapSettingsDialog.tsx
  ui/ProtocolSummary.tsx
  ui/QuoteDetails.tsx
  ui/UsdValuation.tsx
  ui/EstimatedPriceImpact.tsx
  ui/TokenRiskPanel.tsx
  ui/RoutePath.tsx
  ui/TxProgress.tsx
  ui/ErrorBanner.tsx
  styles/index.css
  tests/
    amount.test.ts
    custom-tokens.test.ts
    wallet-providers.test.ts
    market-prices.test.ts
    token-risk.test.ts
    quote-mapping.test.ts
    swap-machine.test.ts
    routefi-client.test.ts
e2e/
  wallet-compatibility.spec.ts
  swap-exact-input.spec.ts
  swap-exact-output.spec.ts
  custom-token.spec.ts
```

## Core UX Rules

- The last edited amount field controls quote mode:
  - Pay field edited -> `EXACT_INPUT`.
  - Receive field edited -> `EXACT_OUTPUT`.
- Changing chain, token, amount, slippage, recipient, or fee mode invalidates the final quote.
- EXACT_OUTPUT label must say "期望接收" or equivalent; do not promise strict exact-output refund behavior.
- Protocol display is read-only in V1.
- USD valuation uses GeckoTerminal prices and may be unavailable per chain/token; show `--` on unavailable data.
- Estimated price impact is an approximation derived from RouteFi quote values and GeckoTerminal USD prices; label it as estimated.
- Token risk uses GoPlus Token Security. If GoPlus is unavailable, show risk status as unavailable instead of blocking normal quote display.
- Unsupported pool depth fields must not be faked.
- Wallet connection must prefer the provider explicitly chosen by the user when multiple wallets are installed.
- Wallet detection must support both desktop extensions and mobile exchange wallet webviews.
- If no supported provider is detected, show wallet-specific open/copy guidance instead of failing silently.
- Binance/OKX/Gate exchange app support means: the page can be opened inside the exchange app's Web3/DApp browser and can connect if that app injects an EVM provider for the selected chain.

---

## Task 1: Static App Scaffold

**Files:**
- Create: `package.json`
- Create: `index.html`
- Create: `vite.config.ts`
- Create: `tsconfig.json`
- Create: `src/main.tsx`
- Create: `src/app/App.tsx`
- Create: `src/styles/index.css`

**Step 1: Scaffold Vite-compatible static app**

Mount Preact into `#app`. Keep `index.html` minimal.

**Step 2: Add stable scripts**

Required script names:

```json
{
  "dev": "vite",
  "build": "tsc --noEmit && vite build",
  "preview": "vite preview",
  "test": "npm run test:unit",
  "test:unit": "node scripts/run-unit-tests.mjs",
  "test:e2e": "node scripts/run-e2e-tests.mjs",
  "check": "npm run test && npm run build"
}
```

**Step 3: Configure Vite**

Use:

- `base: './'`
- `build.target: 'es2020'`
- `build.sourcemap: false`
- `build.cssCodeSplit: true`

**Step 4: Verify**

Run:

```bash
npm run build
```

Expected: `dist/index.html` and hashed assets are generated.

**Step 5: Commit**

```bash
git add package.json index.html vite.config.ts tsconfig.json src
git commit -m "chore: scaffold static lvswap-style app"
```

---

## Task 2: Environment and Chain Config

**Files:**
- Create: `src/config/env.ts`
- Create: `src/config/chains.ts`

**Step 1: Add env config**

Required:

- `VITE_ROUTEFI_API_BASE_URL`
- `VITE_DEFAULT_CHAIN_ID`
- `VITE_FEE_CONFIG_VERSION`
- `VITE_GECKOTERMINAL_API_BASE_URL` defaulting to `https://api.geckoterminal.com/api/v2`
- `VITE_RISK_API_BASE_URL` for the GoPlus backend/edge proxy

**Step 2: Add backend-supported chains**

Start with:

- BSC `56`
- Ethereum `1`
- Arbitrum `42161`
- Base `8453`
- X Layer `196`

**Step 3: Add chain metadata**

Each chain:

- `id`
- `name`
- `nativeSymbol`
- `nativeTokenAddress`
- `blockExplorerTxUrl`
- `feeConfigVersion`
- `geckoTerminalNetworkId`
- `goPlusChainId`

**Step 4: Verify**

Run:

```bash
npm run test
```

Expected: config tests pass once implemented.

**Step 5: Commit**

```bash
git add src/config
git commit -m "feat: add env and chain config"
```

---

## Task 3: RouteFi API Types and Client

**Files:**
- Create: `src/routefi/types.ts`
- Create: `src/routefi/client.ts`
- Create: `src/routefi/errors.ts`
- Test: `src/tests/routefi-client.test.ts`

**Step 1: Define backend types**

Model:

- client session request/response
- token info
- preview request/response
- final quote request/response
- transaction object
- route summary
- errors

**Step 2: Support both quote modes**

Preview request type must allow:

- `quoteSide: 'EXACT_INPUT'` with `amountIn`
- `quoteSide: 'EXACT_OUTPUT'` with `amountOut`

**Step 3: Implement fetch wrapper**

Requirements:

- `Content-Type: application/json`
- `X-RouteFi-Session` when available
- `AbortSignal`
- normalized error mapping

**Step 4: Implement API methods**

- `createClientSession`
- `getTokens`
- `getSwapPreview`
- `getSignedMultihopQuote`

**Step 5: Test**

Cover:

- EXACT_INPUT request body
- EXACT_OUTPUT request body
- error normalization
- 429 handling
- session header injection

**Step 6: Commit**

```bash
git add src/routefi src/tests/routefi-client.test.ts
git commit -m "feat: add RouteFi API client"
```

---

## Task 3A: Third-Party Market and Risk Clients

**Files:**
- Create: `src/market/geckoterminal.ts`
- Create: `src/market/price-cache.ts`
- Create: `src/market/usd-valuation.ts`
- Create: `src/risk/goplus.ts`
- Create: `src/risk/token-risk.ts`
- Test: `src/tests/market-prices.test.ts`
- Test: `src/tests/token-risk.test.ts`

**Step 1: Add GeckoTerminal network mapping**

Create a mapping from RouteFi chain IDs to GeckoTerminal network IDs.

Initial known mapping:

- BSC `56` -> `bsc`
- Ethereum `1` -> `eth`
- Base `8453` -> `base`
- Arbitrum `42161` -> verify against GeckoTerminal `/networks`
- X Layer `196` -> verify against GeckoTerminal `/networks`

If a chain cannot be mapped, USD valuation must return unavailable.

**Step 2: Add GeckoTerminal token price client**

Use the simple token price endpoint shape:

```text
GET https://api.geckoterminal.com/api/v2/simple/networks/{network}/token_price/{addresses}
```

Rules:

- Batch token addresses when possible.
- Cache prices in memory for 15-30 seconds.
- Treat failed price fetch as non-blocking.
- Do not block swap quotes on price fetch.

**Step 3: Implement USD valuation**

Functions:

- `getTokenUsdPrices(chainId, addresses): Promise<Record<address, priceUsd>>`
- `calculateUsdValue(baseAmount, decimals, priceUsd): string | null`
- `calculateEstimatedQuoteImpactBps(amountInUsd, amountOutUsd): number | null`

For EXACT_INPUT:

- compare input USD value with expected output USD value.

For EXACT_OUTPUT:

- compare max input USD value with requested output USD value.

Label the result as estimated price impact / quote impact, not as a guaranteed AMM price impact.

**Step 4: Add GoPlus integration boundary**

GoPlus official docs specify:

```text
GET https://api.gopluslabs.io/api/v1/token_security/{chain_id}?contract_addresses={address}
Authorization: Bearer <token>
```

Because this requires an Authorization token, production V1 must call GoPlus through a backend or edge proxy, not directly with a secret in the static frontend.

Add env:

- `VITE_RISK_API_BASE_URL`

Expected proxy shape:

```text
GET {VITE_RISK_API_BASE_URL}/token-security?chainId=56&address=0x...
```

The proxy should call GoPlus server-side.

**Step 5: Map GoPlus risk response**

Map available fields including:

- `token_name`
- `token_symbol`
- `is_open_source`
- `is_proxy`
- `is_honeypot`
- `cannot_buy`
- `is_blacklisted`
- `is_whitelisted`
- `is_mintable`
- `transfer_pausable`
- `hidden_owner`
- `owner_address`
- `can_take_back_ownership`
- `buy_tax`
- `sell_tax`
- `slippage_modifiable`
- `personal_slippage_modifiable`
- `is_anti_whale`
- `anti_whale_modifiable`
- `is_in_dex`
- holder lock hints from `holders[].is_locked` when available

**Step 6: Normalize risk severity**

Create severity levels:

- `unknown`
- `low`
- `medium`
- `high`
- `critical`

Critical examples:

- honeypot
- cannot buy
- blacklisted
- hidden owner
- can take back ownership

High/medium examples:

- high buy/sell tax
- proxy
- mintable
- transfer pausable
- anti-whale modifiable

**Step 7: Test**

Cover:

- GeckoTerminal price response mapping.
- GeckoTerminal unavailable returns null values.
- USD valuation calculation.
- Estimated quote impact calculation.
- GoPlus response mapping.
- Risk severity normalization.
- GoPlus unavailable returns `unknown` without blocking swap.

**Step 8: Commit**

```bash
git add src/market src/risk src/tests/market-prices.test.ts src/tests/token-risk.test.ts
git commit -m "feat: add market price and token risk clients"
```

---

## Task 4: Amount and Quote Mode Utilities

**Files:**
- Create: `src/swap/amount.ts`
- Create: `src/swap/quote-mode.ts`
- Test: `src/tests/amount.test.ts`

**Step 1: Build amount conversion**

Functions:

- `toBaseUnits(displayAmount, decimals): string`
- `fromBaseUnits(baseAmount, decimals): string`
- `isValidDisplayAmount(value): boolean`

Use `bigint`; no floating-point math.

**Step 2: Build quote mode tracking**

Track last edited side:

- `pay`
- `receive`

Map to:

- `EXACT_INPUT`
- `EXACT_OUTPUT`

**Step 3: Test**

Cover:

- 6 decimals
- 18 decimals
- too many decimals
- empty input
- negative values
- scientific notation rejection

**Step 4: Commit**

```bash
git add src/swap src/tests/amount.test.ts
git commit -m "feat: add amount and quote mode utilities"
```

---

## Task 5: Wallet, Balance, and Transaction Layer

**Files:**
- Create: `src/wallet/eip1193.ts`
- Create: `src/wallet/providers.ts`
- Create: `src/wallet/wallet-types.ts`
- Create: `src/wallet/wallet-launch.ts`
- Create: `src/wallet/balances.ts`
- Create: `src/wallet/transactions.ts`
- Test: `src/tests/wallet-providers.test.ts`

**Step 1: Define wallet targets**

Create a small internal wallet registry:

```ts
export type WalletId = 'metamask' | 'tokenpocket' | 'okx' | 'binance' | 'gate' | 'injected';

export interface WalletTarget {
  id: WalletId;
  label: string;
  injected: boolean;
  mobileExchangeApp?: boolean;
  extension?: boolean;
}
```

Required labels:

- `MetaMask`
- `TokenPocket`
- `OKX Wallet`
- `Binance Web3 Wallet`
- `Gate Wallet`
- `Injected Wallet`

**Step 2: Detect injected providers**

Implement:

- EIP-6963 provider discovery when available.
- `window.ethereum.providers` fallback when multiple providers are present.
- `window.ethereum` fallback.
- Known wallet namespaces as best-effort fallbacks:
  - TokenPocket namespace when present.
  - OKX namespace when present.
  - Binance namespace when present.
  - Gate namespace when present.
- Provider capability check:
  - must expose `request`.
  - must support `eth_chainId` or fail with a handled unsupported-provider error.

Do not import wallet UI kits or wallet SDKs in this task.

**Step 3: Write provider detection tests**

Cover:

- MetaMask detected from `window.ethereum`.
- TokenPocket detected from provider flags or namespace.
- OKX detected from provider flags or namespace.
- Binance provider detected from namespace/provider flags when available.
- Gate provider detected from namespace/provider flags when available.
- Multiple providers return a selectable list, not an arbitrary auto-connect.
- Unknown EIP-1193 provider appears as `Injected Wallet`.
- Missing provider returns wallet launch guidance state.

Run:

```bash
npm run test:unit -- wallet-providers
```

Expected: PASS.

**Step 4: Wallet connection**

Implement:

- user-selected provider connection.
- `eth_requestAccounts`.
- current chain read through `eth_chainId`.
- chain switch through `wallet_switchEthereumChain`.
- add-chain fallback through `wallet_addEthereumChain` for configured chains only.
- `accountsChanged`, `chainChanged`, and `disconnect` listeners.
- wallet rejection error mapping for `4001`.

Use viem with the selected provider:

```ts
createWalletClient({
  account,
  chain,
  transport: custom(provider),
});
```

**Step 5: Wallet launch guidance**

If no provider is detected, show compact guidance for:

- Binance App Web3 Wallet / 币安交易所 App.
- MetaMask / 小狐狸.
- TokenPocket / TP 钱包.
- OKX Wallet.
- Gate Wallet.

Rules:

- On desktop, show install/open guidance and copy current URL.
- On mobile browser, show "在钱包 App 内打开" guidance and copy current URL.
- Only add deep links after verifying the official current URL scheme for each wallet.
- Deep-link helpers must be lazy and must not increase the initial bundle materially.

**Step 6: Balance reads**

Implement:

- native balance read
- ERC-20 balance read
- ERC-20 decimals fallback for imported token metadata

**Step 7: Transaction submission**

Submit backend-provided:

- `approveTx`
- `swapTx`

Preserve:

- `to`
- `data`
- `value`

**Step 8: Receipt waiting**

Wait for approval before swap when `needApprove=true`.

**Step 9: Commit**

```bash
git add src/wallet src/tests/wallet-providers.test.ts
git commit -m "feat: add wallet compatibility and transaction layer"
```

---

## Task 6: Token Selector and Custom Token Management

**Files:**
- Create: `src/tokens/custom-tokens.ts`
- Create: `src/tokens/token-metadata.ts`
- Create: `src/ui/TokenSelector.tsx`
- Create: `src/ui/ImportTokenDialog.tsx`
- Create: `src/ui/ManageTokensDialog.tsx`
- Test: `src/tests/custom-tokens.test.ts`

**Step 1: Load backend tokens**

Use `GET /v1/tokens?chainId=...`.

**Step 2: Add native token pseudo-entry**

Use zero address from backend docs.

**Step 3: Add custom import flow**

Unknown pasted address:

- validate EVM address
- reject zero address
- resolve metadata
- show warning
- require confirm
- save by `chainId + address`

**Step 4: Add Manage Tokens**

Allow:

- list imported tokens
- copy address
- remove token
- clear imported tokens for current chain

**Step 5: Merge token lists**

Order:

1. Native token
2. Backend tokens
3. Imported tokens

Backend token wins on duplicate address.

**Step 6: Test**

Cover import, remove, clear, duplicate handling, invalid address, zero address.

**Step 7: Commit**

```bash
git add src/tokens src/ui/TokenSelector.tsx src/ui/ImportTokenDialog.tsx src/ui/ManageTokensDialog.tsx src/tests/custom-tokens.test.ts
git commit -m "feat: add token selector and custom token management"
```

---

## Task 7: Swap State Machine

**Files:**
- Create: `src/swap/swap-machine.ts`
- Create: `src/swap/nonce.ts`
- Test: `src/tests/swap-machine.test.ts`

**Step 1: Define statuses**

Include:

- `idle`
- `sessionLoading`
- `tokensLoading`
- `previewLoading`
- `previewReady`
- `finalLoading`
- `readyToSwap`
- `needApprove`
- `approving`
- `swapping`
- `success`
- `rateLimited`
- `failed`

**Step 2: Define invalidation rules**

Changing chain/token/amount/slippage/recipient clears old final quote.

**Step 3: Add EXACT_OUTPUT rules**

For EXACT_OUTPUT:

- preview request uses `amountOut`
- final request uses `preview.maxAmountIn`
- final `amountOutMin` uses `preview.requestedAmountOut`

**Step 4: Test**

Cover:

- pay-side quote
- receive-side quote
- final quote invalidation
- `needApprove` path
- rate limit preserves old quote

**Step 5: Commit**

```bash
git add src/swap src/tests/swap-machine.test.ts
git commit -m "feat: add lvswap-style swap state machine"
```

---

## Task 8: Swap Page Layout

**Files:**
- Create: `src/ui/Header.tsx`
- Create: `src/ui/SwapPage.tsx`
- Create: `src/ui/SwapPanel.tsx`
- Create: `src/ui/AmountBox.tsx`
- Modify: `src/app/App.tsx`
- Modify: `src/styles/index.css`

**Step 1: Build header**

Include:

- brand
- chain selector
- wallet button

**Step 2: Build swap panel**

Include:

- tab label `兑换`
- pay amount box
- receive amount box
- swap direction button
- details area
- action button

**Step 3: Add quick buttons**

Pay box buttons:

- 25%
- 50%
- 75%
- MAX

Only enabled when wallet balance is known.

**Step 4: Responsive behavior**

Desktop: compact right-side or centered panel.

Mobile: full-width, no text overlap, action button always visible.

**Step 5: Commit**

```bash
git add src/ui src/app src/styles
git commit -m "feat: build lvswap-style swap layout"
```

---

## Task 9: Preview Quote Flow

**Files:**
- Modify: `src/app/app-state.ts`
- Create: `src/swap/quote-mapping.ts`
- Modify: `src/market/usd-valuation.ts`
- Test: `src/tests/quote-mapping.test.ts`

**Step 1: Initialize client session**

Call `/v1/client-session` on app load and chain change.

**Step 2: Debounced preview**

On valid input:

- debounce 300-500ms
- abort previous request
- send EXACT_INPUT or EXACT_OUTPUT based on last edited field

**Step 3: Map preview response to UI**

Derive:

- pay amount
- receive amount
- expected output
- min received
- max spent
- price
- input USD value
- output USD value
- estimated quote impact
- route path
- protocol label
- quote freshness

**Step 4: Enrich with GeckoTerminal valuation**

After RouteFi preview:

- request GeckoTerminal prices for `tokenIn` and `tokenOut`
- compute `amountInUsd`
- compute `amountOutUsd`
- compute estimated quote impact when both values are available
- keep quote usable if price fetch fails

**Step 5: Unsupported display fields**

Set these to `null` when data is unavailable:

- `poolDepth`

Do not invent values.

**Step 6: Commit**

```bash
git add src/app src/swap/quote-mapping.ts src/market/usd-valuation.ts src/tests/quote-mapping.test.ts
git commit -m "feat: add preview quote flow and UI mapping"
```

---

## Task 10: Protocol and Quote Details UI

**Files:**
- Create: `src/ui/ProtocolSummary.tsx`
- Create: `src/ui/QuoteDetails.tsx`
- Create: `src/ui/UsdValuation.tsx`
- Create: `src/ui/EstimatedPriceImpact.tsx`
- Create: `src/ui/RoutePath.tsx`
- Create: `src/ui/ErrorBanner.tsx`

**Step 1: Protocol summary**

Show:

- protocol / DEX type from `route.protocols`
- route label from `route.label`
- route kind `SINGLE` or `SPLIT`

**Step 2: Quote details**

Show:

- price
- input/output USD estimate
- estimated price impact / quote impact
- slippage limit
- minimum received for EXACT_INPUT
- maximum spent for EXACT_OUTPUT
- expected received/spent
- route path
- quote source/cache status
- quote TTL

**Step 3: Valuation display rules**

Show:

- `~ $amountInUsd`
- `~ $amountOutUsd`
- estimated impact percentage

If GeckoTerminal has no price:

- show `--`
- do not block preview/final quote
- do not show a fake percentage

**Step 4: Reserved fields**

Show `--` or hide:

- pool depth

**Step 5: Warnings**

Show backend:

- `warnings`
- `route.riskLevel`
- anti-abuse degradation modes

**Step 6: Commit**

```bash
git add src/ui/ProtocolSummary.tsx src/ui/QuoteDetails.tsx src/ui/UsdValuation.tsx src/ui/EstimatedPriceImpact.tsx src/ui/RoutePath.tsx src/ui/ErrorBanner.tsx
git commit -m "feat: add protocol and quote details"
```

---

## Task 10A: GoPlus Token Risk Panel

**Files:**
- Create: `src/ui/TokenRiskPanel.tsx`
- Modify: `src/risk/token-risk.ts`
- Modify: `src/app/app-state.ts`
- Modify: `src/ui/QuoteDetails.tsx`
- Test: `src/tests/token-risk.test.ts`

**Step 1: Trigger risk checks**

When token pair changes:

- request risk data for `tokenIn`
- request risk data for `tokenOut`
- skip native zero-address tokens
- cache by `chainId + address` for 5-10 minutes

**Step 2: Display tax fields**

When available:

- buy tax
- sell tax
- transfer tax

If unavailable:

- show `--`

**Step 3: Display high-signal risk flags**

Show badges for:

- honeypot
- cannot buy
- blacklisted
- proxy
- mintable
- hidden owner
- ownership can be taken back
- transfer pausable
- anti-whale enabled/modifiable
- not open source
- not in DEX

**Step 4: Risk copy**

Do not call this "锁池/弃权监控" in V1. Label the section as:

- `风险检查`
- `第三方安全数据`

Add small copy:

- "数据来自第三方安全 API，仅供参考。"

**Step 5: Submit behavior**

Rules:

- Unknown risk data does not block swap.
- Critical risk shows warning before swap.
- User must confirm to continue on critical risk.

**Step 6: Commit**

```bash
git add src/ui/TokenRiskPanel.tsx src/risk src/app src/ui/QuoteDetails.tsx src/tests/token-risk.test.ts
git commit -m "feat: add GoPlus token risk panel"
```

---

## Task 11: Final Quote Flow

**Files:**
- Modify: `src/app/app-state.ts`
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/ui/QuoteDetails.tsx`

**Step 1: Build final request**

Use preview fields:

- EXACT_INPUT: `amountIn = preview.amountIn`, `amountOutMin = preview.amountOutMin`
- EXACT_OUTPUT: `amountIn = preview.maxAmountIn`, `amountOutMin = preview.requestedAmountOut`

Always include:

- `previewQuoteId`
- `routeSnapshotKey`
- `feeConfigVersion`
- `nonce`
- `deadline`

**Step 2: Handle approval state**

If `needApprove=true`, button becomes approval action.

**Step 3: Handle expiration**

Expired preview/final quotes must refresh before wallet submission.

**Step 4: Commit**

```bash
git add src/app src/ui/SwapPanel.tsx src/ui/QuoteDetails.tsx
git commit -m "feat: add final quote flow"
```

---

## Task 12: Approve and Swap Execution

**Files:**
- Create: `src/ui/TxProgress.tsx`
- Modify: `src/app/app-state.ts`
- Modify: `src/wallet/transactions.ts`
- Modify: `src/ui/SwapPanel.tsx`

**Step 1: Pre-submit validation**

Check:

- wallet connected
- wallet chain matches selected chain
- final quote exists
- final quote not expired

**Step 2: Submit approval**

If required:

- send `approveTx`
- wait receipt
- continue to swap

**Step 3: Submit swap**

Send `swapTx` exactly as returned by backend.

**Step 4: Progress UI**

Show:

- waiting wallet confirmation
- approving
- approval confirmed
- swapping
- confirmed
- failed

**Step 5: Commit**

```bash
git add src/ui/TxProgress.tsx src/app src/wallet src/ui/SwapPanel.tsx
git commit -m "feat: add approve and swap execution"
```

---

## Task 13: Slippage and Settings

**Files:**
- Create: `src/ui/SwapSettingsDialog.tsx`
- Modify: `src/app/app-state.ts`
- Modify: `src/ui/QuoteDetails.tsx`

**Step 1: Slippage presets**

Add:

- `0.5%`
- `1%`
- `3%`
- custom

**Step 2: Validation**

Valid range:

- `0` to `1000` bps

Require warning confirmation above `500` bps.

**Step 3: Display**

Quote details must reflect active slippage.

**Step 4: Commit**

```bash
git add src/ui/SwapSettingsDialog.tsx src/app src/ui/QuoteDetails.tsx
git commit -m "feat: add slippage settings"
```

---

## Task 14: Error Handling

**Files:**
- Modify: `src/routefi/errors.ts`
- Modify: `src/ui/ErrorBanner.tsx`
- Modify: `src/app/app-state.ts`

**Step 1: Backend errors**

Handle:

- `RATE_LIMITED`
- `PREVIEW_BUSY`
- `FINAL_QUOTE_BUSY`
- `UNSUPPORTED_CHAIN`
- `BAD_AMOUNT`
- `NO_ROUTE`
- `PREVIEW_EXPIRED`
- `PREVIEW_ROUTE_MISMATCH`
- `QUOTE_EXPIRED`

**Step 2: Third-party data errors**

Handle:

- GeckoTerminal rate limited/unavailable.
- GeckoTerminal has no token price.
- GoPlus proxy unavailable.
- GoPlus returns unknown token/security data.

Rules:

- Third-party valuation/risk errors do not block RouteFi quote display.
- Critical risk data, when available, can require user confirmation before swap.

**Step 3: Wallet errors**

Handle:

- user rejection
- no provider
- chain switch failure
- transaction revert

**Step 4: UX rules**

- Keep old quote greyed on 429.
- Re-preview on expired preview.
- Re-final on expired final quote.
- Disable submit while final quote is stale.

**Step 5: Commit**

```bash
git add src/routefi/errors.ts src/ui/ErrorBanner.tsx src/app/app-state.ts
git commit -m "feat: add swap error handling"
```

---

## Task 15: E2E Test Coverage

**Files:**
- Create: `e2e/wallet-compatibility.spec.ts`
- Create: `e2e/swap-exact-input.spec.ts`
- Create: `e2e/swap-exact-output.spec.ts`
- Create: `e2e/custom-token.spec.ts`
- Create: `e2e/valuation-and-risk.spec.ts`
- Create: `e2e/mocks/routefi.ts`
- Create: `e2e/mocks/wallet.ts`
- Create: `e2e/mocks/geckoterminal.ts`
- Create: `e2e/mocks/goplus.ts`

**Step 1: Exact input scenario**

Test:

- enter pay amount
- preview returns receive amount
- final quote returns `needApprove`
- connect selected injected provider
- approve then swap

**Step 2: Exact output scenario**

Test:

- enter receive amount
- preview returns `maxAmountIn`
- final quote uses `maxAmountIn` and `requestedAmountOut`

**Step 3: Details scenario**

Verify:

- protocol visible
- route visible
- min/max visible
- price visible
- USD valuation visible when GeckoTerminal mock returns prices
- estimated quote impact visible when both token prices are available
- unsupported pool depth shows `--` or is hidden

**Step 4: Custom token scenario**

Test:

- paste address
- import token
- select imported token
- preview returns `NO_ROUTE`
- UI shows custom token cannot currently be traded

**Step 5: Valuation and risk scenario**

Test:

- GeckoTerminal mock returns token USD prices.
- UI shows pay/receive USD estimates.
- UI shows estimated quote impact.
- GeckoTerminal unavailable shows `--` without blocking quote.
- GoPlus mock returns buy/sell tax and risk flags.
- UI shows `风险检查` and tax values.
- Critical GoPlus risk requires confirmation before swap.
- GoPlus unavailable shows unknown risk without blocking quote.

**Step 6: Wallet compatibility scenario**

Use mocked injected providers to verify:

- MetaMask / 小狐狸 appears in the wallet selector.
- TokenPocket / TP appears in the wallet selector.
- OKX Wallet appears in the wallet selector.
- Binance Web3 Wallet appears in the wallet selector when its injected provider is present.
- Gate Wallet appears in the wallet selector when its injected provider is present.
- Multiple providers require explicit selection.
- Missing provider shows wallet-specific open/copy guidance.
- Unsupported chain can trigger `wallet_switchEthereumChain`.
- User rejection maps to a clear UI error.

Manual QA must additionally test real devices/apps:

- Desktop Chrome + MetaMask extension.
- TokenPocket mobile DApp browser.
- OKX app or extension Web3 browser.
- Binance App Web3 Wallet DApp browser.
- Gate Wallet Web3 browser.

**Step 7: Commit**

```bash
git add e2e
git commit -m "test: add lvswap-style swap and wallet e2e coverage"
```

---

## Task 16: Production Build and Performance Audit

**Files:**
- Create: `docs/performance-budget.md`
- Modify: `vite.config.ts`

**Step 1: Build**

Run:

```bash
npm run build
```

**Step 2: Preview**

Run:

```bash
npm run preview
```

**Step 3: Inspect**

Record:

- initial JS transfer estimate
- CSS size
- largest chunk
- request count

**Step 4: Verify lazy exclusions**

Initial bundle must not include:

- chart
- limit order
- liquidity
- records
- listings
- notifications
- WalletConnect
- wallet UI kits
- exchange wallet SDKs

**Step 5: Commit**

```bash
git add docs/performance-budget.md vite.config.ts
git commit -m "chore: verify production performance budget"
```

---

## Task 17: Release Checklist

**Files:**
- Create: `docs/release-checklist-v1-lvswap-style.md`

**Checklist:**

- Pay amount input triggers EXACT_INPUT preview.
- Receive amount input triggers EXACT_OUTPUT preview.
- EXACT_OUTPUT copy explains desired-output semantics.
- Token selector supports backend tokens.
- Custom token import works.
- Manage Tokens works.
- Wallet selector supports MetaMask / 小狐狸.
- Wallet selector supports TokenPocket / TP.
- Wallet selector supports OKX Wallet.
- Wallet selector supports Binance App Web3 Wallet when opened inside Binance Web3/DApp browser.
- Wallet selector supports Gate Wallet when opened inside Gate Web3 browser.
- Missing provider shows install/open/copy guidance.
- Balances display after wallet connection.
- 25/50/75/MAX work after balance is known.
- Protocol/DEX type displays from backend route.
- Route path displays.
- Price displays.
- Min received / max spent displays correctly.
- GeckoTerminal USD valuation displays when price data is available.
- Estimated price impact displays when both input/output USD values are available.
- Missing GeckoTerminal price data displays `--` and does not block quoting.
- GoPlus token risk check displays buy/sell tax and risk flags when available.
- Missing GoPlus data displays unknown state and does not block quoting.
- Critical GoPlus risk requires user confirmation before swap.
- Unsupported pool depth fields are not faked.
- Warnings display.
- Preview/final quote expiration handled.
- Approve then swap works.
- Native `value` preserved.
- No calldata modification.
- Build passes.
- E2E passes.

**Commit:**

```bash
git add docs/release-checklist-v1-lvswap-style.md
git commit -m "docs: add lvswap-style v1 release checklist"
```

---

## Acceptance Criteria

V1 is complete when:

- User can connect an injected EVM wallet.
- User can connect MetaMask / 小狐狸 in a supported desktop or mobile wallet browser.
- User can connect TokenPocket / TP in a supported wallet browser.
- User can connect OKX Wallet in a supported wallet browser.
- User can open the site inside Binance App Web3 Wallet and connect when Binance injects an EVM provider.
- User can open the site inside Gate Wallet Web3 browser and connect when Gate injects an EVM provider.
- User can select a supported chain.
- User can select backend or custom imported tokens.
- User can enter pay amount and receive a quote.
- User can enter desired receive amount and receive a max-spend quote.
- UI displays protocol/DEX type from RouteFi route data.
- UI displays route path.
- UI displays price, slippage, min received or max spent.
- UI displays expected received/spent.
- UI displays GeckoTerminal USD valuation when available.
- UI displays estimated quote impact when GeckoTerminal prices are available.
- UI displays GoPlus risk checks and buy/sell tax when available.
- UI handles unavailable third-party USD/risk/depth data honestly.
- UI handles warnings and anti-abuse degraded states.
- User can approve and swap.
- Native input token sends `swapTx.value`.
- Common backend and wallet errors are handled.
- Static production build meets performance budget.

## Open Decisions Before Implementation

1. Whether GeckoTerminal is called directly from the frontend or through a lightweight proxy for cache/rate-limit control.
2. GoPlus requires Authorization in official docs; confirm backend/edge proxy URL for server-side GoPlus calls.
3. Whether imported token metadata should be read from RPC or a new backend metadata endpoint.
4. GeckoTerminal network IDs for Arbitrum and X Layer must be verified through `/networks`.
5. Whether V1 exposes Arbitrum by default, since the backend guide lists it but earlier UI references focused on BSC/Base/X Layer.
6. Final default slippage value.
7. Production API base URL, risk proxy URL, and CORS domains.
8. Confirm current official provider namespace/deep-link behavior for Binance App Web3 Wallet and Gate Wallet before shipping device QA.
9. Decide whether V1 should include optional post-click WalletConnect for users outside wallet browsers. Keep it out of the initial bundle unless approved by performance measurements.
