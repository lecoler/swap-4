# Solana Swap Integration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在当前项目预留的 Solana 生态目录中实现 Solana 代币兑换，并保持首屏 runtime 边界不被 Solana SDK、RPC、钱包和交易逻辑污染。

**Architecture:** Solana 业务独立放在 `src/ecosystems/solana/**`，使用独立 mint/token/wallet/quote/swap 类型，不复用 EVM 中带 `0x` 地址约束的模块。App Shell 仍只负责轻量探测和生态分发，确认进入 Solana 后才动态加载 `SolanaShell` 及 `@solana/*` SDK。Solana v1 复用参考项目 `D:/items/.tmp/musk-swap3.0` 中的 muskcloud 接口，不新增项目后端。

**Tech Stack:** Vite、Preact、TypeScript、`@solana/web3.js`、`@solana/spl-token`、muskcloud Solana quote/swap/token APIs、Vitest、Playwright。

---

## Status

待执行。

## Plan Review Fixes

- 计划中的“复用当前项目轻量 UI”不能直接复用 EVM `Token`、`QuoteSource`、`AmountBox` 里假定 EVM 地址的类型；实现时必须新增 Solana 自有类型，再在 UI props 层做最小适配。
- 参考项目中的 `REFERRAL_KEY` 是公开 referral/fee 派生地址，不是私钥；v1 仅记录在配置中，不默认启用 PDA 派生。实际执行优先复刻静态 `feeAccount` 映射。
- 参考项目 quote 阶段固定传 `platformFeeBps=100`，swap 阶段再传 `feeAccount`；这两步必须同时实现，否则手续费无法进入指定账户。
- Token2022 代币不支持当前 fee account 分支；若 input/output mint 任一 owner 是 Token2022 program，必须移除 `feeAccount` 且设置 `quoteResponse.platformFee = null`。
- 当前项目 `package.json` 尚无 Solana SDK；执行实现前需要新增依赖并更新 lockfile。
- 首屏 runtime 检查脚本需要补 Solana forbidden markers，确保 `@solana/web3.js`、`node.muskcloud.club/sol`、`solQuote`、`solSwap` 不进入 App 首屏 chunk。

## External Reference

参考项目路径：

- Solana 常量：`D:/items/.tmp/musk-swap3.0/apps/web/src/config/solana.ts`
- 钱包 Provider：`D:/items/.tmp/musk-swap3.0/apps/web/src/components/Solana/WalletProvider.tsx`
- 钱包按钮：`D:/items/.tmp/musk-swap3.0/apps/web/src/components/Solana/WalletButton.tsx`
- 询价：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useBestTrade.ts`
- 交易构造和 fee account：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useConfirmModalState.ts`
- SOL/wSOL 包装：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useWrapCallback.ts`
- 代币和余额：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useToken.ts`
- 风险：`D:/items/.tmp/musk-swap3.0/apps/web/src/components/AccessRisk/utils/fetchTokenRisk.ts`

## Data Contract

### Solana Constants

```ts
export const SOLANA_CHAIN_ID = -1;
export const SOL_MINT = 'So11111111111111111111111111111111111111111';
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const SOLANA_RPC_URL = 'https://node.muskcloud.club/sol';
export const SOLANA_QUOTE_URL = 'https://node.muskcloud.club/solQuote';
export const SOLANA_SWAP_URL = 'https://node.muskcloud.club/solSwap';
export const SOLANA_METADATA_BASE_URL = 'https://app.muskcloud.club';
export const SOLANA_EXPLORER_URL = 'https://solscan.io';
export const SOLANA_PLATFORM_FEE_BPS = 100;
export const SOLANA_REFERRAL_KEY = '3jsvUKwbUuXGKs2MSgZAojebEUBfBXKFJpUSkjTxqMiN';
export const SOLANA_TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
```

### Fee Account Mapping

```ts
export const SOLANA_FEE_ACCOUNTS_BY_MINT: Record<string, string> = {
  [WSOL_MINT]: '3SSMePURbA8cHp88kSz73JwzmuDKJd7aZGHSVtrGzJPy',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'B43ou6fkY34TYZki8GUk4QmZMTo7Rfx2Vug4P9ndeAjN',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: '7oPjmSosdUYQv8fKMYtBh6Agqzvi5f3owq8dSpZKFyqQ',
};
```

