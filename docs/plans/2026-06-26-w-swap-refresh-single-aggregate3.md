# Swap Refresh Single Aggregate3 Read Plan Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 Swap 高频刷新从“多个子任务并发触发 RPC，再依赖 16ms 队列合批”改为“先构建本 tick 的完整读计划，再一次性执行 Multicall3 `aggregate3`”，最大限度减少 swap 交易流程中的 RPC 次数。

**Architecture:** 新增一个 typed aggregate read plan 层，把 RouteFi quote、Handler price、balance、allowance、内盘 quote 所需的 `eth_call` 都建模为可解码的 `AggregateReadItem`。`swap-refresh` 不再让子任务自行发 RPC，而是在 source 已知时一次 `readMulticall()` 执行全部 read item；source 未知时只允许低频 selection/source-resolver 阶段先解析并缓存 source。带 value 的 Handler tax 继续使用 `aggregate3Value`，钱包、gas、receipt 等非合约 read 不进入 Multicall3。

**Tech Stack:** Preact, TypeScript, viem ABI encode/decode, Vitest, Vite, pnpm, Multicall3 `aggregate3` / `aggregate3Value`.

---

## Current Problem

当前 `SwapPage` 的 `swap-refresh` 已经收敛为一个 scheduler task，但内部仍是并发启动多个子任务：

- `refreshQuote()`
- `refreshPrices()`
- `refreshBalancesDirty()`
- `refreshReadinessPrecheck()`

RouteFi quote、Handler price、balance、allowance 通过 `queueReadMulticall()` 有机会被 16ms 合批窗口收进同一个 `aggregate3`。但这仍然是机会型合批，不是确定性单 RPC。更重要的是，以下路径仍绕开统一队列：

- 内盘 quote source 使用 viem `readContract()` / `multicall()`。
- quote source registry 的 `supports()` 会重复触发 internal resolver 链上读取。
- selection-prewarm 的 tax expectedOut 使用 `simulateContract()`，不是 `queueReadMulticall()`。
- post-tx refresh 余额和价格分离执行，且 hash / receipt 各触发一次。

本计划的目标不是去掉 scheduler，而是让 scheduler 每个高频 tick 只执行一个显式 read plan。

## Non-Goals

- 不把 `eth_sendTransaction`、`wallet_sendCalls`、`wallet_getCapabilities`、`wallet_getCallsStatus`、`waitForTransactionReceipt` 放进 Multicall3。
- 不把 `eth_gasPrice`、receipt、block number、GoPlus、K 线 HTTP 请求放进 Multicall3。
- 不把 Handler `simulateTokenTaxes` 混进普通 `aggregate3`。它继续走 `aggregate3Value`，并且最好延迟到 RouteFi source 确认后执行。
- 不为了“单 RPC”在每个 tick 里无条件塞入所有可能 source 的所有重型 call。source 未知时先低频解析 source。
- 不改变交易安全语义：提交前仍必须有最新 quote；ERC20 授权判断仍按当前输入和 spender 判断。

## Design Rules

1. `swap-refresh` 高频路径必须 source-aware：source 未知时不进入正式 quote 高频刷新，先等待 selection/source resolver。
2. 同一个 `swap-refresh` tick 最多发出一次普通 Multicall3 `aggregate3` RPC。
3. `aggregate3` 内每个 item 使用 `allowFailure` 做 item 级失败隔离；失败只影响对应 UI，不拖垮整批。
4. Decode 和 UI 写回分离：先完整解码结果，再统一做上下文校验和状态写入。
5. Direct `readMulticall()` 执行也必须输出现有 dev event：`aggregate3:start/end/error`。否则浏览器调试会丢失关键日志。
6. RouteFi path 先落地；内盘 path 分 source 逐步迁移；post-tx 和 selection-prewarm 最后收敛。
7. 高频路径以“确定性单 aggregate3 orchestrator”为目标；不要为了保留现有四个子任务结构而继续依赖机会型队列合批。

---

## Task 1: Add Direct Aggregate3 Logging for `readMulticall`

**Files:**
- Modify: `src/rpc/read-multicall.ts`
- Test: `src/tests/read-multicall.test.ts`
- Docs: `docs/temp-dev-event-timer-aggregate3.md`

**Step 1: Write failing test for direct `readMulticall` logging**

