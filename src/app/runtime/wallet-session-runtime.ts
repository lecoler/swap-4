import { requestEip6963Providers } from '../../domains/wallet/eip6963';
import { readWalletConnection, requestWalletConnection, switchWalletChain } from '../../domains/wallet/eip1193';
import { getWalletLaunchGuidance } from '../../domains/wallet/wallet-launch';
import { detectWalletProviders } from '../../domains/wallet/providers';
import type { WalletTarget } from '../../domains/wallet/wallet-types';

export function detectWalletTargets(win: Window = window): WalletTarget[] {
  return detectWalletProviders(win);
}

export async function refreshWalletTargets(win: Window = window): Promise<WalletTarget[]> {
  const eip6963Providers = await requestEip6963Providers().catch(() => []);
  return detectWalletProviders(win, eip6963Providers);
}

export { getWalletLaunchGuidance, readWalletConnection, requestWalletConnection, switchWalletChain };
