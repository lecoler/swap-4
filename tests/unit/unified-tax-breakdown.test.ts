import { describe, expect, it } from 'vitest';
import {
  buildUnifiedTaxBreakdownView,
  hasUnifiedTokenTaxPills,
  resolveUnifiedAutomaticTaxSource,
  resolveUnifiedTaxEvidenceSlippageBps,
  resolveUnifiedTotalTaxBps,
} from '../../src/ecosystems/evm/components/unified-tax-breakdown';

describe('Unified tax breakdown view model', () => {
  it('identifies the effective automatic-tax evidence source for capsule coloring', () => {
    expect(resolveUnifiedAutomaticTaxSource({
      autoActive: true,
      accountOutput: {
        status: 'ready',
        snapshot: { identity: 'account', marketBufferBps: 100, accountAutoSlippageBps: 801 },
      },
      simulatorAvailable: true,
      legacyAvailable: true,
    })).toBe('account-simulation');
    expect(resolveUnifiedAutomaticTaxSource({ autoActive: true, simulatorAvailable: true }))
      .toBe('unified-simulator');
    expect(resolveUnifiedAutomaticTaxSource({ autoActive: true, legacyAvailable: true }))
      .toBe('third-party');
    expect(resolveUnifiedAutomaticTaxSource({ autoActive: true })).toBe('failed');
    expect(resolveUnifiedAutomaticTaxSource({ autoActive: false, legacyAvailable: true }))
      .toBe('manual');
  });

  it('resolves display tax evidence independently from the automatic-slippage preference', () => {
    expect(resolveUnifiedTaxEvidenceSlippageBps({
      legacySlippageBps: 500,
      accountOutput: {
        status: 'ready',
        snapshot: { identity: 'account', marketBufferBps: 100, accountAutoSlippageBps: 801 },
      },
    })).toBe(801);
    expect(resolveUnifiedTaxEvidenceSlippageBps({
      legacySlippageBps: 375,
      legacyAvailable: true,
    })).toBe(375);
    expect(resolveUnifiedTaxEvidenceSlippageBps({
      legacySlippageBps: 500,
      legacyAvailable: true,
    })).toBe(500);
    expect(resolveUnifiedTaxEvidenceSlippageBps({
      legacySlippageBps: 300,
      accountOutput: {
        status: 'ready',
        snapshot: { identity: 'manual-account', marketBufferBps: 100, accountAutoSlippageBps: 801 },
      },
    })).toBe(801);
    expect(resolveUnifiedTaxEvidenceSlippageBps({
      legacySlippageBps: 500,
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
      taxEvidenceSlippageBps: 800,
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
    expect(hasUnifiedTokenTaxPills(view.tokenOut)).toBe(false);
  });

  it('omits a token row only when it has no buy, sell, or transfer evidence', () => {
    expect(hasUnifiedTokenTaxPills({})).toBe(false);
    expect(hasUnifiedTokenTaxPills({ buyTaxBps: 0 })).toBe(true);
    expect(hasUnifiedTokenTaxPills({ transferTaxBps: 0 })).toBe(true);
    expect(hasUnifiedTokenTaxPills({ transferLoading: true })).toBe(true);
    expect(hasUnifiedTokenTaxPills({ transferUnavailable: true })).toBe(false);
  });
});