Add a test that calls `readMulticall()` directly and expects dev logs:

```ts
it('logs aggregate3 start/end for direct readMulticall calls', async () => {
  const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

  await readMulticall({
    chainId: 56,
    calls: [{ target: '0x0000000000000000000000000000000000000001', allowFailure: true, callData: '0x' }],
    client: mockClient,
  });

  expect(debug).toHaveBeenCalledWith('[w-debug:multicall]', 'aggregate3:start', expect.any(Object));
  expect(debug).toHaveBeenCalledWith('[w-debug:multicall]', 'aggregate3:end', expect.any(Object));
});
```

**Step 2: Run failing test**

Run:

```bash
pnpm test:unit src/tests/read-multicall.test.ts
```

Expected: FAIL because only queued flush currently logs `aggregate3:start/end`.

**Step 3: Refactor logging into shared helper**

Move common start/end/error logging out of `flushReadQueue()` into a shared helper that both direct `readMulticall()` and queued flush can call.

Implementation notes:

- Add optional `logContext?: { source?: string; queueDelayMs?: number }` to `readMulticall()`.
- Preserve current fields: `chainId`, `multicall3`, `itemCount`, `items`, `queueDelayMs`, `durationMs`, `successCount`, `failureCount`, `error`.
- For direct read plan calls, use `source: 'direct'` or `source: 'swap-refresh-plan'`.
- Keep existing queued logs backward compatible.

**Step 4: Run test**

Run:

```bash
pnpm test:unit src/tests/read-multicall.test.ts
```

Expected: PASS.

**Step 5: Update temp docs**

Update `docs/temp-dev-event-timer-aggregate3.md` to say `aggregate3:start/end/error` can be emitted by queued flush or direct read plan execution.

**Step 6: Commit**

```bash
git add src/rpc/read-multicall.ts src/tests/read-multicall.test.ts docs/temp-dev-event-timer-aggregate3.md
git commit -m "chore: log direct aggregate3 reads"
```

---

## Task 2: Add Typed Aggregate Read Plan Primitives

**Files:**
- Create: `src/rpc/aggregate-read-plan.ts`
- Test: `src/tests/aggregate-read-plan.test.ts`

**Step 1: Write failing tests**

Test cases:

- Executes multiple typed items with one `readMulticall()` call.
- Preserves item order.
- Returns decoded values by item id.
- Handles `allowFailure=true` item failure without failing the whole plan.
- Throws for `allowFailure=false` item failure.

Example shape:

```ts
const plan = createAggregateReadPlan()
  .add({
    id: 'quote',
    target,
    callData,
    allowFailure: false,
    decode: () => ({ amountOut: 1n }),
  })
  .add({
    id: 'price',
    target,
    callData,
    allowFailure: true,
    decode: () => 100,
  });

const result = await executeAggregateReadPlan({ chainId: 56, plan, readMulticall: mockReadMulticall });
expect(result.get('quote')).toEqual({ amountOut: 1n });
expect(result.get('price')).toBe(100);
```

**Step 2: Run failing test**

Run:

```bash
pnpm test:unit src/tests/aggregate-read-plan.test.ts
```

Expected: FAIL because file does not exist.

**Step 3: Implement primitives**

Create:

```ts
export interface AggregateReadItem<T> {
  id: string;
  target: `0x${string}`;
  callData: Hex;
  allowFailure?: boolean;
  decode: (returnData: Hex) => T;
}

export interface AggregateReadPlan {
  items: AggregateReadItem<unknown>[];
}

export function createAggregateReadPlan(): AggregateReadPlanBuilder;

export async function executeAggregateReadPlan(input: {
  chainId: number;
  plan: AggregateReadPlan;
  source?: string;
  read?: typeof readMulticall;
}): Promise<AggregateReadResult>;
```

Use `readMulticall()` directly, not `queueReadMulticall()`.

**Step 4: Run test**

Run:

```bash
pnpm test:unit src/tests/aggregate-read-plan.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/rpc/aggregate-read-plan.ts src/tests/aggregate-read-plan.test.ts
git commit -m "feat: add aggregate read plan executor"
```

---

## Task 3: Add Source Resolution Cache for Quote Registry

