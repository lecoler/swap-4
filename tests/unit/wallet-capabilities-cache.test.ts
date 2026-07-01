import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWalletCapabilitiesCacheForTests, loadAtomicBatchSupport } from '../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

function walletWithProvider(request: ReturnType<typeof vi.fn>): WalletState {
  return {
    walletId: 'binance',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 56,
    provider: { request: request as Eip1193Provider['request'] },
  };
}

describe('wallet capabilities cache', () => {
  beforeEach(() => {
    clearWalletCapabilitiesCacheForTests();
  });

  it('dedupes atomic batch support reads', async () => {
    const request = vi.fn().mockResolvedValue({
      '0x38': { atomic: { status: 'supported' } },
    });
    const wallet = walletWithProvider(request);

    await Promise.all([loadAtomicBatchSupport(wallet), loadAtomicBatchSupport(wallet)]);

    expect(request).toHaveBeenCalledTimes(1);
  });
});
