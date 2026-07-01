import type { AggregateReadPlan, AggregateReadResult } from '../../../../domains/rpc/aggregate-read-plan';
import { buildLiquidityReadItem } from '../liquidity-read-items';
import { v3PoolAbi, v3PositionManagerAbi } from './v3-abis';

const V3_POOL_READ_IDS = {
  token0: 'v3.pool.token0',
  token1: 'v3.pool.token1',
  liquidity: 'v3.pool.liquidity',
  slot0: 'v3.pool.slot0',
} as const;

const V3_POSITION_READ_IDS = {
  position: 'v3.position.positions',
  ownerOf: 'v3.position.ownerOf',
} as const;

export interface V3PoolReadValues {
  token0: `0x${string}`;
  token1: `0x${string}`;
  liquidity: bigint;
  sqrtPriceX96: bigint;
  currentTick: number;
}

export interface V3PositionReadValues {
  positionId: string;
  token0: `0x${string}`;
  token1: `0x${string}`;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  tokensOwed0: bigint;
  tokensOwed1: bigint;
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function tokenIdItemId(index: number): string {
  return `v3.position.tokenOfOwnerByIndex.${index}`;
}

function positionItemId(positionId: string): string {
  return `v3.position.positions.${positionId}`;
}

function decodePosition(positionId: string, value: unknown): V3PositionReadValues {
  const result = value as readonly unknown[];
  return {
    positionId,
    token0: normalizeAddress(result[2] as string),
    token1: normalizeAddress(result[3] as string),
    fee: Number(result[4]),
    tickLower: Number(result[5]),
    tickUpper: Number(result[6]),
    liquidity: result[7] as bigint,
    tokensOwed0: result[10] as bigint,
    tokensOwed1: result[11] as bigint,
  };
}

export function buildV3PoolReadPlan(pool: `0x${string}`): AggregateReadPlan {
  return {
    items: [
      buildLiquidityReadItem({
        id: V3_POOL_READ_IDS.token0,
        target: pool,
        abi: v3PoolAbi,
        functionName: 'token0',
        decode: (value) => normalizeAddress(value as string),
      }),
      buildLiquidityReadItem({
        id: V3_POOL_READ_IDS.token1,
        target: pool,
        abi: v3PoolAbi,
        functionName: 'token1',
        decode: (value) => normalizeAddress(value as string),
      }),
      buildLiquidityReadItem({
        id: V3_POOL_READ_IDS.liquidity,
        target: pool,
        abi: v3PoolAbi,
        functionName: 'liquidity',
        decode: (value) => value as bigint,
      }),
      buildLiquidityReadItem({
        id: V3_POOL_READ_IDS.slot0,
        target: pool,
        abi: v3PoolAbi,
        functionName: 'slot0',
        decode: (value) => {
          const slot0 = value as readonly [bigint, number, number, number, number, number, boolean];
          return { sqrtPriceX96: slot0[0], currentTick: slot0[1] };
        },
      }),
    ],
  };
}

export function readV3PoolValues(result: AggregateReadResult): V3PoolReadValues {
  const slot0 = result.values[V3_POOL_READ_IDS.slot0] as { sqrtPriceX96: bigint; currentTick: number };
  return {
    token0: result.values[V3_POOL_READ_IDS.token0] as `0x${string}`,
    token1: result.values[V3_POOL_READ_IDS.token1] as `0x${string}`,
    liquidity: result.values[V3_POOL_READ_IDS.liquidity] as bigint,
    sqrtPriceX96: slot0.sqrtPriceX96,
    currentTick: slot0.currentTick,
  };
}

export function buildV3ExplicitPositionReadPlan(input: {
  positionManager: `0x${string}`;
  positionId: string;
}): AggregateReadPlan {
  const tokenId = BigInt(input.positionId);
  return {
    items: [
      buildLiquidityReadItem({
        id: V3_POSITION_READ_IDS.position,
        target: input.positionManager,
        abi: v3PositionManagerAbi,
        functionName: 'positions',
        args: [tokenId],
        decode: (value) => decodePosition(input.positionId, value),
      }),
      buildLiquidityReadItem({
        id: V3_POSITION_READ_IDS.ownerOf,
        target: input.positionManager,
        abi: v3PositionManagerAbi,
        functionName: 'ownerOf',
        args: [tokenId],
        decode: (value) => normalizeAddress(value as string),
      }),
    ],
  };
}

export function readV3ExplicitPositionValues(result: AggregateReadResult): {
  position: V3PositionReadValues;
  owner: `0x${string}`;
} {
  return {
    position: result.values[V3_POSITION_READ_IDS.position] as V3PositionReadValues,
    owner: result.values[V3_POSITION_READ_IDS.ownerOf] as `0x${string}`,
  };
}

export function buildV3OwnerTokenIdsReadPlan(input: {
  positionManager: `0x${string}`;
  account: `0x${string}`;
  count: number;
}): AggregateReadPlan {
  return {
    items: Array.from({ length: input.count }, (_, index) =>
      buildLiquidityReadItem({
        id: tokenIdItemId(index),
        target: input.positionManager,
        abi: v3PositionManagerAbi,
        functionName: 'tokenOfOwnerByIndex',
        args: [input.account, BigInt(index)],
        decode: (value) => value as bigint,
      }),
    ),
  };
}

export function readV3OwnerTokenIds(result: AggregateReadResult, count: number): bigint[] {
  return Array.from({ length: count }, (_, index) => result.values[tokenIdItemId(index)] as bigint);
}

export function buildV3PositionsReadPlan(input: {
  positionManager: `0x${string}`;
  positionIds: readonly string[];
}): AggregateReadPlan {
  return {
    items: input.positionIds.map((positionId) =>
      buildLiquidityReadItem({
        id: positionItemId(positionId),
        target: input.positionManager,
        abi: v3PositionManagerAbi,
        functionName: 'positions',
        args: [BigInt(positionId)],
        decode: (value) => decodePosition(positionId, value),
      }),
    ),
  };
}

export function readV3Positions(result: AggregateReadResult, positionIds: readonly string[]): V3PositionReadValues[] {
  return positionIds.map((positionId) => result.values[positionItemId(positionId)] as V3PositionReadValues);
}