规则：

- `resolveSolanaFeeAccount(inputMint, outputMint)` 先查 `inputMint`，再查 `outputMint`，没有命中返回 `undefined`。
- quote 请求总是传 `platformFeeBps=100`。
- swap 请求只有在 fee account 命中且非 Token2022 时传 `feeAccount`。
- Token2022 命中时设置 `quoteResponse.platformFee = null`，避免 swap API 使用平台费账户。

### Solana Token Model

```ts
export interface SolanaToken {
  chainId: -1;
  mint: string;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  imported?: boolean;
  importedAt?: number;
}
```

规则：

- `mint` 必须是 Solana public key 字符串，不使用 EVM `Address` 类型。
- 原生 SOL 使用 `SOL_MINT` 表示 UI 选择和余额，报价/交易 API 需要时再替换为 `WSOL_MINT`。
- 常用代币内置 `SOL / USDT / USDC`。

### Quote Request

GET `https://node.muskcloud.club/solQuote` with:

```txt
inputMint=<WSOL or SPL mint>
outputMint=<WSOL or SPL mint>
amount=<raw amount>
platformFeeBps=100
slippageBps=<manual bps>
```

自动滑点时不传 `slippageBps`，改传：

```txt
dynamicSlippage=true
```

### Swap Request

POST `https://node.muskcloud.club/solSwap`:

```ts
{
  quoteResponse,
  userPublicKey: account,
  dynamicComputeUnitLimit: true,
  prioritizationFeeLamports: {
    priorityLevelWithMaxLamports: {
      maxLamports: 10000000,
      priorityLevel: 'medium' | 'high' | 'veryHigh'
    }
  },
  feeAccount?: string,
  dynamicSlippage?: true
}
```

返回：

```ts
{
  swapTransaction: string;
  simulationError?: {
    error: string;
    errorCode: string;
  };
}
```

## Task 1: Add Dependencies

**Files:**

- Modify: `package.json`
- Modify: `pnpm-lock.yaml`

**Steps:**

1. Run `pnpm add @solana/web3.js @solana/spl-token`.
2. Confirm dependencies are added to `dependencies`, not `devDependencies`.
3. Do not add `@jup-ag/wallet-adapter` in v1.
4. Run `pnpm run test:unit -- tests/unit/injected-network-probe.test.ts tests/unit/app-shell.test.tsx` if available, otherwise run `pnpm run test:unit -- tests/unit/app-shell.test.tsx`.

**Acceptance:**

- Lockfile updates cleanly.
- Existing app shell tests still pass.

## Task 2: Add Solana Domain Config And Pure Helpers

**Files:**

- Create: `src/ecosystems/solana/domains/config.ts`
- Create: `src/ecosystems/solana/domains/types.ts`
- Create: `src/ecosystems/solana/domains/address.ts`
- Create: `src/ecosystems/solana/domains/fee.ts`
- Test: `tests/unit/solana-fee.test.ts`
- Test: `tests/unit/solana-address.test.ts`

**Implementation:**

- `config.ts` exports constants from the Data Contract.
- `types.ts` exports `SolanaToken`, `SolanaQuoteResponse`, `SolanaTrade`, `SolanaPriorityLevel`.
- `address.ts` exports:
  - `isValidSolanaAddress(address: string): boolean`
  - `normalizeSolanaAddress(address: string): string | undefined`
  - `isNativeSolanaMint(mint?: string): boolean`
  - `toQuoteMint(mint: string): string`
- `fee.ts` exports:
  - `resolveSolanaFeeAccount(inputMint: string, outputMint: string): string | undefined`
  - `cloneQuoteWithoutPlatformFeeForToken2022<T extends { platformFee?: unknown }>(quote: T): T`

**Tests:**

- Valid public keys pass and invalid strings fail.
- `SOL_MINT` maps to `WSOL_MINT` for quote.
- `resolveSolanaFeeAccount(WSOL, unknown)` returns WSOL fee account.
- `resolveSolanaFeeAccount(unknown, USDT)` returns USDT fee account.
- Unknown pair returns `undefined`.

## Task 3: Add Solana Wallet Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/wallet.ts`
- Test: `tests/unit/solana-wallet.test.ts`

