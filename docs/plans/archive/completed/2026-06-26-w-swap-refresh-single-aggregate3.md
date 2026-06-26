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
- `fourmeme` 模式初始化触发一次 aggregate3：`_tokenInfos(mainToken)` + `allowance(owner, fourMemeContract)`；募集币自动校正、退出内盘模式等现有逻辑必须保留。
- `fourmeme` 有输入金额时启动 1500ms 金额刷新 aggregate3；无输入金额时停止刷新。
- `fourmeme` 金额刷新：
  - buy exactIn：`_tokenInfos(mainToken)` + `tryBuy(mainToken, 0, inputAmount)`
  - buy exactOut：`_tokenInfos(mainToken)` + `tryBuy(mainToken, outputAmount, 0)`
  - sell exactIn：`_tokenInfos(mainToken)` + `trySell(mainToken, inputAmount)`
  - sell exactOut：`_tokenInfos(mainToken)` 后按 `lastPrice` 本地反推 inputAmount，兼容旧项目行为；此场景不调用 `trySell`；`lastPrice <= 0` 时按 0 处理
- `flap` 模式初始化触发一次 aggregate3：`getTokenV7(mainToken)` + `allowance(owner, flapContract)`。
- `flap` 有输入金额时启动 1500ms 金额刷新 aggregate3：`getTokenV7(mainToken)` + `quoteExactInput(...)`；无输入金额时停止刷新；exactOut 继续不支持。
- `openfour` 模式初始化触发一次 aggregate3：`tokens(mainToken)` + `tokenPhase()` + `getCurveLiquiditySnapshot(mainToken)` + `allowance(owner, openFourContract)`。
- `openfour` 有输入金额时启动 1500ms 金额刷新 aggregate3：
  - buy exactIn：`getCurveLiquiditySnapshot(mainToken)` + `estimateBuyByBudget(...)`
  - buy exactOut：`getCurveLiquiditySnapshot(mainToken)` + `estimateBuy(...)`
  - sell exactIn：`getCurveLiquiditySnapshot(mainToken)` + `estimateSell(...)`
  - sell exactOut：`getCurveLiquiditySnapshot(mainToken)` 后按 `snapshot.lastPrice` 本地反推 inputAmount，兼容 FourMeme 的价格反推策略；`lastPrice <= 0` 时按 0 处理
- `allowance` 不进入 selection aggregate3，也不进入任何 amount-refresh aggregate3；内部模式 init aggregate3 可包含 allowance，RouteFi 仍使用独立 readiness 读取。输入金额后只允许按 `{ chainId, account, tokenIn, spender }` 执行一次，金额变化只用缓存额度比较。
- 所有模式在 swap 判断授权时如果读取不到可用 allowance 缓存，或缓存状态是 failed/stale，必须立即触发一次 allowance 查询并按 key 去重；不能把缓存缺失误判为已授权或永远停留在未知状态。该功能作为 allowance 缓存补充能力存在，即使正常 init 已读取 allowance，也要覆盖账号后连、init allowance 失败和 mode 切换竞态。
- 所有 mode amount-refresh 的 1500ms 轮询启动条件为：已有金额输入、对应 init 已完成、当前没有同 mode 的 1500ms 轮询正在运行；每个 init 事件末尾都要调用一次 amount-refresh bootstrap，避免金额早于 init 完成时漏触发。
- `QuoteSourceRegistry.select()` 和各 `QuoteSource.supports()` 不再参与 swap-refresh 主路径；模式选择由 `selection-orchestrator` 一次性产出。

## Current Problems

当前 `SwapPage` 仍保留多个分散入口：

