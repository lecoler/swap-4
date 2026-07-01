import { describe, expect, it, vi } from 'vitest';
import { readWalletConnection } from '../../src/ecosystems/evm/domains/wallet/eip1193';
import { clearStoredWalletId, getStoredWalletId, storeWalletId } from '../../src/ecosystems/evm/domains/wallet/wallet-persistence';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

describe('wallet persistence', () => {
  it('stores and clears the selected wallet id only', () => {
    localStorage.clear();

    storeWalletId('metamask');

    expect(getStoredWalletId()).toBe('metamask');
    clearStoredWalletId();
    expect(getStoredWalletId()).toBeUndefined();
  });

  it('ignores unknown stored wallet ids', () => {
    localStorage.setItem('w:last-wallet-id', 'unknown');

    expect(getStoredWalletId()).toBeUndefined();
  });

  it('silently restores authorized accounts without requesting permission', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_accounts') return ['0x1111111111111111111111111111111111111111'];
      if (method === 'eth_chainId') return '0x38';
      return null;
    });
    const provider: Eip1193Provider = {
      request: request as unknown as Eip1193Provider['request'],
    };

    const wallet = await readWalletConnection(provider, 'metamask');

    expect(wallet?.account).toBe('0x1111111111111111111111111111111111111111');
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_requestAccounts' });
  });
});
