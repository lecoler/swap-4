# W Performance RPC Structure Follow-Up Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 针对最新项目审查中的 5 个主要改进点，继续降低首屏主包与 RPC 调用压力，并收敛流动性页、全局样式和旧注释残留。

**Architecture:** 本计划分 5 个独立阶段执行：Swap 主包依赖收敛、Liquidity aggregate3 读计划、LiquidityPage 模块化、全局 CSS 分层、旧兼容表述清理。所有阶段都保持现有交易语义、RPC provider 边界、i18n 英文 key 策略和已完成的 Swap aggregate3 机制，不新增框架或依赖。

**Tech Stack:** Preact、TypeScript、Vite dynamic import、Vitest、viem、Multicall3 aggregate3、现有 CSS primitives、pnpm。

---

## Scope

本计划覆盖最新审查提出的 1-5 点：

1. 主包仍偏大，继续压缩 `App-*.js`。
2. 流动性页 RPC 读取还没有对齐 Swap 的 aggregate3 模型。
3. `LiquidityPage.tsx` 仍然过大，需要继续模块化。
4. `src/styles/index.css` 仍偏重，需要继续拆分全局样式层。
5. 少量“旧/兼容”注释和命名会误导后续开发，需要清理成当前规则表达。

明确不包含：

- 不做 Binance DApp 钱包专项验收计划。
- 不改变钱包 provider 与内置 RPC 的职责边界。
- 不恢复历史版本兼容逻辑。
- 不引入 Tailwind、CSS Modules、CSS-in-JS、terser、lightningcss 或新的状态库。
- 不修改合约、不改交易 calldata 语义、不改滑点、测税和授权业务规则。

## Current Baseline

最近完整验证：

- `pnpm run check` 通过。
- `132` 个测试文件、`682` 个测试通过。
- `pnpm run check:i18n` 通过，当前要求 `346` 个 i18n key。
- `pnpm run check:prod-logs` 通过。
- `pnpm exec tsc --noEmit --noUnusedLocals --noUnusedParameters` 通过。

当前构建核心体积：

| 产物 | 当前状态 |
| --- | ---: |
| `assets/App-*.js` | `395.63KB min / 121.15KB gzip`，仍触发 Vite `350KB` 单 chunk 警告 |
| `assets/index-*.css` | `59.14KB min / 10.85KB gzip` |
| `assets/LiquidityPage-*.js` | `43.22KB min / 13.20KB gzip` |
| `assets/LiquidityPage-*.css` | `18.78KB min / 3.19KB gzip` |

关键源码现状：

- `src/app/layout/AppShell.tsx` 静态 import `SwapPage`。
- `src/features/swap/page/SwapPage.tsx` 仍直接 import `createDefaultQuoteSourceRegistry()`、`loadTokenList()`、`SwapPanel`、多个 hooks 与 helper。
- `src/features/liquidity/adapters/v2/v2-adapter-base.ts` 仍用 `Promise.all(readContract)` 读取池信息。
- `src/features/liquidity/adapters/v3/v3-adapter-base.ts` 仍用 `Promise.all(readContract)` 和逐个 `tokenOfOwnerByIndex/positions` 扫描仓位。
- `src/features/liquidity/page/LiquidityPage.tsx` 约 1400+ 行，页面状态和链上动作编排仍集中。
- `src/styles/index.css` 约 3400+ 行，已有 `src/styles/primitives.css`，但全局入口仍偏大。

## Success Criteria

| 指标 | 目标 |
| --- | --- |
| 行为 | Swap / Liquidity 主流程行为不变 |
| 测试 | 每阶段至少跑相关单测；最终跑 `pnpm run check` |
| 主包 | `App-*.js` 不增长；争取低于当前 `121.15KB gzip` |
| RPC | Liquidity 池信息和仓位读取减少独立 RPC 次数 |
| CSS | 全局 CSS 更分层，不把 route-only 样式塞回首屏 |
| 兼容残留 | 代码注释不再表达“维护旧版本兼容”的误导含义 |
| 文档 | 更新 `docs/performance-budget.md`、`docs/frontend-reuse-guide.md`、`docs/project-status.md` 和 `docs/plans/README.md` |