**Files:**
- Modify: `src/quotes/quote-source-registry.ts`
- Modify: `src/quotes/default-quote-source-registry.ts`
- Modify: `src/quotes/internal/internal-pool-resolver.ts`
- Test: `src/tests/quote-source-registry.test.ts`
- Test: `src/tests/internal-pool-resolver.test.ts`

**Step 1: Write failing tests**

Add tests proving:

- A single `select(context)` call does not call `detectHandlerPoolTypes()` separately for FourMeme, Flap, and OpenFour.
- If `supports()` resolves an internal match, `quote()` can reuse the resolved match instead of re-reading.
- Cache is request-scoped or selection-scoped, not a stale global TTL.
- RouteFi direct read plan is used only when `resolveQuoteSourceContext(context).sourceId === 'routefi'`.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/quote-source-registry.test.ts src/tests/internal-pool-resolver.test.ts
```

Expected: FAIL due repeated resolver calls.

**Step 3: Implement scoped resolution**

Expose one source-resolution entrypoint before the high-frequency read plan work:

```ts
export interface ResolvedQuoteSourceContext {
  sourceId: 'native-wrap' | 'routefi' | 'fourmeme' | 'openfour' | 'flap';
  internalMatch?: InternalPoolMatch;
  poolKinds: Record<string, HandlerPoolKind>;
}

export async function resolveQuoteSourceContext(context: QuoteRequestContext): Promise<ResolvedQuoteSourceContext>;
```

Rules:

- `select(context)` must call the resolver once and pass the resolved context to `supports()` / `quote()`.
- Internal source `quote()` must accept and reuse `internalMatch` when available instead of calling `resolveInternalPool()` again.
- RouteFi direct swap-refresh plan must not run until source resolution says `sourceId === 'routefi'`.
- The result must be invalidated by chain, tokenIn, tokenOut, quote side, selected raised token, and fee mode.
- Avoid broad TTL cache; use request-scope cache and optional selection-scope state owned by `SwapPage`.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/quote-source-registry.test.ts src/tests/internal-pool-resolver.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/quotes/quote-source-registry.ts src/quotes/default-quote-source-registry.ts src/quotes/internal/internal-pool-resolver.ts src/tests/quote-source-registry.test.ts src/tests/internal-pool-resolver.test.ts
git commit -m "refactor: resolve quote source once per request"
```

---

## Task 4: Extract RouteFi Quote Aggregate Item Builder

**Files:**
- Modify: `src/quotes/routefi-onchain-quote-source.ts`
- Create: `src/quotes/routefi-onchain-quote-call.ts`
- Test: `src/tests/routefi-onchain-quote-source.test.ts`

**Step 1: Write failing test**

Add a test that builds a RouteFi quote aggregate item and decodes the same result currently decoded by `RouteFiOnchainQuoteSource.quote()`.

Expected helper:

```ts
const item = buildRouteFiQuoteReadItem({ chainId, context, requestKey });
expect(item.id).toBe('routefi:quote');
expect(item.target).toBe(config.contracts.quoteEngine);
expect(item.allowFailure).toBe(false);
expect(item.decode(encodedReturnData)).toMatchObject({ sourceId: 'routefi' });
```

**Step 2: Run failing test**

Run:

```bash
pnpm test:unit src/tests/routefi-onchain-quote-source.test.ts
```

Expected: FAIL because helper does not exist.

**Step 3: Extract helper**

Move encode/decode pieces from `quoteViaMulticall()` into reusable builder:

```ts
export function buildRouteFiQuoteReadItem(input: {
  chainId: number;
  context: QuoteRequestContext;
  requestKey: string;
}): AggregateReadItem<QuoteResult>;
```

Keep `RouteFiOnchainQuoteSource.quote()` behavior unchanged for now by using this helper internally with a one-item `executeAggregateReadPlan()` or existing `queueReadMulticall()` until Task 7.

**Step 4: Run test**

Run:

```bash
pnpm test:unit src/tests/routefi-onchain-quote-source.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/quotes/routefi-onchain-quote-source.ts src/quotes/routefi-onchain-quote-call.ts src/tests/routefi-onchain-quote-source.test.ts
git commit -m "refactor: expose routefi quote aggregate item"
```

---

## Task 5: Add Handler Price, Balance, and Allowance Read Item Builders

