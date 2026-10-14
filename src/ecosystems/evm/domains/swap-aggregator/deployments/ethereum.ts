// Generated from verified ca/swap/ethereum/deployments/ethereum-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const ETHEREUM_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 1,
  "revision": "ethereum-f036d871f0d5-20fFFAbc",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0xF00de63a01121BBCD7f13327DA8E48d99e2Df595",
    "FixedRouteQuoter": "0x3Fe31E0Ce487fE9186cc0419f41b920a988Aeb0B",
    "PathQuoter": "0xd8E86f547dfD20328536F80db59aAE73D800037E",
    "UniswapV2Adapter": "0x0Ec88866b53e04d61f196b6127bc566e234133F2",
    "UniswapV3Adapter": "0x8b81F288E65c62A6dBdf980bd2771425ef288d6C",
    "UniswapV4Adapter": "0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
};
export const ETHEREUM_MARKET_DEPLOYMENT: MarketDeployment = {
  "chainId": 1,
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "ethereum-f036d871f0d5-20fFFAbc-markets",
  "contracts": {
    "MarketLens": "0xd1bB73552f1b005eA0dE502e20144079D5194D06",
    "PoolClassifier": "0xa270A777C2E834719b3311f929eDA4160F4AA7F8",
    "TokenPriceLens": "0xfEf3B9ACA586b783E0E0aD547f52d0a4D7071739",
  },
};
export const ETHEREUM_TAX_SIMULATOR_DEPLOYMENT: TaxSimulatorDeployment = {
  "chainId": 1,
  "revision": "ethereum-f036d871f0d5-20fFFAbc-tax",
  "address": "0x87Da8764C9F12bEEd8600F14CF4Cd0620E09Da33",
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "quoter": "0x3Fe31E0Ce487fE9186cc0419f41b920a988Aeb0B",
  "nativeSampleAmount": "1000000000000000",
};
