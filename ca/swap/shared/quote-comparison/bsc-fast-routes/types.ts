import type { Address, Hex } from 'viem';

export interface LegacyRouteLeg {
  protocolType: number;
  venueKey: Hex;
  adapter: Address;
  tokenIn: Address;
  tokenOut: Address;
  pool: Address;
  fee: number;
  adapterData: Hex;
  poolHops: number;
}

export interface LegacyRoute {
  legs: readonly LegacyRouteLeg[];
  poolHopCount: number;
  routeHash: Hex;
}

export interface ChildRoutingHint {
  childToken: Address;
  router: Address;
  baseTokens: readonly Address[];
}