**Implementation:**

- Detect providers in priority order:
  - `window.phantom?.solana`
  - `window.solana`
  - `window.backpack`
  - `window.solflare`
- Export:
  - `getInjectedSolanaProvider(win?: Window): SolanaInjectedProvider | undefined`
  - `getSolanaProviderLabel(provider, source): string`
  - `connectSolanaWallet(provider): Promise<{ address: string; publicKey: PublicKey }>`
  - `disconnectSolanaWallet(provider): Promise<void>`
  - `sendSolanaTransaction(provider, connection, transaction): Promise<string>`
- `sendSolanaTransaction` priority:
  - If provider has `signAndSendTransaction`, use it.
  - Else if provider has `signTransaction`, send via `connection.sendRawTransaction`.
  - Throw user-facing error if neither exists.

**Tests:**

- Provider priority is deterministic.
- Phantom/Backpack/Solflare labels resolve correctly.
- connect returns base58 address.
- send path chooses `signAndSendTransaction` before `signTransaction`.

## Task 4: Add Solana Client, Tokens, Metadata, And Balances

**Files:**

- Create: `src/ecosystems/solana/domains/client.ts`
- Create: `src/ecosystems/solana/domains/tokens.ts`
- Create: `src/ecosystems/solana/domains/balances.ts`
- Test: `tests/unit/solana-tokens.test.ts`
- Test: `tests/unit/solana-balances.test.ts`

**Implementation:**

- `client.ts` exports `createSolanaConnection(endpoint = SOLANA_RPC_URL)`.
- `tokens.ts` exports:
  - `getSolanaCommonTokens()`
  - `findSolanaCommonToken(mint)`
  - `fetchSolanaTokenMetadata(mint, fetcher = fetch)`
  - `mergeSolanaTokens(base, imported)`
- Metadata endpoint: `GET ${SOLANA_METADATA_BASE_URL}/api/getSolanaToken?address=${mint}`.
- `balances.ts` exports:
  - `readSolanaNativeBalance(connection, publicKey)`
  - `readSolanaTokenBalances(connection, publicKey, tokens)`
  - `formatSolanaUnits(raw, decimals)`

**Tests:**

- Common tokens include SOL/USDT/USDC.
- Metadata response maps `address/logoURI` to `mint/logoUrl`.
- Native balance returns raw lamports as string.
- SPL balance handles existing ATA.
- SPL balance returns `0` when ATA missing and fallback scan finds nothing.

## Task 5: Add Solana Quote Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/quote.ts`
- Test: `tests/unit/solana-quote.test.ts`

**Implementation:**

- Export:
  - `buildSolanaQuoteUrl(request): string`
  - `fetchSolanaQuote(request, options): Promise<SolanaTrade>`
- Request fields:
  - `inputMint`
  - `outputMint`
  - `rawAmount`
  - `slippageBps`
  - `dynamicSlippage`
  - `inputToken`
  - `outputToken`
- `SOL_MINT` must be replaced by `WSOL_MINT` in the URL.
- Quote response maps to:
  - `inputAmount`
  - `outputAmount`
  - `minimumAmount`
  - `priceImpactPct`
  - `swapUsdValue`
  - `routePlan`
  - `quoteResponse`

**Tests:**

- URL includes `platformFeeBps=100`.
- Manual slippage includes `slippageBps`.
- Dynamic slippage includes `dynamicSlippage=true` and omits `slippageBps`.
- Quote error throws a normalized error.
- SOL input/output are converted to WSOL for API while UI tokens remain SOL.

## Task 6: Add Solana Swap Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/swap.ts`
- Test: `tests/unit/solana-swap.test.ts`

**Implementation:**

- Export:
  - `isSolanaToken2022(connection, inputMint, outputMint): Promise<boolean>`
  - `buildSolanaSwapBody(params): Record<string, unknown>`
  - `executeSolanaSwap(params): Promise<string>`
- `buildSolanaSwapBody` must:
  - Include `dynamicComputeUnitLimit: true`.
  - Include priority fee `{ maxLamports: 10000000, priorityLevel }`.
  - Include `dynamicSlippage: true` when enabled.
  - Include `feeAccount` only when resolved and not Token2022.
  - Clone quote response before setting `platformFee = null`.
