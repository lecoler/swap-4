import type { Address } from './types';

export interface AdvancedRouteLeg {
  index: number;
  protocolType: number;
  protocolLabel: string;
  protocolIconSrc?: string;
  adapter: Address;
  tokenIn: Address;
  tokenOut: Address;
  poolAddress?: Address;
  poolId?: `0x${string}`;
  fee?: number | string;
  poolHops: number;
  decoded?: { currency0: Address; currency1: Address; hooks: Address; tickSpacing: number; zeroForOne?: boolean; quoteEnabled?: boolean; swapEnabled?: boolean };
  decodeStatus: 'none' | 'ok' | 'error';
  decodeError?: string;
  serviceFee?: { token: Address; amount: string; before: boolean };
}
export interface AdvancedRouteDetails {
  routeHash: `0x${string}`;
  poolHopCount: number;
  legs: AdvancedRouteLeg[];
}
