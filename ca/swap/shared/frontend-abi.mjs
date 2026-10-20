/** Browser calls only. Full artifacts remain available to deployment/contract tools. */
export const FRONTEND_ABI_METHODS = {
  SwapExecutor: ['swapExactInput', 'swapExactOutput', 'getFeeConfig'],
  CandidatePools: ['readPoolPage', 'readSnapshotPage', 'readV2Depths', 'readV3Depths', 'readV4Depths',
    'readV2Snapshots', 'readV3Snapshots', 'readV4Snapshots'],
  FixedRouteQuoter: ['requoteFixedExactInput', 'requoteFixedExactOutput'],
  PathQuoter: ['quoteRoutesExactInput', 'quoteRoutesExactOutput'],
  LayeredPathQuoter: ['quote'],
  // Boundary quotes in the BSC fast-route reader use the common adapter interface.
  UniswapV2Adapter: ['quoteExactInput', 'quoteExactOutput'],
  UniswapV3Adapter: [],
  UniswapV4Adapter: [],
  MarketLens: ['refreshMarkets'],
  PoolClassifier: ['classifyTokens'],
  TokenPriceLens: ['getTokenPrices'],
  TaxSimulator: ['simulatePathTax', 'simulateTransferTax'],
  // Type schema and the maintained historical discovery comparison tool.
  CandidateDiscovery: ['findCandidates', 'findCandidatesWithBoundaryPools'],
};

export function frontendAbi(name, abi) {
  const methods = FRONTEND_ABI_METHODS[name];
  if (!methods) throw Error(`Unknown frontend ABI: ${name}`);
  for (const method of methods) {
    if (!abi.some((entry) => entry.type === 'function' && entry.name === method)) {
      throw Error(`Missing frontend method: ${name}.${method}`);
    }
  }
  // Custom errors also carry simulation results and must remain decodable.
  return abi.filter((entry) => entry.type === 'error' || entry.type === 'function' && methods.includes(entry.name));
}
