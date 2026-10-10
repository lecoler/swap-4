import type { Address } from 'viem';

/** Metadata provider contract, independent of any trading engine or API key. */
export interface SubgraphSource {
  chainId: number;
  endpoint: string;
  protocol: 0 | 1 | 2;
  manager?: Address;
  feeField: 'fee' | 'feeTier';
}
