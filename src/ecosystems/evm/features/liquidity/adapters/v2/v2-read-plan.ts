import type { AggregateReadPlan, AggregateReadResult } from '../../../../domains/rpc/aggregate-read-plan';
import { buildLiquidityReadItem } from '../liquidity-read-items';
import { v2PairAbi } from './v2-abis';

const V2_READ_IDS = {
  token0: 'v2.pool.token0',
  token1: 'v2.pool.token1',
  reserves: 'v2.pool.reserves',
  totalSupply: 'v2.pool.totalSupply',
  balanceOf: 'v2.position.balanceOf',
} as const;

export interface V2PoolReadValues {
  token0: `0x${string}`;
  token1: `0x${string}`;
  reserve0: bigint;
  reserve1: bigint;
  totalSupply: bigint;
  lpBalance?: bigint;
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

export function buildV2PoolReadPlan(input: {
  pair: `0x${string}`;
  account?: `0x${string}`;
}): AggregateReadPlan {
  const items = [
    buildLiquidityReadItem({
      id: V2_READ_IDS.token0,
      target: input.pair,
      abi: v2PairAbi,
      functionName: 'token0',
      decode: (value) => normalizeAddress(value as string),
    }),
    buildLiquidityReadItem({
      id: V2_READ_IDS.token1,
      target: input.pair,
      abi: v2PairAbi,
      functionName: 'token1',
      decode: (value) => normalizeAddress(value as string),
    }),
    buildLiquidityReadItem({
      id: V2_READ_IDS.reserves,
      target: input.pair,
      abi: v2PairAbi,
      functionName: 'getReserves',
      decode: (value) => {
        const [reserve0, reserve1] = value as readonly [bigint, bigint, number];
        return { reserve0, reserve1 };
      },
    }),
    buildLiquidityReadItem({
      id: V2_READ_IDS.totalSupply,
      target: input.pair,
      abi: v2PairAbi,
      functionName: 'totalSupply',
      decode: (value) => value as bigint,
    }),
  ];
  if (input.account) {
    items.push(
      buildLiquidityReadItem({
        id: V2_READ_IDS.balanceOf,
        target: input.pair,
        abi: v2PairAbi,
        functionName: 'balanceOf',
        args: [input.account],
        decode: (value) => value as bigint,
      }),
    );
  }
  return { items };
}

export function readV2PoolValues(result: AggregateReadResult): V2PoolReadValues {
  const reserves = result.values[V2_READ_IDS.reserves] as { reserve0: bigint; reserve1: bigint };
  return {
    token0: result.values[V2_READ_IDS.token0] as `0x${string}`,
    token1: result.values[V2_READ_IDS.token1] as `0x${string}`,
    reserve0: reserves.reserve0,
    reserve1: reserves.reserve1,
    totalSupply: result.values[V2_READ_IDS.totalSupply] as bigint,
    lpBalance: result.values[V2_READ_IDS.balanceOf] as bigint | undefined,
  };
}