---

## Recommended Execution Order

每个阶段单独提交，方便回滚：

1. `perf: trim swap first-screen dependency graph`
2. `perf: aggregate liquidity read paths`
3. `refactor: split liquidity page orchestration`
4. `refactor: split global css layers`
5. `docs/refactor: remove stale compatibility wording`

不建议并行执行阶段 1、2、3。阶段 1 和阶段 3 都会触碰页面编排，阶段 2 和阶段 3 都会影响流动性数据流；串行执行更容易定位回归。

---

## Task 0: Baseline Snapshot

**Files:**

- Read: `docs/performance-budget.md`
- Read: `src/app/layout/AppShell.tsx`
- Read: `src/features/swap/page/SwapPage.tsx`
- Read: `src/features/liquidity/page/LiquidityPage.tsx`
- Read: `src/features/liquidity/adapters/v2/v2-adapter-base.ts`
- Read: `src/features/liquidity/adapters/v3/v3-adapter-base.ts`

**Step 1: Run strict type and project checks**

Run:

```bash
pnpm exec tsc --noEmit --noUnusedLocals --noUnusedParameters
pnpm run check
```

Expected:

- TypeScript passes.
- Vitest passes.
- i18n passes.
- Production build passes.

**Step 2: Record current build output**

Run:

```bash
pnpm run build
```

Record:

- `assets/App-*.js`
- `assets/index-*.css`
- `assets/LiquidityPage-*.js`
- `assets/LiquidityPage-*.css`

Only update `docs/performance-budget.md` after implementation stages produce meaningful changes.

---

## Task 1: Trim Swap First-Screen Dependency Graph

**Goal:** 继续降低 `App-*.js` 主包，重点不是把默认 Swap 页整体懒加载成空白，而是把 Swap 首屏不需要的依赖从静态 import 图里移出。

**Files:**

- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `src/features/swap/page/swap-page-helpers.ts`
- Create: `src/features/swap/page/swap-final-quote-runtime.ts`
- Create: `src/features/swap/page/swap-token-list-runtime.ts`
- Create: `src/features/swap/page/swap-display-helpers.ts`
- Create: `src/features/swap/page/swap-selection-helpers.ts`
- Test: `tests/unit/swap-page.test.tsx`
- Test: `tests/unit/swap-page-helpers.test.ts`

### Step 1.1: Move final quote builder out of `SwapPage.tsx`

Current risk:

- `SwapPage.tsx` defines `buildFinalQuoteForSource()`.
- Even though internals are dynamic imports, the type and helper still live in the default page module.

Create `src/features/swap/page/swap-final-quote-runtime.ts`:

```ts
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { RouteFiExecutionMode } from '../../../domains/routefi/onchain/final-quote';
import type { FinalQuote, Token } from '../../../domains/routefi/types';

export async function buildFinalQuoteForSource(input: {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  routeFiExecutionMode?: RouteFiExecutionMode;
}): Promise<FinalQuote> {
  // Move the existing implementation here unchanged.
}
```

Then remove `buildFinalQuoteForSource` from `SwapPage.tsx` and stop passing it through hook inputs. The function is currently passed into both `useSwapSubmit()` and `useSwapRefreshEffect()`; after this task, `swap-submit-runtime.ts` and `swap-refresh-runtime.ts` must import `swap-final-quote-runtime.ts` internally only at the point they need to build a final quote.

Required input type changes:

- Remove `buildFinalQuoteForSource` from `UseSwapSubmitInput`.
- Remove `buildFinalQuoteForSource` from `use-swap-refresh-effect.ts` input and `swap-refresh-runtime.ts` runtime input.
- Add a cached loader in each runtime or a shared local loader:

```ts
let finalQuoteRuntimePromise: Promise<typeof import('./swap-final-quote-runtime')> | undefined;

function loadFinalQuoteRuntime() {
  finalQuoteRuntimePromise ??= import('./swap-final-quote-runtime').catch((error) => {
    finalQuoteRuntimePromise = undefined;
    throw error;
  });
  return finalQuoteRuntimePromise;
}
```

Use the loaded runtime at current call sites:

```ts
const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
const nextFinalQuote = await buildFinalQuoteForSource({ ... });
```

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx tests/unit/swap-machine.test.ts
```

Expected: pass.

### Step 1.2: Move token list loading into a runtime helper

Current risk:

- `SwapPage.tsx` statically imports `loadTokenList()`.
- Token list loading is not needed to render the first frame when local/common token fallback already exists.

Create `src/features/swap/page/swap-token-list-runtime.ts`:

```ts
import { loadTokenList } from '../../../domains/tokens/load-token-list';
import type { Token } from '../../../domains/routefi/types';

export async function loadSwapTokenList(chainId: number): Promise<Token[]> {
  return loadTokenList(chainId);
}
```

Update the existing token-list effect in `SwapPage.tsx` to import `loadSwapTokenList()` dynamically after first render / idle path.

Rules:

- First render must still use `initialTokenList(chainId)`.
- Do not block initial form render on token-list loading.
- Do not reintroduce old Java token list behavior.

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx tests/unit/swap-page-helpers.test.ts
pnpm run build
```

Expected:

- Tests pass.
- App chunk does not grow.

### Step 1.3: Split `swap-page-helpers.ts` by dependency weight

Current risk:

- `swap-page-helpers.ts` mixes first-screen display helpers, token fallback, Handler pool kind helpers, native-wrap labels, internal progress helpers, tax token helpers and async context helpers.
- A light import can accidentally drag heavier domain imports into `App`.

Split into:

| New file | Contents |
| --- | --- |
| `swap-display-helpers.ts` | `previewInput`、`previewOutput`、`routeFiDisplayAmount`、`hasPositiveDisplayAmount`、`safeDecimalToUnits` |
| `swap-selection-helpers.ts` | `fallbackTokens`、`initialTokenList`、`refreshTokenFromList`、`resolveDefaultOppositeToken` |
| Keep `swap-page-helpers.ts` | Temporary barrel only during migration, then remove if imports are updated |

Rules:

- Prefer direct imports from new helper files.
- Avoid long-term barrel wrappers unless needed by tests.
- After migration, run `rg "swap-page-helpers" src tests` and reduce imports to only functions still intentionally kept there.

Run:

```bash
pnpm vitest run tests/unit/swap-page-helpers.test.ts tests/unit/swap-page.test.tsx
pnpm exec tsc --noEmit --noUnusedLocals --noUnusedParameters
pnpm run build
```

Expected:

- Tests pass.
- No unused export remains.
- `App-*.js` gzip should not increase; if it increases, inspect imported dependency graph before committing.

### Step 1.4: Audit quote registry static import before changing it

Current code:

- `SwapPage.tsx` creates `const quoteRegistry = createDefaultQuoteSourceRegistry();`.
- Registry itself is small, but it statically imports `RouteFiOnchainQuoteSource` and `NativeWrapQuoteSource`.

Default decision:

- Keep `quoteRegistry` static unless the build after Steps 1.1-1.3 still shows `default-quote-source-registry` / `routefi-onchain-quote-source` as a meaningful `App` chunk contributor.
- Do not change quote registry loading just because it is theoretically possible; this registry is part of core Swap behavior and a lazy boundary here touches both submit and refresh fallbacks.

If build inspection proves it is still a material contributor, move it behind a small getter and update all consumers to accept a loader rather than a concrete registry:

```ts
let quoteRegistryPromise: Promise<QuoteSourceRegistry> | undefined;

export function loadDefaultQuoteRegistry() {
  quoteRegistryPromise ??= import('../../../domains/quotes/default-quote-source-registry')
    .then((module) => module.createDefaultQuoteSourceRegistry());
  return quoteRegistryPromise;
}
```

Required behavior if this optional change is executed:

- `SwapPage` no longer constructs `quoteRegistry` at module scope.
- `swap-submit-runtime.ts` loads the registry only when it needs `requestQuoteFromRegistry()`.
- `swap-refresh-runtime.ts` loads the registry only for stale preview / fallback quote paths.
- Do not delay normal RouteFi direct aggregate3 amount-refresh on the registry loader.

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx tests/unit/swap-mode-orchestrator.test.ts
pnpm run build
```

Expected:

- Behavior unchanged.
- Build chunk list reviewed.

---

## Task 2: Aggregate Liquidity Read Paths

**Goal:** 让流动性页的高频链上读取尽量走一次 `aggregate3`，减少 V2/V3 池信息和用户仓位读取的独立 RPC 次数。

**Files:**

- Modify: `src/features/liquidity/adapters/v2/v2-adapter-base.ts`
- Modify: `src/features/liquidity/adapters/v3/v3-adapter-base.ts`
- Create: `src/features/liquidity/adapters/liquidity-read-items.ts`
- Create: `src/features/liquidity/adapters/v2/v2-read-plan.ts`
- Create: `src/features/liquidity/adapters/v3/v3-read-plan.ts`
- Test: `tests/unit/liquidity-read-plans.test.ts`
- Test: `tests/unit/liquidity-v2-adapter.test.ts`
- Test: `tests/unit/liquidity-v3-adapter.test.ts`

### Step 2.0: Make adapter read clients compatible with aggregate3

Current adapter test clients only implement `readContract`, but `executeAggregateReadPlan()` calls `readMulticall()`, whose client needs `call({ to, data })`.

Update adapter client interfaces:

```ts
import type { ReadMulticallClient } from '../../../../domains/rpc/read-multicall';

