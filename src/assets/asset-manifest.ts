import type { WalletId } from '../wallet/wallet-types';

export interface AssetInfo {
  label: string;
  src: string;
}

const chainFallback = new URL('./fallback/chain.svg', import.meta.url).href;
const tokenFallback = new URL('./fallback/token.svg', import.meta.url).href;
const walletFallback = new URL('./fallback/wallet.svg', import.meta.url).href;

const chainAssets: Record<number, AssetInfo> = {
  1: { label: 'Ethereum', src: new URL('./chains/ethereum.png', import.meta.url).href },
  56: { label: 'BNB Chain', src: new URL('./chains/bnb.png', import.meta.url).href },
  8453: { label: 'Base', src: new URL('./chains/base.png', import.meta.url).href },
  196: { label: 'X Layer', src: new URL('./chains/xlayer.png', import.meta.url).href },
};

const nativeAssets: Record<number, AssetInfo> = {
  1: { label: 'ETH', src: new URL('./native/ethereum.png', import.meta.url).href },
  56: { label: 'BNB', src: new URL('./native/bnb.png', import.meta.url).href },
  8453: { label: 'ETH', src: new URL('./native/base.png', import.meta.url).href },
  196: { label: 'OKB', src: new URL('./native/xlayer.png', import.meta.url).href },
};

const tokenAssets: Record<string, AssetInfo> = {
  '56:0x55d398326f99059ff775485246999027b3197955': {
    label: 'USDT',
    src: new URL('./tokens/56/usdt.svg', import.meta.url).href,
  },
  '56:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': {
    label: 'USDC',
    src: new URL('./tokens/56/usdc.svg', import.meta.url).href,
  },
  '56:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': {
    label: 'WBNB',
    src: new URL('./tokens/56/wbnb.svg', import.meta.url).href,
  },
};

const walletAssets: Record<WalletId, AssetInfo> = {
  metamask: { label: 'MetaMask', src: new URL('./wallets/metamask.png', import.meta.url).href },
  tokenpocket: { label: 'TokenPocket', src: new URL('./wallets/tokenpocket.png', import.meta.url).href },
  okx: { label: 'OKX Wallet', src: new URL('./wallets/okx.png', import.meta.url).href },
  binance: { label: 'Binance Web3 Wallet', src: new URL('./wallets/binance.png', import.meta.url).href },
  gate: { label: 'Gate Wallet', src: new URL('./wallets/gate.svg', import.meta.url).href },
  injected: { label: 'Injected Wallet', src: new URL('./wallets/injected.svg', import.meta.url).href },
};

const poolAssets: Record<string, AssetInfo> = {
  pancakev2: { label: 'PancakeSwap V2', src: new URL('./pools/pancakev2.jpeg', import.meta.url).href },
  pancakev3: { label: 'PancakeSwap V3', src: new URL('./pools/pancakev3.jpeg', import.meta.url).href },
  pancakev4: { label: 'PancakeSwap V4', src: new URL('./pools/pancakev4.jpeg', import.meta.url).href },
  uniswapv2: { label: 'Uniswap V2', src: new URL('./pools/uniswapv2.jpeg', import.meta.url).href },
  uniswapv3: { label: 'Uniswap V3', src: new URL('./pools/uniswapv3.jpeg', import.meta.url).href },
  uniswapv4: { label: 'Uniswap V4', src: new URL('./pools/uniswapv4.jpeg', import.meta.url).href },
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
  return tokenAssets[key] ?? { label: symbol ?? 'Token', src: tokenFallback };
}

export function getWalletAsset(walletId: WalletId): AssetInfo {
  return walletAssets[walletId] ?? { label: 'Wallet', src: walletFallback };
}

export function getPoolAsset(label: string | undefined): AssetInfo | undefined {
  if (!label) return undefined;
  const normalized = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  // 后端可能返回 PancakeSwap、Pancake V3、Uniswap V2 等不同写法，这里统一归一化匹配。
  if (normalized.includes('pancake') && normalized.includes('v4')) return poolAssets.pancakev4;
  if (normalized.includes('pancake') && normalized.includes('v3')) return poolAssets.pancakev3;
  if (normalized.includes('pancake')) return poolAssets.pancakev2;
  if (normalized.includes('uniswap') && normalized.includes('v4')) return poolAssets.uniswapv4;
  if (normalized.includes('uniswap') && normalized.includes('v3')) return poolAssets.uniswapv3;
  if (normalized.includes('uniswap')) return poolAssets.uniswapv2;
  return undefined;
}
