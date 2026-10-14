import { ETHEREUM_WETH_ADDRESS } from '../../../config/chain-addresses';
import type { MarketConfig, MarketDeployment } from '../market-types';

export function createEthereumMarketConfig(deployment: MarketDeployment): MarketConfig {
  return { deployment, sources: [], priceBases: [ETHEREUM_WETH_ADDRESS],
    priceSources: { markets: [], wrappedNative: ETHEREUM_WETH_ADDRESS, nativeDecimals: 18,
      anchors: [{ token: ETHEREUM_WETH_ADDRESS, oracle: '0x5f4ec3df9cbd43714fe2740f5e3616155c5b8419', maxAge: 86400n }], anchorsPath: [] } };
}
