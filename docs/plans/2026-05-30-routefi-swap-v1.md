# RouteFi Swap V1 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the first production version of a static, lightweight RouteFi swap frontend that completes the full `preview -> final quote -> wallet submit` trading flow.

**Architecture:** The app is a static single-page DApp built around one primary swap screen. All sensitive routing, calldata, fee, and route selection logic stays in the RouteFi backend; the frontend only collects user intent, displays quotes, and submits backend-provided wallet transactions. Heavy or non-V1 features such as listings, notifications, records, charts, liquidity, and WalletConnect are out of scope for V1.

**Tech Stack:** Vite static build, Preact, TypeScript, viem for EIP-1193 wallet access and transaction submission, plain CSS with CSS variables, package scripts for tests/build/preview.

---

## Source References

- Backend integration guide: `D:/items/swap-4/RouteFi_Frontend_Integration_Guide.html`
- Required backend flow: `POST /v1/client-session`, `GET /v1/tokens`, `POST /v1/swap-preview`, `POST /v1/signed-multihop-quote`
- Current docs checked via Context7:
  - Vite: static HTML entry, env variables with `VITE_` prefix, build/preview configuration
  - Preact: component rendering and hooks
  - viem: wallet client with `custom(window.ethereum)`, transaction submission

## V1 Scope

### In Scope

- Static HTML production build.
- Responsive swap screen.
- EVM wallet connection through injected EIP-1193 wallets.
- Supported chain selector for backend-enabled chains.
- Token selector from `/v1/tokens?chainId=...`.
- User custom token import and local token management.
- Native token zero-address support.
- EXACT_INPUT mode.
- Optional EXACT_OUTPUT mode if time permits; otherwise keep data model ready and hide UI.
- Slippage settings.
- `feeMode` default to `FROM_INPUT`.
- Client session header via `X-RouteFi-Session`.
- Preview quote flow.
- Background final quote flow.
- `approveTx` then `swapTx` submission.
- Transaction progress and error states.
- 429/backoff, quote expiration, route mismatch, chain mismatch handling.
- Production performance budget and build verification.

### Out of Scope for V1

- New listings / ads.
- Notifications.
- Buying records / points / airdrops.
- Liquidity page.
- K-line/chart.
- Limit orders.
- WalletConnect.
- Solana.
- Admin panel.
- Token risk scanner service, beyond displaying backend warnings.

## Performance Budget

- Initial JavaScript transfer: target `<= 150KB gzip`, hard cap `<= 220KB gzip`.
- Initial CSS transfer: target `<= 30KB gzip`.
- Initial request count: target `<= 30`.
- No remote web fonts in V1.
- No chart library in V1.
- No WalletConnect in initial bundle.
- Token logos lazy-loaded.
- Build output must be inspectable through `dist/`.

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
  swap/swap-machine.ts
  swap/amount.ts
  swap/nonce.ts
  tokens/custom-tokens.ts
  tokens/token-metadata.ts
  wallet/eip1193.ts
  wallet/transactions.ts
  ui/SwapPage.tsx
  ui/Header.tsx
  ui/SwapPanel.tsx
  ui/TokenSelector.tsx
  ui/ManageTokensDialog.tsx
  ui/ImportTokenDialog.tsx
  ui/SettingsDialog.tsx
  ui/QuoteDetails.tsx
  ui/TxProgress.tsx
  ui/ErrorBanner.tsx
  styles/index.css
  tests/
    amount.test.ts
    custom-tokens.test.ts
    routefi-client.test.ts
    swap-machine.test.ts
    errors.test.ts
e2e/
  swap-flow.spec.ts
```

## Core State Model

```ts
type SwapStatus =
  | 'idle'
  | 'sessionLoading'
  | 'tokensLoading'
  | 'previewLoading'
  | 'previewReady'
  | 'finalLoading'
  | 'readyToSwap'
  | 'needApprove'
  | 'approving'
  | 'swapping'
  | 'success'
  | 'rateLimited'
  | 'failed'
```

Any change to `chainId`, `tokenIn`, `tokenOut`, `amount`, `slippageBps`, `feeMode`, or `recipient` must invalidate the old preview and final quote.

---

## Task 1: Project Scaffold

**Files:**
- Create: `package.json`
- Create: `index.html`
- Create: `vite.config.ts`
- Create: `tsconfig.json`
- Create: `src/main.tsx`
- Create: `src/app/App.tsx`
- Create: `src/styles/index.css`

**Step 1: Create static app scaffold**

Create a Vite-compatible static app that mounts Preact into `#app`.

