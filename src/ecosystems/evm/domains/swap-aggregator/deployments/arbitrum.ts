// Generated from verified ca/swap/arbitrum/deployments/arbitrum-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const ARBITRUM_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 42161,
  "revision": "arbitrum-9c6528acbd82-20fFFAbc:arbitrum-adapter-failures-4697f84972ef",
  "abiRevision": "-f036d871f0d5-",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0x0Ec88866b53e04d61f196b6127bc566e234133F2",
    "FixedRouteQuoter": "0x8b81F288E65c62A6dBdf980bd2771425ef288d6C",
    "PathQuoter": "0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48",
    "UniswapV2Adapter": "0x96301D6D4f7f9f9Dd55126F2850169BD3588B1C5",
    "UniswapV3Adapter": "0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8",
    "UniswapV4Adapter": "0x8F60DA04d2A11b04C1b490E69Bd031F1e93c270b",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
};
export const ARBITRUM_MARKET_DEPLOYMENT: MarketDeployment = {
  "chainId": 42161,
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "arbitrum-9c6528acbd82-20fFFAbc-markets",
  "contracts": {
    "MarketLens": "0x87Da8764C9F12bEEd8600F14CF4Cd0620E09Da33",
    "PoolClassifier": "0xa071BD78Af46729bc4ec789839E42974e506a1d1",
    "TokenPriceLens": "0x81fe675356604698d9E87EAd504C722f0Aab65f2",
  },
  "poolParameters": true,
};
export const ARBITRUM_TAX_SIMULATOR_DEPLOYMENT: TaxSimulatorDeployment = {
  "chainId": 42161,
  "revision": "arbitrum-9c6528acbd82-20fFFAbc-tax",
  "address": "0xdbe99826FC0b46594Bc6BeBbe1f3A5E0E764CcF2",
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "quoter": "0x8b81F288E65c62A6dBdf980bd2771425ef288d6C",
  "nativeSampleAmount": "1000000000000000",
};
