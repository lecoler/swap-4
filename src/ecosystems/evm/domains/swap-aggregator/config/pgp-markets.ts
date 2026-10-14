import { ZERO_ADDRESS, PGP_WPGA_ADDRESS } from '../../../config/chain-addresses';
import { PGP_FACTORY } from './pgp';
import type { MarketConfig, MarketDeployment, PricePool } from '../market-types';

export function createPgpMarketConfig(deployment: MarketDeployment): MarketConfig {
  const pool = (address: `0x${string}`): PricePool => ({ protocol: 1, factory: PGP_FACTORY, pool: address, manager: ZERO_ADDRESS, stateView: ZERO_ADDRESS,
    key: { currency0: ZERO_ADDRESS, currency1: ZERO_ADDRESS, fee: 0, tickSpacing: 0, hooks: ZERO_ADDRESS } });
  return { deployment, sources: [], priceBases: [PGP_WPGA_ADDRESS, '0xf9bf836fed97a9c9bfe4d4c28316b9400c59cc6b'],
    priceSources: { markets: [], wrappedNative: PGP_WPGA_ADDRESS, nativeDecimals: 18,
      // Retain the old handler's validated BTCD/USD anchor and its failure policy.
      anchors: [{ token: '0xf9bf836fed97a9c9bfe4d4c28316b9400c59cc6b', oracle: '0x44a47a0e5ddc5cdcbac4dbdd3259c3381d4e76f3', maxAge: 0n }],
      anchorsPath: [pool('0xe636f6646a8754ba20842b00b2ee8615e3014102'), pool('0x2fb335de451d6c87ce1da43c101693b744c8b19c')] } };
}