- `selection-prewarm` 内并发执行 pool kind、seed quote、tax expectedOut、metadata，没有统一输出 swap mode。
- `swap-refresh` 内 `Promise.allSettled([refreshQuote(), refreshPrices(), refreshBalancesDirty(), refreshReadinessPrecheck()])` 让 quote、price、balance、allowance 各自触发 RPC，再依赖 16ms 队列碰运气合批。
- `allowance` 跟 quote/readiness 混在一起，spender 依赖交易模式，不能继续放在选币总 aggregate3。
- 输入金额后的 RouteFi 正式 quote 和 Handler price 仍可能拆成多个 `aggregate3`。
- 内盘 FourMeme / Flap / OpenFour 当前 quote 路径仍由 `QuoteSourceRegistry` / `supports()` 触发重复池子识别，且各自的状态读取、报价读取与 allowance 不是由 mode 事件明确调度。
- 后续计划若只读 allowance 缓存但没有 cache-miss fallback，会导致用户在缓存失效时无法得到正确授权状态。

## Non-Goals

- 不把 `eth_sendTransaction`、`wallet_sendCalls`、receipt polling、gas price、GoPlus、K 线 HTTP 放进 Multicall3。
- 不把 Handler `simulateTokenTaxes` 放进普通 `aggregate3`；它继续走带 value 的 `aggregate3Value`。
- 不开发 Flap exactOut；Flap 仍只支持 exactIn。
- 不把 OpenFour sell exactOut 改成链上精确反推；它按 FourMeme 一样使用 `lastPrice` 兼容反推。
- 不替换 FourMeme sell exactOut 的 `lastPrice` 反推兼容行为；该行为按旧项目方式保留，并在计划和测试中显式标注为兼容路径。
- 不再以“最小改动保留旧四子任务”为目标；高频 RouteFi 路径必须由确定性 orchestrator 生成一次 `aggregate3`。

## Event Model

| Event | Scope | Trigger | RPC policy |
| --- | --- | --- | --- |
| `selection-orchestrator` | `swap-mode` | tokenIn/tokenOut/account/chain 变化；首屏 idle；导入 token 后选中 | 先 native-wrap 判断；随后一次 selection aggregate3；native-wrap 跳过 Handler detect 但保留余额读取 |
| `native-wrap:init` | `swap-mode` | selection 判定 native-wrap | 启动 1500ms native Handler price |
| `routefi:init` | `swap-mode` | selection 判定 RouteFi，且无输入金额或 mode 刚进入 | 一次 aggregate3：seed quote + tax expectedOut |
| `routefi:amount-refresh` | `swap-refresh` | 输入金额 debounce 300ms；之后 1500ms | 一次 aggregate3：Handler price + RouteFi quote |
| `fourmeme:init` | `swap-mode` | selection 判定 FourMeme | 一次 aggregate3：`_tokenInfos` + optional `allowance` |
| `fourmeme:amount-refresh` | `swap-refresh` | FourMeme 模式且有输入金额；之后 1500ms | 一次 aggregate3：`_tokenInfos` + `tryBuy` / `trySell`；sell exactOut 只读 `_tokenInfos` 后按 `lastPrice` 反推 |
| `flap:init` | `swap-mode` | selection 判定 Flap | 一次 aggregate3：`getTokenV7` + optional `allowance` |
| `flap:amount-refresh` | `swap-refresh` | Flap 模式且有输入金额；之后 1500ms | 一次 aggregate3：`getTokenV7` + `quoteExactInput` |
| `openfour:init` | `swap-mode` | selection 判定 OpenFour | 一次 aggregate3：`tokens` + `tokenPhase` + `getCurveLiquiditySnapshot` + optional `allowance` |
| `openfour:amount-refresh` | `swap-refresh` | OpenFour 模式且有输入金额；之后 1500ms | 一次 aggregate3：snapshot + estimate；sell exactOut 只读 snapshot 后按 `lastPrice` 反推 |
| `allowance:readiness` | `allowance` | RouteFi 独立授权读取；任一模式缓存缺失/failed/stale 时兜底补查 | 独立一次 allowance 读取，按 key 去重 |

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
- Handler detect item in the selection aggregate3 must use `allowFailure=true`; this preserves balance/metadata results when detect fails.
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

- Entering RouteFi mode executes one init aggregate3 containing seed quote and tax expectedOut items.
- If RouteFi mode is entered while an amount is already active, init still runs once so tax expectedOut / tax simulation are not skipped.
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

