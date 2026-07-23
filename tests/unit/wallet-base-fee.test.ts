import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearWalletBaseFeeCacheForTests,
  getCachedWalletBaseFeeWei,
  loadWalletBaseFeeWei,
} from '../../src/ecosystems/evm/domains/wallet/wallet-base-fee';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

function walletWithProvider(request: ReturnType<typeof vi.fn>): WalletState {
  return {
    walletId: 'injected',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 1,
    provider: { request: request as Eip1193Provider['request'] },
  };
}

describe('wallet latest block base fee', () => {
  beforeEach(() => {
    clearWalletBaseFeeCacheForTests();
  });

  it('loads and caches baseFeePerGas from the active wallet network', async () => {
    const request = vi.fn().mockResolvedValue({ baseFeePerGas: '0x11e1a300' });
    const wallet = walletWithProvider(request);

    await expect(loadWalletBaseFeeWei(wallet)).resolves.toBe('300000000');
    expect(request).toHaveBeenCalledWith({
      method: 'eth_getBlockByNumber',
      params: ['latest', false],
    });
    expect(getCachedWalletBaseFeeWei(wallet)).toBe('300000000');
  });

  it.each([null, {}, { baseFeePerGas: 'invalid' }])(
    'rejects a latest block without a valid base fee (%#)',
    async (block) => {
      await expect(loadWalletBaseFeeWei(walletWithProvider(vi.fn().mockResolvedValue(block))))
        .rejects.toThrow('BASE_FEE_UNAVAILABLE');
    },
  );
});
