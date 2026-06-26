# W V4 Position Auto Discovery Implementation Plan

**Status:** 已废弃归档。Pancake Infinity Bin / V4 CL 自动发现曾经实现过，但当前已决定放弃 V4 / Pancake Infinity 流动性管理，相关代码、测试、配置和 UI 已移除。本文仅保留为历史记录，不再作为待执行计划或恢复依据。

> **Deprecated Boundary:** 当前项目只保留 V2/V3 流动性管理。不要依据本文恢复 `src/liquidity/adapters/v4/*`、Bin API、V4 NFT 扫描或 V4 流动性 UI，除非有新的明确计划推翻该决策。

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 V4 流动性管理页在用户选好 DEX、代币和费率后自动发现当前钱包的 V4 CL / Pancake Infinity Bin 仓位，不再要求用户先手动输入 positionId 或 Bin tokenIds。

**Architecture:** 页面层继续复用 `useLiquidityPositionLookup`，协议差异收敛到 V4 adapter 和独立 discovery helper。Pancake Infinity Bin 直接使用 Pancake explorer API 按 owner 查询，再把 `poolId + binId` 转成 ERC1155 tokenId；Pancake Infinity CL 和 Uniswap V4 CL 使用 `nextTokenId + ownerOf` 批量扫描器发现 NFT positionId，再走现有 `positions` / `getPoolAndPositionInfo` 校验当前池子。所有新逻辑必须留在 liquidity 动态 chunk 内，避免影响首屏。

**Tech Stack:** Preact, TypeScript, viem `readContract` / `multicall`, existing liquidity adapters, Vitest, Pancake explorer cached API.

---

## Product Rules

- Pancake Infinity Bin 只接 Pancake explorer API，不做自建索引器或 logs 扫描。
- Pancake Infinity Bin API 只用于发现候选仓位；撤出交易前仍复用 adapter 的链上 `positions` / `balanceOfBatch` 校验结果。
- Pancake Infinity CL 和 Uniswap V4 CL 使用 `nextTokenId + ownerOf` 扫描当前 PositionManager 的 NFT 持有人。
- V3 保持当前 `balanceOf + tokenOfOwnerByIndex` 逻辑不变。
- 自动发现失败时页面显示无仓位或查询失败，不阻塞添加流动性流程。
- 原手动 positionId / Bin ids 输入可作为调试或兜底入口保留，但不再是 V4 管理仓位的必填前置。
- API / 扫描器只能在用户进入流动性管理查询流程后执行，不得进入 `/swap` 首屏依赖。
- 实现代码中的复杂协议判断必须加简体中文注释，解释为什么 Bin API 和 CL 扫描路径不同。

## Pre-flight

当前工作区已有 V4 费率 UI 未提交改动。执行本计划前先提交该模块：

```bash
git add src/pages/liquidity/LiquidityPage.tsx src/tests/liquidity-page.test.tsx docs/project-status.md
git commit -m "feat: render v4 liquidity fee tiers as options"
```

确认工作区干净后再开始本计划：

```bash
git status --short
```

Expected: no output.

---

### Task 1: Pancake Bin tokenId 工具与 API mapper

**Files:**
- Create: `src/liquidity/adapters/v4/pancake-bin-position-api.ts`
- Modify: `src/liquidity/math/pool-key.ts`
- Test: `src/tests/liquidity-pancake-bin-position-api.test.ts`

**Step 1: Write the failing tests**

测试内容：

```ts
import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, keccak256, parseAbiParameters } from 'viem';
import {
  getPancakeBinTokenId,
  mapPancakeBinApiRowsToTokenIds,
} from '../liquidity/adapters/v4/pancake-bin-position-api';

describe('pancake bin position api helpers', () => {
  it('derives ERC1155 tokenId from poolId and binId', () => {
    const poolId = '0x1111111111111111111111111111111111111111111111111111111111111111';
    const tokenId = getPancakeBinTokenId(poolId, 8388608);
    const manual = BigInt(
      keccak256(encodeAbiParameters(parseAbiParameters('bytes32, uint256'), [poolId, 8388608n])),
    ).toString();

    expect(tokenId).toBe(manual);
  });

  it('filters bins by poolId and positive user shares', () => {
    const poolId = '0x2222222222222222222222222222222222222222222222222222222222222222';
    const ids = mapPancakeBinApiRowsToTokenIds(
      [
        {
          poolId,
          reserveOfBins: [
            { binId: 10, userSharesOfBin: '0' },
            { binId: 11, userSharesOfBin: '42' },
          ],
        },
        {
          poolId: '0x3333333333333333333333333333333333333333333333333333333333333333',
          reserveOfBins: [{ binId: 12, userSharesOfBin: '99' }],
        },
      ],
      poolId,
    );

    expect(ids).toEqual([getPancakeBinTokenId(poolId, 11)]);
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- liquidity-pancake-bin-position-api.test.ts
```