When `activeSwapMode === 'routefi'`:

- Run RouteFi init once per selection key.
- Store seed quote as local `QuoteRate.source='seed'`.
- Store tax expectedOut by token for tax simulation.
- At the end of init, call the shared amount-refresh bootstrap once; it only starts polling when amount refresh conditions are satisfied.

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
- enabled only when `activeSwapMode === 'routefi' && hasActiveAmount && routefiInitReady && !routefiAmountRefreshRunning`
- no amount means no RouteFi amount refresh task
- after RouteFi init finishes, call the same scheduler bootstrap to avoid missing the first amount refresh when the amount existed before init completed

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

## Task 7: Add Allowance Cache, Init Items and Fallback Fetch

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
- FourMeme amount refresh never reads allowance.
- Flap and OpenFour amount refresh never read allowance.
- Internal mode init aggregate3 may include allowance when wallet is connected and input token is ERC20.
- RouteFi uses an independent allowance readiness read after wallet + amount + quote context are available.
- FourMeme uses the FourMeme contract spender; Flap uses the Flap contract spender; OpenFour uses the OpenFour contract spender; RouteFi uses the RouteFi spender.
- Amount changes reuse cached raw allowance and only recompute local approval readiness.
- Reading a missing, failed, or stale allowance cache entry immediately triggers one allowance query for the same key.
- Duplicate cache-miss fallback reads are deduped by `{ chainId, account, tokenIn, spender }`.
- Submit/final quote readiness waits for the fallback read result before deciding `needApprove`.
- Internal init allowance failure does not fail the whole init aggregate3.
- Approve receipt optimistically writes `MAX_UINT256_APPROVAL` into the allowance cache for the approved key; only when later submit/build detects missing/failed/stale cache does it refetch.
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
  allowance?: bigint;
  status: 'idle' | 'loading' | 'ready' | 'failed' | 'stale';
  updatedAt?: number;
}

export function buildAllowanceReadItem(input: {
  chainId: number;
  owner?: `0x${string}`;
  token: Token;
  spender?: `0x${string}`;
}): AggregateReadItem<bigint> | undefined;