interface V2ReadClient extends ReadMulticallClient {
  readContract(args: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
}
```

Use the same shape for `V3ReadClient`.

Rules:

- `createInternalPublicClient()` already provides viem public-client methods; do not create a second public client inside the adapter.
- Unit tests must provide a fake `call()` once a path is converted to aggregate3.
- If a test only exercises transaction calldata builders and never calls read paths, its fake client may remain unused, but the factory helper still needs to satisfy the TypeScript interface.

Test helper guidance:

```ts
function createAggregateCallMock(resultsByFunction: Record<string, unknown>) {
  return vi.fn(async ({ data }: { data: `0x${string}` }) => {
    // Decode aggregate3 input and return encoded aggregate3 output, or reuse readMulticall
    // with a fake read implementation if that is simpler for the test.
    return { data: encodedAggregate3Return };
  });
}
```

If encoding full aggregate3 output makes tests too noisy, add read-plan unit tests that call plan builders directly, and keep adapter tests focused on decoded behavior plus call count.

### Step 2.1: Add common liquidity read item helpers

Create `src/features/liquidity/adapters/liquidity-read-items.ts`:

```ts
import { decodeFunctionResult, encodeFunctionData, type Abi } from 'viem';
import type { AggregateReadItem } from '../../../domains/rpc/aggregate-read-plan';

type EncodeInput = Parameters<typeof encodeFunctionData>[0];
type DecodeInput = Parameters<typeof decodeFunctionResult>[0];

export function buildLiquidityReadItem<T>(input: {
  id: string;
  target: `0x${string}`;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  allowFailure?: boolean;
  decode: (value: unknown) => T;
}): AggregateReadItem<T> {
  return {
    id: input.id,
    target: input.target,
    allowFailure: input.allowFailure ?? false,
    callData: encodeFunctionData({
      abi: input.abi,
      functionName: input.functionName,
      args: input.args ?? [],
    } as EncodeInput),
    decode: (returnData) =>
      input.decode(
        decodeFunctionResult({
          abi: input.abi,
          functionName: input.functionName,
          data: returnData,
        } as DecodeInput) as unknown,
      ),
  };
}
```

Rules:

- Keep this helper adapter-local until proven reusable outside liquidity.
- Do not duplicate `domains/rpc/aggregate-read-plan.ts`.
- Keep ids stable and unique inside each plan; `executeAggregateReadPlan()` throws on duplicate ids.

### Step 2.2: Batch V2 pool metadata

Replace this pattern in `v2-adapter-base.ts`:

```ts
const [token0, token1, reserves, totalSupply] = await Promise.all([
  this.client.readContract(...),
  this.client.readContract(...),
  this.client.readContract(...),
  this.client.readContract(...),
]);
```

With a V2 read plan:

- `v2.pool.token0`
- `v2.pool.token1`
- `v2.pool.reserves`
- `v2.pool.totalSupply`

Use:

```ts
const aggregate = await executeAggregateReadPlan({
  chainId: this.config.chainId,
  source: 'liquidity:v2:pool',
  client: this.client,
  plan,
});
```

Because this passes `this.client` to `executeAggregateReadPlan()`, Step 2.0 must be completed first.

Expected RPC improvement:

- Existing: 4 independent `eth_call` after pair lookup.
- Target: 1 aggregate3 `eth_call` after pair lookup.

Run:

```bash
pnpm vitest run tests/unit/liquidity-v2-adapter.test.ts
```

Expected: pass.

### Step 2.3: Batch V2 user position read

Current `getUserPosition()` calls `getPool()` and then separately reads `balanceOf(account)`.

Implement one of these, in order of preference:

1. If pool address is already known, batch `token0/token1/getReserves/totalSupply/balanceOf` in one aggregate3.
2. If pair lookup must happen first, keep `getPair` as one call, then aggregate the 5 pool reads.

Do not run `getPool()` and then repeat overlapping reads if position lookup can build a richer plan directly.

Run:

```bash
pnpm vitest run tests/unit/liquidity-v2-adapter.test.ts tests/unit/liquidity-page.test.tsx
```

Expected: pass.

### Step 2.4: Batch V3 pool metadata

Replace this pattern in `v3-adapter-base.ts`:

```ts
const [token0, token1, liquidity, slot0] = await Promise.all([
  this.client.readContract(...),
  this.client.readContract(...),
  this.client.readContract(...),
  this.client.readContract(...),
]);
```

With a V3 read plan:

- `v3.pool.token0`
- `v3.pool.token1`
- `v3.pool.liquidity`
- `v3.pool.slot0`

Expected RPC improvement:

- Existing: 4 independent `eth_call` after `getPool`.
- Target: 1 aggregate3 `eth_call` after `getPool`.

Run:

```bash
pnpm vitest run tests/unit/liquidity-v3-adapter.test.ts
```

Expected: pass.

### Step 2.5: Batch V3 explicit position read

For `positionId` path:

- Current flow reads `positions(positionId)` and `ownerOf(positionId)` separately.
- Replace with one aggregate3 containing:
  - `positions(positionId)`
  - `ownerOf(positionId)`

Rules:

- `ownerOf` should be `allowFailure: true` only if current behavior already tolerates missing/burned NFTs. Otherwise keep fail-fast.
- Preserve `matchesPosition()` filtering.

Run:

```bash
pnpm vitest run tests/unit/liquidity-v3-adapter.test.ts
```

Expected: pass.

### Step 2.6: Batch V3 owner position scan in chunks

For no explicit `positionId` path:

Current flow:

1. `balanceOf(account)`
2. N x `tokenOfOwnerByIndex(account, index)`
3. N x `positions(tokenId)`

Target flow:

1. Keep `balanceOf(account)` as a first call, because it determines scan count.
2. Batch all `tokenOfOwnerByIndex` calls in one aggregate3, capped by `MAX_V3_POSITION_SCAN`.
3. Batch all `positions(tokenId)` calls in one aggregate3.

Rules:

- Preserve `MAX_V3_POSITION_SCAN`.
- Preserve pair + fee filtering.
- Do not build a global NFT asset indexer in this plan.
- If `tokenOfOwnerByIndex` item fails, fail the scan unless existing tests require tolerant behavior.

Expected RPC improvement for N positions:

- Existing: `1 + N + N` independent reads.
- Target: `1 + 1 + 1` reads for the scan path.

Run:

```bash
pnpm vitest run tests/unit/liquidity-v3-adapter.test.ts tests/unit/liquidity-page.test.tsx
```

Expected: pass.

### Step 2.7: Add aggregate read tests

Add read-plan tests first, then update adapter tests.

Read-plan tests should verify:

- plan item ids are stable and unique.
- encoded call targets and function names match expected contracts.
- decode functions return the same shape as the old direct `readContract` values.

Then extend adapter tests with fake clients that count calls:

- V2 pool lookup should call aggregate read once after pair lookup.
- V2 position lookup should not duplicate pool reads unnecessarily.
- V3 pool lookup should call aggregate read once after pool lookup.
- V3 explicit position lookup should batch `ownerOf + positions`.
- V3 scan path should batch `tokenOfOwnerByIndex[]` and `positions[]`.

Run:

```bash
pnpm vitest run tests/unit/liquidity-v2-adapter.test.ts tests/unit/liquidity-v3-adapter.test.ts
```

Expected: pass.

---

## Task 3: Split LiquidityPage Orchestration

**Goal:** 降低 `LiquidityPage.tsx` 的状态密度和回归风险，让页面只负责组合，业务状态、提交动作和 V3 表单联动进入独立 hook/模块。

**Files:**

- Modify: `src/features/liquidity/page/LiquidityPage.tsx`
- Create: `src/features/liquidity/page/use-liquidity-form-state.ts`
- Create: `src/features/liquidity/page/use-liquidity-v3-range-state.ts`
- Create: `src/features/liquidity/page/use-liquidity-action-handlers.ts`
- Modify: `src/features/liquidity/use-liquidity-submit.ts`
- Create: `src/features/liquidity/components/ManageLiquidityPanel.tsx`
- Test: `tests/unit/liquidity-page.test.tsx`
- Test: `tests/unit/use-liquidity-submit.test.tsx`

### Step 3.1: Extract form state hook

Move tightly related state out of `LiquidityPage.tsx`:

- `tokenA/tokenB`
- `amountA/amountB`
- `liquidityEditedSide`
- `removePercent`
- `selectedPositionId`
- token selection side

Create `useLiquidityFormState()` returning state and event helpers:

```ts
export function useLiquidityFormState(input: { chainId: number }) {
  // Move existing state and pair-selection helpers here without changing behavior.
  return {
    tokenA,
    tokenB,
    amountA,
    amountB,
    setAmountA,
    setAmountB,
    selectorSide,
    openSelector,
    closeSelector,
    applyTokenSelection,
  };
}
```

Do not move token registry loading, balance polling, pool lookup or position lookup into this hook. Those already have dedicated hooks and moving them here would make the hook too broad.

Run:

```bash
pnpm vitest run tests/unit/liquidity-page.test.tsx tests/unit/liquidity-pair-selector.test.tsx
```

Expected: pass.

### Step 3.2: Extract V3 range state hook

Move V3-only range and auto budget state:

- `v3AddMode`
- `tickLowerInput/tickUpperInput`
- `priceLowerInput/priceUpperInput`
- `initialPriceInput`
- `v3InitialPriceInverted`
- `v3AutoBudgetInput`
- `v3RangeMode`
- `v3RecommendedRangePercent`
- `v3CustomRangePercentInput`

Create `useLiquidityV3RangeState()`.

Rules:

- Keep pure math helpers in existing math/helper files.
- Do not move UI JSX into hook.
- Preserve dynamic import of `v3-auto-amounts`.
- Preserve the existing request/order guard that prevents old async V3 amount calculations from overwriting newer inputs.

Run:

```bash
pnpm vitest run tests/unit/liquidity-page.test.tsx tests/unit/add-liquidity-panel.test.tsx
```

Expected: pass.

### Step 3.3: Extract liquidity action handlers

Move submit-specific action handlers from `LiquidityPage.tsx` into `useLiquidityActionHandlers()`:

- add liquidity submit
- approval handling
- atomic batch attempt
- remove liquidity submit
- collect fees
- burn empty position
- transaction record callback

Rules:

- Reuse the existing `useLiquiditySubmit()` status/error/hash hook; do not create another status hook with overlapping responsibility.
- `useLiquidityActionHandlers()` should receive the `runLiquiditySubmit` function from `useLiquiditySubmit()` and compose named action handlers around it.
- Keep transaction builders in `src/features/liquidity/liquidity-transactions.ts`.
- Hook may dynamically import transaction modules exactly like current page does.
- Do not change gas speed, batch setting or wallet provider behavior.
- Do not merge add/remove/collect/burn into one opaque function. Export named handlers so tests can cover each branch.

Run:

```bash
pnpm vitest run tests/unit/use-liquidity-submit.test.tsx tests/unit/liquidity-transactions.test.ts tests/unit/liquidity-page.test.tsx
```

Expected: pass.

### Step 3.4: Extract manage panel component

Create `src/features/liquidity/components/ManageLiquidityPanel.tsx` for manage tab JSX:

- pool lookup status
- user position status
- selected position info
- remove/collect/burn controls shell
- lazy `RemoveLiquidityCard`

Rules:

- `LiquidityPage.tsx` should pass resolved props into this component.
- No feature-to-feature imports.
- Do not move `AddLiquidityPanel` in this task.

Run:

```bash
pnpm vitest run tests/unit/liquidity-page.test.tsx
pnpm run build
```

Expected:

- Tests pass.
- `LiquidityPage-*.js` does not grow meaningfully; if it grows, inspect whether new component became static heavy import.

### Step 3.5: Keep page line count under control

After extraction:

Run:

```bash
(Get-Content src\features\liquidity\page\LiquidityPage.tsx).Length
```

Target:

- Prefer `<= 900` lines in this plan.
- If line count remains higher, identify the next extraction candidate but do not continue endlessly in this plan.

---

## Task 4: Split Global CSS Layers

**Goal:** 让全局 CSS 结构更清晰，防止后续继续把布局、间距、卡片、字段样式重复写进业务 CSS 或塞回 `index.css`。

**Files:**

- Modify: `src/styles/index.css`
- Modify: `src/styles/primitives.css`
- Create: `src/styles/tokens.css`
- Create: `src/styles/base.css`
- Create: `src/styles/components.css`
- Create: `src/styles/utilities.css`
- Modify: `src/features/liquidity/liquidity.css`
- Modify as needed: component class names using existing `w-*` primitives
- Docs: `docs/frontend-reuse-guide.md`

### Step 4.1: Split CSS entry without behavior changes

Change `src/styles/index.css` into an import barrel:

```css
@import './tokens.css';
@import './base.css';
@import './primitives.css';
@import './components.css';
@import './utilities.css';
```

Move existing blocks mechanically:

| New file | Contents |
| --- | --- |
| `tokens.css` | `:root`、dark theme variables |
| `base.css` | `*`、`html/body/#app`、base typography、focus base |
| `components.css` | shared `.app-*`、dialog、button、select、amount-box、token button |
| `utilities.css` | route loading、visually hidden、small shared utility classes |
| `primitives.css` | keep existing `w-*` primitives |

Rules:

- Do not change selectors in Step 4.1.
- This is a mechanical move only.
- Keep all `@import` statements at the very top of `index.css`; CSS imports must not appear after regular rules.
- Vite production build already minifies CSS. Do not add a CSS minifier dependency in this plan.

Run:

```bash
pnpm run build
git diff --check
```

Expected:

- Build passes.
- CSS output may keep same total size.

### Step 4.2: Expand primitives only for repeated stable patterns

Add only low-level primitives that are already repeated:

- `w-section`
- `w-panel`
- `w-toolbar`
- `w-icon-button-row`
- `w-meta-row`

Rules:

- Do not create one-off primitives for a single component.
- Do not make color/theme-specific business primitives.
- Use CSS variables for spacing customization.

Run:

```bash
pnpm run build
```

Expected: pass.

### Step 4.3: Migrate obvious repeated layout CSS

Candidates:

- shared dialog internal rows
- liquidity low-risk grid/flex wrappers
- repeated card/field shells in settings and details

Rules:

- Keep business semantic class names for selectors that carry domain meaning.
- Add `w-*` classes in JSX where reuse is obvious.
- Avoid changing visual hierarchy.

Run:

```bash
pnpm vitest run tests/unit/swap-settings-dialog.test.tsx tests/unit/liquidity-page.test.tsx tests/unit/swap-panel.test.tsx
pnpm run build
```

Expected: pass.

### Step 4.4: Document CSS reuse rules

Update `docs/frontend-reuse-guide.md`:

- Add CSS layer ownership.
- Add rule: global CSS only for tokens/base/primitives/shared components.
- Add rule: route-only CSS stays under feature CSS.
- Add rule: before writing new layout/spacing/card CSS, check `src/styles/primitives.css`.

Run:

```bash
git diff --check
```

Expected: no whitespace issues.

---

## Task 5: Remove Stale Compatibility Wording

**Goal:** 清理误导性的旧版本/兼容表达，避免后续开发以为项目需要维护历史版本迁移；只保留当前行为描述。

**Files:**

- Modify: `src/features/swap/page/swap-page-helpers.ts`
- Modify: `src/domains/tokens/load-token-list.ts`
- Modify: `src/features/liquidity/use-liquidity-token-registry.ts`
- Review: `src/components/QuoteDetails.tsx`
- Review: `src/components/RoutePath.tsx`
- Review: `src/domains/wallet/use-batch-settings.ts`
- Docs: `docs/project-rules.md`
- Docs: `docs/frontend-reuse-guide.md`

### Step 5.1: Replace old Java token list comments

Replace comments like:

```ts
// 普通兑换已迁移到 CA 询价，无 backend loader 时不要把旧 Java token list 缓存带回页面。
```

With current rule wording:

```ts
// 无 loader 时只合并本地常用 token 与用户自定义 token；普通兑换不依赖远程 token list。
```

Rules:

- Do not add migration code.
- Do not keep old-source naming in active comments unless the code genuinely handles current saved data.
- Because Task 1 may move helper code, find these comments with `rg "旧 Java|backend loader|旧缓存|旧偏好" src` instead of relying only on the original file paths.

### Step 5.2: Review “兼容不同来源” comments

Some comments are not old-version compatibility; they normalize current data shape differences. For example:

- `QuoteDetails` tax/progress percentage normalization.
- `RoutePath` no route-leg metadata fallback.
- wallet batch setting saved preference guard.

If behavior is current and needed, rewrite comments to avoid “旧” wording:

```ts
// 不同 quote source 可能返回比例或百分比；展示前统一成百分比。
```

Run:

```bash
rg -n "旧|兼容|legacy|deprecated|TODO|FIXME" src docs/project-rules.md docs/frontend-reuse-guide.md
```

Expected:

- Remaining matches are intentional project rules or archived docs references.
- No active source comment suggests preserving old versions.

### Step 5.3: Verify no code behavior changed

Run:

```bash
pnpm exec tsc --noEmit --noUnusedLocals --noUnusedParameters
pnpm run check
```

Expected: pass.

---

## Final Verification

After all tasks:

```bash
pnpm exec tsc --noEmit --noUnusedLocals --noUnusedParameters
pnpm run check:prod-logs
pnpm run check:i18n
pnpm run check
pnpm run build
git diff --check
```

If a local preview is available:

```bash
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

Expected:

- Build and tests pass.
- Production bundle remains free of dev event markers.
- i18n check passes.
- `App-*.js` gzip does not grow.
- First-screen `500ms` BSC RPC remains `0` for no-saved-wallet cold start.

## Documentation Updates

Update these docs before archiving the plan:

- `docs/performance-budget.md`
  - Refresh build chunk sizes.
  - Record whether `App-*.js` changed.
  - Record whether `LiquidityPage` / CSS chunks changed.
- `docs/frontend-reuse-guide.md`
  - Add Liquidity aggregate read plan ownership.
  - Add CSS layer rules.
  - Add “no old compatibility unless explicitly approved” reminder near active module rules.
- `docs/project-status.md`
  - Update current architecture summary.
  - Mention Liquidity read path aggregate3 status if implemented.
- `docs/plans/README.md`
  - Mark this plan as completed once all tasks are done.

## Rollback Strategy

- Task 1 rollback: restore `SwapPage.tsx` imports and remove new swap runtime/helper files.
- Task 2 rollback: restore direct `readContract` paths in liquidity adapters.
- Task 3 rollback: restore `LiquidityPage.tsx` from previous commit; hooks/components are isolated.
- Task 4 rollback: restore `src/styles/index.css` monolith; remove split CSS files.
- Task 5 rollback: comments/docs only, no behavior rollback needed.

Do not partially keep a new aggregate read path if tests show decoded values differ from old direct reads.