Expected: FAIL because helper file does not exist.

**Step 3: Implement the helpers**

Implement:

```ts
import { encodeAbiParameters, keccak256, parseAbiParameters } from 'viem';

export interface PancakeBinApiReserveOfBin {
  binId: number;
  userSharesOfBin: string;
}

export interface PancakeBinApiPositionRow {
  poolId: `0x${string}`;
  reserveOfBins: PancakeBinApiReserveOfBin[];
}

export function getPancakeBinTokenId(poolId: `0x${string}`, binId: number): string {
  // Pancake Infinity Bin ERC1155 tokenId = uint256(keccak256(abi.encode(poolId, binId)))。
  return BigInt(keccak256(encodeAbiParameters(parseAbiParameters('bytes32, uint256'), [poolId, BigInt(binId)]))).toString();
}

export function mapPancakeBinApiRowsToTokenIds(rows: PancakeBinApiPositionRow[], expectedPoolId: `0x${string}`): string[] {
  const expected = expectedPoolId.toLowerCase();
  return rows
    .filter((row) => row.poolId.toLowerCase() === expected)
    .flatMap((row) =>
      row.reserveOfBins
        .filter((bin) => BigInt(bin.userSharesOfBin || '0') > 0n)
        .map((bin) => getPancakeBinTokenId(row.poolId, bin.binId)),
    );
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- liquidity-pancake-bin-position-api.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/liquidity/adapters/v4/pancake-bin-position-api.ts src/tests/liquidity-pancake-bin-position-api.test.ts
git commit -m "feat: add pancake bin position api mapper"
```

---

### Task 2: Pancake Bin API fetcher with pagination

**Files:**
- Modify: `src/liquidity/adapters/v4/pancake-bin-position-api.ts`
- Test: `src/tests/liquidity-pancake-bin-position-api.test.ts`

**Step 1: Write the failing tests**

Add tests:

```ts
import { afterEach, vi } from 'vitest';
import { fetchPancakeBinPositionRowsByOwner } from '../liquidity/adapters/v4/pancake-bin-position-api';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('fetches pancake bin rows with pagination', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({
        rows: [{ poolId: '0x' + '1'.repeat(64), reserveOfBins: [] }],
        pageInfo: { hasNextPage: true, endCursor: 'next-cursor' },
      })),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({
        rows: [{ poolId: '0x' + '2'.repeat(64), reserveOfBins: [] }],
        pageInfo: { hasNextPage: false, endCursor: null },
      })),
    );
  vi.stubGlobal('fetch', fetchMock);

  const rows = await fetchPancakeBinPositionRowsByOwner({
    chainId: 56,
    owner: '0x1111111111111111111111111111111111111111',
  });

  expect(rows).toHaveLength(2);
  expect(fetchMock.mock.calls[0][0]).toContain('/bsc/poolsByOwner/0x1111111111111111111111111111111111111111');
  expect(fetchMock.mock.calls[1][0]).toContain('after=next-cursor');
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- liquidity-pancake-bin-position-api.test.ts
```

Expected: FAIL because fetcher does not exist.

**Step 3: Implement fetcher**

Add:

```ts
const PANCAKE_EXPLORER_API = 'https://explorer.pancakeswap.com/api';

const PANCAKE_EXPLORER_CHAIN_NAMES: Record<number, string> = {
  56: 'bsc',
  97: 'bsc-testnet',
  1: 'ethereum',
  324: 'zksync',
  42161: 'arbitrum',
  59144: 'linea',
  8453: 'base',
  204: 'opbnb',
};

interface FetchPancakeBinPositionRowsInput {
  chainId: number;
  owner: `0x${string}`;
  after?: string;
}

export async function fetchPancakeBinPositionRowsByOwner(input: FetchPancakeBinPositionRowsInput): Promise<PancakeBinApiPositionRow[]> {
  const chainName = PANCAKE_EXPLORER_CHAIN_NAMES[input.chainId];
  if (!chainName) return [];

  const url = new URL(`${PANCAKE_EXPLORER_API}/cached/pools/positions/infinityBin/${chainName}/poolsByOwner/${input.owner}`);
  if (input.after) url.searchParams.set('after', input.after);

  const response = await fetch(url);
  if (!response.ok) throw new Error(`Pancake Bin positions API failed: ${response.status}`);
  const payload = (await response.json()) as {
    rows?: PancakeBinApiPositionRow[];
    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  };

  const rows = payload.rows ?? [];
  if (payload.pageInfo?.hasNextPage && payload.pageInfo.endCursor) {
    return rows.concat(await fetchPancakeBinPositionRowsByOwner({ ...input, after: payload.pageInfo.endCursor }));
  }
  return rows;
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- liquidity-pancake-bin-position-api.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/liquidity/adapters/v4/pancake-bin-position-api.ts src/tests/liquidity-pancake-bin-position-api.test.ts
git commit -m "feat: fetch pancake bin positions from explorer"
```

---

### Task 3: Generic V4 CL NFT scanner

**Files:**
- Create: `src/liquidity/adapters/v4/v4-nft-position-scanner.ts`
- Modify: `src/liquidity/adapters/v4/v4-abis.ts`
- Test: `src/tests/liquidity-v4-nft-position-scanner.test.ts`

**Step 1: Write the failing tests**

```ts
import { describe, expect, it, vi } from 'vitest';
import { scanV4NftPositionIdsByOwner } from '../liquidity/adapters/v4/v4-nft-position-scanner';

describe('scanV4NftPositionIdsByOwner', () => {
  it('reads nextTokenId and filters ownerOf results', async () => {
    const client = {
      readContract: vi.fn().mockResolvedValue(4n),
      multicall: vi.fn().mockResolvedValue([
        { result: '0x1111111111111111111111111111111111111111' },
        { result: '0x2222222222222222222222222222222222222222' },
        { error: new Error('burned') },
      ]),
    };

    const ids = await scanV4NftPositionIdsByOwner({
      client,
      positionManager: '0x9999999999999999999999999999999999999999',
      owner: '0x1111111111111111111111111111111111111111',
      batchSize: 100,
    });

    expect(ids).toEqual(['1']);
    expect(client.readContract).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'nextTokenId' }));
    expect(client.multicall).toHaveBeenCalledWith(expect.objectContaining({ allowFailure: true }));
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- liquidity-v4-nft-position-scanner.test.ts
```

Expected: FAIL because scanner does not exist.

**Step 3: Implement scanner and ABI**

Add `nextTokenId` to both CL position manager ABIs that need scanning.

Implement scanner:

```ts
interface V4NftScannerClient {
  readContract(input: unknown): Promise<unknown>;
  multicall(input: unknown): Promise<Array<{ result?: unknown; error?: unknown }>>;
}

export async function scanV4NftPositionIdsByOwner(input: {
  client: V4NftScannerClient;
  positionManager: `0x${string}`;
  owner: `0x${string}`;
  abi: readonly unknown[];
  batchSize?: number;
}): Promise<string[]> {
  const nextTokenId = Number(
    await input.client.readContract({
      address: input.positionManager,
      abi: input.abi,
      functionName: 'nextTokenId',
    }),
  );
  if (!Number.isFinite(nextTokenId) || nextTokenId <= 1) return [];

  const matched: string[] = [];
  const batchSize = input.batchSize ?? 200;
  const owner = input.owner.toLowerCase();

  for (let start = 1; start < nextTokenId; start += batchSize) {
    const end = Math.min(start + batchSize, nextTokenId);
    const calls = Array.from({ length: end - start }, (_, index) => ({
      address: input.positionManager,
      abi: input.abi,
      functionName: 'ownerOf',
      args: [BigInt(start + index)],
    }));
    // 部分 tokenId 可能已销毁或不存在，allowFailure 保证单个失败不会中断整批扫描。
    const results = await input.client.multicall({ contracts: calls, allowFailure: true });
    results.forEach((result, index) => {
      if (typeof result.result === 'string' && result.result.toLowerCase() === owner) {
        matched.push(String(start + index));
      }
    });
  }

  return matched;
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- liquidity-v4-nft-position-scanner.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/liquidity/adapters/v4/v4-nft-position-scanner.ts src/liquidity/adapters/v4/v4-abis.ts src/tests/liquidity-v4-nft-position-scanner.test.ts
git commit -m "feat: add v4 nft position scanner"
```

---

### Task 4: Integrate Pancake Infinity adapter