export async function ensureAllowanceReady(input: {
  chainId: number;
  owner: `0x${string}`;
  token: Token;
  spender: `0x${string}`;
  read?: typeof readErc20Allowance;
}): Promise<AllowanceReadinessState>;
```

Rules:

- `buildAllowanceReadItem()` returns `undefined` for native input token, missing owner, or missing spender.
- Internal mode init plans may include `buildAllowanceReadItem()` in the same aggregate3 as their mode init reads.
- Allowance items inside internal init aggregate3 must use `allowFailure=true`; allowance failure must not block mode init.
- RouteFi keeps using `ensureAllowanceReady()` as an independent one-shot readiness read.
- Amount refresh plans must not include allowance for any mode.
- `needApprove` is derived locally after quote decode using cached allowance.
- `ensureAllowanceReady()` first checks cache; if the cache is missing, failed, or stale, it immediately reads allowance and updates cache.
- In-flight fallback reads are shared for the same key.
- Approve receipt success updates the cache to `MAX_UINT256_APPROVAL` instead of immediately re-reading allowance.
- Account/token/spender change or explicit stale marking invalidates the cache.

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

## Task 8: Implement Internal Mode Initialization and Amount Refresh

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/quotes/internal/fourmeme-quote-source.ts`
- Modify: `src/quotes/internal/flap-quote-source.ts`
- Modify: `src/quotes/internal/openfour-quote-source.ts`
- Modify: `src/quotes/internal/internal-trade-plan.ts`
- Modify: `src/quotes/internal/internal-pool-resolver.ts`
- Create: `src/swap/fourmeme-mode.ts`
- Create: `src/swap/flap-mode.ts`
- Create: `src/swap/openfour-mode.ts`
- Test: `src/tests/fourmeme-mode.test.ts`
- Test: `src/tests/fourmeme-quote-source.test.ts`
- Test: `src/tests/flap-mode.test.ts`
- Test: `src/tests/flap-quote-source.test.ts`
- Test: `src/tests/openfour-mode.test.ts`
- Test: `src/tests/openfour-quote-source.test.ts`
- Test: `src/tests/internal-trade-plan.test.ts`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/internal-pool-resolver.test.ts`

**Step 1: Write failing tests**

Add tests proving:

- Selection orchestrator can resolve `fourmeme`, `flap`, and `openfour`.
- Internal modes do not run RouteFi init, RouteFi amount refresh, or Handler tax simulation.
- `fourmeme:init` executes one aggregate3 containing `_tokenInfos(mainToken)` and optional allowance.
- FourMeme raised-token correction still replaces the other selected token when `_tokenInfos.quote` differs from the current raised token.
- `flap:init` executes one aggregate3 containing `getTokenV7(mainToken)` and optional allowance.
- Flap raised-token correction still uses `getTokenV7.quoteTokenAddress`.
- `openfour:init` executes one aggregate3 containing `tokens(mainToken)`, `tokenPhase()`, `getCurveLiquiditySnapshot(mainToken)`, and optional allowance.
- OpenFour raised-token correction still uses `tokens(mainToken).quoteAsset`, and migrated/phase-invalid tokens are rejected.
- Existing exit-internal-mode logic is preserved when the user switches away from an internal token pair.
- Internal init allowance is omitted for native input token and included for ERC20 input token.
- Amount changes do not re-read allowance; they compare against cached raw allowance.
- FourMeme, Flap and OpenFour amount refresh start only when amount exists and stop when amount is empty.
- Each internal amount refresh tick executes one direct aggregate3.
- buy exactIn aggregate3 contains `_tokenInfos(mainToken)` and `tryBuy(mainToken, 0, inputAmount)`.
- buy exactOut aggregate3 contains `_tokenInfos(mainToken)` and `tryBuy(mainToken, outputAmount, 0)`.
- sell exactIn aggregate3 contains `_tokenInfos(mainToken)` and `trySell(mainToken, inputAmount)`.
- sell exactOut aggregate3 contains `_tokenInfos(mainToken)` only, then locally computes `inputAmount = outputAmount * 1e18 / lastPrice`; `lastPrice <= 0` produces input amount 0.
- Flap amount refresh contains `getTokenV7(mainToken)` and `quoteExactInput(...)`.
- Flap exactOut remains unsupported and does not start quote reads.
- OpenFour buy exactIn amount refresh contains `getCurveLiquiditySnapshot(mainToken)` and `estimateBuyByBudget(...)`.
- OpenFour buy exactOut amount refresh contains `getCurveLiquiditySnapshot(mainToken)` and `estimateBuy(...)`.
- OpenFour sell exactIn amount refresh contains `getCurveLiquiditySnapshot(mainToken)` and `estimateSell(...)`.
- OpenFour sell exactOut amount refresh contains `getCurveLiquiditySnapshot(mainToken)` only, then locally computes `inputAmount = outputAmount * 1e18 / snapshot.lastPrice`; `lastPrice <= 0` produces input amount 0.
- OpenFour sell exactOut no longer throws in `buildInternalFinalQuote()`; final tx uses `sell(mainToken, maxInputAmount, outputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF)`.
- OpenFour sell exactOut receive input is editable; Flap receive input remains readonly.

**Step 2: Run failing tests**

Run:

```bash
pnpm test:unit src/tests/fourmeme-mode.test.ts src/tests/flap-mode.test.ts src/tests/openfour-mode.test.ts src/tests/fourmeme-quote-source.test.ts src/tests/flap-quote-source.test.ts src/tests/openfour-quote-source.test.ts src/tests/internal-trade-plan.test.ts src/tests/swap-page.test.tsx src/tests/internal-pool-resolver.test.ts
```

Expected: FAIL until internal mode plans and wiring exist.

**Step 3: Implement internal init plans**

Create:

```ts
export function buildFourMemeInitPlan(input: FourMemeModeInput): AggregateReadPlan;
export function buildFlapInitPlan(input: FlapModeInput): AggregateReadPlan;
export function buildOpenFourInitPlan(input: OpenFourModeInput): AggregateReadPlan;
```

Rules:

- `buildFourMemeInitPlan()` includes `_tokenInfos(mainToken)` and optional `allowance`.
- `buildFlapInitPlan()` includes `getTokenV7(mainToken)` and optional `allowance`.
- `buildOpenFourInitPlan()` includes `tokens(mainToken)`, `tokenPhase()` on the main token address, `getCurveLiquiditySnapshot(mainToken)`, and optional `allowance`.
- Optional allowance uses `buildAllowanceReadItem()` with the mode contract as spender.
- Optional allowance item must use `allowFailure=true`; decode failures write a failed/stale cache entry and are handled by `ensureAllowanceReady()`.
- Decode init data into mode context caches before starting amount refresh.
- Flap init must cache `getTokenV7.quoteTokenAddress`; amount refresh uses this cached quote token when building `quoteExactInput`.

**Step 4: Implement internal amount refresh plans**

Create:

```ts
export function buildFourMemeAmountRefreshPlan(input: FourMemeAmountRefreshInput): AggregateReadPlan;
export function decodeFourMemeAmountRefresh(input: FourMemeAmountRefreshDecodeInput): QuoteResult;
export function buildFlapAmountRefreshPlan(input: FlapAmountRefreshInput): AggregateReadPlan;
export function decodeFlapAmountRefresh(input: FlapAmountRefreshDecodeInput): QuoteResult;
export function buildOpenFourAmountRefreshPlan(input: OpenFourAmountRefreshInput): AggregateReadPlan;
export function decodeOpenFourAmountRefresh(input: OpenFourAmountRefreshDecodeInput): QuoteResult;
```

Rules:

- `buildFourMemeAmountRefreshPlan()` always includes `_tokenInfos(mainToken)`.
- For buy exactIn, add `tryBuy(mainToken, 0n, inputAmount)`.
- For buy exactOut, add `tryBuy(mainToken, outputAmount, 0n)`.
- For sell exactIn, add `trySell(mainToken, inputAmount)`.
- For sell exactOut, do not add `trySell`; decode `_tokenInfos.lastPrice` and keep the current compatibility formula:

```ts
const requiredInputAmount = lastPrice <= 0n ? 0n : (outputAmount * 10n ** 18n) / lastPrice;
const maxInputAmount = applyMaxSlippageValue(requiredInputAmount, slippageBps);
```

- Reuse existing `FourMemeRawQuote` shape so `buildInternalFinalQuote()` and existing submit logic continue to work.
- Execute amount refresh with `executeAggregateReadPlan({ source: 'fourmeme:amount-refresh' })`.
- `lastPrice <= 0n` produces `requiredInputAmount = 0n` and `maxInputAmount = 0n`; do not throw.
- `buildFlapAmountRefreshPlan()` includes `getTokenV7(mainToken)` and `quoteExactInput`.
- Flap `quoteExactInput` must use the cached `quoteTokenAddress` from `flap:init` for quote token, while UI may display native BNB.
- The refreshed `getTokenV7` result updates the Flap mode cache for future ticks; if `quoteTokenAddress` changes, restart the mode init before the next quote.
- `buildOpenFourAmountRefreshPlan()` includes `getCurveLiquiditySnapshot(mainToken)` and one estimator except sell exactOut.
- OpenFour buy exactIn uses `estimateBuyByBudget(mainToken, trader, inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF)`.
- OpenFour buy exactOut uses `estimateBuy(mainToken, trader, outputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF)`.
- OpenFour sell exactIn uses `estimateSell(mainToken, trader, inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF)`.
- OpenFour sell exactOut does not call `estimateSell`; decode `snapshot.lastPrice` and keep the compatibility formula:

```ts
const requiredInputAmount = snapshot.lastPrice <= 0n ? 0n : (outputAmount * 10n ** 18n) / snapshot.lastPrice;
const maxInputAmount = applyMaxSlippageValue(requiredInputAmount, slippageBps);
```

- Reuse existing `FlapRawQuote` and `OpenFourRawQuote` shapes; update `buildInternalFinalQuote()` so OpenFour sell exactOut uses `sell(mainToken, raw.inputAmount, raw.minOutputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF)` instead of throwing.
- Execute with source labels `flap:amount-refresh` and `openfour:amount-refresh`.

**Step 5: Wire internal modes**

When `activeSwapMode` is an internal mode:

- Run the matching init once per `{ chainId, inputToken, outputToken, mainToken, account }`.
- Decode init data and preserve raised-token auto correction.
- Preserve the current exit-internal-mode behavior when the pair no longer matches an internal token flow.
- Store allowance result from init aggregate3 into the allowance readiness cache.
- If init did not include allowance, but swap later needs authorization and cache is missing/failed/stale, call `ensureAllowanceReady()` immediately.
- If no amount exists, unregister the mode amount refresh.
- If amount exists, init has completed, and there is no running mode amount refresh, register one `globalRefreshScheduler` task with `intervalMs = 1500`.
- At the end of each internal mode init, call the same amount-refresh bootstrap once; this prevents missing the first refresh when the amount existed before init completed.
- Update Swap UI readonly rules: Flap receive input remains readonly, but OpenFour sell receive input must be editable so users can trigger sell exactOut.
- Decode all aggregate3 results first, then update quote UI after stale context checks.
- Do not call Handler tax simulation for internal modes.

**Step 6: Remove registry selection from internal refresh paths**

Stop calling `QuoteSourceRegistry.select()` / internal `supports()` from internal amount refresh:

- The selection orchestrator owns mode detection.
- Internal refresh receives `InternalPoolMatch` / mode context from selection and init.
- Keep or delete registry code only after `rg "QuoteSourceRegistry|\\.supports\\(" src tests` confirms no remaining required callers.

**Step 7: Run tests**

Run:

```bash
pnpm test:unit src/tests/fourmeme-mode.test.ts src/tests/flap-mode.test.ts src/tests/openfour-mode.test.ts src/tests/fourmeme-quote-source.test.ts src/tests/flap-quote-source.test.ts src/tests/openfour-quote-source.test.ts src/tests/internal-trade-plan.test.ts src/tests/swap-page.test.tsx src/tests/internal-pool-resolver.test.ts
```

Expected: PASS.

**Step 8: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/quotes/internal/fourmeme-quote-source.ts src/quotes/internal/flap-quote-source.ts src/quotes/internal/openfour-quote-source.ts src/quotes/internal/internal-trade-plan.ts src/quotes/internal/internal-pool-resolver.ts src/swap/fourmeme-mode.ts src/swap/flap-mode.ts src/swap/openfour-mode.ts src/tests/fourmeme-mode.test.ts src/tests/flap-mode.test.ts src/tests/openfour-mode.test.ts src/tests/fourmeme-quote-source.test.ts src/tests/flap-quote-source.test.ts src/tests/openfour-quote-source.test.ts src/tests/internal-trade-plan.test.ts src/tests/swap-page.test.tsx src/tests/internal-pool-resolver.test.ts
git commit -m "feat: refresh internal swap modes with aggregate reads"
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
- Modify: `docs/archive/temporary/temp-dev-event-timer-aggregate3.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/README.md`
- Test: browser manual verification

**Step 1: Update docs**

Document:

- `swap-mode` dev events.
- Selection orchestrator aggregate3 contents.
- RouteFi init aggregate3 contents.
- RouteFi amount refresh aggregate3 contents.
- FourMeme / Flap / OpenFour init and amount refresh aggregate3 contents.
- Allowance init aggregate3 items, RouteFi one-shot readiness, and cache-miss fallback fetch.
- Native-wrap mode price interval.
- Internal modes are optimized in this plan; Flap exactOut remains unsupported.

**Step 2: Run verification commands**

Run:

```bash
pnpm test:unit src/tests/swap-mode-orchestrator.test.ts src/tests/routefi-mode-init.test.ts src/tests/routefi-amount-refresh.test.ts src/tests/allowance-readiness.test.ts src/tests/swap-page.test.tsx
pnpm test:unit src/tests/fourmeme-mode.test.ts src/tests/flap-mode.test.ts src/tests/openfour-mode.test.ts src/tests/fourmeme-quote-source.test.ts src/tests/flap-quote-source.test.ts src/tests/openfour-quote-source.test.ts src/tests/internal-trade-plan.test.ts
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
7. Verify allowance read occurs at most once per `{ chainId, account, tokenIn, spender }`, and clearing the cache or forcing failed/stale state triggers one immediate fallback read.
8. Select a FourMeme pair and verify `fourmeme:init` aggregate3 reads `_tokenInfos` + allowance when input is ERC20.
9. Enter FourMeme buy/sell amounts and verify each `fourmeme:amount-refresh` tick maps to one `aggregate3:start` with the expected `_tokenInfos` + `tryBuy` / `trySell` shape.
10. For FourMeme sell exactOut, verify the aggregate3 only reads `_tokenInfos` and uses `lastPrice` to calculate the required input amount; `lastPrice <= 0` yields 0.
11. Select a Flap pair and verify `flap:init` aggregate3 reads `getTokenV7` + allowance, and `flap:amount-refresh` reads `getTokenV7` + `quoteExactInput`.
12. Select an OpenFour pair and verify `openfour:init` aggregate3 reads `tokens` + `tokenPhase` + snapshot + allowance.
13. Verify OpenFour amount refresh reads snapshot + the matching estimator, and sell exactOut reads only snapshot before using `lastPrice`; `lastPrice <= 0` yields 0.
14. Verify OpenFour sell receive input is editable and can trigger exactOut, while Flap receive input remains readonly.
15. Verify OpenFour sell exactOut final quote builds a `sell` tx and does not throw `openfourExactOutSellUnsupported`.

