# Swap Mode Orchestrator Aggregate3 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 Swap 的选币、模式识别、RouteFi 初始化和金额刷新改为由明确事件编排，减少 RPC 次数，并让非内盘 RouteFi 金额刷新稳定成为一次 Multicall3 `aggregate3`。

**Architecture:** 新增一个选币后的唯一总事件 `selection-orchestrator`，先判断 `native-wrap`，再按模式构建一次普通 `aggregate3`：所有模式读取余额和缺失 metadata，非 `native-wrap` 才读取 Handler 池类型，并据此进入 `fourmeme`、`flap`、`openfour`、`native-wrap` 或 `routefi` 五种模式。RouteFi 模式拆成初始化事件和金额刷新事件：初始化只做 seed quote、tax expectedOut 和后续 `aggregate3Value` 测税；金额刷新在输入 debounce 300ms 后按 1500ms 轮询，一次 `aggregate3` 只包含 Handler price 与 RouteFi quote。

**Tech Stack:** Preact, TypeScript, viem ABI encode/decode, Vitest, Vite, pnpm, global refresh scheduler, Multicall3 `aggregate3` / `aggregate3Value`.

---

## Confirmed Requirements

- `detectTokenPoolTypes()` 不能接收常用代币；常用代币用 `isCommonToken()` 过滤，并默认写入 `poolKinds[address] = 'routefi'`。
- 选币后只允许一个总事件负责调度：先判断 `native-wrap`，然后执行 selection aggregate3；`native-wrap` 只跳过 Handler detect，但仍保留余额读取。
- selection aggregate3 内容：
  - Handler `detectTokenPoolTypes(address[])`，仅非 `native-wrap` 且存在非常用 ERC20 token 时加入
  - `balanceOf` / Multicall3 `getEthBalance`
  - ERC20 `name` / `symbol` / `decimals`，仅缺省时读取
- selection aggregate3 不包含 `allowance`。
- Handler `detectTokenPoolTypes(address[])` 失败后单独重试 3 次；都失败时复用 UI 错误提示，同时强制进入 RouteFi 模式。
- selection 总事件成功后必须能判定五种模式，并调用对应模式初始化事件。
- 首屏加载完成后的 idle 必须触发一次 selection 总事件。
- `native-wrap` 模式初始化后，只启动 1500ms 的 native Handler price 查询；余额仍来自 selection 总事件。
- `routefi` 模式初始化触发一次 aggregate3：`seed quote` + `tax expectedOut`。
- `tax expectedOut` 回来后触发 Handler `simulateTokenTaxes`，继续使用 `aggregate3Value`。
- `routefi` 输入金额 debounce 300ms 后触发一次 aggregate3：`Handler price` + `RouteFi quote`；有金额时 1500ms 持续刷新，无金额时停止。
- `allowance` 独立出来，不进入 selection aggregate3 和 RouteFi 金额刷新 aggregate3；输入金额后只允许按 key 执行一次。

## Current Problems

当前 `SwapPage` 仍保留多个分散入口：

- `selection-prewarm` 内并发执行 pool kind、seed quote、tax expectedOut、metadata，没有统一输出 swap mode。
- `swap-refresh` 内 `Promise.allSettled([refreshQuote(), refreshPrices(), refreshBalancesDirty(), refreshReadinessPrecheck()])` 让 quote、price、balance、allowance 各自触发 RPC，再依赖 16ms 队列碰运气合批。
- `allowance` 跟 quote/readiness 混在一起，spender 依赖交易模式，不能继续放在选币总 aggregate3。
- 输入金额后的 RouteFi 正式 quote 和 Handler price 仍可能拆成多个 `aggregate3`。

## Non-Goals

- 不把 `eth_sendTransaction`、`wallet_sendCalls`、receipt polling、gas price、GoPlus、K 线 HTTP 放进 Multicall3。
- 不把 Handler `simulateTokenTaxes` 放进普通 `aggregate3`；它继续走带 value 的 `aggregate3Value`。
- 不在本计划内重写 FourMeme / OpenFour / Flap 内盘 quote 细节；这里只负责 selection 总事件识别出内盘模式并调用现有初始化/quote 路径，后续可单独优化内盘聚合。
- 不再以“最小改动保留旧四子任务”为目标；高频 RouteFi 路径必须由确定性 orchestrator 生成一次 `aggregate3`。

