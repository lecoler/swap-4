// Generated from verified BSC core, bsc-pancake-v2-v3.json and bsc-flap-reader-v2.json deployment records.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const BSC_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 56,
  "revision": "bsc-c9ea830daf7e-20fFFAbc:bsc-pancake-v2-23bb24087a21:bsc-pancake-v2-7bd793953748:bsc-adapter-failures-4697f84972ef",
  "abiRevision": "-f036d871f0d5-",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0xAAe011e27BEb5Ce4dE81545B7fA52B6926253edC",
    "FixedRouteQuoter": "0xc0c15cE34332d81Ef8290b977E601C1123885595",
    "PathQuoter": "0xe89bf15C9341f4c9d1C24bAf710724a9Bf9647B0",
    "UniswapV2Adapter": "0x7bB09902e1366a32eD984F6E17BC2666D8B89F4B",
    "UniswapV3Adapter": "0xaF55B391E3640fC80e34Ba3ef9965ceaFa83d157",
    "UniswapV4Adapter": "0x89726Dc93df4B37f635648eF711085973889F819",
    "PancakeV2Adapter": "0x72d5FB6A47F31Cf8d08ea46Ffb263314DDB14A2d",
    "PancakeV3Adapter": "0x4c3e9C9f889D0ed98eaf606f2F18414F7fef27a8",
    "FstSwapV2Adapter": "0x4Dd19923971f3A6Dcc65715c37d7715e02Ec6458",
    "InfinityCLAdapter": "0xe774Db85795B3C906EF0b56d96B884B1B602267a",
    "InfinityBinAdapter": "0xe14dC22536Bf95d90A3BaFc3137aae002a24Ec88",
    "FourMemeCurveAdapter": "0xdf690269f6f5eC002bF53875e9D7Ed978cd862E1",
    "OpenFourCurveAdapter": "0x82cB3059cDa3C91516AA905e09038a826E8E2D40",
    "CheeseCurveAdapter": "0x0E0e5C83A1859Ad975c3fb9e3077D8FA22B23E1A",
    "FlapCurveAdapter": "0x97943e85b32Ccf57845Ddf4a35654E6F39275674",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
  "infinitySnapshots": true,
  "sourceAdapters": {
    "0x8909dc15e40173ff4699343b6eb8132c65e18ec6": "0x7bB09902e1366a32eD984F6E17BC2666D8B89F4B",
    "0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7": "0xaF55B391E3640fC80e34Ba3ef9965ceaFa83d157",
    "0x28e2ea090877bf75740558f6bfb36a5ffee9e9df": "0x89726Dc93df4B37f635648eF711085973889F819",
    "0xca143ce32fe78f1f7019d7d551a6402fc5350c73": "0x72d5FB6A47F31Cf8d08ea46Ffb263314DDB14A2d",
    "0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865": "0x4c3e9C9f889D0ed98eaf606f2F18414F7fef27a8",
    "0x9a272d734c5a0d7d84e0a892e891a553e8066dce": "0x4Dd19923971f3A6Dcc65715c37d7715e02Ec6458",
    "0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b": "0xe774Db85795B3C906EF0b56d96B884B1B602267a",
    "0xc697d2898e0d09264376196696c51d7abbbaa4a9": "0xe14dC22536Bf95d90A3BaFc3137aae002a24Ec88",
  },
};
export const BSC_MARKET_DEPLOYMENT: MarketDeployment = {
  "chainId": 56,
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "bsc-c9ea830daf7e-20fFFAbc-markets:bsc-flap-reader-12d76a1be6f2:bsc-adapter-failures-4697f84972ef",
  "contracts": {
    "MarketLens": "0xd725AE02c05d59CBa77c90EA4804140150190a68",
    "PoolClassifier": "0x82B16374Ccf2a7603adfE876531d26CD1e553Ca3",
    "TokenPriceLens": "0xF6b765B318Deb776A5b53486236dDf7615bD8f47",
    "FourMemeCurveAdapter": "0xdf690269f6f5eC002bF53875e9D7Ed978cd862E1",
    "OpenFourCurveAdapter": "0x82cB3059cDa3C91516AA905e09038a826E8E2D40",
    "CheeseCurveAdapter": "0x0E0e5C83A1859Ad975c3fb9e3077D8FA22B23E1A",
    "FlapCurveAdapter": "0x97943e85b32Ccf57845Ddf4a35654E6F39275674",
    "FourMemeReader": "0x29ba719CA6A793Bc3E7A8fDc26052F32580C2ac2",
    "OpenFourReader": "0xe757C6e7e1dd83e9E6cc2Da741a0c26C69f4373d",
    "CheeseReader": "0xAcDD5Bf167946e7d5854285b59c22933Aa0566B9",
    "FlapReader": "0xbE5CE36Dc53f2EcDFAd11e8842e1253070eEE99d",
  },
  "poolParameters": true,
};
export const BSC_TAX_SIMULATOR_DEPLOYMENT: TaxSimulatorDeployment = {
  "chainId": 56,
  "revision": "bsc-c9ea830daf7e-20fFFAbc-tax",
  "address": "0x82257cddB1Ca0C603e10A055C1179Db12E3175b7",
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "quoter": "0xc0c15cE34332d81Ef8290b977E601C1123885595",
  "nativeSampleAmount": "1000000000000000",
};