**Step 2: Add package scripts**

Required scripts:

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

If the selected test runner requires different internals, keep these script names stable.

**Step 3: Configure Vite**

Use:

- `base: './'` for portable static hosting.
- `build.target: 'es2020'` for BigInt support.
- `sourcemap: false` for production.
- `cssCodeSplit: true`.

**Step 4: Verify**

Run:

```bash
npm run build
```

Expected: `dist/` contains `index.html` and hashed static assets.

**Step 5: Commit**

```bash
git add package.json index.html vite.config.ts tsconfig.json src
git commit -m "chore: scaffold static swap app"
```

---

## Task 2: Environment and Chain Configuration

**Files:**
- Create: `src/config/env.ts`
- Create: `src/config/chains.ts`
- Test: `src/tests/errors.test.ts`

**Step 1: Define env contract**

Expose:

- `VITE_ROUTEFI_API_BASE_URL`
- `VITE_DEFAULT_CHAIN_ID`
- `VITE_FEE_CONFIG_VERSION`

Reject missing `VITE_ROUTEFI_API_BASE_URL` at app startup with a clear message.

**Step 2: Define V1 chains**

Start with backend-documented EVM chains:

- BSC `56`
- Ethereum `1`
- Arbitrum `42161`
- Base `8453`
- X Layer `196`

Do not include Solana in V1.

**Step 3: Add chain metadata**

Each chain config needs:

- `id`
- `name`
- `nativeSymbol`
- `nativeTokenAddress = 0x0000000000000000000000000000000000000000`
- `blockExplorerTxUrl`
- `feeConfigVersion`

**Step 4: Verify**

Run:

```bash
npm run test
```

Expected: env validation and chain lookup tests pass.

**Step 5: Commit**

```bash
git add src/config src/tests
git commit -m "feat: add environment and chain config"
```

---

## Task 3: RouteFi API Client

**Files:**
- Create: `src/routefi/types.ts`
- Create: `src/routefi/client.ts`
- Create: `src/routefi/errors.ts`
- Test: `src/tests/routefi-client.test.ts`

**Step 1: Model API types**

Define TypeScript types for:

- `ClientSessionRequest`
- `ClientSessionResponse`
- `TokenInfo`
- `SwapPreviewRequest`
- `SwapPreviewResponse`
- `SignedMultihopQuoteRequest`
- `SignedMultihopQuoteResponse`
- `RouteFiTransaction`
- `RouteFiErrorResponse`

Use string amounts for all token values.

**Step 2: Implement typed fetch wrapper**

`routefiFetch<T>()` must:

- Prefix `VITE_ROUTEFI_API_BASE_URL`.
- Set `Content-Type: application/json` for POST.
- Add `X-RouteFi-Session` when session exists.
- Accept `AbortSignal`.
- Parse `{ error: { code, message } }`.
- Throw a normalized `RouteFiError`.

**Step 3: Implement API methods**

Methods:

- `createClientSession({ chainId, wallet? })`
- `getTokens(chainId)`
- `getSwapPreview(request, signal?)`
- `getSignedMultihopQuote(request, signal?)`

**Step 4: Unit test**

Cover:

- Header injection.
- Abort propagation.
- Error normalization.
- 429 maps to `RATE_LIMITED`.
- Amount strings remain strings.

**Step 5: Commit**

```bash
git add src/routefi src/tests/routefi-client.test.ts
git commit -m "feat: add RouteFi API client"
```

---

## Task 4: Amount Utilities

**Files:**
- Create: `src/swap/amount.ts`
- Test: `src/tests/amount.test.ts`

**Step 1: Implement decimal input validation**

Support:

- Empty input.
- Integers.
- Decimal values.
- Token-specific decimals.
- Reject negative values.
- Reject scientific notation.

**Step 2: Implement conversions**

Functions:

- `toBaseUnits(displayAmount: string, decimals: number): string`
- `fromBaseUnits(baseAmount: string, decimals: number): string`
- `isPositiveBaseUnitAmount(value: string): boolean`

Use `bigint` internally. Do not use floating point math.

**Step 3: Unit test**

Cover:

- `1` with 18 decimals.
- `1` with 6 decimals.
- `0.000001` with 6 decimals.
- Too many decimal places.
- `0`, empty, negative, `1e18`.

**Step 4: Commit**

```bash
git add src/swap/amount.ts src/tests/amount.test.ts
git commit -m "feat: add token amount utilities"
```

