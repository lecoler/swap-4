import { INTERNAL_POOL_CONTRACTS } from './internal-pool-contracts';

export function getFlapContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.flap[chainId as 56];
}