- `executeSolanaSwap`:
  - POSTs to `SOLANA_SWAP_URL`.
  - Throws on `simulationError`.
  - Deserializes `swapTransaction` with `VersionedTransaction.deserialize(Buffer.from(value, 'base64'))`.
  - Sends through `sendSolanaTransaction`.

**Tests:**

- Fee account selection uses input priority.
- Token2022 branch removes platform fee.
- Priority fee body matches reference project.
- Simulation error becomes user-facing error.
- Versioned transaction is passed to wallet send function.

## Task 7: Add SOL/wSOL Wrap Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/wrap.ts`
- Test: `tests/unit/solana-wrap.test.ts`

**Implementation:**

- Export:
  - `createWrapSolTransaction(connection, owner, lamports)`
  - `createUnwrapSolTransaction(owner)`
  - `isSolanaWrapPair(inputMint, outputMint)`
- Wrap:
  - Compute WSOL ATA with `getAssociatedTokenAddress`.
  - If ATA missing, add `createAssociatedTokenAccountInstruction`.
  - Add `SystemProgram.transfer`.
  - Add `createSyncNativeInstruction`.
- Unwrap:
  - Only supports closing the full WSOL ATA.
  - Add `createCloseAccountInstruction`.

**Tests:**

- SOL -> WSOL pair is detected.
- WSOL -> SOL pair is detected.
- Wrap with missing ATA includes create ATA before transfer and sync.
- Unwrap creates close account instruction.

## Task 8: Add Solana Risk Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/risk.ts`
- Test: `tests/unit/solana-risk.test.ts`

**Implementation:**

- Export `fetchSolanaTokenRisk(mint, fetcher = fetch)`.
- First call `https://api.rugcheck.xyz/v1/tokens/${mint}/report`.
- If response contains `error` or fetch fails, fallback to `https://app.muskcloud.club/swap/tokenSolanaSecurity2?contractAddresses=${mint}`.
- Normalize:
  - `risks: { level: 'danger' | 'warn'; name: string; value: string }[]`
  - `totalHolders`
  - `transferFee.current`
  - `transferFee.next`
  - `transferFee.nextBlock`
  - `transferFee.showNext`

**Tests:**

- RugCheck success maps risk payload.
- RugCheck failure falls back to muskcloud.
- Transfer fee config is normalized.

## Task 9: Add SolanaShell And Swap UI

**Files:**

- Create: `src/ecosystems/solana/SolanaShell.tsx`
- Create: `src/ecosystems/solana/pages/SolanaSwapPage.tsx`
- Create: `src/ecosystems/solana/components/SolanaSwapPanel.tsx`
- Create: `src/ecosystems/solana/components/SolanaTokenSelector.tsx`
- Create: `src/ecosystems/solana/components/SolanaTradeDetails.tsx`
- Create: `src/ecosystems/solana/components/SolanaSettingsDialog.tsx`
- Create: `src/ecosystems/solana/solana.css`
- Test: `tests/unit/solana-shell.test.tsx`
- Test: `tests/unit/solana-swap-panel.test.tsx`

**Implementation:**

- `SolanaShell`:
  - Creates connection.
  - Detects provider.
  - Holds wallet/account state.
  - Renders app brand shell and Solana swap page.
  - Imports `solana.css` inside Solana runtime only.
- `SolanaSwapPage`:
  - Defaults to `SOL -> USDT`.
  - Maintains pay/receive amount, selected tokens, balances, quote, quote loading/error, swap status.
  - Debounces quote after positive input.
  - Uses direct wrap runtime for SOL/wSOL pair.
  - Uses muskcloud quote/swap for all other pairs.
- UI:
  - Follow current app primitives and CSS tokens.
  - Do not copy Pancake styled-components.
  - Avoid route-level marketing page; first screen is usable swap.

**Tests:**

- Disconnected wallet shows connect action.
- Connected wallet shows shortened address and disconnect action.
- Input amount triggers quote loading state.
- Quote error appears on primary button or error banner.
- Insufficient balance disables submit.

## Task 10: Wire AppShell To SolanaShell

**Files:**

- Modify: `src/app/layout/AppShell.tsx`
- Modify: `src/app/layout/NetworkKindDialog.tsx` if needed for copy only
- Test: `tests/unit/app-shell.test.tsx`

