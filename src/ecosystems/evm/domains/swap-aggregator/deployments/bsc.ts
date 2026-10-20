// Generated from verified BSC core, bsc-pancake-v2-v3.json and bsc-flap-reader-v2.json deployment records.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const BSC_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = {
  "chainId": 56,
  "revision": "bsc-c9ea830daf7e-20fFFAbc:bsc-pancake-v2-23bb24087a21:bsc-pancake-v2-7bd793953748",
  "abiRevision": "-f036d871f0d5-",
  "contracts": {
    "SwapExecutor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
    "CandidatePools": "0xAAe011e27BEb5Ce4dE81545B7fA52B6926253edC",
    "FixedRouteQuoter": "0xc0c15cE34332d81Ef8290b977E601C1123885595",
    "PathQuoter": "0xe89bf15C9341f4c9d1C24bAf710724a9Bf9647B0",
    "UniswapV2Adapter": "0xEf43102047988180f59bB8F4F4541E2D71E66274",
    "UniswapV3Adapter": "0x434eF27d3fCF23bE349A08B0573a8ef3C2c76FA6",
    "UniswapV4Adapter": "0xABd473Ea501eFA1B6A9Da4fA0A5e66F856d5B098",
    "PancakeV2Adapter": "0x72d5FB6A47F31Cf8d08ea46Ffb263314DDB14A2d",
    "PancakeV3Adapter": "0x2363f842B7274e8261eaCCB8470C2bAB3dbc88ad",
    "FstSwapV2Adapter": "0xf49CcF2033dFc69B9f1D1B5a7f5C5d355ab77c79",
    "InfinityCLAdapter": "0xf3C86a2c19dECA4Fa4FAF11Ccfd5395EF234e539",
    "InfinityBinAdapter": "0xAd95B1317FC5abD091422B12c205c81e80869870",
    "FourMemeCurveAdapter": "0xe06bD9E9748C08465d424971e62ca0CD3d373D5E",
    "OpenFourCurveAdapter": "0x378391523193127802735763d7Af5e9e758Df28f",
    "CheeseCurveAdapter": "0x065FF009D0D7787aA8d3bdA2Facd6A4c53bDF022",
    "FlapCurveAdapter": "0xD62f398Be85e78c346EaF4e47A4976CaE90e4225",
  },
  "poolSnapshots": true,
  "snapshotPages": true,
  "identitySnapshots": true,
  "infinitySnapshots": true,
  "sourceAdapters": {
    "0x8909dc15e40173ff4699343b6eb8132c65e18ec6": "0xEf43102047988180f59bB8F4F4541E2D71E66274",
    "0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7": "0x434eF27d3fCF23bE349A08B0573a8ef3C2c76FA6",
    "0x28e2ea090877bf75740558f6bfb36a5ffee9e9df": "0xABd473Ea501eFA1B6A9Da4fA0A5e66F856d5B098",
    "0xca143ce32fe78f1f7019d7d551a6402fc5350c73": "0x72d5FB6A47F31Cf8d08ea46Ffb263314DDB14A2d",
    "0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865": "0x2363f842B7274e8261eaCCB8470C2bAB3dbc88ad",
    "0x9a272d734c5a0d7d84e0a892e891a553e8066dce": "0xf49CcF2033dFc69B9f1D1B5a7f5C5d355ab77c79",
    "0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b": "0xf3C86a2c19dECA4Fa4FAF11Ccfd5395EF234e539",
    "0xc697d2898e0d09264376196696c51d7abbbaa4a9": "0xAd95B1317FC5abD091422B12c205c81e80869870",
  },
};
export const BSC_MARKET_DEPLOYMENT: MarketDeployment = {
  "chainId": 56,
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "bsc-c9ea830daf7e-20fFFAbc-markets:bsc-flap-reader-12d76a1be6f2",
  "contracts": {
    "MarketLens": "0xd725AE02c05d59CBa77c90EA4804140150190a68",
    "PoolClassifier": "0x82B16374Ccf2a7603adfE876531d26CD1e553Ca3",
    "TokenPriceLens": "0xF6b765B318Deb776A5b53486236dDf7615bD8f47",
    "FourMemeCurveAdapter": "0xe06bD9E9748C08465d424971e62ca0CD3d373D5E",
    "OpenFourCurveAdapter": "0x378391523193127802735763d7Af5e9e758Df28f",
    "CheeseCurveAdapter": "0x065FF009D0D7787aA8d3bdA2Facd6A4c53bDF022",
    "FlapCurveAdapter": "0xD62f398Be85e78c346EaF4e47A4976CaE90e4225",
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