---

## Task 5: Wallet Layer

**Files:**
- Create: `src/wallet/eip1193.ts`
- Create: `src/wallet/transactions.ts`

**Step 1: Detect injected provider**

Implement:

- `hasInjectedWallet()`
- `requestAccounts()`
- `getCurrentChainId()`
- `switchChain(chainId)`
- `onAccountsChanged(handler)`
- `onChainChanged(handler)`

**Step 2: Create viem wallet client**

Use EIP-1193 provider through viem custom transport.

**Step 3: Implement transaction submit**

Functions:

- `sendRouteFiTransaction(tx: RouteFiTransaction): Promise<Hash>`
- `waitForTxReceipt(hash): Promise<Receipt>`

`value` must be converted to `bigint`; missing value becomes `0n`.

**Step 4: Wallet error mapping**

Normalize:

- User rejected request.
- Chain switch rejected.
- No provider.
- Wrong chain.
- Transaction failed.

**Step 5: Commit**

```bash
git add src/wallet
git commit -m "feat: add injected wallet transaction layer"
```

---

## Task 6: Swap State Machine

**Files:**
- Create: `src/swap/swap-machine.ts`
- Create: `src/swap/nonce.ts`
- Test: `src/tests/swap-machine.test.ts`

**Step 1: Define state and events**

Events:

- `INPUT_CHANGED`
- `TOKENS_CHANGED`
- `CHAIN_CHANGED`
- `SLIPPAGE_CHANGED`
- `SESSION_READY`
- `PREVIEW_REQUESTED`
- `PREVIEW_SUCCEEDED`
- `PREVIEW_FAILED`
- `FINAL_REQUESTED`
- `FINAL_SUCCEEDED`
- `FINAL_FAILED`
- `APPROVE_REQUESTED`
- `APPROVE_CONFIRMED`
- `SWAP_REQUESTED`
- `SWAP_CONFIRMED`
- `FAILED`

**Step 2: Enforce invalidation rules**

Changing user intent must clear:

- `preview`
- `previewQuoteId`
- `routeSnapshotKey`
- `finalQuote`

**Step 3: Implement nonce/deadline helpers**

- `createFinalQuoteNonce()`
- `unixNowPlusMinutes(minutes)`

Deadline default: current time + 10 minutes.

**Step 4: Unit test**

Cover:

- Input change clears old final quote.
- Preview success moves to final loading.
- Final success with `needApprove=true` moves to `needApprove`.
- Final success with `needApprove=false` moves to `readyToSwap`.
- 429 moves to `rateLimited` and preserves last preview if present.

**Step 5: Commit**

```bash
git add src/swap src/tests/swap-machine.test.ts
git commit -m "feat: add swap state machine"
```

---

## Task 7: Core UI Shell

**Files:**
- Create: `src/ui/Header.tsx`
- Create: `src/ui/SwapPage.tsx`
- Create: `src/ui/SwapPanel.tsx`
- Modify: `src/app/App.tsx`
- Modify: `src/styles/index.css`

**Step 1: Build layout**

Desktop:

- Centered swap panel.
- Compact header.
- No marketing landing page.

Mobile:

- Full-width swap panel.
- Sticky bottom action button if useful.

**Step 2: Add header controls**

Controls:

- Brand.
- Chain selector.
- Wallet connect button.

No notifications, listings, records, or liquidity links in V1.

**Step 3: Add swap panel static states**

Fields:

- Token in selector.
- Amount in input.
- Flip button.
- Token out selector.
- Estimated amount out.
- Slippage display.
- Route details area.
- Main action button.

**Step 4: Verify visual fit**

Run:

```bash
npm run build
npm run preview
```

Expected: desktop and mobile layouts have no overlapping text or shifting controls.

**Step 5: Commit**

```bash
git add src/ui src/app src/styles
git commit -m "feat: build swap page shell"
```

---

## Task 8: Token Loading and Token Selector

**Files:**
- Create: `src/ui/TokenSelector.tsx`
- Create: `src/tokens/token-metadata.ts`
- Modify: `src/app/app-state.ts`
- Modify: `src/ui/SwapPanel.tsx`

**Step 1: Load tokens by chain**

On chain selection:

- Call `GET /v1/tokens?chainId=...`.
- Cache token list in memory by chain ID.
- Include native token pseudo-entry at the top.
- Merge imported custom tokens from local storage after backend tokens.

**Step 2: Token selector behavior**

Features:

- Search by symbol.
- Search by address.
- Show symbol, short address, decimals.
- Disable selecting the same token on both sides.
- Allow paste address.
- If address matches backend token list, select it directly.
- If address matches an imported custom token, select it directly.
- If address is unknown, route to the import token confirmation flow.

**Step 3: Token logo policy**

V1 should not block on logos. Use symbol fallback.

**Step 4: Backend support boundary**

Imported custom tokens are frontend-managed metadata only. Swap execution is still allowed only when `/v1/swap-preview` can produce a valid quote for the selected custom token. If the backend returns `UNSUPPORTED_CHAIN`, `NO_ROUTE`, `BAD_AMOUNT`, or another quote error, the UI must show that the token cannot currently be traded through RouteFi.

**Step 5: Verify**

Run:

```bash
npm run test
npm run build
```

Expected: token selection works without increasing initial bundle materially.

**Step 6: Commit**

```bash
git add src/ui/TokenSelector.tsx src/tokens/token-metadata.ts src/app src/ui/SwapPanel.tsx
git commit -m "feat: add token loading and selector"
```

---

## Task 8A: Custom Token Import and Manage Tokens

**Files:**
- Create: `src/tokens/custom-tokens.ts`
- Create: `src/ui/ImportTokenDialog.tsx`
- Create: `src/ui/ManageTokensDialog.tsx`
- Modify: `src/ui/TokenSelector.tsx`
- Modify: `src/app/app-state.ts`
- Test: `src/tests/custom-tokens.test.ts`

**Step 1: Define imported token model**

Create:

```ts
type ImportedToken = {
  chainId: number
  address: `0x${string}`
  symbol: string
  name?: string
  decimals: number
  source: 'user-imported'
  importedAt: number
}
```

Use normalized lowercase address for storage keys, but keep a checksum/display address when available.

**Step 2: Implement local persistence**

Functions:

- `getImportedTokens(chainId): ImportedToken[]`
- `saveImportedToken(token: ImportedToken): void`
- `removeImportedToken(chainId: number, address: string): void`
- `clearImportedTokens(chainId: number): void`

Storage:

- Use `localStorage` only for custom token metadata.
- Do not store session tokens, wallet signatures, private data, or quote data.

**Step 3: Implement token metadata lookup**

When the user pastes an unknown address:

- Validate EVM address format.
- Reject zero address for custom import because native token is handled separately.
- Try to resolve `symbol`, `name`, and `decimals`.
- Prefer a backend token metadata endpoint if one is added later.
- If no backend metadata endpoint exists, read ERC-20 metadata through the connected/public RPC.

If metadata lookup fails, show a clear error and do not import.

**Step 4: Build import confirmation dialog**

Dialog content:

- Token symbol.
- Token name if available.
- Decimals.
- Full contract address.
- Chain name.
- Warning: "Anyone can create a token with any name. Verify the contract address before trading."

Actions:

- `Import`
- `Cancel`

**Step 5: Build Manage Tokens dialog**

Features:

- Show imported token count by current chain.
- List imported tokens with symbol, short address, decimals.
- Copy address.
- Remove single token.
- Clear all imported tokens for current chain.

Do not allow deleting backend-provided official tokens.

**Step 6: Integrate with selector**

Token selector order:

1. Native token.
2. Backend-supported tokens.
3. Imported custom tokens.

Search should include imported tokens. Imported tokens must have a visible "Imported" label.

**Step 7: Quote behavior for imported tokens**

When an imported token is selected:

- Allow preview request normally.
- If backend quotes successfully, continue.
- If backend returns `NO_ROUTE`, show "This custom token is imported locally, but RouteFi cannot currently find a route."
- If backend returns unsupported token/chain style errors, show "This token is not currently supported for trading."

**Step 8: Unit test**

Cover:

- Save imported token.
- Load imported tokens by chain.
- Remove imported token.
- Reject invalid address.
- Reject zero address.
- Merge backend and imported tokens without duplicates.
- Backend token wins when same address exists in imported list.

**Step 9: E2E test additions**

Add scenarios:

- Paste unknown token address, confirm import, token appears in selector.
- Remove imported token from Manage Tokens.
- Imported token quote returns `NO_ROUTE` and UI shows non-tradable message.

**Step 10: Commit**

```bash
git add src/tokens src/ui/ImportTokenDialog.tsx src/ui/ManageTokensDialog.tsx src/ui/TokenSelector.tsx src/app src/tests/custom-tokens.test.ts e2e
git commit -m "feat: add custom token import management"
```