**Files:**
- Modify: `src/handler/handler-prices.ts`
- Modify: `src/wallet/balances.ts`
- Modify: `src/wallet/allowance.ts`
- Test: `src/tests/handler-prices.test.ts`
- Test: `src/tests/token-balances.test.ts`
- Test: `src/tests/allowance.test.ts`

**Step 1: Write failing tests**

Add tests for:

- `buildHandlerPricesReadItem()`
- `buildTokenBalanceReadItems()`
- `buildErc20AllowanceReadItem()`
- `buildHandlerPricesReadItem()` throws or returns `undefined` when non-common token `poolKinds` are missing, instead of calling `detectHandlerPoolTypes()`.

Expected:

```ts
const item = buildErc20AllowanceReadItem({ chainId, token, owner, spender });
expect(item.target).toBe(token);
expect(item.allowFailure).toBe(true);
expect(item.decode(encodedAllowance)).toBe(100n);
```

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/handler-prices.test.ts src/tests/token-balances.test.ts src/tests/allowance.test.ts
```

Expected: FAIL because builders do not exist.

**Step 3: Implement builders**

Rules:

- Existing public APIs stay backward compatible.
- Existing queued helpers can call the new builders internally.
- Native balance must use Multicall3 `getEthBalance(address)` item.
- ERC20 balance uses `balanceOf(owner)`.
- Allowance uses `allowance(owner, spender)`.
- Handler price uses one `getTokenPrices(PriceRequest[])` item.
- Handler price read item requires caller-provided `poolKinds`; it must not call `detectHandlerPoolTypes()` from inside the swap-refresh high-frequency path.
- Keep `getHandlerTokenPrices()` backward compatible for non-swap callers, but the read item builder used by `swap-refresh` must be pure encode/decode only.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/handler-prices.test.ts src/tests/token-balances.test.ts src/tests/allowance.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/handler/handler-prices.ts src/wallet/balances.ts src/wallet/allowance.ts src/tests/handler-prices.test.ts src/tests/token-balances.test.ts src/tests/allowance.test.ts
git commit -m "refactor: expose swap read item builders"
```

---

## Task 6: Build RouteFi Swap Refresh Read Plan

**Files:**
- Create: `src/swap/swap-refresh-read-plan.ts`
- Test: `src/tests/swap-refresh-read-plan.test.ts`

**Step 1: Write failing tests**

Test scenarios:

1. RouteFi exact input with ERC20 input, wallet connected, dirty balance and readiness:
   - includes RouteFi quote item
   - includes Handler price item
   - includes two balance items
   - includes allowance item
   - executes as one plan
   - requires `resolvedSource.sourceId === 'routefi'`
   - does not call registry `select()` or any source `supports()` inside the plan builder

2. Native input:
   - includes native `getEthBalance`
   - does not include allowance item

3. No active amount:
   - no quote item
   - may include dirty balance item only

4. Native wrap source:
   - no quote RPC item
   - no allowance item

5. Missing `knownPricePoolKinds` for non-common price tokens:
   - skips Handler price item or marks price as not ready
   - does not call `detectHandlerPoolTypes()`

**Step 2: Run failing test**

Run:

```bash
pnpm test:unit src/tests/swap-refresh-read-plan.test.ts
```

Expected: FAIL because file does not exist.

**Step 3: Implement RouteFi plan builder**

Create:

```ts
export function buildSwapRefreshReadPlan(input: {
  chainId: number;
  quoteContext?: QuoteRequestContext;
  currentQuoteKey: string;
  quoteResult?: QuoteResult;
  tokenIn?: Token;
  tokenOut?: Token;
  wallet?: WalletState;
  activePriceTokens: Token[];
  knownPricePoolKinds?: Record<string, HandlerPoolKind>;
  resolvedSource: ResolvedQuoteSourceContext;
  includeQuote: boolean;
  includePrices: boolean;
  includeBalances: boolean;
  includeReadinessPrecheck: boolean;
  routeFiExecutionMode: RouteFiExecutionMode;
}): SwapRefreshReadPlan;
```

Plan output must include:

- `plan`: `AggregateReadPlan`
- decode/apply metadata, not direct `setState`
- context needed to compare stale token/account/quote key before writing UI state

Allowance item can be included before quote decode because spender and token are known. The required amount comparison happens after quote decode.

