# W Native Wrap/Unwrap Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将原生主币与该链 wrapped native 之间的直接兑换从 RouteFi Onchain 中抽离，改为前端本地构造标准 WETH9 `deposit()` / `withdraw(uint256)` 交易。

**Architecture:** 新增链级 `wrappedNative` 配置和 `native-wrap` QuoteSource，优先拦截 `native <-> wrappedNative` 交易对，返回 1:1 报价并跳过 RouteFi `QuoteEngine`。提交阶段新增独立 final quote builder，构造单笔 wrapper 合约交易，不需要 approve，不进入 `SwapExecutor`，继续复用现有 gas 档位、钱包交易、交易提示和历史记录。

**Tech Stack:** Preact、TypeScript、Viem、Vitest、Playwright、现有 `QuoteSource` registry、`FinalQuote`、`submitSwapTx`、`TxToast`、`TradeHistoryDialog`。

**Status:** 已执行。当前已按链级 `wrappedNative` 配置接入 `native-wrap` QuoteSource 和 WETH9 `deposit()` / `withdraw(uint256)` 单笔交易，BSC 支持 BNB/WBNB，Ethereum/Base 支持 ETH/WETH；提交按钮固定显示 `Swap`。

---

## 背景与边界

- 用户说的 `warp/unwarp` 按链上通用术语实现为 `wrap/unwrap`。
- BSC 示例是 `BNB <-> WBNB`，但实现不能写死 BNB/WBNB，必须按链配置支持 `ETH <-> WETH` 等。
- 不靠 token symbol 猜 wrapper 地址，只信任链配置里的 `wrappedNative`。
- 只支持标准 WETH9 接口：
  - `deposit() payable`
  - `withdraw(uint256 wad)`
- 如果某条链没有配置 `wrappedNative`，`native-wrap` QuoteSource 必须返回不支持，让后续 QuoteSource 自行判断。
- RouteFi 文档中的 `ZERO_ADDRESS -> WBNB` 规范化只用于 base token 判断；wrap/unwrap 检测必须保留原生币和 wrapped native 的差异。
- wrap/unwrap 固定 1:1，不适用滑点、价格影响、DEX 路径或 RouteFi 协议图标。

## 目标交互

| 用户选择 | 询价源 | 交易 | 授权 | 按钮建议 |
| --- | --- | --- | --- | --- |
| `BNB -> WBNB` | `native-wrap` | `WBNB.deposit()`，`value=amount` | 不需要 | `Swap` |
| `WBNB -> BNB` | `native-wrap` | `WBNB.withdraw(amount)`，`value=0` | 不需要 | `Swap` |
| `ETH -> WETH` | `native-wrap`，前提是链配置有 WETH | `WETH.deposit()` | 不需要 | `Swap` |
| `WETH -> ETH` | `native-wrap`，前提是链配置有 WETH | `WETH.withdraw(amount)` | 不需要 | `Swap` |
| `BNB -> USDT` | 现有 RouteFi / 内盘逻辑 | 不变 | 视路径而定 | 不变 |

---

## Task 0: 开发前准备

**Files:**
- Read: `docs/project-status.md`
- Read: `docs/frontend-reuse-guide.md`
- Read: `docs/routefi-onchain-integration.md`
- Read: `docs/todo.md`

**Step 1: 确认工作区状态**

Run:

```bash
git status --short --branch
```

Expected: 明确当前是否已有未提交变更。若仍有复制按钮、RouteFi docs 或审计修复未提交，先按模块提交或新建干净 worktree。

**Step 2: 创建功能分支**

Run:

```bash
git switch -c feat/native-wrap-unwrap
```

Expected: 位于 `feat/native-wrap-unwrap`。

**Step 3: Commit checkpoint**

如果只是切分 worktree 且无代码变更，不需要提交。后续每个 Task 完成后按计划提交。

---

## Task 1: 链级 wrapped native 配置与识别工具

**Files:**
- Modify: `src/config/chains.ts`
- Create: `src/tokens/wrapped-native.ts`
- Create: `src/tests/wrapped-native.test.ts`

**Step 1: 写失败测试**

Create `src/tests/wrapped-native.test.ts`:

