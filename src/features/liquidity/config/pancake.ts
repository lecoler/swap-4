import type { LiquidityDexConfig } from '../types';

const PANCAKE_SOURCE = 'https://developer.pancakeswap.finance/contracts';

export const PANCAKE_LIQUIDITY_CONFIGS: LiquidityDexConfig[] = [
  {
    dexType: 'pancake-v2',
    chainId: 56,
    label: 'PancakeSwap V2',
    enabled: true,
    factory: '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73',
    router: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
    wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    sourceUrl: `${PANCAKE_SOURCE}/v2/addresses`,
    verifiedAt: '2026-06-05',
  },
  {
    dexType: 'pancake-v3',
    chainId: 56,
    label: 'PancakeSwap V3',
    enabled: true,
    factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
    positionManager: '0x46A15B0b27311cedF172AB29E4f4766fbE7F4364',
    wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    feeTiers: [
      { fee: 100, label: '0.01%', tickSpacing: 1 },
      { fee: 500, label: '0.05%', tickSpacing: 10 },
      { fee: 2500, label: '0.25%', tickSpacing: 50 },
      { fee: 10000, label: '1%', tickSpacing: 200 },
    ],
    sourceUrl: `${PANCAKE_SOURCE}/v3/addresses`,
    verifiedAt: '2026-06-05',
  },
];