---

## Task 9: Session and Preview Quote Flow

**Files:**
- Modify: `src/app/app-state.ts`
- Modify: `src/ui/SwapPanel.tsx`
- Create: `src/ui/QuoteDetails.tsx`
- Create: `src/ui/ErrorBanner.tsx`

**Step 1: Initialize session**

On app load and chain change:

- Call `POST /v1/client-session`.
- Store `sessionToken` only in memory.
- Do not persist in localStorage.

**Step 2: Debounced preview**

When chain, tokens, amount, slippage, or fee mode are valid:

- Debounce 300-500ms.
- Abort previous preview request.
- Call `POST /v1/swap-preview`.
- Use `quoteSide: 'EXACT_INPUT'`.
- Use `feeMode: 'FROM_INPUT'`.
- Use `autoRoute: true`.

**Step 3: Display preview**

Show:

- Expected output.
- Minimum output.
- Route label.
- Protocols.
- Warnings.
- TTL / quote freshness.
- Source/cache status if returned.

**Step 4: Error handling**

Map:

- `RATE_LIMITED` / 429: keep old quote, grey it, back off.
- `NO_ROUTE`: show actionable message.
- `BAD_AMOUNT`: mark amount field.
- `UNSUPPORTED_CHAIN`: prompt chain change.

**Step 5: Commit**

```bash
git add src/app src/ui
git commit -m "feat: add session and preview quote flow"
```

---

## Task 10: Final Quote Flow

