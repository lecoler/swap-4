import { decodeFunctionData, encodeFunctionResult, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import type { AggregateReadPlan } from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';
import { buildV2PoolReadPlan } from '../../src/ecosystems/evm/features/liquidity/adapters/v2/v2-read-plan';
import { v2PairAbi } from '../../src/ecosystems/evm/features/liquidity/adapters/v2/v2-abis';
import {
  buildV3ExplicitPositionReadPlan,
  buildV3OwnerTokenIdsReadPlan,
  buildV3PoolReadPlan,
  buildV3PositionsReadPlan,
} from '../../src/ecosystems/evm/features/liquidity/adapters/v3/v3-read-plan';
import { v3PoolAbi, v3PositionManagerAbi } from '../../src/ecosystems/evm/features/liquidity/adapters/v3/v3-abis';

const pair = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const pool = '0xcccccccccccccccccccccccccccccccccccccccc';
const positionManager = '0xdddddddddddddddddddddddddddddddddddddddd';
const account = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function expectUniqueIds(plan: AggregateReadPlan): void {
  expect(new Set(plan.items.map((item) => item.id)).size).toBe(plan.items.length);
}

function findItem(plan: AggregateReadPlan, id: string) {
  const item = plan.items.find((entry) => entry.id === id);
  if (!item) throw new Error(`missing item ${id}`);
  return item;
}

describe('liquidity aggregate read plans', () => {
  it('builds stable V2 pool and position read items', () => {
    const plan = buildV2PoolReadPlan({ pair, account });

    expect(plan.items.map((item) => item.id)).toEqual([
      'v2.pool.token0',
      'v2.pool.token1',
      'v2.pool.reserves',
      'v2.pool.totalSupply',
      'v2.position.balanceOf',
    ]);
    expectUniqueIds(plan);
    expect(decodeFunctionData({ abi: v2PairAbi, data: findItem(plan, 'v2.pool.token0').callData }).functionName).toBe('token0');
    const balanceOfArgs = decodeFunctionData({ abi: v2PairAbi, data: findItem(plan, 'v2.position.balanceOf').callData }).args;
    expect((balanceOfArgs[0] as string).toLowerCase()).toBe(account);
  });

  it('decodes V2 aggregate item return data', () => {
    const plan = buildV2PoolReadPlan({ pair });
    const token0 = findItem(plan, 'v2.pool.token0');
    const reserves = findItem(plan, 'v2.pool.reserves');

    expect(token0.decode(encodeFunctionResult({ abi: v2PairAbi, functionName: 'token0', result: account }))).toBe(account);
    expect(reserves.decode(encodeFunctionResult({ abi: v2PairAbi, functionName: 'getReserves', result: [1n, 2n, 0] }))).toEqual({
      reserve0: 1n,
      reserve1: 2n,
    });
  });

  it('builds stable V3 pool and explicit position read items', () => {
    const poolPlan = buildV3PoolReadPlan(pool);
    const positionPlan = buildV3ExplicitPositionReadPlan({ positionManager, positionId: '123' });

    expect(poolPlan.items.map((item) => item.id)).toEqual([
      'v3.pool.token0',
      'v3.pool.token1',
      'v3.pool.liquidity',
      'v3.pool.slot0',
    ]);
    expect(positionPlan.items.map((item) => item.id)).toEqual(['v3.position.positions', 'v3.position.ownerOf']);
    expectUniqueIds(poolPlan);
    expectUniqueIds(positionPlan);
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: findItem(positionPlan, 'v3.position.positions').callData }).args).toEqual([123n]);
  });

  it('builds V3 owner scan chunks with unique per-position ids', () => {
    const tokenIdsPlan = buildV3OwnerTokenIdsReadPlan({ positionManager, account, count: 2 });
    const positionsPlan = buildV3PositionsReadPlan({ positionManager, positionIds: ['123', '456'] });

    expect(tokenIdsPlan.items.map((item) => item.id)).toEqual([
      'v3.position.tokenOfOwnerByIndex.0',
      'v3.position.tokenOfOwnerByIndex.1',
    ]);
    expect(positionsPlan.items.map((item) => item.id)).toEqual([
      'v3.position.positions.123',
      'v3.position.positions.456',
    ]);
    expectUniqueIds(tokenIdsPlan);
    expectUniqueIds(positionsPlan);
  });

  it('decodes V3 pool and position return data', () => {
    const poolPlan = buildV3PoolReadPlan(pool);
    const positionPlan = buildV3PositionsReadPlan({ positionManager, positionIds: ['123'] });
    const slot0 = findItem(poolPlan, 'v3.pool.slot0');
    const position = findItem(positionPlan, 'v3.position.positions.123');
    const rawPosition = [
      0n,
      '0x0000000000000000000000000000000000000000',
      account,
      pool,
      2500,
      -600,
      600,
      1000n,
      0n,
      0n,
      1n,
      2n,
    ] as const;

    expect(slot0.decode(encodeFunctionResult({ abi: v3PoolAbi, functionName: 'slot0', result: [1n, 2, 0, 0, 0, 0, true] }))).toEqual({
      sqrtPriceX96: 1n,
      currentTick: 2,
    });
    expect(position.decode(encodeFunctionResult({ abi: v3PositionManagerAbi, functionName: 'positions', result: rawPosition }) as Hex)).toMatchObject({
      positionId: '123',
      token0: account,
      token1: pool,
      fee: 2500,
      tickLower: -600,
      tickUpper: 600,
      liquidity: 1000n,
      tokensOwed0: 1n,
      tokensOwed1: 2n,
    });
  });
});
