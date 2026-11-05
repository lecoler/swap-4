// Generated from verified ca/swap/base/deployments/base-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const BASE_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 8453,
  "revision": "base-f036d871f0d5-20fFFAbc:base-adapter-failures-4697f84972ef",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0xE1710aFa506B405F99A8c6800087a63aab00148D",
    "FixedRouteQuoter": "0xE0Fa78dd51337B6264aFF628FfA87E05ff288dcD",
    "PathQuoter": "0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3",
    "UniswapV2Adapter": "0x87Da8764C9F12bEEd8600F14CF4Cd0620E09Da33",
    "UniswapV3Adapter": "0xa071BD78Af46729bc4ec789839E42974e506a1d1",
    "UniswapV4Adapter": "0x81fe675356604698d9E87EAd504C722f0Aab65f2",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
};
export const BASE_MARKET_DEPLOYMENT: MarketDeployment = {
  "chainId": 8453,
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "base-f036d871f0d5-20fFFAbc-markets",
  "contracts": {
    "MarketLens": "0x0Ec88866b53e04d61f196b6127bc566e234133F2",
    "PoolClassifier": "0x8b81F288E65c62A6dBdf980bd2771425ef288d6C",
    "TokenPriceLens": "0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48",
  },
};
export const BASE_TAX_SIMULATOR_DEPLOYMENT: TaxSimulatorDeployment = {
  "chainId": 8453,
  "revision": "base-f036d871f0d5-20fFFAbc-tax",
  "address": "0xd1bB73552f1b005eA0dE502e20144079D5194D06",
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "quoter": "0xE0Fa78dd51337B6264aFF628FfA87E05ff288dcD",
  "nativeSampleAmount": "1000000000000000",
};
