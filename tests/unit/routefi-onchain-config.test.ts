import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { FeeMode, inferOnchainFeeMode, isBaseToken } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import {
  inferRouteFiQuoteFeeMode,
  resolveRouteFiQuoteFeeModePolicy,
} from '../../src/ecosystems/evm/features/swap/core/quote-mode';

const usdt = '0x55d398326f99059ff775485246999027b3197955';
const eth = '0x2170Ed0880ac9A755fd29B2688956BD959F933F8';
const usd1 = '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d';
const fist = '0xc9882def23bc42d53895b8361d0b1edc7570bc6a';
const memeToken = '0x1111111111111111111111111111111111111111';
const otherMemeToken = '0x2222222222222222222222222222222222222222';

describe('RouteFi Onchain config', () => {
  it('returns the enabled BSC QuoteEngine and SwapExecutor config', () => {
    const config = getRouteFiOnchainConfig(56);

    expect(config).toMatchObject({
      enabled: true,
      chainId: 56,
      contracts: {
        quoteEngine: '0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0',
        swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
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

  it('uses the current common-token addresses for base-token checks', () => {
    expect(isBaseToken(56, ZERO_ADDRESS)).toBe(true);
    expect(isBaseToken(56, usdt)).toBe(true);
    expect(isBaseToken(56, eth)).toBe(true);
    expect(isBaseToken(56, usd1)).toBe(true);
    expect(isBaseToken(56, fist)).toBe(true);
    expect(isBaseToken(56, memeToken)).toBe(false);
  });

  it('infers fee mode from the CA base-token rules', () => {
    expect(inferOnchainFeeMode(56, ZERO_ADDRESS, memeToken)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(56, memeToken, usdt)).toBe(FeeMode.FROM_OUTPUT);
    expect(inferOnchainFeeMode(56, usd1, memeToken)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(56, memeToken, fist)).toBe(FeeMode.FROM_OUTPUT);
    expect(inferOnchainFeeMode(56, usd1, fist)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(56, ZERO_ADDRESS, usdt)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(56, eth, usdt)).toBe(FeeMode.FROM_INPUT);
    expect(() => inferOnchainFeeMode(56, memeToken, otherMemeToken)).toThrow('TOKEN_TO_TOKEN_NOT_ALLOWED');
  });

  it('maps fixed-route fee modes into quote request values', () => {
    expect(inferRouteFiQuoteFeeMode(56, ZERO_ADDRESS, memeToken)).toBe('FROM_INPUT');
    expect(inferRouteFiQuoteFeeMode(56, memeToken, usdt)).toBe('FROM_OUTPUT');
  });

  it('returns a non-throwing fee-mode policy for UI rendering', () => {
    expect(resolveRouteFiQuoteFeeModePolicy(56, memeToken, otherMemeToken)).toEqual({
      allowed: false,
      reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED',
    });
    expect(resolveRouteFiQuoteFeeModePolicy(56, memeToken, fist)).toEqual({
      allowed: true,
      feeMode: 'FROM_OUTPUT',
    });
  });
});
