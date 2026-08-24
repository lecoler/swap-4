import { describe, expect, it } from 'vitest';
import {
  buildUnifiedTaxBreakdownView,
  hasUnifiedTokenTaxPills,
  resolveUnifiedAutomaticSlippageBps,
  resolveUnifiedTotalTaxBps,
} from '../../src/ecosystems/evm/components/unified-tax-breakdown';

describe('Unified tax breakdown view model', () => {
  it('accepts account, simulator and third-party automatic sources but rejects manual fallback', () => {
    expect(resolveUnifiedAutomaticSlippageBps({
      slippageBps: 801,
      autoActive: true,
      accountOutput: {
        status: 'ready',
        snapshot: { identity: 'account', marketBufferBps: 100, accountAutoSlippageBps: 801 },
      },
    })).toBe(801);
    expect(resolveUnifiedAutomaticSlippageBps({
      slippageBps: 375,
      autoActive: true,
      legacyAvailable: true,
    })).toBe(375);
    expect(resolveUnifiedAutomaticSlippageBps({
      slippageBps: 500,
      autoActive: false,
      legacyAvailable: true,
    })).toBeUndefined();
    expect(resolveUnifiedAutomaticSlippageBps({
      slippageBps: 500,
      autoActive: true,
    })).toBeUndefined();
  });

  it.each([
    [801, 701],
    [375, 275],
  ] as const)('removes the shared market buffer from automatic slippage %s', (slippageBps, expected) => {
    expect(resolveUnifiedTotalTaxBps(slippageBps)).toBe(expected);
  });

  it('does not present an unavailable automatic value as total tax', () => {
    expect(resolveUnifiedTotalTaxBps(undefined)).toBeUndefined();
  });

  it('clamps an automatic value below the market buffer to zero', () => {
    expect(resolveUnifiedTotalTaxBps(75)).toBe(0);
  });

  it('keeps path, additional, GoPlus and transfer evidence independent', () => {
    expect(buildUnifiedTaxBreakdownView({
      automaticSlippageBps: 800,
      pathTaxBps: 700,
      additionalTokenTaxBps: 0,
      tokenInGoPlus: { buyTaxBps: 100, sellTaxBps: 300 },
      tokenOutGoPlus: { buyTaxBps: 0 },
      tokenInTransfer: { status: 'ready', transferTaxBps: 0 },
      tokenOutTransfer: { status: 'loading' },
    })).toEqual({
      totalTaxBps: 700,
      pathTaxBps: 700,
      additionalTokenTaxBps: 0,
      tokenIn: {
        buyTaxBps: 100,
        sellTaxBps: 300,
        transferTaxBps: 0,
        transferLoading: false,
        transferUnavailable: false,
      },
      tokenOut: {
        buyTaxBps: 0,
        sellTaxBps: undefined,
        transferTaxBps: undefined,
        transferLoading: true,
        transferUnavailable: false,
      },
    });
  });

  it('omits the native-token row when transfer tax is not applicable', () => {
    const view = buildUnifiedTaxBreakdownView({
      tokenInTransfer: { status: 'not-applicable' },
      tokenOutTransfer: { status: 'unavailable' },
    });
    expect(view.tokenIn).toEqual({
      buyTaxBps: undefined,
      sellTaxBps: undefined,
      transferTaxBps: undefined,
      transferLoading: false,
      transferUnavailable: false,
    });
    expect(hasUnifiedTokenTaxPills(view.tokenIn)).toBe(false);
    expect(view.tokenOut).toMatchObject({
      transferLoading: false,
      transferUnavailable: true,
    });
  });

  it('omits a token row only when it has no buy, sell, or transfer evidence', () => {
    expect(hasUnifiedTokenTaxPills({})).toBe(false);
    expect(hasUnifiedTokenTaxPills({ buyTaxBps: 0 })).toBe(true);
    expect(hasUnifiedTokenTaxPills({ transferTaxBps: 0 })).toBe(true);
    expect(hasUnifiedTokenTaxPills({ transferLoading: true })).toBe(true);
    expect(hasUnifiedTokenTaxPills({ transferUnavailable: true })).toBe(true);
  });
});
