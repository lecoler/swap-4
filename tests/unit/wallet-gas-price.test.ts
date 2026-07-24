import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearWalletGasPriceCacheForTests,
  getCachedWalletGasPriceWei,
  loadWalletGasPriceWei,
  refreshWalletGasPriceWei,
} from '../../src/ecosystems/evm/domains/wallet/wallet-gas-price';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

function walletWithProvider(request: ReturnType<typeof vi.fn>): WalletState {
  return {
    walletId: 'binance',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 56,
    provider: { request: request as Eip1193Provider['request'] },
  };
}

describe('wallet gas price', () => {
  beforeEach(() => {
    clearWalletGasPriceCacheForTests();
  });

  it('buffers the provider gas price by 3% before caching it', async () => {
    const request = vi.fn().mockResolvedValue('0x165a0bc00');
    const wallet = walletWithProvider(request);

    await expect(loadWalletGasPriceWei(wallet)).resolves.toBe('6180000000');

    expect(request).toHaveBeenCalledWith({ method: 'eth_gasPrice' });
    expect(getCachedWalletGasPriceWei(wallet)).toBe('6180000000');
  });

  it('dedupes repeated loads for the same wallet account and chain', async () => {
    const request = vi.fn().mockResolvedValue('0x165a0bc00');
    const wallet = walletWithProvider(request);

    await Promise.all([loadWalletGasPriceWei(wallet), loadWalletGasPriceWei(wallet)]);

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('forces a fresh provider query while keeping the shared cache updated', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce('0x5f5e100')
      .mockResolvedValueOnce('0xbebc200');
    const wallet = walletWithProvider(request);

    await expect(loadWalletGasPriceWei(wallet)).resolves.toBe('103000000');
    await expect(loadWalletGasPriceWei(wallet)).resolves.toBe('103000000');
    await expect(refreshWalletGasPriceWei(wallet)).resolves.toBe('206000000');

    expect(request).toHaveBeenCalledTimes(2);
    expect(getCachedWalletGasPriceWei(wallet)).toBe('206000000');
  });

  it('rounds the buffered gas price up to a whole Wei', async () => {
    const wallet = walletWithProvider(vi.fn().mockResolvedValue('0x65'));

    await expect(loadWalletGasPriceWei(wallet)).resolves.toBe('105');
    expect(getCachedWalletGasPriceWei(wallet)).toBe('105');
  });
});
