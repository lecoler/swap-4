import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearDefaultGasPriceCacheForTests,
  getCachedDefaultGasPriceWei,
  loadDefaultGasPriceWei,
  preloadDefaultGasPriceWei,
} from '../../src/domains/wallet/gas-price-cache';

const publicReadClient = vi.hoisted(() => ({
  createPublicReadClient: vi.fn(),
  getGasPrice: vi.fn(),
}));

vi.mock('../../src/domains/rpc/public-read-client', () => ({
  createPublicReadClient: publicReadClient.createPublicReadClient,
}));

describe('gas-price-cache', () => {
  beforeEach(() => {
    clearDefaultGasPriceCacheForTests();
    publicReadClient.getGasPrice.mockReset();
    publicReadClient.createPublicReadClient.mockReset();
    publicReadClient.createPublicReadClient.mockReturnValue({
      getGasPrice: publicReadClient.getGasPrice,
    });
  });

  it('preloads and reuses the default gas price per chain', async () => {
    publicReadClient.getGasPrice.mockResolvedValue(100000000n);

    await expect(preloadDefaultGasPriceWei(56)).resolves.toBe('100000000');
    expect(getCachedDefaultGasPriceWei(56)).toBe('100000000');

    publicReadClient.getGasPrice.mockClear();
    await expect(loadDefaultGasPriceWei({ chainId: 56 })).resolves.toBe('100000000');
    expect(publicReadClient.getGasPrice).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent public gas price queries', async () => {
    let resolveGasPrice: (value: bigint) => void = () => undefined;
    publicReadClient.getGasPrice.mockReturnValue(new Promise<bigint>((resolve) => {
      resolveGasPrice = resolve;
    }));

    const first = preloadDefaultGasPriceWei(56);
    const second = preloadDefaultGasPriceWei(56);
    resolveGasPrice(200000000n);

    await expect(Promise.all([first, second])).resolves.toEqual(['200000000', '200000000']);
    expect(publicReadClient.createPublicReadClient).toHaveBeenCalledTimes(1);
    expect(publicReadClient.getGasPrice).toHaveBeenCalledTimes(1);
  });

  it('keeps cache empty when the public gas query fails without wallet fallback', async () => {
    publicReadClient.getGasPrice.mockRejectedValue(new Error('rpc failed'));

    await expect(preloadDefaultGasPriceWei(56)).resolves.toBeUndefined();
    expect(getCachedDefaultGasPriceWei(56)).toBeUndefined();
  });
});
