import { getDefaultTokenAsset, type AssetInfo } from '../../../shared/assets/asset-manifest';
import type { WalletId } from '../domains/wallet/wallet-types';
import {
  ARBITRUM_DAI_ADDRESS,
  ARBITRUM_USDC_ADDRESS,
  ARBITRUM_USDT0_ADDRESS,
  ARBITRUM_WETH_ADDRESS,
  BASE_EURC_ADDRESS,
  BASE_USDC_ADDRESS,
  BASE_WETH_ADDRESS,
  ETHEREUM_DAI_ADDRESS,
  ETHEREUM_USDC_ADDRESS,
  ETHEREUM_USDT_ADDRESS,
  ETHEREUM_WETH_ADDRESS,
  X_LAYER_USDC_ADDRESS,
  X_LAYER_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from '../config/chain-addresses';

export type { AssetInfo } from '../../../shared/assets/asset-manifest';

const chainFallback = '/assets/fallback/chain.svg';
const walletFallback = '/assets/fallback/wallet.svg';

const chainAssets: Record<number, AssetInfo> = {
  56: { label: 'BSC', src: '/assets/shared/bnb.png' },
  8453: { label: 'Base', src: '/assets/chains/base.webp' },
  1: { label: 'Ethereum', src: '/assets/shared/ethereum.png' },
  42161: { label: 'Arbitrum One', src: '/assets/chains/arbitrum.svg' },
  860621: { label: 'PGP', src: '/assets/chains/pga.webp' },
  196: { label: 'X Layer', src: '/assets/chains/xlayer.webp' },
};

const nativeAssets: Record<number, AssetInfo> = {
  56: { label: 'BNB', src: '/assets/shared/bnb.png' },
  8453: { label: 'ETH', src: '/assets/shared/ethereum.png' },
  1: { label: 'ETH', src: '/assets/shared/ethereum.png' },
  42161: { label: 'ETH', src: '/assets/shared/ethereum.png' },
  860621: { label: 'PGA', src: '/assets/chains/pga.webp' },
  196: { label: 'OKB', src: '/assets/native/xlayer.png' },
};

const tokenAssets: Record<string, AssetInfo> = {
  '56:0x55d398326f99059ff775485246999027b3197955': {
    label: 'USDT',
    src: '/assets/shared/usdt.png',
  },
  '56:0x2170ed0880ac9a755fd29b2688956bd959f933f8': {
    label: 'ETH',
    src: '/assets/shared/ethereum.png',
  },
  '56:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  '56:0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d': {
    label: 'USD1',
    src: '/assets/tokens/56/usd1.jpg',
  },
  '56:0xc9882def23bc42d53895b8361d0b1edc7570bc6a': {
    label: 'FIST',
    src: '/assets/tokens/56/fist.webp',
  },
  '56:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': {
    label: 'WBNB',
    src: '/assets/tokens/56/wbnb.png',
  },
  [`8453:${BASE_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/ethereum.png',
  },
  [`8453:${BASE_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  [`8453:${BASE_EURC_ADDRESS.toLowerCase()}`]: {
    label: 'EURC',
    src: '/assets/tokens/8453/eurc.png',
  },
  [`1:${ETHEREUM_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/weth.png',
  },
  [`1:${ETHEREUM_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  [`1:${ETHEREUM_USDT_ADDRESS.toLowerCase()}`]: {
    label: 'USDT',
    src: '/assets/shared/usdt.png',
  },
  [`1:${ETHEREUM_DAI_ADDRESS.toLowerCase()}`]: {
    label: 'DAI',
    src: '/assets/shared/dai.webp',
  },
  [`42161:${ARBITRUM_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/weth.png',
  },
  [`42161:${ARBITRUM_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  [`42161:${ARBITRUM_USDT0_ADDRESS.toLowerCase()}`]: {
    label: 'USD₮0',
    src: '/assets/tokens/42161/usdt0.svg',
  },
  [`42161:${ARBITRUM_DAI_ADDRESS.toLowerCase()}`]: {
    label: 'DAI',
    src: '/assets/shared/dai.webp',
  },
  '860621:0x1369a5f999618607bb0bb92892ef69e2233f88f8': {
    label: 'WPGA',
    src: '/assets/chains/pga.webp',
  },
  '860621:0x800e5c441b84a3e809e2ec922beee9f32f954b11': {
    label: 'FIST',
    src: '/assets/tokens/860621/fist.webp',
  },
  '860621:0xf9bf836fed97a9c9bfe4d4c28316b9400c59cc6b': {
    label: 'BTCD',
    src: '/assets/tokens/860621/btcd.webp',
  },
  [`196:${X_LAYER_WOKB_ADDRESS.toLowerCase()}`]: {
    label: 'WOKB',
    src: '/assets/native/xlayer.png',
  },
  [`196:${X_LAYER_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/tokens/196/usdc.webp',
  },
  [`196:${X_LAYER_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/weth.png',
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
  pancakev2: { label: 'PancakeSwap V2', src: '/assets/pools/pancakev2.webp' },
  pancakev3: { label: 'PancakeSwap V3', src: '/assets/pools/pancakev3.webp' },
  pancakeInfinity: { label: 'Pancake Infinity CL', src: '/assets/pools/pancake-infinity.webp' },
  uniswapv2: { label: 'Uniswap V2', src: '/assets/pools/uniswapv2.webp' },
  uniswapv3: { label: 'Uniswap V3', src: '/assets/pools/uniswapv3.webp' },
  uniswapv4: { label: 'Uniswap V4', src: '/assets/pools/uniswapv4.webp' },
  fstswap: { label: 'FSTSwap', src: '/assets/pools/fstswap.webp' },
  openfour: { label: 'OpenFour', src: '/assets/pools/fourmemev2.webp' },
  cubepeg: { label: 'Cubepeg', src: '/assets/pools/cubepeg.webp' },
  goplusCreatorIncentives: { label: 'Goplus Creator Incentives', src: '/assets/pools/goplus-creator-incentives.webp' },
  goplusSkillRoyalty: { label: 'Goplus SkillRoyalty', src: '/assets/pools/goplus-skill-royalty.webp' },
  likwidDex: { label: 'Likwid Dex', src: '/assets/pools/likwid-dex.webp' },
  fourmeme: { label: 'FourMeme', src: '/assets/pools/fourmemev2.webp' },
  flap: { label: 'Flap', src: '/assets/pools/flap.png' },
  pgpswap: { label: 'PGPSwap V2', src: '/assets/pools/pgpswap.webp' },
  potatoswap: { label: 'PotatoSwap V2', src: '/assets/pools/potatoswap.webp' },
  dyorswap: { label: 'DYORSwap V2', src: '/assets/pools/dyorswap.webp' },
  xls: { label: 'XLS V2', src: '/assets/pools/xls.webp' },
  okie: { label: 'OKIE V2', src: '/assets/pools/okiev2.webp' },
  quickswap: { label: 'QuickSwap Algebra V3', src: '/assets/pools/QuickSwap.avif' },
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
  if (normalized.includes('pgpswap')) return poolAssets.pgpswap;
  if (normalized.includes('potatoswap')) return poolAssets.potatoswap;
  if (normalized.includes('dyorswap')) return poolAssets.dyorswap;
  if (normalized === 'xls' || normalized.startsWith('xlsv2')) return poolAssets.xls;
  if (normalized.includes('okie')) return poolAssets.okie;
  if (normalized.includes('quickswap') || normalized.includes('algebra')) return poolAssets.quickswap;
  if (normalized.includes('uniswap') && normalized.includes('v4')) return poolAssets.uniswapv4;
  if (normalized.includes('uniswap') && normalized.includes('v3')) return poolAssets.uniswapv3;
  if (normalized.includes('uniswap')) return poolAssets.uniswapv2;
  return undefined;
}
