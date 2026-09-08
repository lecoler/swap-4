import { describe, expect, it, vi } from 'vitest';
import { synchronizeConnectedWalletChain } from '../../src/ecosystems/evm/runtime/wallet-session-runtime';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

function connectedWallet(request: Eip1193Provider['request'], chainId = 1): WalletState {
  return {
    provider: { chainId: '0x1', request },
    walletId: 'metamask',
    account: '0x1111111111111111111111111111111111111111',
    chainId,
  };
}

describe('explicit wallet connection chain synchronization', () => {
  it('skips switching when the connected wallet already matches the page', async () => {
    const request = vi.fn() as Eip1193Provider['request'];
    const wallet = connectedWallet(request, 56);
    expect(await synchronizeConnectedWalletChain(wallet, 56)).toBe(wallet);
    expect(request).not.toHaveBeenCalled();
  });

  it('requests the page chain and verifies it without trusting a stale provider property', async () => {
    const request = vi.fn(async ({ method }) => method === 'eth_chainId' ? '0x38' : null) as Eip1193Provider['request'];
    const result = await synchronizeConnectedWalletChain(connectedWallet(request), 56);
    expect(request).toHaveBeenCalledWith({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x38' }] });
    expect(result.chainId).toBe(56);
  });

  it.each(['rejected', 'unsupported', 'no-op', 'unreadable', 'add-only'])('keeps failed synchronization detectable: %s', async (mode) => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'wallet_switchEthereumChain') {
        if (mode === 'rejected') throw { code: 4001 };
        if (mode === 'unsupported') throw { code: 4200 };
        if (mode === 'add-only') throw { code: 4902 };
      }
      if (method === 'eth_chainId') {
        if (mode === 'unreadable') throw new Error('Disconnected');
        return '0x1';
      }
      return null;
    }) as Eip1193Provider['request'];
    const result = await synchronizeConnectedWalletChain(connectedWallet(request), 56);
    expect(result.account).toBe('0x1111111111111111111111111111111111111111');
    expect(result.chainId).toBe(mode === 'unreadable' ? 0 : 1);
    expect(vi.mocked(request).mock.calls.filter(([args]) => args.method === 'wallet_switchEthereumChain')).toHaveLength(1);
  });
});
