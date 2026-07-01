import { chainIdToHex, getChain } from '../../config/chains';
import { getRpcHttpUrls } from '../../config/node';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import { t } from '../../../../shared/i18n';
import type { Eip1193Provider, WalletId, WalletState } from './wallet-types';

interface ReadWalletConnectionOptions {
  requestAccounts?: boolean | 'ifPermissioned';
}

function normalizeAccount(value: string | undefined): `0x${string}` | undefined {
  return value?.startsWith('0x') ? (value as `0x${string}`) : undefined;
}

function readNestedAccounts(provider: Eip1193Provider): string[] | undefined {
  const state = (provider as Eip1193Provider & { _state?: { accounts?: string[] } })._state;
  return state?.accounts;
}

function readExposedAccount(provider: Eip1193Provider): `0x${string}` | undefined {
  return normalizeAccount(provider.selectedAddress) ?? normalizeAccount(provider.accounts?.[0]) ?? normalizeAccount(readNestedAccounts(provider)?.[0]);
}

function parseChainId(value: string | number | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  return Number.parseInt(value, value.startsWith('0x') ? 16 : 10);
}

async function hasAccountsPermission(provider: Eip1193Provider): Promise<boolean> {
  try {
    const permissions = await provider.request<Array<{ parentCapability?: string }>>({
      method: 'wallet_getPermissions',
    });
    return permissions.some((item) => item.parentCapability === 'eth_accounts');
  } catch {
    return false;
  }
}

export async function requestWalletConnection(
  provider: Eip1193Provider,
  walletId: WalletId,
): Promise<WalletState> {
  if (__DEV_EVENT_LOG__) {
    logDevEvent('wallet', 'connect:requested', { walletId });
  }
  const accounts = await provider.request<string[]>({ method: 'eth_requestAccounts' });
  const chainHex = await provider.request<string>({ method: 'eth_chainId' });
  const account = accounts[0] as `0x${string}` | undefined;

  if (!account) {
    throw new Error(t('Wallet did not return an account.'));
  }

  const state = {
    provider,
    walletId,
    account,
    chainId: Number.parseInt(chainHex, 16),
  };
  if (__DEV_EVENT_LOG__) {
    logDevEvent('wallet', 'connect:restored', {
      walletId,
      account,
      chainId: state.chainId,
    });
  }
  return state;
}

export async function readWalletConnection(
  provider: Eip1193Provider,
  walletId: WalletId,
  options: ReadWalletConnectionOptions = {},
): Promise<WalletState | undefined> {
  let account = readExposedAccount(provider);
  const canReadAccounts = !account
    ? options.requestAccounts === 'ifPermissioned'
      ? await hasAccountsPermission(provider)
      : options.requestAccounts !== false
    : false;
  if (!account && canReadAccounts) {
    const accounts = await provider.request<string[]>({ method: 'eth_accounts' });
    account = accounts[0] as `0x${string}` | undefined;
  }
  if (!account) return undefined;
  const exposedChainId = parseChainId(provider.chainId);
  const chainHex = exposedChainId
    ? undefined
    : await provider.request<string>({ method: 'eth_chainId' });
  const state = {
    provider,
    walletId,
    account,
    chainId: exposedChainId ?? Number.parseInt(chainHex as string, 16),
  };
  if (__DEV_EVENT_LOG__) {
    logDevEvent('wallet', 'connect:restored', {
      walletId,
      account,
      chainId: state.chainId,
      source: account ? 'read' : 'none',
    });
  }
  return state;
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
          rpcUrls: getRpcHttpUrls(chainId),
          blockExplorerUrls: chain.blockExplorerUrl ? [chain.blockExplorerUrl] : [],
        },
      ],
    });
  }
}
