import { INTERNAL_POOL_CONTRACTS } from './internal-pool-contracts';

export const OPEN_FOUR_OPTIONS = 0n;
export const OPEN_FOUR_PROOF = '0x' as const;

export function getOpenFourContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.openfour[chainId as 56];
}
