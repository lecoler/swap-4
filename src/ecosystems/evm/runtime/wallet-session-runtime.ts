import { requestEip6963Providers } from '../domains/wallet/eip6963';
import { readWalletConnection, requestWalletConnection, switchWalletChain } from '../domains/wallet/eip1193';
import { getWalletLaunchGuidance } from '../domains/wallet/wallet-launch';
import { detectWalletProviders } from '../domains/wallet/providers';
import { readWalletChainId } from '../domains/wallet/wallet-network';
import type { WalletState, WalletTarget } from '../domains/wallet/wallet-types';

export function detectWalletTargets(win: Window = window): WalletTarget[] {
  return detectWalletProviders(win);
}

export async function refreshWalletTargets(win: Window = window): Promise<WalletTarget[]> {
  const eip6963Providers = await requestEip6963Providers().catch(() => []);
  return detectWalletProviders(win, eip6963Providers);
}

export async function synchronizeConnectedWalletChain(wallet: WalletState, pageChainId: number): Promise<WalletState> {
  if (wallet.chainId === pageChainId) return wallet;
  try {
    await switchWalletChain(wallet.provider, pageChainId);
  } catch {
    // 拒绝或不支持切链仍保留账户连接，由现有网络不匹配流程阻止交易。
  }
  // 钱包字段可能尚未更新；切链/添加网络成功也不能代替实际网络确认。
  const chainId = await readWalletChainId(wallet.provider, { refresh: true });
  return { ...wallet, chainId: chainId ?? 0 };
}

export { getWalletLaunchGuidance, readWalletConnection, requestWalletConnection, switchWalletChain };
