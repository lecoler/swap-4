// Generated from verified ca/swap/arbitrum/deployments/arbitrum-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const ARBITRUM_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 42161,
  "revision": "arbitrum-9c6528acbd82-20fFFAbc",
  "abiRevision": "-f036d871f0d5-",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0x0Ec88866b53e04d61f196b6127bc566e234133F2",
    "FixedRouteQuoter": "0x8b81F288E65c62A6dBdf980bd2771425ef288d6C",
    "PathQuoter": "0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48",
    "UniswapV2Adapter": "0xd1bB73552f1b005eA0dE502e20144079D5194D06",
    "UniswapV3Adapter": "0xa270A777C2E834719b3311f929eDA4160F4AA7F8",
    "UniswapV4Adapter": "0xfEf3B9ACA586b783E0E0aD547f52d0a4D7071739",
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
