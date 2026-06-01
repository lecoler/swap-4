import type { WalletId } from '../wallet/wallet-types';

export interface AssetInfo {
  label: string;
  src: string;
}

const chainFallback = new URL('./fallback/chain.svg', import.meta.url).href;
const tokenFallback = new URL('./fallback/token.svg', import.meta.url).href;
const walletFallback = new URL('./fallback/wallet.svg', import.meta.url).href;

const chainAssets: Record<number, AssetInfo> = {
  1: { label: 'Ethereum', src: new URL('./chains/ethereum.svg', import.meta.url).href },
  56: { label: 'BNB Chain', src: new URL('./chains/bnb.svg', import.meta.url).href },
  8453: { label: 'Base', src: new URL('./chains/base.svg', import.meta.url).href },
  196: { label: 'X Layer', src: new URL('./chains/xlayer.svg', import.meta.url).href },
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
  metamask: { label: 'MetaMask', src: new URL('./wallets/metamask.svg', import.meta.url).href },
  tokenpocket: { label: 'TokenPocket', src: new URL('./wallets/tokenpocket.svg', import.meta.url).href },
  okx: { label: 'OKX Wallet', src: new URL('./wallets/okx.svg', import.meta.url).href },
  binance: { label: 'Binance Web3 Wallet', src: new URL('./wallets/binance.svg', import.meta.url).href },
  gate: { label: 'Gate Wallet', src: new URL('./wallets/gate.svg', import.meta.url).href },
  injected: { label: 'Injected Wallet', src: new URL('./wallets/injected.svg', import.meta.url).href },
};

export function getChainAsset(chainId: number): AssetInfo {
  // 链图标全部走本地资源，避免运行时依赖外部图片导致首屏抖动。
  return chainAssets[chainId] ?? { label: 'Unknown Chain', src: chainFallback };
}

export function getTokenAsset(chainId: number, address: string, symbol?: string): AssetInfo {
  if (address.toLowerCase() === '0x0000000000000000000000000000000000000000') return getChainAsset(chainId);
  const key = `${chainId}:${address.toLowerCase()}`;
  return tokenAssets[key] ?? { label: symbol ?? 'Token', src: tokenFallback };
}

export function getWalletAsset(walletId: WalletId): AssetInfo {
  return walletAssets[walletId] ?? { label: 'Wallet', src: walletFallback };
}
