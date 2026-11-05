// Generated from verified ca/swap/xlayer/deployments/xlayer-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const XLAYER_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 196,
  "revision": "xlayer-e4b5b9148437-20fFFAbc:xlayer-adapter-failures-4697f84972ef",
  "abiRevision": "-f036d871f0d5-",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48",
    "FixedRouteQuoter": "0xd1bB73552f1b005eA0dE502e20144079D5194D06",
    "PathQuoter": "0xa270A777C2E834719b3311f929eDA4160F4AA7F8",
    "UniswapV2Adapter": "0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309",
    "UniswapV3Adapter": "0xc2366a13CD696E2FA9a71E7E5891f5746e31E4f7",
    "UniswapV4Adapter": "0x55B192B001B052d9Cff5Dba5B1011485A5F66066",
    "PotatoV2Adapter": "0x1Ff0Fb4EA4e03be48b29de62E7EA20c254608B0c",
    "DyorV2Adapter": "0x7884240E56173A4f4e7F37f89B1fc696CB94aC1d",
    "AlgebraV1Adapter": "0x4e426e3306881A34617e31EB4F231E43b061D0E5",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
  "sourceAdapters": {
    "0xdf38f24fe153761634be942f9d859f3dba857e95": "0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309",
    "0x4b2ab38dbf28d31d467aa8993f6c2585981d6804": "0xc2366a13CD696E2FA9a71E7E5891f5746e31E4f7",
    "0x360e68faccca8ca495c1b759fd9eee466db9fb32": "0x55B192B001B052d9Cff5Dba5B1011485A5F66066",
    "0x630db8e822805c82ca40a54dae02dd5ac31f7fcf": "0x1Ff0Fb4EA4e03be48b29de62E7EA20c254608B0c",
    "0x2ccadb1e437aa9cdc741574bda154686b1f04c09": "0x7884240E56173A4f4e7F37f89B1fc696CB94aC1d",
    "0xd2480162aa7f02ead7bf4c127465446150d58452": "0x4e426e3306881A34617e31EB4F231E43b061D0E5",
  },
  "adapterMetadata": {
    "0x1ff0fb4ea4e03be48b29de62e7ea20c254608b0c": {
      "label": "PotatoSwap V2",
      "protocolType": 2,
      "fee": 2500,
    },
    "0x7884240e56173a4f4e7f37f89b1fc696cb94ac1d": {
      "label": "DYORSwap V2",
      "protocolType": 2,
      "fee": 3000,
    },
    "0x4e426e3306881a34617e31eb4f231e43b061d0e5": {
      "label": "QuickSwap Algebra V3",
      "protocolType": 3,
    },
  },
};
export const XLAYER_MARKET_DEPLOYMENT: MarketDeployment = {
  "chainId": 196,
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "xlayer-e4b5b9148437-20fFFAbc-markets",
  "contracts": {
    "MarketLens": "0x81fe675356604698d9E87EAd504C722f0Aab65f2",
    "PoolClassifier": "0xdbe99826FC0b46594Bc6BeBbe1f3A5E0E764CcF2",
    "TokenPriceLens": "0x394CD0f51F9E4351bADE4fF023E003F930195938",
  },
  "poolParameters": true,
};
export const XLAYER_TAX_SIMULATOR_DEPLOYMENT: TaxSimulatorDeployment = {
  "chainId": 196,
  "revision": "xlayer-e4b5b9148437-20fFFAbc-tax",
  "address": "0xfe26faB32A1d0bE58C9fCa59020fF582fC23a711",
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "quoter": "0xd1bB73552f1b005eA0dE502e20144079D5194D06",
  "nativeSampleAmount": "1000000000000000",
};