## Event Model

| Event | Scope | Trigger | RPC policy |
| --- | --- | --- | --- |
| `selection-orchestrator` | `swap-mode` | tokenIn/tokenOut/account/chain 变化；首屏 idle；导入 token 后选中 | 先 native-wrap 判断；随后一次 selection aggregate3；native-wrap 跳过 Handler detect 但保留余额读取 |
| `native-wrap:init` | `swap-mode` | selection 判定 native-wrap | 启动 1500ms native Handler price |
| `routefi:init` | `swap-mode` | selection 判定 RouteFi，且无输入金额或 mode 刚进入 | 一次 aggregate3：seed quote + tax expectedOut |
| `routefi:amount-refresh` | `swap-refresh` | 输入金额 debounce 300ms；之后 1500ms | 一次 aggregate3：Handler price + RouteFi quote |
| `allowance:readiness` | `allowance` | RouteFi 模式、钱包已连接、输入金额后首次需要判断授权 | 独立一次 allowance 读取，按 key 去重 |

---

## Task 1: Add Direct Aggregate3 Logging and Read Plan Primitive

**Files:**
- Modify: `src/rpc/read-multicall.ts`
- Create: `src/rpc/aggregate-read-plan.ts`
- Test: `src/tests/read-multicall.test.ts`
- Test: `src/tests/aggregate-read-plan.test.ts`

**Step 1: Write failing tests**

Add tests proving:

- Direct `readMulticall()` emits `aggregate3:start/end/error` through `console.debug`.
- `executeAggregateReadPlan()` executes typed items with one `readMulticall()` call.
- Item ids are unique; duplicate ids throw before RPC.
- `allowFailure=true` item failure does not reject the whole plan.

Example direct log assertion:

```ts
const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
await readMulticall({ chainId: 56, calls: [item], client: mockClient, logContext: { source: 'routefi:amount-refresh' } });
expect(debug).toHaveBeenCalledWith('[w-debug:multicall]', 'aggregate3:start', expect.any(Object));
expect(debug).toHaveBeenCalledWith('[w-debug:multicall]', 'aggregate3:end', expect.any(Object));
```

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/read-multicall.test.ts src/tests/aggregate-read-plan.test.ts
```

Expected: FAIL until direct logging and read plan primitives exist.

**Step 3: Implement**

Add:

```ts
export interface AggregateReadItem<T> {
  id: string;
  target: `0x${string}`;
  callData: Hex;
  allowFailure: boolean;
  decode: (returnData: Hex) => T;
}

export interface AggregateReadPlan {
  items: AggregateReadItem<unknown>[];
}

export async function executeAggregateReadPlan(input: {
  chainId: number;
  plan: AggregateReadPlan;
  source: string;
  read?: typeof readMulticall;
}): Promise<AggregateReadResult>;
```

`queueReadMulticall()` keeps existing behavior. Direct read plan calls use `readMulticall()` with `logContext.source`.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/read-multicall.test.ts src/tests/aggregate-read-plan.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/rpc/read-multicall.ts src/rpc/aggregate-read-plan.ts src/tests/read-multicall.test.ts src/tests/aggregate-read-plan.test.ts
git commit -m "feat: add aggregate read plan executor"
```

---

## Task 2: Build Selection Aggregate Item Builders

**Files:**
- Modify: `src/handler/handler-pool-types.ts`
- Modify: `src/wallet/balances.ts`
- Modify: `src/wallet/token-metadata-reader.ts`
- Create: `src/swap/selection-read-items.ts`
- Test: `src/tests/handler-pool-types.test.ts`
- Test: `src/tests/token-balances.test.ts`
- Test: `src/tests/token-metadata-reader.test.ts`
- Test: `src/tests/selection-read-items.test.ts`

**Step 1: Write failing tests**

Add tests proving:

