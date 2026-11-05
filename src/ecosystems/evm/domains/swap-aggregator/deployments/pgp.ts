// Generated from verified ca/swap/pgp/deployments/pgp-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const PGP_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 860621,
  "revision": "pgp-ce5f1a3c8561-20fFFAbc:pgp-adapter-failures-4697f84972ef",
  "abiRevision": "-f036d871f0d5-",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0xd8E86f547dfD20328536F80db59aAE73D800037E",
    "FixedRouteQuoter": "0x0Ec88866b53e04d61f196b6127bc566e234133F2",
    "PathQuoter": "0x8b81F288E65c62A6dBdf980bd2771425ef288d6C",
    "UniswapV2Adapter": "0xa071BD78Af46729bc4ec789839E42974e506a1d1",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
  "sourceAdapters": {
    "0x0f7a4ebda3e4b70493bc7b10e77299e4a0ef8681": "0xa071BD78Af46729bc4ec789839E42974e506a1d1",
  },
  "adapterMetadata": {
    "0xa071bd78af46729bc4ec789839e42974e506a1d1": {
      "label": "PGPSwap V2",
      "protocolType": 2,
      "fee": 3000,
    },
  },
};
export const PGP_MARKET_DEPLOYMENT: MarketDeployment = {
  "chainId": 860621,
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "pgp-ce5f1a3c8561-20fFFAbc-markets",
  "contracts": {
    "MarketLens": "0xd1bB73552f1b005eA0dE502e20144079D5194D06",
    "PoolClassifier": "0xa270A777C2E834719b3311f929eDA4160F4AA7F8",
    "TokenPriceLens": "0xfEf3B9ACA586b783E0E0aD547f52d0a4D7071739",
  },
  "poolParameters": true,
};
export const PGP_TAX_SIMULATOR_DEPLOYMENT: TaxSimulatorDeployment = {
  "chainId": 860621,
  "revision": "pgp-ce5f1a3c8561-20fFFAbc-tax",
  "address": "0x87Da8764C9F12bEEd8600F14CF4Cd0620E09Da33",
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "quoter": "0x0Ec88866b53e04d61f196b6127bc566e234133F2",
  "nativeSampleAmount": "1000000000000000",
};