```ts
import { ZERO_ADDRESS } from '../config/chains';
import { getNativeWrapPair, getWrappedNative } from '../tokens/wrapped-native';

const bnb = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 } as const;
const wbnb = { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', decimals: 18 } as const;
const eth = { chainId: 1, address: ZERO_ADDRESS, symbol: 'ETH', decimals: 18 } as const;
const weth = { chainId: 1, address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', symbol: 'WETH', decimals: 18 } as const;

describe('wrapped native config', () => {
  it('exposes configured wrapped native by chain', () => {
    expect(getWrappedNative(56)?.symbol).toBe('WBNB');
    expect(getWrappedNative(1)?.symbol).toBe('WETH');
  });

  it('detects native to wrapped direction without hardcoding BNB', () => {
    expect(getNativeWrapPair(56, bnb, wbnb)?.direction).toBe('wrap');
    expect(getNativeWrapPair(1, eth, weth)?.direction).toBe('wrap');
  });

  it('detects wrapped to native direction', () => {
    expect(getNativeWrapPair(56, wbnb, bnb)?.direction).toBe('unwrap');
    expect(getNativeWrapPair(1, weth, eth)?.direction).toBe('unwrap');
  });

  it('does not match unrelated pairs', () => {
    const usdt = { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', decimals: 18 } as const;
    expect(getNativeWrapPair(56, bnb, usdt)).toBeUndefined();
    expect(getNativeWrapPair(56, usdt, wbnb)).toBeUndefined();
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/wrapped-native.test.ts
```

Expected: FAIL because `src/tokens/wrapped-native.ts` does not exist.

**Step 3: Implement chain config**

Modify `src/config/chains.ts`:

```ts
export interface WrappedNativeConfig {
  symbol: string;
  address: `0x${string}`;
  decimals: number;
  standard: 'weth9';
}

export interface AppChain {
  // existing fields...
  wrappedNative?: WrappedNativeConfig;
}
```

Add known wrappers:

```ts
// Ethereum mainnet WETH9.
wrappedNative: {
  symbol: 'WETH',
  address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  decimals: 18,
  standard: 'weth9',
},
```

```ts
// BNB Chain WBNB.
wrappedNative: {
  symbol: 'WBNB',
  address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  decimals: 18,
  standard: 'weth9',
},
```

For Base, only enable after verifying the WETH address; if added, use the official Base WETH address and add tests. For XLayer, leave undefined until WOKB is confirmed.

**Step 4: Implement helper**

Create `src/tokens/wrapped-native.ts`:

```ts
import { getChain, ZERO_ADDRESS } from '../config/chains';
import type { Token } from '../routefi/types';

export type NativeWrapDirection = 'wrap' | 'unwrap';

export interface NativeWrapPair {
  direction: NativeWrapDirection;
  nativeSymbol: string;
  wrappedSymbol: string;
  wrappedAddress: `0x${string}`;
  decimals: number;
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function getWrappedNative(chainId: number) {
  return getChain(chainId).wrappedNative;
}

export function getNativeWrapPair(chainId: number, tokenIn: Pick<Token, 'address'>, tokenOut: Pick<Token, 'address'>): NativeWrapPair | undefined {
  const chain = getChain(chainId);
  const wrapped = chain.wrappedNative;
  if (!wrapped) return undefined;

  const inputIsNative = sameAddress(tokenIn.address, ZERO_ADDRESS);
  const outputIsNative = sameAddress(tokenOut.address, ZERO_ADDRESS);
  const inputIsWrapped = sameAddress(tokenIn.address, wrapped.address);
  const outputIsWrapped = sameAddress(tokenOut.address, wrapped.address);

  // wrap/unwrap 必须在 ZERO_ADDRESS 和链级 wrapped native 之间精确匹配，不能按 symbol 猜。
  if (inputIsNative && outputIsWrapped) {
    return { direction: 'wrap', nativeSymbol: chain.nativeCurrency.symbol, wrappedSymbol: wrapped.symbol, wrappedAddress: wrapped.address, decimals: wrapped.decimals };
  }
  if (inputIsWrapped && outputIsNative) {
    return { direction: 'unwrap', nativeSymbol: chain.nativeCurrency.symbol, wrappedSymbol: wrapped.symbol, wrappedAddress: wrapped.address, decimals: wrapped.decimals };
  }
  return undefined;
}
```

**Step 5: Run test**

Run:

