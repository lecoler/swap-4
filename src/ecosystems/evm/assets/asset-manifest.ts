import type { AssetInfo } from '../../../shared/assets/asset-manifest';
import type { WalletId } from '../domains/wallet/wallet-types';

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
  4663: { label: 'Robinhood', src: '/assets/chains/robinhood.webp' },
};

const walletAssets: Record<WalletId, AssetInfo> = {
  metamask: { label: 'MetaMask', src: '/assets/wallets/metamask.png' },
  tokenpocket: { label: 'TokenPocket', src: '/assets/wallets/tokenpocket.png' },
  okx: { label: 'OKX Wallet', src: '/assets/wallets/okx.png' },
  binance: { label: 'Binance Web3 Wallet', src: '/assets/wallets/binance.png' },
  gate: { label: 'Gate Wallet', src: '/assets/wallets/gate.svg' },
  injected: { label: 'Injected Wallet', src: '/assets/wallets/injected.svg' },
};

export function getChainAsset(chainId: number): AssetInfo {
  return chainAssets[chainId] ?? { label: 'Unknown Chain', src: chainFallback };
}

export function getWalletAsset(walletId: WalletId): AssetInfo {
  return walletAssets[walletId] ?? { label: 'Wallet', src: walletFallback };
}
