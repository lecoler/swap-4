// Generated from verified ca/swap/xlayer/deployments/xlayer-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const XLAYER_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 196,
  "revision": "xlayer-e4b5b9148437-20fFFAbc",
  "abiRevision": "-f036d871f0d5-",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48",
    "FixedRouteQuoter": "0xd1bB73552f1b005eA0dE502e20144079D5194D06",
    "PathQuoter": "0xa270A777C2E834719b3311f929eDA4160F4AA7F8",
    "UniswapV2Adapter": "0xfEf3B9ACA586b783E0E0aD547f52d0a4D7071739",
    "UniswapV3Adapter": "0x87Da8764C9F12bEEd8600F14CF4Cd0620E09Da33",
    "UniswapV4Adapter": "0xa071BD78Af46729bc4ec789839E42974e506a1d1",
    "PotatoV2Adapter": "0xeef9631C154f3225FfD27403BB549fCFDA494d81",
    "DyorV2Adapter": "0x96301D6D4f7f9f9Dd55126F2850169BD3588B1C5",
    "AlgebraV1Adapter": "0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
  "sourceAdapters": {
    "0xdf38f24fe153761634be942f9d859f3dba857e95": "0xfEf3B9ACA586b783E0E0aD547f52d0a4D7071739",
    "0x4b2ab38dbf28d31d467aa8993f6c2585981d6804": "0x87Da8764C9F12bEEd8600F14CF4Cd0620E09Da33",
    "0x360e68faccca8ca495c1b759fd9eee466db9fb32": "0xa071BD78Af46729bc4ec789839E42974e506a1d1",
    "0x630db8e822805c82ca40a54dae02dd5ac31f7fcf": "0xeef9631C154f3225FfD27403BB549fCFDA494d81",
    "0x2ccadb1e437aa9cdc741574bda154686b1f04c09": "0x96301D6D4f7f9f9Dd55126F2850169BD3588B1C5",
    "0xd2480162aa7f02ead7bf4c127465446150d58452": "0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8",
  },
  "adapterMetadata": {
    "0xeef9631c154f3225ffd27403bb549fcfda494d81": {
      "label": "PotatoSwap V2",
      "protocolType": 2,
      "fee": 2500,
    },
    "0x96301d6d4f7f9f9dd55126f2850169bd3588b1c5": {
      "label": "DYORSwap V2",
      "protocolType": 2,
      "fee": 3000,
    },
    "0x0bd9d995703c0a28c355435fe8dabbc6603b79e8": {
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