```bash
pnpm run test:unit -- src/tests/wrapped-native.test.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/config/chains.ts src/tokens/wrapped-native.ts src/tests/wrapped-native.test.ts
git commit -m "feat: add wrapped native pair detection"
```

---

## Task 2: NativeWrap QuoteSource

**Files:**
- Modify: `src/quotes/quote-source.ts`
- Create: `src/quotes/native-wrap/native-wrap-quote-source.ts`
- Modify: `src/quotes/default-quote-source-registry.ts`
- Create: `src/tests/native-wrap-quote-source.test.ts`
- Modify: `src/tests/quote-source-registry.test.ts`

**Step 1: Add failing quote source tests**

Create `src/tests/native-wrap-quote-source.test.ts`:

```ts
import { ZERO_ADDRESS } from '../config/chains';
import { NativeWrapQuoteSource } from '../quotes/native-wrap/native-wrap-quote-source';

const wbnb = { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', decimals: 18 } as const;
const bnb = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 } as const;

describe('NativeWrapQuoteSource', () => {
  it('quotes BNB to WBNB as 1:1 exact input without RouteFi', async () => {
    const source = new NativeWrapQuoteSource();
    const result = await source.quote(
      { chainId: 56, inputToken: bnb, outputToken: wbnb, payAmount: '1.5', receiveAmount: '', quoteSide: 'exactIn', slippageBps: 100 },
      { requestKey: 'wrap-1' },
    );

    expect(result.sourceId).toBe('native-wrap');
    expect(result.inputAmount).toBe('1500000000000000000');
    expect(result.outputAmount).toBe('1500000000000000000');
    expect(result.preview?.expectedAmountOut).toBe('1500000000000000000');
    expect(result.preview?.amountOutMin).toBe('1500000000000000000');
    expect(result.routeLabel).toBe('Wrap BNB');
  });

  it('quotes WBNB to BNB as 1:1 exact output', async () => {
    const source = new NativeWrapQuoteSource();
    const result = await source.quote(
      { chainId: 56, inputToken: wbnb, outputToken: bnb, payAmount: '', receiveAmount: '2', quoteSide: 'exactOut', slippageBps: 100 },
      { requestKey: 'unwrap-1' },
    );

    expect(result.inputAmount).toBe('2000000000000000000');
    expect(result.outputAmount).toBe('2000000000000000000');
    expect(result.preview?.maxAmountIn).toBe('2000000000000000000');
    expect(result.routeLabel).toBe('Unwrap WBNB');
  });
});
```

**Step 2: Run failing tests**

Run:

```bash
pnpm run test:unit -- src/tests/native-wrap-quote-source.test.ts
```

Expected: FAIL because quote source does not exist and `QuoteSourceId` does not include `native-wrap`.

**Step 3: Extend QuoteSourceId**

Modify `src/quotes/quote-source.ts`:

```ts
export type QuoteSourceId = 'native-wrap' | 'routefi' | 'fourmeme' | 'flap';
```

**Step 4: Implement quote source**

Create `src/quotes/native-wrap/native-wrap-quote-source.ts`.

Implementation requirements:

- `id = 'native-wrap'`
- `priority = 1000`
- `supports(context)` returns true only for configured `native <-> wrappedNative`
- exact input amount comes from `payAmount`
- exact output amount comes from `receiveAmount`
- `inputAmount === outputAmount`
- `minReceiveAmount === outputAmount`
- `maxPayAmount === inputAmount`
- `preview.route.path = [tokenIn.address, tokenOut.address]`
- `preview.route.protocols` should be empty or undefined; this is not a DEX route.
- `raw` should include `{ direction, wrappedAddress }` for final quote builder.

**Step 5: Register before other sources**

Modify `src/quotes/default-quote-source-registry.ts`:

```ts
import { NativeWrapQuoteSource } from './native-wrap/native-wrap-quote-source';

export function createDefaultQuoteSourceRegistry() {
  return createQuoteSourceRegistry([
    () => new NativeWrapQuoteSource(),
    // existing FourMeme / Flap / RouteFi sources...
  ]);
}
```

**Step 6: Add registry priority test**

Modify `src/tests/quote-source-registry.test.ts` to assert `native-wrap` wins for BNB/WBNB and RouteFi is not selected.

Run:

```bash
pnpm run test:unit -- src/tests/native-wrap-quote-source.test.ts src/tests/quote-source-registry.test.ts
```