**Files:**
- Modify: `src/liquidity/adapters/v4/pancake-infinity-adapter.ts`
- Test: `src/tests/liquidity-v4-adapter.test.ts`

**Step 1: Write failing tests for CL auto discovery**

Add a test where `getUserPosition` receives no `positionId`, mock:

- `nextTokenId` returns `3n`
- `ownerOf(1)` returns current account
- `ownerOf(2)` returns another account
- `positions(1)` returns a CL position matching selected poolKey

Expected:

```ts
expect(result.hasPosition).toBe(true);
expect(result.positionIds).toEqual(['1']);
```

**Step 2: Write failing tests for Bin API auto discovery**

Mock `fetch` to return one row for the expected Bin pool with one positive `userSharesOfBin`. Mock adapter read client so `positions(tokenId)` and `balanceOfBatch` return matching data.

Expected:

```ts
expect(result.hasPosition).toBe(true);
expect(result.binIds).toEqual([expectedTokenId]);
expect(result.binAmounts).toEqual(['42']);
```

**Step 3: Run tests to verify they fail**

Run:

```bash
pnpm run test:unit -- liquidity-v4-adapter.test.ts
```

Expected: FAIL because adapter still requires manual `positionId` / `binIds`.

**Step 4: Implement CL auto discovery**

In `getClUserPosition`:

- If `input.positionId` exists, keep current single-id path.
- If missing, call `scanV4NftPositionIdsByOwner`.
- Read each discovered id through existing position read path.
- Filter by `matchesPoolKey`.
- Aggregate matched ids and liquidity into `LiquidityUserPositionResult`.

Add a Chinese comment:

```ts
// V4 CL PositionManager 不提供按 owner 枚举 NFT 的接口，这里按 Pancake 官方前端策略用 nextTokenId + ownerOf 扫描候选仓位。
```

**Step 5: Implement Bin API auto discovery**

In `getBinUserPosition`:

- If `input.binIds` exists, keep current path.
- If missing, compute selected Bin `poolId` with `getPancakeInfinityPoolId`.
- Fetch Pancake API rows by owner.
- Convert matched `poolId + binId` to ERC1155 tokenIds.
- Reuse existing `positions` + `balanceOfBatch` validation path.

Add a Chinese comment:

```ts
// Pancake Infinity Bin 仓位由 ERC1155 tokenId 表示，前端直接复用 Pancake explorer API 发现 owner 下的 poolId/binId，再链上校验余额。
```

**Step 6: Run tests to verify they pass**

Run:

```bash
pnpm run test:unit -- liquidity-v4-adapter.test.ts
```

Expected: PASS.

**Step 7: Commit**

```bash
git add src/liquidity/adapters/v4/pancake-infinity-adapter.ts src/tests/liquidity-v4-adapter.test.ts
git commit -m "feat: auto discover pancake v4 positions"
```

---

### Task 5: Integrate Uniswap V4 adapter

**Files:**
- Modify: `src/liquidity/adapters/v4/uniswap-v4-adapter.ts`
- Test: `src/tests/liquidity-uniswap-v4-adapter.test.ts`

**Step 1: Write failing test**

Add a test where `getUserPosition` receives no `positionId`, scanner finds one tokenId, and `getPoolAndPositionInfo` matches the selected PoolKey.

Expected:

```ts
expect(result.hasPosition).toBe(true);
expect(result.positionIds).toEqual(['1']);
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- liquidity-uniswap-v4-adapter.test.ts
```

Expected: FAIL because Uniswap V4 adapter returns no position without manual `positionId`.

**Step 3: Implement scanner integration**

In `getUserPosition`:

- If `input.positionId` exists, keep current behavior.
- If missing, call `scanV4NftPositionIdsByOwner`.
- For each discovered id, read owner, pool info, liquidity.
- Filter with existing `matchesPoolKey`.
- Aggregate matching ids/liquidity.

Add a Chinese comment:

```ts
// Uniswap V4 PositionManager 没有 ERC721Enumerable，这里使用 nextTokenId + ownerOf 找出当前钱包持有的候选 NFT。
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- liquidity-uniswap-v4-adapter.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/liquidity/adapters/v4/uniswap-v4-adapter.ts src/tests/liquidity-uniswap-v4-adapter.test.ts
git commit -m "feat: auto discover uniswap v4 positions"
```

---

### Task 6: Update lookup hook and page behavior

