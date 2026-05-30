import type { WalletId } from './wallet-types';

const WALLET_GUIDANCE: Record<WalletId, string> = {
  metamask: '请安装 MetaMask，或在小狐狸移动端浏览器打开本站。',
  tokenpocket: '请在 TokenPocket / TP 钱包的 DApp 浏览器打开本站。',
  okx: '请在 OKX Wallet 扩展或 OKX App Web3 浏览器打开本站。',
  binance: '请在 Binance App 的 Web3 Wallet / DApp 浏览器打开本站。',
  gate: '请在 Gate Wallet 的 Web3 浏览器打开本站。',
  injected: '请使用支持 EVM 的钱包浏览器打开本站。',
};

export function getWalletLaunchGuidance(id: WalletId, currentUrl = location.href): string {
  return `${WALLET_GUIDANCE[id]} 当前链接：${currentUrl}`;
}
