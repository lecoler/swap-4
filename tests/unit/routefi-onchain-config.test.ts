import { describe, expect, it } from 'vitest';
import { getChain, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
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
const spyb = '0x7138b48df7d98d7e3cc221bfe7192d0a178182d8';
const memeToken = '0x1111111111111111111111111111111111111111';
const otherMemeToken = '0x2222222222222222222222222222222222222222';
const baseUsdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const baseEurc = '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42';
const xLayerUsdc = '0x74b7F16337b8972027F6196A17a631aC6dE26d22';
const xLayerWeth = '0x5A77f1443D16ee5761d310e38b62f77f726bC71c';
const xLayerUsdt = '0x1E4a5963aBFD975d8c9021ce480b42188849D41d';
const xLayerUsdt0 = '0x779Ded0c9e1022225f8E0630b35a9b54bE713736';
const robinhoodWeth = '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73';
const robinhoodUsdg = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';

describe('RouteFi Onchain config', () => {
  it('returns the enabled BSC QuoteEngine and SwapExecutor config', () => {
    const config = getRouteFiOnchainConfig(56);

    expect(config).toMatchObject({
      enabled: true,
      chainId: 56,
      contracts: {
        quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
        swapExecutor: '0x5676367988904FDc749ADC994686Bbb1DB2e2184',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
    });
    expect(getChain(56).feeConfigVersion).toBe('9');
  });

  it('returns the enabled Ethereum QuoteEngine and SwapExecutor config', () => {
    expect(getRouteFiOnchainConfig(1)).toMatchObject({
      enabled: true,
      chainId: 1,
      chainName: 'Ethereum',
      contracts: {
        quoteEngine: '0x8d0E9B200739D102EdDfcBA77cb1d702ed8D1032',
        swapExecutor: '0xE017950655792c18DA965De44394BB19eDa3d309',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
    });
    expect(getChain(1).feeConfigVersion).toBe('2');
  });

  it('returns the enabled Base QuoteEngine and SwapExecutor config', () => {
    expect(getRouteFiOnchainConfig(8453)).toMatchObject({
      enabled: true,
      chainId: 8453,
      chainName: 'Base',
      contracts: {
        quoteEngine: '0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1',
        swapExecutor: '0xF497cD44341ECeb9127d5B63cf0823e34A7724F0',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
    });
    expect(getChain(8453).feeConfigVersion).toBe('2');
  });

  it('returns the enabled Arbitrum QuoteEngine and SwapExecutor config', () => {
    expect(getRouteFiOnchainConfig(42161)).toMatchObject({
      enabled: true,
      chainId: 42161,
      chainName: 'Arbitrum One',
      contracts: {
        quoteEngine: '0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417',
        swapExecutor: '0xa8215C372E9647834F6Ef22C33D5F58BBf97bC59',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
    });
    expect(getChain(42161).feeConfigVersion).toBe('2');
  });

  it('returns the enabled PGP QuoteEngine and SwapExecutor config', () => {
    expect(getRouteFiOnchainConfig(860621)).toMatchObject({
      enabled: true,
      chainId: 860621,
      chainName: 'PGP',
      contracts: {
        quoteEngine: '0x297322d895026FAEf94f3C0d2581685cBA470a8A',
        swapExecutor: '0x4e5F22A5f904DA446113D6F489169fc488F523D4',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
    });
    expect(getChain(860621).feeConfigVersion).toBe('2');
  });

  it('returns the enabled X Layer QuoteEngine and SwapExecutor config', () => {
    expect(getRouteFiOnchainConfig(196)).toMatchObject({
      enabled: true,
      chainId: 196,
      chainName: 'X Layer',
      contracts: {
        quoteEngine: '0x0Cbc299fa9Df8A955119484dDCcDaA8139662A59',
        swapExecutor: '0xA9924b503955c82e665415c03Fd8BE4D0B4efB37',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
    });
    expect(getChain(196).feeConfigVersion).toBe('2');
  });

  it('returns the enabled Robinhood QuoteEngine and SwapExecutor config', () => {
    expect(getRouteFiOnchainConfig(4663)).toMatchObject({
      enabled: true,
      chainId: 4663,
      chainName: 'Robinhood',
      contracts: {
        quoteEngine: '0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433',
        swapExecutor: '0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f',
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 1_200,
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

  it('infers Base fee mode from the Base common-token set', () => {
    expect(isBaseToken(8453, ZERO_ADDRESS)).toBe(true);
    expect(isBaseToken(8453, baseUsdc)).toBe(true);
    expect(isBaseToken(8453, baseEurc)).toBe(true);
    expect(inferOnchainFeeMode(8453, ZERO_ADDRESS, memeToken)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(8453, memeToken, baseUsdc)).toBe(FeeMode.FROM_OUTPUT);
    expect(inferOnchainFeeMode(8453, baseUsdc, baseEurc)).toBe(FeeMode.FROM_INPUT);
    expect(() => inferOnchainFeeMode(8453, memeToken, otherMemeToken)).toThrow('TOKEN_TO_TOKEN_NOT_ALLOWED');
  });

  it('infers X Layer fee mode from the X Layer common-token set', () => {
    expect(isBaseToken(196, ZERO_ADDRESS)).toBe(true);
    expect(isBaseToken(196, xLayerUsdt)).toBe(true);
    expect(isBaseToken(196, xLayerUsdt0)).toBe(true);
    expect(isBaseToken(196, xLayerUsdc)).toBe(false);
    expect(isBaseToken(196, xLayerWeth)).toBe(false);
    expect(inferOnchainFeeMode(196, ZERO_ADDRESS, memeToken)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(196, memeToken, xLayerUsdt)).toBe(FeeMode.FROM_OUTPUT);
    expect(inferOnchainFeeMode(196, xLayerUsdt, xLayerUsdt0)).toBe(FeeMode.FROM_INPUT);
    expect(() => inferOnchainFeeMode(196, xLayerUsdc, xLayerWeth)).toThrow(
      'TOKEN_TO_TOKEN_NOT_ALLOWED',
    );
    expect(() => inferOnchainFeeMode(196, memeToken, otherMemeToken)).toThrow('TOKEN_TO_TOKEN_NOT_ALLOWED');
  });

  it('infers Robinhood fee mode from ETH, WETH, and USDG', () => {
    expect(isBaseToken(4663, ZERO_ADDRESS)).toBe(true);
    expect(isBaseToken(4663, robinhoodWeth)).toBe(true);
    expect(isBaseToken(4663, robinhoodUsdg)).toBe(true);
    expect(isBaseToken(4663, memeToken)).toBe(false);
    expect(inferOnchainFeeMode(4663, ZERO_ADDRESS, memeToken)).toBe(FeeMode.FROM_INPUT);
    expect(inferOnchainFeeMode(4663, memeToken, robinhoodUsdg)).toBe(FeeMode.FROM_OUTPUT);
    expect(inferOnchainFeeMode(4663, robinhoodWeth, robinhoodUsdg)).toBe(FeeMode.FROM_INPUT);
    expect(() => inferOnchainFeeMode(4663, memeToken, otherMemeToken)).toThrow(
      'TOKEN_TO_TOKEN_NOT_ALLOWED',
    );
  });

  it('leaves migrated PGP fee selection to the aggregator plan', () => {
    expect(inferRouteFiQuoteFeeMode(860621, ZERO_ADDRESS, memeToken)).toBe('FROM_INPUT');
    expect(inferRouteFiQuoteFeeMode(860621, memeToken, ZERO_ADDRESS)).toBe('FROM_INPUT');
  });

  it('leaves migrated BSC fee selection to the aggregator plan', () => {
    expect(inferRouteFiQuoteFeeMode(56, ZERO_ADDRESS, memeToken)).toBe('FROM_INPUT');
    expect(inferRouteFiQuoteFeeMode(56, memeToken, usdt)).toBe('FROM_INPUT');
  });

  it('leaves migrated X Layer fee selection to the aggregator plan', () => {
    expect(inferRouteFiQuoteFeeMode(196, ZERO_ADDRESS, memeToken)).toBe('FROM_INPUT');
    expect(inferRouteFiQuoteFeeMode(196, memeToken, xLayerUsdt)).toBe('FROM_INPUT');
    expect(resolveRouteFiQuoteFeeModePolicy(196, memeToken, otherMemeToken)).toEqual({
      allowed: true,
      feeMode: 'FROM_INPUT',
    });
  });

  it('returns a non-throwing fee-mode policy for UI rendering', () => {
    expect(resolveRouteFiQuoteFeeModePolicy(860621, memeToken, otherMemeToken)).toEqual({
      allowed: true,
      feeMode: 'FROM_INPUT',
    });
    expect(resolveRouteFiQuoteFeeModePolicy(42161, memeToken, otherMemeToken)).toEqual({
      allowed: true,
      feeMode: 'FROM_INPUT',
    });
    expect(resolveRouteFiQuoteFeeModePolicy(8453, memeToken, otherMemeToken)).toEqual({
      allowed: true,
      feeMode: 'FROM_INPUT',
    });
    expect(resolveRouteFiQuoteFeeModePolicy(8453, memeToken, baseUsdc)).toEqual({
      allowed: true,
      feeMode: 'FROM_INPUT',
    });
    expect(resolveRouteFiQuoteFeeModePolicy(8453, memeToken, baseEurc)).toEqual({
      allowed: true,
      feeMode: 'FROM_INPUT',
    });
    expect(resolveRouteFiQuoteFeeModePolicy(1, memeToken, spyb)).toEqual({
      allowed: true,
      feeMode: 'FROM_INPUT',
    });
  });
});
