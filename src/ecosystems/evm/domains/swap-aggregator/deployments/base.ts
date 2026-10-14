// Generated from verified ca/swap/base/deployments/base-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const BASE_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 8453,
  "revision": "base-f036d871f0d5-20fFFAbc",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0xE1710aFa506B405F99A8c6800087a63aab00148D",
    "FixedRouteQuoter": "0xE0Fa78dd51337B6264aFF628FfA87E05ff288dcD",
    "PathQuoter": "0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3",
    "UniswapV2Adapter": "0xF00de63a01121BBCD7f13327DA8E48d99e2Df595",
    "UniswapV3Adapter": "0x3Fe31E0Ce487fE9186cc0419f41b920a988Aeb0B",
    "UniswapV4Adapter": "0xd8E86f547dfD20328536F80db59aAE73D800037E",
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
