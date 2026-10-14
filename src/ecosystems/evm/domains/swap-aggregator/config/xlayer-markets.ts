import { X_LAYER_WOKB_ADDRESS } from '../../../config/chain-addresses';
import type { MarketConfig, MarketDeployment } from '../market-types';

export function createXlayerMarketConfig(deployment: MarketDeployment): MarketConfig {
  return { deployment, sources: [], priceBases: [X_LAYER_WOKB_ADDRESS],
    priceSources: { markets: [], wrappedNative: X_LAYER_WOKB_ADDRESS, nativeDecimals: 18,
      anchors: [{ token: X_LAYER_WOKB_ADDRESS, oracle: '0x4ff345b18a2bf894f8627f41501fbf30d5c5e7be', maxAge: 86400n }], anchorsPath: [] } };
}
