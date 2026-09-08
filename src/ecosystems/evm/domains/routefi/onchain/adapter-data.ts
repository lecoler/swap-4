import { decodeAbiParameters } from 'viem';
import type { Address } from '../../trading/types';
import type { RouteFiOnchainRouteLeg } from './types';
import { ProtocolType } from './protocol-label';

const PANCAKE_INFINITY_ADAPTER_DATA = [
  {
    type: 'tuple',
    name: 'pool',
    components: [
      { type: 'bytes32', name: 'poolId' },
      { type: 'bytes32', name: 'venueKey' },
      { type: 'address', name: 'poolManager' },
      { type: 'address', name: 'currency0' },
      { type: 'address', name: 'currency1' },
      { type: 'address', name: 'hooks' },
      { type: 'uint24', name: 'fee' },
      { type: 'int24', name: 'tickSpacing' },
      { type: 'bytes32', name: 'parameters' },
      { type: 'bytes', name: 'hookData' },
      { type: 'bytes32', name: 'hookDataHash' },
      { type: 'bool', name: 'quoteEnabled' },
      { type: 'bool', name: 'swapEnabled' },
      { type: 'uint8', name: 'hookStatus' },
      { type: 'bytes', name: 'extraData' },
    ],
  },
  { type: 'bool', name: 'zeroForOne' },
] as const;

const UNISWAP_V4_ADAPTER_DATA = [
  {
    type: 'tuple',
    name: 'pool',
    components: [
      { type: 'bytes32', name: 'poolId' },
      { type: 'bytes32', name: 'venueKey' },
      { type: 'address', name: 'poolManager' },
      { type: 'address', name: 'currency0' },
      { type: 'address', name: 'currency1' },
      { type: 'uint24', name: 'fee' },
      { type: 'int24', name: 'tickSpacing' },
      { type: 'address', name: 'hooks' },
      { type: 'bytes', name: 'hookData' },
      { type: 'bytes32', name: 'hookDataHash' },
      { type: 'bool', name: 'quoteEnabled' },
      { type: 'bool', name: 'swapEnabled' },
      { type: 'uint8', name: 'hookStatus' },
      { type: 'bytes', name: 'extraData' },
    ],
  },
  { type: 'bool', name: 'zeroForOne' },
] as const;

export interface RouteFiDecodedV4Pool {
  kind: 'pancake-infinity' | 'uniswap-v4';
  poolId: `0x${string}`;
  venueKey: `0x${string}`;
  poolManager: Address;
  currency0: Address;
  currency1: Address;
  hooks: Address;
  fee: number;
  tickSpacing: number;
  quoteEnabled: boolean;
  swapEnabled: boolean;
  hookStatus: number;
  zeroForOne: boolean;
}

export type RouteFiDecodedAdapterData =
  | { kind: 'none' }
  | RouteFiDecodedV4Pool
  | { kind: 'decode-error'; message: string };

interface DecodedPoolLike {
  poolId: `0x${string}`;
  venueKey: `0x${string}`;
  poolManager: Address;
  currency0: Address;
  currency1: Address;
  hooks: Address;
  fee: number;
  tickSpacing: number;
  quoteEnabled: boolean;
  swapEnabled: boolean;
  hookStatus: number;
}

function normalizeDecodedPool(kind: RouteFiDecodedV4Pool['kind'], pool: DecodedPoolLike, zeroForOne: boolean): RouteFiDecodedV4Pool {
  return {
    kind,
    poolId: pool.poolId,
    venueKey: pool.venueKey,
    poolManager: pool.poolManager,
    currency0: pool.currency0,
    currency1: pool.currency1,
    hooks: pool.hooks,
    fee: Number(pool.fee),
    tickSpacing: Number(pool.tickSpacing),
    quoteEnabled: Boolean(pool.quoteEnabled),
    swapEnabled: Boolean(pool.swapEnabled),
    hookStatus: Number(pool.hookStatus),
    zeroForOne,
  };
}

function decodeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'ADAPTER_DATA_DECODE_FAILED';
}

export function decodeRouteFiAdapterData(
  leg: Pick<RouteFiOnchainRouteLeg, 'protocolType' | 'adapterData'>,
): RouteFiDecodedAdapterData {
  try {
    if (leg.protocolType === ProtocolType.INFINITY) {
      // Infinity 的真实池子不在 leg.pool，必须从 adapterData 读取 poolId 和 hooks。
      const [pool, zeroForOne] = decodeAbiParameters(PANCAKE_INFINITY_ADAPTER_DATA, leg.adapterData);
      return normalizeDecodedPool('pancake-infinity', pool as DecodedPoolLike, Boolean(zeroForOne));
    }

    if (leg.protocolType === ProtocolType.UNISWAP_V4) {
      // UniV4 同样用 poolId 标识池子，leg.pool 为 address(0) 时不能当真实池地址展示。
      const [pool, zeroForOne] = decodeAbiParameters(UNISWAP_V4_ADAPTER_DATA, leg.adapterData);
      return normalizeDecodedPool('uniswap-v4', pool as DecodedPoolLike, Boolean(zeroForOne));
    }

    return { kind: 'none' };
  } catch (error) {
    return { kind: 'decode-error', message: decodeErrorMessage(error) };
  }
}
