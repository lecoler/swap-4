import { BASE_WETH_ADDRESS } from '../../../config/chain-addresses';
import type { MarketConfig, MarketDeployment } from '../market-types';

export function createBaseMarketConfig(deployment: MarketDeployment): MarketConfig {
  return { deployment, sources: [], priceBases: [BASE_WETH_ADDRESS],
    priceSources: { markets: [], wrappedNative: BASE_WETH_ADDRESS, nativeDecimals: 18,
      anchors: [{ token: BASE_WETH_ADDRESS, oracle: '0x71041dddad3595f9ced3dccfbe3d1f4b0a16bb70', maxAge: 86400n }], anchorsPath: [] } };
}