Expected: PASS.

**Step 7: Commit**

```bash
git add src/quotes/quote-source.ts src/quotes/native-wrap src/quotes/default-quote-source-registry.ts src/tests/native-wrap-quote-source.test.ts src/tests/quote-source-registry.test.ts
git commit -m "feat: quote native wrap pairs locally"
```

---

## Task 3: NativeWrap final quote builder

**Files:**
- Create: `src/quotes/native-wrap/native-wrap-final-quote.ts`
- Create: `src/tests/native-wrap-final-quote.test.ts`

**Step 1: Write failing final quote tests**

Create `src/tests/native-wrap-final-quote.test.ts`:

```ts
import { decodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../config/chains';
import { WETH9_ABI, buildNativeWrapFinalQuote } from '../quotes/native-wrap/native-wrap-final-quote';

const account = '0x1111111111111111111111111111111111111111' as const;
const bnb = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 } as const;
const wbnb = { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', decimals: 18 } as const;

describe('buildNativeWrapFinalQuote', () => {
  it('builds WBNB deposit transaction for BNB wrap', async () => {
    const finalQuote = await buildNativeWrapFinalQuote({
      chainId: 56,
      inputToken: bnb,
      outputToken: wbnb,
      inputAmount: '1000000000000000000',
      account,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.approveTx).toBeUndefined();
    expect(finalQuote.swapTx.to.toLowerCase()).toBe(wbnb.address.toLowerCase());
    expect(finalQuote.swapTx.value).toBe('1000000000000000000');
    expect(decodeFunctionData({ abi: WETH9_ABI, data: finalQuote.swapTx.data }).functionName).toBe('deposit');
  });

  it('builds WBNB withdraw transaction for unwrap', async () => {
    const finalQuote = await buildNativeWrapFinalQuote({
      chainId: 56,
      inputToken: wbnb,
      outputToken: bnb,
      inputAmount: '2500000000000000000',
      account,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.value).toBe('0');
    const decoded = decodeFunctionData({ abi: WETH9_ABI, data: finalQuote.swapTx.data });
    expect(decoded.functionName).toBe('withdraw');
    expect(decoded.args?.[0]).toBe(2500000000000000000n);
  });
});
```

**Step 2: Run failing tests**

Run:

```bash
pnpm run test:unit -- src/tests/native-wrap-final-quote.test.ts
```

Expected: FAIL because builder does not exist.

**Step 3: Implement final quote builder**

Create `src/quotes/native-wrap/native-wrap-final-quote.ts`.

Implementation requirements:

- Export `WETH9_ABI`.
- Use `encodeFunctionData` from `viem`.
- Validate `getNativeWrapPair(...)`; throw unsupported if not matched.
- For `wrap`: `swapTx.value = inputAmount`, `functionName = 'deposit'`.
- For `unwrap`: `swapTx.value = '0'`, `functionName = 'withdraw'`, args `[BigInt(inputAmount)]`.
- `finalQuoteId` can be unique: `native-wrap-${chainId}-${direction}-${Date.now()}`.
- Add succinct Simplified Chinese comments before the wrap/unwrap transaction construction.

**Step 4: Run tests**

Run:

```bash
pnpm run test:unit -- src/tests/native-wrap-final-quote.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/quotes/native-wrap/native-wrap-final-quote.ts src/tests/native-wrap-final-quote.test.ts
git commit -m "feat: build native wrap transactions"
```

---

## Task 4: SwapPage final quote dispatch

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/tests/swap-page.test.tsx`

**Step 1: Write failing SwapPage test**

Modify `src/tests/swap-page.test.tsx`:

- Mock `buildNativeWrapFinalQuote`.
- Prepare a `QuoteResult` with `sourceId: 'native-wrap'`.
- Click submit.
- Assert `buildNativeWrapFinalQuote` is called.
- Assert `buildRouteFiOnchainFinalQuote` is not called.
- Assert `submitSwapTx` receives the returned final quote.

**Step 2: Run failing test**

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: FAIL because SwapPage only dispatches `routefi` vs internal final quote builders.

**Step 3: Implement source dispatch helper**

In `src/pages/swap/SwapPage.tsx`, replace the current ternary source dispatch with a small helper inside `submit` or a local function:

```ts
if (refreshed.quoteResult.sourceId === 'native-wrap') {
  nextFinal = await import('../../quotes/native-wrap/native-wrap-final-quote').then((module) =>
    module.buildNativeWrapFinalQuote({
      chainId,
      inputToken: tokenIn as Token,
      outputToken: tokenOut as Token,
      inputAmount: refreshed.quoteResult?.inputAmount ?? '0',
      account: activeWallet.account,
    }),
  );
} else if (refreshed.quoteResult.sourceId === 'routefi') {
  // existing RouteFi builder
} else {
  // existing internal builder
}
```

Keep `native-wrap` out of the proactive approval effect because it never needs approval.

**Step 4: Run tests**

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx src/tests/native-wrap-final-quote.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "feat: submit native wrap quotes"
```