- `buildSelectionPoolKindInput(tokens)` filters `isCommonToken()` and native token.
- Filtered common tokens are returned as default `routefi` poolKinds without RPC.
- Handler detect item is omitted when all selected tokens are common/native.
- Balance items include current tokenIn/tokenOut for connected wallet.
- Metadata items are added only for ERC20 tokens with missing `name` / `symbol` / `decimals`.
- No allowance item is ever produced by selection read items.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/handler-pool-types.test.ts src/tests/token-balances.test.ts src/tests/token-metadata-reader.test.ts src/tests/selection-read-items.test.ts
```

Expected: FAIL until builders exist.

**Step 3: Implement builders**

Create pure builders:

```ts
export function buildHandlerDetectPoolTypesItem(input: {
  chainId: number;
  tokens: Token[];
}): AggregateReadItem<Record<string, HandlerPoolKind>> | undefined;

export function buildSelectionBalanceItems(input: {
  owner?: `0x${string}`;
  tokens: Token[];
}): AggregateReadItem<TokenBalanceInfo>[];

export function buildMissingMetadataItems(input: {
  chainId: number;
  tokens: Token[];
}): AggregateReadItem<TokenMetadata>[];
```

Rules:

- Common tokens are never sent to Handler detect.
- Native token is never sent to ERC20 metadata.
- Builders only encode/decode; no state writes and no RPC.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/handler-pool-types.test.ts src/tests/token-balances.test.ts src/tests/token-metadata-reader.test.ts src/tests/selection-read-items.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/handler/handler-pool-types.ts src/wallet/balances.ts src/wallet/token-metadata-reader.ts src/swap/selection-read-items.ts src/tests/handler-pool-types.test.ts src/tests/token-balances.test.ts src/tests/token-metadata-reader.test.ts src/tests/selection-read-items.test.ts
git commit -m "feat: build selection aggregate read items"
```

---

## Task 3: Implement Selection Mode Orchestrator

**Files:**
- Modify: `src/debug/dev-event-log.ts`
- Create: `src/swap/swap-mode-orchestrator.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-mode-orchestrator.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

Add tests proving:

- First step checks `native-wrap`; native-wrap mode does not call Handler detect but still reads balances.
- Non native-wrap mode executes one selection aggregate3 containing detect, balance and missing metadata items.
- `detectTokenPoolTypes` failure retries 3 times as separate detect aggregate/read attempts.
- After 3 failures, UI receives an error message and mode falls back to `routefi`.
- Successful detect resolves exactly one mode: `fourmeme`, `flap`, `openfour`, `routefi`.
- Common tokens default to `routefi` and do not enter detect call data.
- `allowance` is not called by selection orchestrator.
- Initial page idle triggers selection orchestrator once through `requestRefreshIdleCallback()`.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/swap-mode-orchestrator.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL because selection is still split across existing `selection-prewarm` effects.

**Step 3: Implement mode types and orchestrator**

Add:

```ts
export type SwapMode = 'fourmeme' | 'flap' | 'openfour' | 'native-wrap' | 'routefi';

export interface SelectionOrchestratorResult {
  mode: SwapMode;
  poolKinds: Record<string, HandlerPoolKind>;
  balances: Record<string, TokenBalanceInfo>;
  metadata: Record<string, TokenMetadata>;
  warning?: string;
}

export async function runSelectionOrchestrator(input: SelectionOrchestratorInput): Promise<SelectionOrchestratorResult>;
```

Implementation rules:

- Use `getNativeWrapPair()` first. If present, execute selection aggregate3 with balance and missing metadata items only, then return `mode: 'native-wrap'`.
- For non native-wrap, execute one selection aggregate3 with Handler detect, balance and missing metadata items.
- If Handler detect item fails, retry detect only up to 3 times; do not repeat balances/metadata on each retry.
- After all retries fail, return `mode: 'routefi'`, default unknown non-common poolKinds to `routefi`, and include a warning for UI.
- Use `logDevEvent('swap-mode', 'selection:start/end/error', ...)`; update `DevEventScope`.

**Step 4: Wire SwapPage**

Replace existing selection-prewarm effect with one orchestrator entrypoint:

- Trigger on tokenIn/tokenOut/chain/account changes.
- Trigger once from first page idle after token selection is ready.
- Store `activeSwapMode`, `selectionPoolKinds`, `selectionBalances`, and missing metadata cache updates.
- Call the matching mode initialization event after mode is resolved.
- Reuse existing UI error surface for detect failure warning while continuing RouteFi mode.

**Step 5: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-mode-orchestrator.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/debug/dev-event-log.ts src/swap/swap-mode-orchestrator.ts src/pages/swap/SwapPage.tsx src/tests/swap-mode-orchestrator.test.ts src/tests/swap-page.test.tsx
git commit -m "feat: add swap mode selection orchestrator"
```