The builder must be a pure planner: no registry selection, no `supports()`, no `detectHandlerPoolTypes()`, no `readContract()`, and no state writes.

**Step 4: Run test**

Run:

```bash
pnpm test:unit src/tests/swap-refresh-read-plan.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/swap/swap-refresh-read-plan.ts src/tests/swap-refresh-read-plan.test.ts
git commit -m "feat: build routefi swap refresh read plan"
```

---

## Task 7: Refactor SwapPage RouteFi Path to One Aggregate3 Per Tick

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing test**

Add a SwapPage test that enters an amount on a RouteFi pair and asserts:

- exactly one direct aggregate read is executed for first `swap-refresh`
- it contains quote + price + dirty balances when applicable
- it does not call `requestQuoteFromRegistry()` separately inside `refreshQuote()`
- it does not call `handlerPriceClient.getTokenPrices()` separately inside `refreshPrices()`
- it does not call `resolveInternalPool()` / `detectHandlerPoolTypes()` during the high-frequency tick after source has been resolved
- if source is not resolved yet, it runs the source resolver path first and does not force RouteFi quote

Mock at the aggregate read plan executor boundary.

**Step 2: Run failing test**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx
```

Expected: FAIL because SwapPage still runs four sub tasks.

**Step 3: Implement RouteFi read plan execution**

Replace the RouteFi branch of `runSwapRefresh()`:

- Resolve or read cached `ResolvedQuoteSourceContext` before building the high-frequency plan.
- If `resolvedSource.sourceId !== 'routefi'`, do not execute the RouteFi read plan.
- Build one read plan.
- Execute it with `executeAggregateReadPlan({ source: 'swap-refresh' })`.
- Decode quote, prices, balances, allowance from the same result.
- Apply state updates with the same stale-context checks already present.
- Remove the old `Promise.allSettled([refreshQuote(), refreshPrices(), refreshBalancesDirty(), refreshReadinessPrecheck()])` path for resolved RouteFi pairs; the single read plan replaces those subtask RPC calls.
- If `knownPricePoolKinds` are not ready, skip price for this tick instead of calling Handler pool detection from inside price refresh.

Keep fallback behavior:

- If source is native-wrap, skip RPC quote.
- If source is internal and internal plan is not implemented yet, keep old internal path behind a clearly named fallback branch.
- If source is unknown, run only the source-resolution path and wait for the next tick / `runNow()` before quote.
- If direct plan throws entirely, preserve existing `quoteUnavailable` behavior for quote failure.

**Step 4: Run test**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 5: Browser debug acceptance**

Run local dev server:

```bash
pnpm dev --host 127.0.0.1
```

Using Chrome dev tools:

1. Open Swap page; if port 3000 is already occupied by the current dev server, reuse the existing open Swap tab.
2. Select a RouteFi pair.
3. Enter an amount.
4. Filter console for `[w-debug:multicall]`.
5. Verify first `swap-refresh` produces one `aggregate3:start` with item count covering quote + price + balance/allowance if dirty.
6. Verify no adjacent second `aggregate3:start` appears for Handler price in the same tick.

**Step 6: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "feat: execute routefi swap refresh as one aggregate3"
```

---

## Task 8: Migrate Internal Quote Sources to Aggregate Read Items

**Files:**
- Modify: `src/quotes/internal/fourmeme-quote-source.ts`
- Modify: `src/quotes/internal/openfour-quote-source.ts`
- Modify: `src/quotes/internal/flap-quote-source.ts`
- Create: `src/quotes/internal/internal-quote-read-items.ts`
- Test: `src/tests/fourmeme-quote-source.test.ts`
- Test: `src/tests/openfour-quote-source.test.ts`
- Test: `src/tests/flap-quote-source.test.ts`

**Step 1: Write failing tests**

For each internal source, add tests that build aggregate read items and decode the same raw quote currently returned by direct `readContract()` / `multicall()`.

Coverage:

- FourMeme exact input buy/sell.
- FourMeme exact output buy/sell.
- OpenFour buy exact input, buy exact output, sell exact input.
- Flap exact input.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/fourmeme-quote-source.test.ts src/tests/openfour-quote-source.test.ts src/tests/flap-quote-source.test.ts
```

Expected: FAIL because builders do not exist.

**Step 3: Implement internal read item builders**

Rules:

- Use known `InternalPoolMatch`; do not re-resolve source inside quote builder.
- Encode all safe view calls as aggregate items.
- Preserve exact existing slippage and raw quote calculations.
- For OpenFour, include runtime/snapshot and estimate calls in one plan when possible.
- For Flap, include `getTokenV7` and `quoteExactInput` in one plan only if `quoteTokenAddress` is already known. If `quoteTokenAddress` depends on `getTokenV7`, use cached resolver data or split into low-frequency resolver + high-frequency quote plan.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/fourmeme-quote-source.test.ts src/tests/openfour-quote-source.test.ts src/tests/flap-quote-source.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/quotes/internal/*.ts src/tests/fourmeme-quote-source.test.ts src/tests/openfour-quote-source.test.ts src/tests/flap-quote-source.test.ts
git commit -m "refactor: expose internal quote aggregate items"
```

---

## Task 9: Extend Swap Refresh Plan to Internal Sources

**Files:**
- Modify: `src/swap/swap-refresh-read-plan.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-refresh-read-plan.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

Add tests for each internal source:

- `swap-refresh` builds one aggregate plan with internal quote items + Handler price + dirty balances + allowance when applicable.
- It does not call source `quote()` direct read path during high-frequency tick.
- Internal source does not call Handler `simulateTokenTaxes`.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/swap-refresh-read-plan.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL until internal plan is wired.

**Step 3: Wire internal plan**

Use resolved source information from Task 3:

- FourMeme: add token info + tryBuy/trySell item.
- OpenFour: add runtime + snapshot + estimate item.
- Flap: add getTokenV7 + quote item when quote token is known; otherwise use resolver prepass before high-frequency refresh.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-refresh-read-plan.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 5: Browser debug acceptance**

Using Chrome:

1. Select a known FourMeme / OpenFour / Flap token pair.
2. Enter amount.
3. Filter console for `[w-debug:multicall]`.
4. Verify high-frequency `swap-refresh` emits one `aggregate3:start` per tick.
5. Verify no direct internal `readContract` RPC is visible as a separate aggregate/multicall request in the same tick.

**Step 6: Commit**

```bash
git add src/swap/swap-refresh-read-plan.ts src/pages/swap/SwapPage.tsx src/tests/swap-refresh-read-plan.test.ts src/tests/swap-page.test.tsx
git commit -m "feat: execute internal swap refresh as one aggregate3"
```

---

## Task 10: Refactor Selection Prewarm to Avoid Wasted Tax ExpectedOut RPC

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/handler/handler-tax.ts`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/handler-tax.test.ts`

**Step 1: Write failing tests**

Test:

- If pool kind resolves to FourMeme/OpenFour/Flap, `quoteHandlerTaxBuyExpectedOut()` is not called.
- If pool kind resolves to RouteFi, expectedOut is called once per unique non-common RouteFi token.
- `quoteHandlerTaxBuyExpectedOut()` uses aggregate read item / `readMulticall`, not direct `simulateContract`, when used by Swap prewarm.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/handler-tax.test.ts
```

Expected: FAIL because current prewarm starts tax expectedOut in parallel with pool kind.

**Step 3: Implement source-aware tax expectedOut**

Change selection-prewarm sequence:

1. Run pool kind detection first or build a combined resolver plan.
2. Filter `selectionTaxTokens` to RouteFi pool kind only.
3. Run expectedOut only for remaining tokens.
4. Keep failures silent.

For non-Swap callers, keep `simulateHandlerTokenTaxes()` fallback that can call `quoteHandlerTaxBuyExpectedOut()` internally.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/handler-tax.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/handler/handler-tax.ts src/tests/swap-page.test.tsx src/tests/handler-tax.test.ts
git commit -m "perf: skip routefi tax prewarm for internal tokens"
```

---

## Task 11: Merge Post-Tx Balance and Price Refresh into One Aggregate3

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/swap/swap-refresh-read-plan.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing test**

After submitted swap:

- `post-tx-refresh` builds one aggregate plan containing balances and Handler prices.
- It does not first await balances and then asynchronously fire price RPC.
- Hash and receipt callbacks within the debounce window should collapse into one post-tx aggregate run.
- If the receipt arrives after the debounce window, a second run is allowed only when it uses the same merged aggregate plan.

**Step 2: Run failing test**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx
```

