import { t } from '../../../../shared/i18n';
import type { WalletId } from './wallet-types';

export const WALLET_LAUNCH_GUIDANCE: Record<WalletId, string> = {
  metamask: 'Install MetaMask, or open this site in the MetaMask mobile browser.',
  tokenpocket: 'Open this site in the TokenPocket / TP Wallet DApp browser.',
  okx: 'Open this site in OKX Wallet extension or OKX App Web3 browser.',
  binance: 'Open this site in Binance App Web3 Wallet / DApp browser.',
  gate: 'Open this site in the Gate Wallet Web3 browser.',
  injected: 'Open this site in an EVM-compatible wallet browser.',
};

export function getWalletLaunchGuidance(id: WalletId, currentUrl = location.href): string {
  return `${t(WALLET_LAUNCH_GUIDANCE[id])} ${t('Current URL: {{url}}', { url: currentUrl })}`;
}
