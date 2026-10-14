import type { Address, Hex } from 'viem';

/** Metadata provider contract, independent of any trading engine or API key. */
export interface SubgraphSource {
  chainId: number;
  endpoint: string;
  protocol: 0 | 1 | 2 | 4 | 5;
  manager?: Address;
  feeField: 'fee' | 'feeTier';
  schema?: 'messari-v3';
  v2PoolLookup?: { factory: Address; initCodeHash: Hex };
  /** Verified factory and complete configured fee tiers for CREATE2 pool lookup. */
  v3PoolLookup?: { factory: Address; poolDeployer?: Address; initCodeHash: Hex; feeTiers: readonly number[] };
}