**Implementation:**

- Replace `loadSolanaUnsupportedState()` with `loadSolanaShell()`.
- Keep `SolanaUnsupportedState` available as a catch fallback if dynamic import fails.
- Do not statically import any `src/ecosystems/solana/**` runtime from app shell.
- Ensure choosing Solana stores `networkKind = solana` and renders Solana runtime.

**Tests:**

- Solana-only provider renders SolanaShell after dynamic load.
- EVM-only path still renders EvmShell.
- Both wallets still show chooser when no stored kind exists.
- Choosing Solana does not trigger EVM shell import.

## Task 11: Add Runtime Boundary Checks

**Files:**

- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Test: existing `pnpm run check:first-screen-runtime`

**Implementation:**

- Add forbidden App chunk markers:
  - `@solana/web3.js`
  - `node.muskcloud.club/sol`
  - `solQuote`
  - `solSwap`
  - `getSolanaToken`
  - `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`
- Allow these markers only in Solana chunks.
- Add source scan guard so `src/app/**` cannot statically import `src/ecosystems/solana/**`, except dynamic import in `AppShell`.

**Acceptance:**

- `pnpm run check:first-screen-runtime` passes.
- If a future static Solana import leaks into App chunk, the check fails.

## Task 12: Add E2E Coverage

**Files:**

- Create: `e2e/solana-swap.spec.ts`
- Create or extend: `e2e/mocks/solana-wallet.ts`
- Extend: `playwright.config.ts` only if needed

**Implementation:**

- Inject mock Solana provider before page load.
- Mock:
  - `GET https://node.muskcloud.club/solQuote*`
  - `POST https://node.muskcloud.club/solSwap`
  - RPC calls needed for balances and Token2022 detection.
- Happy path:
  - Solana wallet detected.
  - Connect wallet.
  - Enter amount.
  - Quote returns output.
  - Submit swap.
  - Verify `platformFeeBps=100` in quote URL.
  - Verify swap POST contains expected `feeAccount`.

**Acceptance:**

- `pnpm run test:e2e -- e2e/solana-swap.spec.ts` passes in mock mode.

## Task 13: Update Documentation

**Files:**

- Modify: `docs/plans/README.md`
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/ecosystem-runtime-boundary.md`
- Optional: `docs/todo.md`

**Implementation:**

- `docs/project-status.md`:
  - Record Solana Swap v1 status after implementation.
  - Note Solana liquidity is not implemented.
  - Note Solana uses muskcloud quote/swap endpoints.
- `docs/frontend-reuse-guide.md`:
  - Update `src/ecosystems/solana/**` from placeholder to independent Solana swap runtime.
  - Record no EVM domain type reuse for Solana mint/token/quote/wallet.
- `docs/ecosystem-runtime-boundary.md`:
  - Update Solana section to describe dynamic SolanaShell.
  - Record SDK/API forbidden markers in first-screen chunk.
- `docs/plans/README.md`:
  - Move this plan from current pending to completed only after implementation and verification.

## Final Verification

Run:

```bash
pnpm run test:unit
pnpm run build
pnpm run check:first-screen-runtime
```

If dependencies and time allow, also run:

```bash
pnpm run test:e2e -- e2e/solana-swap.spec.ts
```

Expected:

- Unit tests pass.
- Build passes.
- Runtime boundary check confirms Solana SDK and muskcloud Solana endpoints do not enter App first-screen chunk.
- E2E mock validates Solana swap fee parameters.

## Final Acceptance Checklist

- Solana-only wallet environment no longer shows “Solana is not supported yet”; it opens Solana swap.
- EVM path behavior is unchanged.
- Solana SDK is loaded only through Solana runtime chunk.
- Quote request includes `platformFeeBps=100`.
- Swap request includes correct static `feeAccount` for WSOL/USDT/USDC when applicable.
- Token2022 branch clears platform fee and omits fee account.
- SOL/wSOL direct wrap and 100% unwrap work without muskcloud quote.
- Unknown Solana token metadata is fetched from `getSolanaToken`.
- Solana risk uses RugCheck first and muskcloud fallback.
- `REFERRAL_KEY` is recorded as public referral config, not treated as a secret.
- No Solana liquidity UI or adapter is added in v1.