---

## Task 4: Implement Native Wrap Mode Initialization

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Create: `src/swap/native-wrap-mode.ts`
- Test: `src/tests/native-wrap-mode.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

Add tests proving:

- Native-wrap mode does not request RouteFi quote.
- Native-wrap mode does not request allowance.
- Native-wrap mode keeps balances from selection orchestrator; it must not start a second balance read.
- Native-wrap mode starts a 1500ms Handler native price refresh.
- Leaving native-wrap mode unregisters the interval.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/native-wrap-mode.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL until native-wrap init event exists.

**Step 3: Implement**

Use `globalRefreshScheduler.register()` for a mode-scoped task:

```ts
id: `native-wrap:init-price:${chainId}:${tokenIn.address}:${tokenOut.address}`
intervalMs: 1500
```

The run function builds one Handler price item/read. If the current selected tokens are common/native and Handler price is unavailable, keep existing cached/display behavior and do not block wrap/unwrap.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/native-wrap-mode.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/swap/native-wrap-mode.ts src/pages/swap/SwapPage.tsx src/tests/native-wrap-mode.test.ts src/tests/swap-page.test.tsx
git commit -m "feat: initialize native wrap mode"
```

---

## Task 5: Implement RouteFi Mode Initialization

**Files:**
- Modify: `src/quotes/routefi-onchain-quote-source.ts`
- Create: `src/swap/routefi-mode-init.ts`
- Modify: `src/handler/handler-tax.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/routefi-mode-init.test.ts`
- Test: `src/tests/handler-tax.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

Add tests proving:

- Entering RouteFi mode with no amount executes one aggregate3 containing seed quote and tax expectedOut items.
- Common tokens and excluded tax tokens do not get tax expectedOut items.
- If seed quote fails, it does not block mode.
- If tax expectedOut succeeds, `simulateHandlerTokenTaxes()` runs once through `aggregate3Value`.
- RouteFi mode init does not read allowance.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/routefi-mode-init.test.ts src/tests/handler-tax.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL until RouteFi init plan exists.

**Step 3: Implement read item builders**

Add pure builders:

```ts
export function buildRouteFiSeedQuoteItem(input: RouteFiSeedQuoteInput): AggregateReadItem<RouteFiSeedQuoteResult>;
export function buildRouteFiTaxExpectedOutItems(input: RouteFiTaxExpectedOutInput): AggregateReadItem<RouteFiTaxExpectedOutResult>[];
```

Rules:

- Seed quote uses current token pair and fixed seed amount from existing `resolveSeedAmount(tokenIn)`.
- Tax expectedOut uses `0.001 BNB -> token` for unique non-common RouteFi tax tokens.
- Execute with `executeAggregateReadPlan({ source: 'routefi:init' })`.
- After expectedOut returns, call `simulateHandlerTokenTaxes()` once.

**Step 4: Wire SwapPage**

When `activeSwapMode === 'routefi'` and there is no active amount:

- Run RouteFi init once per selection key.
- Store seed quote as local `QuoteRate.source='seed'`.
- Store tax expectedOut by token for tax simulation.
- Do not register amount refresh interval.

**Step 5: Run tests**

Run:

```bash
pnpm test:unit src/tests/routefi-mode-init.test.ts src/tests/handler-tax.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/quotes/routefi-onchain-quote-source.ts src/swap/routefi-mode-init.ts src/handler/handler-tax.ts src/pages/swap/SwapPage.tsx src/tests/routefi-mode-init.test.ts src/tests/handler-tax.test.ts src/tests/swap-page.test.tsx
git commit -m "feat: initialize routefi mode with aggregate reads"
```

---

## Task 6: Implement RouteFi Amount Refresh

**Files:**
- Modify: `src/quotes/routefi-onchain-quote-source.ts`
- Create: `src/swap/routefi-amount-refresh.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/routefi-amount-refresh.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

Add tests proving:

- Input amount waits 300ms debounce before the first refresh.
- First refresh executes one direct aggregate3 with exactly Handler price and RouteFi quote items.
- The refresh interval is 1500ms while amount exists.
- Clearing amount unregisters/stops the interval.
- No balance, metadata, allowance, source detect, or tax expectedOut item is included in amount refresh.
- RouteFi quote failure sets existing quote unavailable UI state.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/routefi-amount-refresh.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL until amount refresh is separated from old `swap-refresh`.

**Step 3: Implement read plan**

Create:

```ts
export function buildRouteFiAmountRefreshPlan(input: {
  chainId: number;
  quoteContext: QuoteRequestContext;
  requestKey: string;
  priceTokens: Token[];
  poolKinds: Record<string, HandlerPoolKind>;
}): AggregateReadPlan;
```

Rules:

- Plan includes `routefi:quote` and `handler:price` only.
- Use existing poolKinds from selection orchestrator; do not call `detectHandlerPoolTypes()`.
- Execute with `executeAggregateReadPlan({ source: 'routefi:amount-refresh' })`.
- Decode all results first, then update quote/price UI after stale context checks.

**Step 4: Wire scheduler**

Replace old high-frequency `swap-refresh` RouteFi branch:

- `debounceMs = 300`
- `intervalMs = 1500`
- enabled only when `activeSwapMode === 'routefi' && hasActiveAmount`
- no amount means no RouteFi amount refresh task

**Step 5: Run tests**

Run:

```bash
pnpm test:unit src/tests/routefi-amount-refresh.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/quotes/routefi-onchain-quote-source.ts src/swap/routefi-amount-refresh.ts src/pages/swap/SwapPage.tsx src/tests/routefi-amount-refresh.test.ts src/tests/swap-page.test.tsx
git commit -m "feat: refresh routefi amount with one aggregate3"
```

---

## Task 7: Move Allowance to Independent One-Shot Readiness Event

**Files:**
- Modify: `src/wallet/allowance.ts`
- Create: `src/swap/allowance-readiness.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/allowance-readiness.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

Add tests proving:

- Selection orchestrator never reads allowance.
- RouteFi amount refresh never reads allowance.
- In RouteFi mode, after wallet + amount + quote context are available, allowance runs once per `{ chainId, account, tokenIn, spender }`.
- Amount changes reuse cached raw allowance and only recompute local approval readiness.
- Approve receipt updates or invalidates allowance cache.
- Native token and native-wrap mode skip allowance.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/allowance-readiness.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL until allowance is independent from refresh tasks.

**Step 3: Implement**

Add:

```ts
export interface AllowanceReadinessState {
  key: string;
  allowance: bigint;
  status: 'idle' | 'loading' | 'ready' | 'failed';
}
```

Rules:

- The read itself may use existing `readErc20Allowance()`.
- It must not be part of selection aggregate3 or RouteFi amount aggregate3.
- `needApprove` is derived locally after quote decode using cached allowance.
- Only approve receipt or account/token/spender change invalidates the cache.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/allowance-readiness.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/wallet/allowance.ts src/swap/allowance-readiness.ts src/pages/swap/SwapPage.tsx src/tests/allowance-readiness.test.ts src/tests/swap-page.test.tsx
git commit -m "feat: read swap allowance once per spender"
```

---

## Task 8: Preserve Internal Mode Handoff

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/quotes/internal/internal-pool-resolver.ts`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/internal-pool-resolver.test.ts`

**Step 1: Write failing tests**

Add tests proving:

- Selection orchestrator can resolve `fourmeme`, `flap`, and `openfour`.
- Internal modes do not run RouteFi init or RouteFi amount refresh.
- Existing internal quote flow still works after mode state is introduced.
- Internal token selection still performs raised-token correction when existing code requires it.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/internal-pool-resolver.test.ts
```

Expected: FAIL until mode handoff is wired.

**Step 3: Implement handoff**

Wire internal modes to existing internal source paths without optimizing their quote RPC yet:

- `fourmeme:init` calls existing FourMeme source path.
- `flap:init` calls existing Flap source path.
- `openfour:init` calls existing OpenFour source path.
- Do not call Handler tax simulation for internal modes.
- Keep this code behind clear mode branches so a later internal aggregate plan can replace each branch.

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/swap-page.test.tsx src/tests/internal-pool-resolver.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/quotes/internal/internal-pool-resolver.ts src/tests/swap-page.test.tsx src/tests/internal-pool-resolver.test.ts
git commit -m "refactor: route swap modes through selection orchestrator"
```

