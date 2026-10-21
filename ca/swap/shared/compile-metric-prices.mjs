import { compile } from '../robinhood/scripts/compile.mjs';

// Match the already deployed MarketLens ABI. Ethereum/Robinhood predate Infinity's
// Pool.parameters; their helpers and launchpad readers do not need replacement.
export function compileMetricPrices({ poolParameters = true } = {}) {
  return compile({ transformInput(input) {
    const names = ['TokenPriceLens', 'MarketLens', 'PoolClassifier', 'MarketTypes', 'MarketRead', 'PriceMath', 'MetricPrice'];
    input.sources = Object.fromEntries(Object.entries(input.sources).filter(([name]) => names.some(n => name === `shared/market-lens/${n}.sol`)));
    if (!poolParameters) {
      input.sources['shared/market-lens/MarketTypes.sol'].content = input.sources['shared/market-lens/MarketTypes.sol'].content.replace(' bytes32 parameters;', '');
      input.sources['shared/market-lens/TokenPriceLens.sol'].content = input.sources['shared/market-lens/TokenPriceLens.sol'].content.replaceAll('pool.parameters', 'bytes32(0)');
    }
    input.settings.outputSelection = { 'shared/market-lens/TokenPriceLens.sol': { TokenPriceLens: ['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout'] } };
    return input;
  } });
}
