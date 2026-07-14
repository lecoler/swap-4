import { getDefaultTokenAsset, type AssetInfo } from '../../../shared/assets/asset-manifest';
import type { WalletId } from '../domains/wallet/wallet-types';

export type { AssetInfo } from '../../../shared/assets/asset-manifest';

const chainFallback = '/assets/fallback/chain.svg';
const walletFallback = '/assets/fallback/wallet.svg';

const chainAssets: Record<number, AssetInfo> = {
  1: { label: 'ETH', src: '/assets/chains/ethereum.png' },
  56: { label: 'BSC', src: '/assets/chains/bnb.png' },
  8453: { label: 'BASE', src: '/assets/chains/base.png' },
  196: { label: 'XLayer', src: '/assets/chains/xlayer.png' },
};

const nativeAssets: Record<number, AssetInfo> = {
  1: { label: 'ETH', src: '/assets/native/ethereum.png' },
  56: { label: 'BNB', src: '/assets/native/bnb.png' },
  8453: { label: 'ETH', src: '/assets/native/base.png' },
  196: { label: 'OKB', src: '/assets/native/xlayer.png' },
};

const tokenAssets: Record<string, AssetInfo> = {
  '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': {
    label: 'WETH',
    src: '/assets/tokens/1/weth.png',
  },
  '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': {
    label: 'USDC',
    src: '/assets/tokens/1/usdc.png',
  },
  '1:0xdac17f958d2ee523a2206206994597c13d831ec7': {
    label: 'USDT',
    src: '/assets/tokens/1/usdt.png',
  },
  '56:0x55d398326f99059ff775485246999027b3197955': {
    label: 'USDT',
    src: '/assets/tokens/56/usdt.png',
  },
  '56:0x2170ed0880ac9a755fd29b2688956bd959f933f8': {
    label: 'ETH',
    src: '/assets/native/ethereum.png',
  },
  '56:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': {
    label: 'USDC',
    src: '/assets/tokens/56/usdc.png',
  },
  '56:0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d': {
    label: 'USD1',
    src: '/assets/tokens/56/usd1.jpg',
  },
  '56:0xc9882def23bc42d53895b8361d0b1edc7570bc6a': {
    label: 'FIST',
    src: '/assets/tokens/56/fist.png',
  },
  '56:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': {
    label: 'WBNB',
    src: '/assets/tokens/56/wbnb.png',
  },
  '8453:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': {
    label: 'USDC',
    src: '/assets/tokens/8453/usdc.png',
  },
  '8453:0x4200000000000000000000000000000000000006': {
    label: 'WETH',
    src: '/assets/tokens/8453/weth.png',
  },
  '196:0x74b7f16337b8972027f6196a17a631ac6de26d22': {
    label: 'USDC',
    src: '/assets/tokens/196/usdc.png',
  },
};

const walletAssets: Record<WalletId, AssetInfo> = {
  metamask: { label: 'MetaMask', src: '/assets/wallets/metamask.png' },
  tokenpocket: { label: 'TokenPocket', src: '/assets/wallets/tokenpocket.png' },
  okx: { label: 'OKX Wallet', src: '/assets/wallets/okx.png' },
  binance: { label: 'Binance Web3 Wallet', src: '/assets/wallets/binance.png' },
  gate: { label: 'Gate Wallet', src: '/assets/wallets/gate.svg' },
  injected: { label: 'Injected Wallet', src: '/assets/wallets/injected.svg' },
};

const poolAssets: Record<string, AssetInfo> = {
  pancakev2: { label: 'PancakeSwap V2', src: '/assets/pools/pancakev2.jpeg' },
  pancakev3: { label: 'PancakeSwap V3', src: '/assets/pools/pancakev3.jpeg' },
  pancakeInfinity: { label: 'Pancake Infinity CL', src: '/assets/pools/pancake-infinity.jpeg' },
  uniswapv2: { label: 'Uniswap V2', src: '/assets/pools/uniswapv2.jpeg' },
  uniswapv3: { label: 'Uniswap V3', src: '/assets/pools/uniswapv3.jpeg' },
  uniswapv4: { label: 'Uniswap V4', src: '/assets/pools/uniswapv4.jpeg' },
  fstswap: { label: 'FSTSwap', src: '/assets/pools/fstswap.jpeg' },
  openfour: { label: 'OpenFour', src: '/assets/pools/fourmemev2.jpeg' },
  cubepeg: { label: 'Cubepeg', src: '/assets/pools/Cubepeg.jpg' },
  goplusCreatorIncentives: { label: 'Goplus Creator Incentives', src: '/assets/pools/Goplus Creator Incentives.png' },
  goplusSkillRoyalty: { label: 'Goplus SkillRoyalty', src: '/assets/pools/Goplus SkillRoyalty.png' },
  likwidDex: { label: 'Likwid Dex', src: '/assets/pools/Likwid Dex.png' },
  fourmeme: { label: 'FourMeme', src: '/assets/pools/fourmemev2.jpeg' },
  flap: { label: 'Flap', src: '/assets/pools/flap.png' },
};

export function getChainAsset(chainId: number): AssetInfo {
  // 链图标全部走本地资源，避免运行时依赖外部图片导致首屏抖动。
  return chainAssets[chainId] ?? { label: 'Unknown Chain', src: chainFallback };
}

export function getTokenAsset(chainId: number, address: string, symbol?: string): AssetInfo {
  if (address.toLowerCase() === '0x0000000000000000000000000000000000000000') {
    return nativeAssets[chainId] ?? getChainAsset(chainId);
  }
  const key = `${chainId}:${address.toLowerCase()}`;
  return tokenAssets[key] ?? getDefaultTokenAsset(symbol);
}

export function getWalletAsset(walletId: WalletId): AssetInfo {
  return walletAssets[walletId] ?? { label: 'Wallet', src: walletFallback };
}

export function getPoolAsset(label: string | undefined): AssetInfo | undefined {
  if (!label) return undefined;
  const normalized = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  // 后端可能返回 PancakeSwap、Pancake V3、Uniswap V2 等不同写法，这里统一归一化匹配。
  if (normalized.includes('pancake') && normalized.includes('infinity')) return poolAssets.pancakeInfinity;
  if (normalized.includes('pancake') && normalized.includes('v3')) return poolAssets.pancakev3;
  if (normalized.includes('pancake')) return poolAssets.pancakev2;
  if (normalized.includes('fstswap') || normalized === 'fst') return poolAssets.fstswap;
  // OpenFour 部分池子使用项目图标；只有没有命中特定池名时才回退默认 FourMeme 图标。
  if (normalized.includes('cubepeg')) return poolAssets.cubepeg;
  if (normalized.includes('gopluscreatorincentives') || normalized.includes('creatorincentives')) {
    return poolAssets.goplusCreatorIncentives;
  }
  if (normalized.includes('goplusskillroyalty') || normalized.includes('skillroyalty')) {
    return poolAssets.goplusSkillRoyalty;
  }
  if (normalized.includes('likwiddex') || normalized.includes('likwid')) return poolAssets.likwidDex;
  if (normalized.includes('openfour')) return poolAssets.openfour;
  if (normalized.includes('four') || normalized.includes('fourmeme')) return poolAssets.fourmeme;
  if (normalized.includes('flap')) return poolAssets.flap;
  if (normalized.includes('uniswap') && normalized.includes('v4')) return poolAssets.uniswapv4;
  if (normalized.includes('uniswap') && normalized.includes('v3')) return poolAssets.uniswapv3;
  if (normalized.includes('uniswap')) return poolAssets.uniswapv2;
  return undefined;
}