Expected: FAIL because current price refresh is async after balances.

**Step 3: Implement post-tx plan**

Build `buildPostTxRefreshReadPlan()`:

- tokenIn/tokenOut balance items
- Handler price item for non-common snapshot tokens
- source-aware poolKinds from snapshot

Add `schedulePostTxRefresh(reason)` in `SwapPage.tsx`:

- `POST_TX_REFRESH_DEBOUNCE_MS = 1500` as a conservative default.
- `hash` schedules a refresh instead of running immediately.
- `receipt` reuses the same scheduler and forces the latest snapshot into the pending run.
- The scheduler must ignore duplicate in-flight reasons and must never issue balance and price as separate RPC chains.

Decision:

- Keep both hash and receipt as trigger sources for UI correctness.
- Collapse close hash / receipt callbacks into one aggregate run.
- Do not switch to receipt-only in this plan unless product explicitly accepts slower post-submit balance feedback.

**Step 4: Run test**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/swap/swap-refresh-read-plan.ts src/tests/swap-page.test.tsx
git commit -m "perf: merge post transaction refresh reads"
```

---

## Task 12: Documentation and Browser Verification

**Files:**
- Modify: `docs/temp-dev-event-timer-aggregate3.md`
- Modify: `docs/plans/README.md`
- Test: browser manual verification

**Step 1: Update temporary event docs**

Update `docs/temp-dev-event-timer-aggregate3.md`:

- `aggregate3:start/end/error` can come from queued flush or direct read plan.
- `swap-refresh` RouteFi path should now be one direct `aggregate3` per tick.
- Internal path should be documented source by source after Tasks 8-9.
- selection-prewarm tax expectedOut should be documented as source-aware after Task 10.
- post-tx refresh should be documented as one aggregate read after Task 11.

**Step 2: Update plan index**

Add this plan to `docs/plans/README.md` under current plans until implementation finishes.

**Step 3: Run verification commands**

Run:

```bash
pnpm test:unit src/tests/read-multicall.test.ts src/tests/aggregate-read-plan.test.ts src/tests/swap-refresh-read-plan.test.ts src/tests/swap-page.test.tsx
pnpm build
```

Expected: PASS.

**Step 4: Browser verification**

Run:

```bash
pnpm dev --host 127.0.0.1
```

Using Chrome:

1. Open current Swap page; if the current Chrome tab already points at a running dev server on port 3000, reuse it.
2. Filter console by `[w-debug:multicall]`, `[w-debug:swap-refresh]`, and `[w-debug:timer]`.
3. RouteFi pair: input amount and verify one `swap-refresh` tick maps to one `aggregate3:start`.
4. Internal pair: input amount and verify one `swap-refresh` tick maps to one `aggregate3:start` after internal plan tasks are complete.
5. Verify no amount input does not emit continuous empty `swap-refresh` ticks.
6. Submit path dry-run only up to wallet prompt; do not sign transactions.

**Step 5: Commit**

```bash
git add docs/temp-dev-event-timer-aggregate3.md docs/plans/README.md docs/plans/2026-06-26-w-swap-refresh-single-aggregate3.md
git commit -m "docs: document single aggregate3 swap refresh"
```

---

## Acceptance Checklist

- RouteFi `swap-refresh` high-frequency tick uses one direct `aggregate3` call for quote + price + dirty balance + dirty allowance.
- Internal `swap-refresh` high-frequency tick uses one direct `aggregate3` call when source/match is known.
- Source resolution does not repeatedly call `detectHandlerPoolTypes()` for each source `supports()`.
- Internal source `quote()` does not re-run resolver if a resolved match is already available.
- Selection-prewarm does not run RouteFi tax expectedOut for internal pool tokens.
- Direct read plan aggregate calls emit the same dev event actions as queued aggregate calls.
- `post-tx-refresh` balance + price read is one aggregate call.
- Close hash / receipt post-tx triggers are debounced into one merged aggregate run.
- `aggregate3Value` remains separate for Handler tax simulation.
- Wallet, gas, receipt, GoPlus, and K-line requests are explicitly documented as non-aggregate RPC or HTTP.
- `pnpm test:unit` targeted tests pass.
- `pnpm build` passes.
- Chrome console verification confirms one `swap-refresh` tick maps to one `aggregate3:start` on implemented paths.
