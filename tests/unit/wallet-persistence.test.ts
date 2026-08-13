import { describe, expect, it, vi } from 'vitest';
import { readWalletConnection } from '../../src/ecosystems/evm/domains/wallet/eip1193';
import {
  clearStoredWalletId,
  getStoredWalletId,
  storeWalletConnectionHint,
  storeWalletId,
} from '../../src/ecosystems/evm/domains/wallet/wallet-persistence';
import { readUserPreferences } from '../../src/shared/preferences/user-preferences';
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

  it('persists wallet and chain hints in one preference write', () => {
    const values = new Map<string, string>();
    const storage: Storage = {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (index) => Array.from(values.keys())[index] ?? null,
      removeItem: (key) => void values.delete(key),
      setItem: vi.fn((key, value) => void values.set(key, value)),
    };

    storeWalletConnectionHint('metamask', 56, storage);

    expect(storage.setItem).toHaveBeenCalledOnce();
    expect(readUserPreferences(storage)).toMatchObject({
      navigation: { selectedEvmChainId: 56 },
      walletHints: { lastEvmWalletId: 'metamask' },
    });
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
