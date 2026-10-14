// Kept separate from deployment addresses, templates and ABI for the initial Swap bundle.
export const AGGREGATOR_ENABLED_CHAINS: readonly number[] = [4663, 1, 8453, 56, 42161, 196, 860621];
export const isAggregatorChain = (chainId: number) => AGGREGATOR_ENABLED_CHAINS.includes(chainId);
