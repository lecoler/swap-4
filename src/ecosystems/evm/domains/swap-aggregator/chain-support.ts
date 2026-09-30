// Kept separate from deployment addresses, templates and ABI for the initial Swap bundle.
export const AGGREGATOR_CHAIN_ID = 4663;
export const AGGREGATOR_ENABLED = true;
export const isAggregatorChain = (chainId: number) => AGGREGATOR_ENABLED && chainId === AGGREGATOR_CHAIN_ID;
