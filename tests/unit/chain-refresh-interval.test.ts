import { describe, expect, it } from 'vitest';
import {
  deriveChainRefreshIntervalMs,
  getChainRefreshIntervalMs,
} from '../../src/ecosystems/evm/config/chains';
import { getSwapRefreshIntervalMs, SWAP_REFRESH_POLICY } from '../../src/ecosystems/evm/config/quote-lifetime';

describe('chain refresh interval', () => {
  it('derives on-chain polling from expected block time with a 1 second floor', () => {
    expect(deriveChainRefreshIntervalMs(100)).toBe(1_000);
    expect(getChainRefreshIntervalMs(56)).toBe(1_500);
    expect(getChainRefreshIntervalMs(8453)).toBe(6_666);
    expect(getChainRefreshIntervalMs(1)).toBe(40_000);
    expect(getChainRefreshIntervalMs(42161)).toBe(1_000);
    expect(getChainRefreshIntervalMs(860621)).toBe(10_000);
    expect(getChainRefreshIntervalMs(196)).toBe(3_333);
    expect(getChainRefreshIntervalMs(4663)).toBe(1_000);
  });

  it('centralizes Swap task intervals while preserving the established per-chain cadence', () => {
    for (const chainId of [56, 8453, 1, 42161, 860621, 196, 4663]) {
      const interval = getChainRefreshIntervalMs(chainId);
      expect(getSwapRefreshIntervalMs(chainId, 'quote')).toBe(interval);
      expect(getSwapRefreshIntervalMs(chainId, 'price')).toBe(interval);
      expect(getSwapRefreshIntervalMs(chainId, 'allowance')).toBe(Math.max(interval, 15_000));
      expect(getSwapRefreshIntervalMs(chainId, 'handlerTaxRetry')).toBe(interval * 2);
      expect(getSwapRefreshIntervalMs(chainId, 'dynamicTax')).toBe(chainId === 1 ? 24_000 : 15_000);
    }
    expect(SWAP_REFRESH_POLICY.simulationRetryMs).toBe(15_000);
    expect(SWAP_REFRESH_POLICY.routeRediscoveryMs).toBe(30_000);
    expect(SWAP_REFRESH_POLICY.handlerTaxRefreshCooldownMs).toBe(30_000);
  });
});
