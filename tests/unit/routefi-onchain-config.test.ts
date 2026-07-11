import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { FeeMode, inferOnchainFeeMode, isBaseToken, normalizeForBaseCheck } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import { inferRouteFiQuoteFeeMode } from '../../src/ecosystems/evm/features/swap/core/quote-mode';

const wbnb = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
const usdt = '0x55d398326f99059ff775485246999027b3197955';
const memeToken = '0x1111111111111111111111111111111111111111';
const otherMemeToken = '0x2222222222222222222222222222222222222222';

describe('RouteFi Onchain config', () => {
  it('returns the enabled BSC QuoteEngine and SwapExecutor config', () => {
    const config = getRouteFiOnchainConfig(56);

    expect(config).toMatchObject({
      enabled: true,
      chainId: 56,
      contracts: {
        quoteEngine: '0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0',
        swapExecutor: '0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 300,
    });
  });

  it('returns a disabled config for chains without RouteFi Onchain CA', () => {
    expect(getRouteFiOnchainConfig(1)).toMatchObject({
      enabled: false,
      chainId: 1,
    });
  });

  it('normalizes native BNB into WBNB for base-token checks', () => {
    expect(normalizeForBaseCheck(56, ZERO_ADDRESS)).toBe(wbnb);
    expect(isBaseToken(56, ZERO_ADDRESS)).toBe(true);
    expect(isBaseToken(56, usdt)).toBe(true);
    expect(isBaseToken(56, memeToken)).toBe(false);
  });

  it('infers fee mode from the CA base-token rules', () => {
    expect(inferOnchainFeeMode(56, ZERO_ADDRESS, memeToken)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(56, memeToken, usdt)).toBe(FeeMode.FROM_OUTPUT);
    expect(inferOnchainFeeMode(56, ZERO_ADDRESS, usdt)).toBe(FeeMode.FROM_INPUT);
    expect(() => inferOnchainFeeMode(56, memeToken, otherMemeToken)).toThrow('TOKEN_TO_TOKEN_NOT_ALLOWED');
  });

  it('maps fixed-route fee modes into quote request values', () => {
    expect(inferRouteFiQuoteFeeMode(56, ZERO_ADDRESS, memeToken)).toBe('FROM_INPUT');
    expect(inferRouteFiQuoteFeeMode(56, memeToken, usdt)).toBe('FROM_OUTPUT');
  });
});