---

## Task 5: UI 文案、交易提示与历史记录

**Files:**
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Modify: `src/swap/submit-state.ts`
- Modify: `src/components/SwapPanel.tsx`
- Modify: `src/history/trade-history.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/submit-state.test.ts`
- Test: `src/tests/trade-history-dialog.test.tsx`

**Step 1: Write failing submit text tests**

Modify `src/tests/submit-state.test.ts` to cover override text:

```ts
it('uses native wrap submit text when provided', () => {
  expect(resolveSubmitState({
    // existing required fields...
    status: 'previewReady',
    payAmount: '1',
    tokenIn: bnb,
    tokenOut: wbnb,
    text: { ...baseText, submit: 'Swap' },
  }).text).toBe('Swap');
});
```

**Step 2: Add i18n keys**

Add:

- `swap.submitWrap`: `包装 {{symbol}}`
- `swap.submitUnwrap`: `解包 {{symbol}}`
- `txToast.wrapTitle`: `包装交易`
- `txToast.unwrapTitle`: `解包交易`
- `history.wrapFallback`: `包装`
- `history.unwrapFallback`: `解包`

Add matching Traditional Chinese and English strings.

**Step 3: Compute submit text in SwapPage**

In `SwapPage`, derive text from `quoteResult.sourceId === 'native-wrap'` and raw direction:

- wrap: `t('swap.submitWrap', { symbol: tokenIn.symbol })`
- unwrap: `t('swap.submitUnwrap', { symbol: tokenIn.symbol })`

Pass it to `SwapPanel` by replacing the default `submit` text input, or by adding a narrow prop if cleaner.

**Step 4: History type**

Modify `src/history/trade-history.ts`:

```ts
export type TxHistoryType =
  | 'swap'
  | 'wrap'
  | 'unwrap'
  // existing...
```

`recordSubmittedTrade` in `SwapPage` should set:

- `type: 'wrap'` for native -> wrapped
- `type: 'unwrap'` for wrapped -> native
- title/description should not say RouteFi

**Step 5: Run tests**

Run:

```bash
pnpm run test:unit -- src/tests/submit-state.test.ts src/tests/trade-history-dialog.test.tsx src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/i18n src/swap/submit-state.ts src/components/SwapPanel.tsx src/history/trade-history.ts src/pages/swap/SwapPage.tsx src/tests/submit-state.test.ts src/tests/trade-history-dialog.test.tsx src/tests/swap-page.test.tsx
git commit -m "feat: label native wrap transactions"
```

---

## Task 6: QuoteDetails 轻量展示

**Files:**
- Modify: `src/components/QuoteDetails.tsx`
- Test: `src/tests/quote-details.test.tsx`

**Step 1: Write failing test**

Add a test asserting native wrap details:

- price row shows `1 BNB = 1 WBNB` or equivalent 1:1 rate.
- limit row does not show misleading slippage impact.
- route shows `BNB -> WBNB`.
- no DEX icon/protocol badge is shown.

**Step 2: Implement minimal details**

Keep current `formatQuoteRatePrice` path if it already renders 1:1 correctly. Only add special handling if tests show misleading output.

Rules:

- `preview.route.path` remains `[native, wrapped]`.
- `preview.route.protocols` should be absent for native wrap.
- `ProtocolSummary` should not render DEX type.
- Slippage row can remain visible for consistency, but final quote ignores it. If this confuses users, add `swap.noProtocolFeeGasOnly` row in a later UI task; do not overbuild now.

**Step 3: Run tests**

Run:

```bash
pnpm run test:unit -- src/tests/quote-details.test.tsx
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/components/QuoteDetails.tsx src/tests/quote-details.test.tsx
git commit -m "feat: show native wrap quote details"
```

---

## Task 7: E2E coverage

**Files:**
- Modify: `e2e/mocks/routefi.ts`
- Create or Modify: `e2e/native-wrap.spec.ts`

**Step 1: Add failing E2E**

Create `e2e/native-wrap.spec.ts`:

- Select BNB as pay token.
- Select WBNB as receive token.
- Enter amount.
- Assert quote appears without RouteFi JSON-RPC quote mock being required.
- Assert button text is `Swap`.
- Submit with mocked wallet.
- Assert transaction `to` is WBNB and data starts with `0xd0e30db0`.

Add second case for WBNB -> BNB:

- button text `Swap`
- data decodes as `withdraw(uint256)`
- value is `0`.

**Step 2: Run failing E2E**

Run:

```bash
pnpm exec playwright test e2e/native-wrap.spec.ts
```

Expected: FAIL before implementation or until selectors/mocks are complete.

**Step 3: Complete mocks**

Ensure E2E wallet mock can capture and assert native wrap tx. Do not route these tests through `mockRouteFi` quote responses.

**Step 4: Run E2E**

Run:

```bash
pnpm exec playwright test e2e/native-wrap.spec.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add e2e/native-wrap.spec.ts e2e/mocks/routefi.ts
git commit -m "test: cover native wrap flow"
```

---

## Task 8: Docs and performance budget

**Files:**
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/todo.md`
- Modify if build output changes: `docs/performance-budget.md`

**Step 1: Update RouteFi docs**

In `docs/routefi-onchain-integration.md`, add a section:

```md
## Native / Wrapped Native 直连交易

`native <-> wrappedNative` 不走 RouteFi `QuoteEngine` / `SwapExecutor`。前端按链级 `wrappedNative` 配置拦截并构造标准 WETH9 `deposit()` / `withdraw(uint256)` 交易。
```

**Step 2: Update reuse guide**

In `docs/frontend-reuse-guide.md`, add entries for:

- `getNativeWrapPair`
- `NativeWrapQuoteSource`
- `buildNativeWrapFinalQuote`

**Step 3: Update project status and plan index**

- Mark this plan as 已执行 after implementation.
- Remove `Native/Wrapped Native wrap/unwrap` from `docs/todo.md`.
- Add current behavior to `docs/project-status.md`.

**Step 4: Build and update performance**

Run:

```bash
pnpm run build
```

Expected: Build passes. If chunk sizes changed, update `docs/performance-budget.md`. Native wrap code should remain small and should not pull new dependencies into `App` unnecessarily.

**Step 5: Commit**

```bash
git add docs
git commit -m "docs: document native wrap flow"
```

---

## Task 9: Full verification

**Files:**
- No direct file edits expected.

**Step 1: Unit + build**

Run:

```bash
pnpm run check
```

Expected: all unit tests pass and production build succeeds.

**Step 2: Full E2E**

Run:

```bash
pnpm run test:e2e
```

Expected: all Playwright tests pass.

**Step 3: Dependency audit**

Run:

```bash
pnpm audit --audit-level=moderate
```

Expected: `found 0 vulnerabilities`.

**Step 4: Diff check**

Run:

```bash
git diff --check
```

Expected: no whitespace errors. CRLF warnings are acceptable if consistent with the current repo.

**Step 5: Final commit**

If any verification-only docs changes were needed:

```bash
git add docs pnpm-lock.yaml package.json
git commit -m "chore: verify native wrap flow"
```

Otherwise no commit is required.

---

## Acceptance Criteria

- `BNB -> WBNB` and `WBNB -> BNB` do not call RouteFi `QuoteEngine`.
- `ETH -> WETH` and `WETH -> ETH` work on chains with configured `wrappedNative`.
- Chains without `wrappedNative` do not pretend to support wrap/unwrap.
- Wrap uses `deposit()` with native value equal to input amount.
- Unwrap uses `withdraw(uint256)` with zero native value.
- No approve button appears for wrap/unwrap.
- Gas speed overrides still apply.
- Transaction toast and history clearly show wrap/unwrap, not RouteFi swap.
- Existing RouteFi, FourMeme and Flap flows keep passing.
- Docs are updated and stale TODO is removed after implementation.
