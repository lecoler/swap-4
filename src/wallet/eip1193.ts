import { createWalletClient, custom } from 'viem';
import { chainIdToHex, getChain, toViemChain } from '../config/chains';
import type { Eip1193Provider, WalletId, WalletState } from './wallet-types';

export async function requestWalletConnection(
  provider: Eip1193Provider,
  walletId: WalletId,
): Promise<WalletState> {
  const accounts = await provider.request<string[]>({ method: 'eth_requestAccounts' });
  const chainHex = await provider.request<string>({ method: 'eth_chainId' });
  const account = accounts[0] as `0x${string}` | undefined;

  if (!account) {
    throw new Error('钱包未返回账户。');
  }

  return {
    provider,
    walletId,
    account,
    chainId: Number.parseInt(chainHex, 16),
  };
}

export async function readWalletConnection(
  provider: Eip1193Provider,
  walletId: WalletId,
): Promise<WalletState | undefined> {
  const accounts = await provider.request<string[]>({ method: 'eth_accounts' });
  const account = accounts[0] as `0x${string}` | undefined;
  if (!account) return undefined;
  const chainHex = await provider.request<string>({ method: 'eth_chainId' });
  return {
    provider,
    walletId,
    account,
    chainId: Number.parseInt(chainHex, 16),
  };
}

export async function switchWalletChain(
  provider: Eip1193Provider,
  chainId: number,
): Promise<void> {
  const chain = getChain(chainId);
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: chainIdToHex(chainId) }],
    });
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? Number(error.code) : 0;
    if (code !== 4902) throw error;
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: chainIdToHex(chainId),
          chainName: chain.name,
          nativeCurrency: chain.nativeCurrency,
          rpcUrls: chain.rpcUrls,
          blockExplorerUrls: chain.blockExplorerUrl ? [chain.blockExplorerUrl] : [],
        },
      ],
    });
  }
}

export function createSelectedWalletClient(state: WalletState) {
  const chain = toViemChain(getChain(state.chainId));
  return createWalletClient({
    account: state.account,
    chain,
    transport: custom(state.provider),
  });
}
