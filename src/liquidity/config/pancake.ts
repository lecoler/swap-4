import type { LiquidityDexConfig } from '../types';

const PANCAKE_SOURCE = 'https://developer.pancakeswap.finance/contracts';
const PANCAKE_INFINITY_PERIPHERY_CONFIG =
  'https://github.com/pancakeswap/infinity-periphery/blob/main/script/config/bsc-mainnet.json';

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
  {
    dexType: 'pancake-v4',
    chainId: 56,
    label: 'PancakeSwap Infinity',
    // 暂时隐藏 V4 管理/添加入口；保留合约配置和 adapter，后续确认后可重新启用。
    enabled: false,
    disabledReason: '暂时隐藏 V4 流动性管理/添加入口，等待后续重新启用',
    wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    permit2: '0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768',
    pancakeInfinity: {
      vault: '0x238a358808379702088667322f80aC48bAd5e6c4',
      permit2: '0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768',
      clPoolManager: '0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b',
      binPoolManager: '0xC697d2898e0D09264376196696c51D7aBbbAA4a9',
      clPositionManager: '0x55f4c8abA71A1e923edC303eb4fEfF14608cC226',
      binPositionManager: '0x3D311D6283Dd8aB90bb0031835C8e606349e2850',
      clQuoter: '0xd0737C9762912dD34c3271197E362Aa736Df0926',
      binQuoter: '0xC631f4B0Fc2Dd68AD45f74B2942628db117dD359',
      mixedQuoter: '0x2dCbF7B985c8C5C931818e4E107bAe8aaC8dAB7C',
      clTickLens: '0x8BcF30285413F25032fb983C2bF4deFe29a33f3a',
      binPositionManagerHelper: '0xF4c3E0A83Ed93f6be55634C979e71c46c2453D4C',
    },
    feeTiers: [
      { fee: 67, label: 'CL 0.0067%', poolKind: 'CL', tickSpacing: 1 },
      { fee: 335, label: 'CL 0.0335%', poolKind: 'CL', tickSpacing: 10 },
      { fee: 1676, label: 'CL 0.1676%', poolKind: 'CL', tickSpacing: 50 },
      { fee: 6722, label: 'CL 0.6722%', poolKind: 'CL', tickSpacing: 200 },
      { fee: 67, label: 'Bin 0.0067%', poolKind: 'Bin', binStep: 1 },
      { fee: 335, label: 'Bin 0.0335%', poolKind: 'Bin', binStep: 10 },
      { fee: 1676, label: 'Bin 0.1676%', poolKind: 'Bin', binStep: 50 },
      { fee: 6722, label: 'Bin 0.6722%', poolKind: 'Bin', binStep: 100 },
    ],
    sourceUrl: PANCAKE_INFINITY_PERIPHERY_CONFIG,
    verifiedAt: '2026-06-06',
  },
];
