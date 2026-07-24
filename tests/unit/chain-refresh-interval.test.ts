import { describe, expect, it } from 'vitest';
import { getChainRefreshIntervalMs } from '../../src/ecosystems/evm/config/chains';

describe('chain refresh interval', () => {
  it('derives on-chain polling from 30% of each expected block time', () => {
    expect(getChainRefreshIntervalMs(56)).toBe(1_500);
    expect(getChainRefreshIntervalMs(8453)).toBe(6_666);
    expect(getChainRefreshIntervalMs(1)).toBe(40_000);
    expect(getChainRefreshIntervalMs(42161)).toBe(833);
    expect(getChainRefreshIntervalMs(860621)).toBe(10_000);
    expect(getChainRefreshIntervalMs(196)).toBe(3_333);
  });
});