**Files:**
- Modify: `src/app/app-state.ts`
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/ui/QuoteDetails.tsx`

**Step 1: Request final quote after preview**

After valid preview:

- Build `POST /v1/signed-multihop-quote`.
- Use `preview.previewQuoteId`.
- Use `preview.routeSnapshotKey`.
- Use `preview.amountIn`.
- Use `preview.amountOutMin`.
- Use same `chainId`, `tokenIn`, `tokenOut`, `slippageBps`, `feeMode`.
- Set `recipient` to wallet address.
- Use `feeConfigVersion` from chain config.
- Generate `nonce` and `deadline`.

**Step 2: Handle result**

If `needApprove`:

- Status `needApprove`.
- Button label `Approve`.

If no approval needed:

- Status `readyToSwap`.
- Button label `Swap`.

**Step 3: Expiration logic**

If preview or final quote expires:

- Disable swap.
- Re-run preview/final.

**Step 4: Commit**

```bash
git add src/app src/ui
git commit -m "feat: add final quote preparation"
```

---

## Task 11: Wallet Submission Flow

**Files:**
- Modify: `src/app/app-state.ts`
- Modify: `src/wallet/transactions.ts`
- Create: `src/ui/TxProgress.tsx`
- Modify: `src/ui/SwapPanel.tsx`

**Step 1: Validate before submit**

Before wallet prompt:

- Wallet connected.
- Wallet chain equals selected chain.
- Final quote exists.
- Final quote not expired.
- `swapTx.to` and `swapTx.data` exist.

**Step 2: Submit approve if needed**

If `finalQuote.needApprove`:

- Send `finalQuote.approveTx`.
- Wait for receipt.
- Move to swap step.

**Step 3: Submit swap**

Send `finalQuote.swapTx` with exact:

- `to`
- `data`
- `value`

Never rewrite calldata.

**Step 4: Show transaction progress**

States:

- Waiting for wallet.
- Approving.
- Approval confirmed.
- Swapping.
- Swap confirmed.
- Failed.

**Step 5: Commit**

```bash
git add src/app src/wallet src/ui/TxProgress.tsx src/ui/SwapPanel.tsx
git commit -m "feat: add approve and swap submission flow"
```

---

## Task 12: Settings Dialog

**Files:**
- Create: `src/ui/SettingsDialog.tsx`
- Modify: `src/app/app-state.ts`
- Modify: `src/ui/SwapPanel.tsx`

**Step 1: Add slippage presets**

Presets:

- `0.5%` = 50 bps
- `1.0%` = 100 bps
- `3.0%` = 300 bps

Custom allowed range:

- `0` to `1000` bps

**Step 2: Add fee mode display**

V1 default:

- `FROM_INPUT`

Keep other fee modes hidden unless backend/product requires them.

**Step 3: Add expert warning**

If slippage exceeds `500` bps:

- Require confirmation before applying.

**Step 4: Commit**

```bash
git add src/ui/SettingsDialog.tsx src/app src/ui/SwapPanel.tsx
git commit -m "feat: add swap settings dialog"
```

---

## Task 13: E2E Test Scenarios

**Files:**
- Create: `e2e/swap-flow.spec.ts`
- Create: `e2e/mocks/routefi.ts`
- Create: `e2e/mocks/wallet.ts`

**Step 1: Mock RouteFi API**

Mock:

- Session success.
- Token list.
- Preview success.
- Final quote with approval.
- Final quote without approval.
- 429.
- No route.
- Preview expired.

**Step 2: Mock wallet provider**

Mock:

- `eth_requestAccounts`.
- `eth_chainId`.
- `wallet_switchEthereumChain`.
- `eth_sendTransaction`.
- Receipt polling response.

**Step 3: Add scenarios**

Scenarios:

- Exact input preview to ready swap.
- Approval then swap.
- Native token swap with non-zero `value`.
- Custom token import and selection.
- Custom token removal from Manage Tokens.
- Custom token selected but backend returns `NO_ROUTE`.
- Chain mismatch prompts switch.
- User rejects wallet prompt.
- 429 keeps old quote.
- Changing amount invalidates final quote.

**Step 4: Verify**

Run:

```bash
npm run test:e2e
```

Expected: all V1 scenarios pass.

**Step 5: Commit**

```bash
git add e2e
git commit -m "test: add swap flow e2e coverage"
```

---

## Task 14: Production Build and Performance Audit

**Files:**
- Modify: `vite.config.ts`
- Create: `docs/performance-budget.md`

**Step 1: Build production assets**

Run:

```bash
npm run build
```

Expected: `dist/` builds successfully.

**Step 2: Inspect asset sizes**

Record:

- Initial JS size.
- CSS size.
- Total static asset size.
- Largest chunk.

**Step 3: Enforce lazy boundaries**

Check that these are not in initial chunk:

- WalletConnect.
- Charts.
- Listings.
- Notifications.
- Liquidity.
- Records.

**Step 4: Browser verification**

Run:

```bash
npm run preview
```

Verify:

- Desktop layout.
- Mobile layout.
- Slow network still shows shell quickly.
- Swap flow works against mocked or staging backend.

**Step 5: Commit**

```bash
git add vite.config.ts docs/performance-budget.md
git commit -m "chore: document production performance budget"
```

---

## Task 15: Release Checklist

**Files:**
- Create: `docs/release-checklist-v1.md`

**Checklist:**

- `POST /v1/client-session` called on load.
- `X-RouteFi-Session` included when available.
- `GET /v1/tokens?chainId=...` cached by chain.
- Custom token metadata is stored locally by chain and can be removed by the user.
- Imported custom token trading remains gated by successful `/v1/swap-preview`.
- Amounts are strings in smallest units.
- No floating point math for amounts.
- Old quote is discarded on user intent change.
- Preview uses `previewQuoteId`.
- Final quote uses `routeSnapshotKey` when available.
- `approveTx` is submitted before `swapTx` when required.
- `swapTx.value` is preserved for native token input.
- Calldata is never modified.
- 429 has backoff.
- Expired quote refreshes.
- Wallet chain mismatch is handled.
- User rejection restores UI state.
- Production build passes.
- E2E tests pass.

**Commit:**

```bash
git add docs/release-checklist-v1.md
git commit -m "docs: add swap v1 release checklist"
```

---

## Acceptance Criteria

V1 is complete when:

- A user can connect an injected EVM wallet.
- A user can select supported chain and token pair.
- A user can import, select, and remove a custom EVM token by contract address.
- Imported custom tokens are clearly labeled and warned as user-imported.
- A user can enter an exact input amount.
- The app fetches preview quote with debounce and cancellation.
- The app fetches final quote using `previewQuoteId`.
- The app displays expected output, minimum output, route, warnings, and quote freshness.
- The app submits approve when needed.
- The app submits swap after approval or directly when no approval is needed.
- The app handles native token `value`.
- The app handles common backend and wallet errors.
- The app builds into static production files.
- Initial bundle stays within the V1 performance budget.

## Open Decisions Before Implementation

1. V1 default chain: BSC `56` or user-configurable by deployment env.
2. V1 exact-output: ship hidden data model only, or expose UI immediately.
3. WalletConnect: defer to V2 unless mobile wallet support is mandatory for launch.
4. Token logos: backend-provided URL field vs symbol fallback only.
5. Custom token metadata source: add backend metadata endpoint or read ERC-20 metadata through RPC.
6. Production API base URL and CORS domain.
