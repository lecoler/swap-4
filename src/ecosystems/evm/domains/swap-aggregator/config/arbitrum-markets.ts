import { ARBITRUM_WETH_ADDRESS } from '../../../config/chain-addresses';
import type { MarketConfig, MarketDeployment } from '../market-types';

export function createArbitrumMarketConfig(deployment: MarketDeployment): MarketConfig {
  return { deployment, sources: [], priceBases: [ARBITRUM_WETH_ADDRESS],
    priceSources: { markets: [], wrappedNative: ARBITRUM_WETH_ADDRESS, nativeDecimals: 18,
      anchors: [{ token: ARBITRUM_WETH_ADDRESS, oracle: '0x639fe6ab55c921f74e7fac1ee960c0b6293ba612', maxAge: 3600n }], anchorsPath: [] } };
}
