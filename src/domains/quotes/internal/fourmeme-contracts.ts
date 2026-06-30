import { INTERNAL_POOL_CONTRACTS } from './internal-pool-contracts';

export function getFourMemeContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.fourmeme[chainId as 56];
}