**Step 4: Commit**

```bash
git add docs/archive/temporary/temp-dev-event-timer-aggregate3.md docs/frontend-reuse-guide.md docs/plans/README.md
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
- RouteFi amount refresh interval is 1500ms and starts only when amount exists, init is ready, and no same-mode amount refresh is already running.
- Each RouteFi amount refresh tick emits exactly one normal `aggregate3` with Handler price + RouteFi quote only.
- Allowance is read through internal init aggregate3 or RouteFi one-shot readiness, never through amount refresh.
- Missing, failed, or stale allowance cache immediately triggers one deduped fallback allowance read.
- Approve receipt success updates allowance cache optimistically and does not immediately force a duplicate allowance read.
- Native-wrap mode runs only its 1500ms native price refresh and no RouteFi quote.
- FourMeme mode initialization reads `_tokenInfos` and optional allowance in one aggregate3.
- FourMeme amount refresh uses one 1500ms aggregate3 and stops when amount is empty.
- FourMeme sell exactOut keeps the explicit `lastPrice` compatibility formula and does not call `trySell`; `lastPrice <= 0` yields 0.
- Flap mode initialization reads `getTokenV7` and optional allowance in one aggregate3.
- Flap amount refresh uses one 1500ms aggregate3 with `getTokenV7` + `quoteExactInput`, and `quoteExactInput` uses the cached quote token from init; Flap exactOut remains unsupported.
- OpenFour mode initialization reads `tokens`, `tokenPhase`, snapshot and optional allowance in one aggregate3.
- OpenFour amount refresh uses one 1500ms aggregate3 and starts only when amount exists, init is ready, and no same-mode amount refresh is already running.
- OpenFour sell exactOut uses `snapshot.lastPrice` compatibility formula and does not call `estimateSell`; `lastPrice <= 0` yields 0.
- OpenFour sell exactOut receive input is editable and final quote builds an OpenFour `sell` transaction instead of throwing.
- `QuoteSourceRegistry.select()` / `supports()` are not used by the new swap-refresh main path.
- `pnpm build`, targeted `pnpm test:unit`, and `pnpm run check:prod-logs` pass.