**Files:**
- Modify: `src/liquidity/use-liquidity-position-lookup.ts`
- Modify: `src/liquidity/liquidity-page-helpers.ts`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing tests**

Add tests:

```ts
it('queries V4 CL positions without manual position id', async () => {
  // 选择 Pancake Infinity CL 或 Uniswap V4，选好代币后不输入 positionId。
  // 期望 getUserPosition 被调用，且 positionId 为 undefined。
});

it('queries Pancake Infinity Bin positions without manual bin ids', async () => {
  // 选择 Pancake Infinity Bin，选好代币后不输入 Bin tokenIds。
  // 期望 getUserPosition 被调用，且 binIds 为 undefined。
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm run test:unit -- liquidity-page.test.tsx
```

Expected: FAIL because `useLiquidityPositionLookup` currently blocks V4 lookup when manual ids are empty.

**Step 3: Update hook**

Remove the early returns that require:

- `selectedPositionId` for V4 CL
- `binTokenIdsInput` for Pancake Bin

Keep validation for missing wallet, tokenA/tokenB and selected fee tier.

**Step 4: Update helper/UI copy**

Adjust `getLiquidityActionFlags` and page rendering so:

- V4 CL / Bin management can show loading while auto discovery runs.
- Manual id input no longer reads as the primary required step.
- Empty result says no matching V4 position was found under current wallet and selected pool.

**Step 5: Run tests to verify they pass**

Run:

```bash
pnpm run test:unit -- liquidity-page.test.tsx
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/liquidity/use-liquidity-position-lookup.ts src/liquidity/liquidity-page-helpers.ts src/pages/liquidity/LiquidityPage.tsx src/tests/liquidity-page.test.tsx
git commit -m "feat: query v4 positions automatically"
```

---

### Task 7: Regression, build, and docs

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/todo.md`
- Modify: `docs/plans/README.md`

**Step 1: Run focused tests**

Run:

```bash
pnpm run test:unit -- liquidity-pancake-bin-position-api.test.ts
pnpm run test:unit -- liquidity-v4-nft-position-scanner.test.ts
pnpm run test:unit -- liquidity-v4-adapter.test.ts
pnpm run test:unit -- liquidity-uniswap-v4-adapter.test.ts
pnpm run test:unit -- liquidity-page.test.tsx
```

Expected: all pass.

**Step 2: Run full test suite**

Run:

```bash
pnpm run test:unit
```

Expected: all tests pass.

**Step 3: Run production build**

Run:

```bash
pnpm run build
```

Expected:

- Build passes.
- Liquidity-specific discovery code remains in liquidity / v4 adapter chunks.
- Existing chunk size warning may remain, but no new failure.

**Step 4: Update docs**

Update:

- `docs/project-status.md`: mark V4 CL auto discovery and Pancake Bin API discovery as implemented.
- `docs/frontend-reuse-guide.md`: update `useLiquidityPositionLookup` description to mention V4 auto discovery.
- `docs/todo.md`: remove or rewrite the stale note that Pancake Infinity Bin requires manual ERC1155 token ids.
- `docs/plans/README.md`: mark this plan as executed after implementation.

**Step 5: Validate docs and whitespace**

Run:

```bash
git diff --check
git status --short
```

Expected:

- No whitespace errors.
- Only intended source, test and docs files changed.

**Step 6: Final commit**

```bash
git add docs/project-status.md docs/frontend-reuse-guide.md docs/todo.md docs/plans/README.md
git commit -m "docs: record v4 position auto discovery"
```

---

## Acceptance Criteria

- Pancake Infinity Bin 在不输入 Bin tokenIds 时，可以通过 Pancake explorer API 自动发现当前钱包在所选池子的 Bin tokenIds。
- Pancake Infinity CL 在不输入 positionId 时，可以通过 `nextTokenId + ownerOf` 自动发现当前钱包在所选池子的 positionIds。
- Uniswap V4 CL 在不输入 positionId 时，可以通过 `nextTokenId + ownerOf` 自动发现当前钱包在所选池子的 positionIds。
- 自动发现结果必须继续经过链上 `positions` / `getPoolAndPositionInfo` / `balanceOfBatch` 校验。
- 页面层不直接调用 Pancake API，也不直接实现扫描器。
- `/swap` 首屏不引入新增 V4 discovery 代码。
- 单测覆盖 helper、API pagination、CL scanner、Pancake adapter、Uniswap adapter 和页面查询触发。
- docs 中不再保留“Pancake Infinity Bin 只能手动输入 token ids”的过时描述。
