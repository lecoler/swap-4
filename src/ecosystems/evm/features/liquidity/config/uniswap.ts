import type { LiquidityDexConfig } from '../types';
import { BASE_WETH_ADDRESS } from '../../../config/chains';

const UNISWAP_SOURCE = 'https://docs.uniswap.org/contracts';
// Uniswap official Base deployments:
// https://developers.uniswap.org/docs/protocols/v2/deployments
const BASE_UNISWAP_V2_FACTORY = '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6';
const BASE_UNISWAP_V2_ROUTER = '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24';
// https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments
const BASE_UNISWAP_V3_FACTORY = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD';
const BASE_UNISWAP_V3_POSITION_MANAGER = '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1';

export const UNISWAP_LIQUIDITY_CONFIGS: LiquidityDexConfig[] = [
  {
    dexType: 'uniswap-v2',
    chainId: 56,
    label: 'Uniswap V2',
    enabled: true,
    factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6',
    router: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24',
    wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    sourceUrl: `${UNISWAP_SOURCE}/v2/reference/smart-contracts/v2-deployments`,
    verifiedAt: '2026-06-06',
  },
  {
    dexType: 'uniswap-v3',
    chainId: 56,
    label: 'Uniswap V3',
    enabled: true,
    factory: '0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7',
    positionManager: '0x7b8A01B39D58278b5DE7e48c8449c9f4F5170613',
    wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    feeTiers: [
      { fee: 100, label: '0.01%', tickSpacing: 1 },
      { fee: 500, label: '0.05%', tickSpacing: 10 },
      { fee: 3000, label: '0.3%', tickSpacing: 60 },
      { fee: 10000, label: '1%', tickSpacing: 200 },
    ],
    sourceUrl: `${UNISWAP_SOURCE}/v3/deployments/v3-bnb-binance-deployments`,
    verifiedAt: '2026-06-06',
  },
  {
    dexType: 'uniswap-v2',
    chainId: 8453,
    label: 'Uniswap V2',
    enabled: true,
    factory: BASE_UNISWAP_V2_FACTORY,
    router: BASE_UNISWAP_V2_ROUTER,
    wrappedNative: BASE_WETH_ADDRESS,
    sourceUrl: `${UNISWAP_SOURCE}/v2/reference/smart-contracts/v2-deployments`,
    verifiedAt: '2026-07-22',
  },
  {
    dexType: 'uniswap-v3',
    chainId: 8453,
    label: 'Uniswap V3',
    enabled: true,
    factory: BASE_UNISWAP_V3_FACTORY,
    positionManager: BASE_UNISWAP_V3_POSITION_MANAGER,
    wrappedNative: BASE_WETH_ADDRESS,
    feeTiers: [
      { fee: 3000, label: '0.3%', tickSpacing: 60 },
      { fee: 500, label: '0.05%', tickSpacing: 10 },
      { fee: 100, label: '0.01%', tickSpacing: 1 },
      { fee: 10000, label: '1%', tickSpacing: 200 },
    ],
    sourceUrl: `${UNISWAP_SOURCE}/v3/deployments/v3-base-deployments`,
    verifiedAt: '2026-07-22',
  },
];