---

## Task 9: Merge Post-Tx Balance and Price Refresh

**Files:**
- Create: `src/swap/post-tx-refresh.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/post-tx-refresh.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

Add tests proving:

- Hash and receipt callbacks within a debounce window collapse into one refresh.
- Post-tx refresh executes one aggregate3 containing balances and Handler price when price is needed.
- Post-tx refresh does not run RouteFi quote or allowance.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/post-tx-refresh.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL because current post-tx price and balance are split.

**Step 3: Implement**

Add `schedulePostTxRefresh(reason)` with:

- debounce `1500ms`
- balance items for tokenIn/tokenOut
- Handler price item only if current mode needs price display
- stale selection checks before state writes

**Step 4: Run tests**

Run:

```bash
pnpm test:unit src/tests/post-tx-refresh.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/swap/post-tx-refresh.ts src/pages/swap/SwapPage.tsx src/tests/post-tx-refresh.test.ts src/tests/swap-page.test.tsx
git commit -m "perf: merge post transaction refresh reads"
```

---

## Task 10: Documentation and Browser Verification

**Files:**
- Modify: `docs/temp-dev-event-timer-aggregate3.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/README.md`
- Test: browser manual verification

**Step 1: Update docs**

Document:

- `swap-mode` dev events.
- Selection orchestrator aggregate3 contents.
- RouteFi init aggregate3 contents.
- RouteFi amount refresh aggregate3 contents.
- Allowance one-shot event is independent.
- Native-wrap mode price interval.
- Internal modes are handed off but not yet internally optimized.

**Step 2: Run verification commands**

Run:

```bash
pnpm test:unit src/tests/swap-mode-orchestrator.test.ts src/tests/routefi-mode-init.test.ts src/tests/routefi-amount-refresh.test.ts src/tests/allowance-readiness.test.ts src/tests/swap-page.test.tsx
pnpm build
pnpm run check:prod-logs
```

Expected: PASS.

**Step 3: Browser verification**

Run or reuse existing dev server:

```bash
pnpm dev --host 127.0.0.1
```

Using Chrome:

1. Load Swap page and verify idle triggers one `swap-mode selection:start/end`.
2. Select a common-token RouteFi pair and verify Handler detect does not include common tokens.
3. Select a native-wrap pair and verify RouteFi quote/allowance do not run.
4. Select a RouteFi pair with no amount and verify one `routefi:init` aggregate3 contains seed quote + tax expectedOut.
5. Enter amount and verify each `routefi:amount-refresh` tick maps to one `aggregate3:start` with Handler price + RouteFi quote only.
6. Clear amount and verify routefi amount refresh stops.
7. Verify allowance read occurs at most once per `{ chainId, account, tokenIn, spender }`.

**Step 4: Commit**

```bash
git add docs/temp-dev-event-timer-aggregate3.md docs/frontend-reuse-guide.md docs/plans/README.md
git commit -m "docs: document swap mode orchestrator events"
```

---

## Acceptance Checklist

- Common tokens are filtered before Handler detect and default to `routefi`.
- Token selection has one orchestrator entrypoint.
- First page idle triggers the selection orchestrator once.
- Native-wrap is detected before any Handler detect or RouteFi quote.
- Selection aggregate3 contains detect, balances and missing metadata only; native-wrap selection aggregate3 omits detect but keeps balances.
- Selection aggregate3 never contains allowance.
- Handler detect failure retries 3 times; after all retries, UI shows an error and mode falls back to RouteFi.
- RouteFi mode init runs one aggregate3 for seed quote + tax expectedOut.
- Handler tax simulation remains `aggregate3Value`.
- RouteFi amount refresh uses debounce 300ms.
- RouteFi amount refresh interval is 1500ms and stops when amount is empty.
- Each RouteFi amount refresh tick emits exactly one normal `aggregate3` with Handler price + RouteFi quote only.
- Allowance is an independent one-shot readiness event and does not repeat on every amount refresh.
- Native-wrap mode runs only its 1500ms native price refresh and no RouteFi quote.
- Internal modes are selected by the orchestrator and handed to existing internal flow.
- `pnpm build`, targeted `pnpm test:unit`, and `pnpm run check:prod-logs` pass.
