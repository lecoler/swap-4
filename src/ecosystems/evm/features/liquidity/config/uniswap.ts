import type { LiquidityDexConfig } from '../types';

const UNISWAP_SOURCE = 'https://docs.uniswap.org/contracts';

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
];
