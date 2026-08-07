import { describe, expect, it } from 'vitest';
import {
  deriveChainRefreshIntervalMs,
  getChainRefreshIntervalMs,
} from '../../src/ecosystems/evm/config/chains';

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
});
