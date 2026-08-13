import { INTERNAL_POOL_CONTRACTS } from './internal-pool-contracts';

export function getCheeseContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.cheese[chainId as 56];
}
