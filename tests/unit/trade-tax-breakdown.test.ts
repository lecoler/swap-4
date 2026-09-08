import { hasTokenTaxPills } from '../../src/shared/components/swap/tax-view';
import { describe, expect, it } from 'vitest';
import {
  buildTaxBreakdownView,
  resolveAutomaticTaxSource,
  resolveTotalTaxBps,
} from '../../src/ecosystems/evm/components/trade-tax-breakdown';

describe('Shared tax breakdown view model', () => {
  it('identifies the effective automatic-tax evidence source for capsule coloring', () => {
    expect(resolveAutomaticTaxSource({
      autoActive: true,
      accountOutput: {
        status: 'ready',
        snapshot: { identity: 'account', dynamicDeductionBps: 701, marketBufferBps: 100, accountAutoSlippageBps: 801 },
      },
      simulatorAvailable: true,
      legacyAvailable: true,
    })).toBe('account-simulation');
    expect(resolveAutomaticTaxSource({ autoActive: true, simulatorAvailable: true }))
      .toBe('path-simulation');
    expect(resolveAutomaticTaxSource({ autoActive: true, legacyAvailable: true }))
      .toBe('third-party');
    expect(resolveAutomaticTaxSource({ autoActive: true })).toBe('failed');
    expect(resolveAutomaticTaxSource({ autoActive: false, legacyAvailable: true }))
      .toBe('manual');
  });

  it('uses raw tax evidence without reading or reversing final slippage', () => {
    expect(resolveTotalTaxBps({ accountOutput: { status: 'ready', snapshot: {
      identity: 'account', dynamicDeductionBps: 701, marketBufferBps: 100, accountAutoSlippageBps: 999,
    } } })).toBe(701);
    expect(resolveTotalTaxBps({ baseEvidence: { bps: 0, source: 'path-simulation' } })).toBe(0);
    expect(resolveTotalTaxBps({ baseEvidence: { bps: 375, source: 'internal' } })).toBe(375);
    expect(resolveTotalTaxBps({ baseEvidence: { bps: 375, source: 'third-party' } })).toBeUndefined();
    expect(resolveTotalTaxBps({})).toBeUndefined();
  });

  it('keeps path, additional, GoPlus and transfer evidence independent', () => {
    expect(buildTaxBreakdownView({
      totalTaxBps: 700,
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
    const view = buildTaxBreakdownView({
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
    expect(hasTokenTaxPills(view.tokenIn)).toBe(false);
    expect(view.tokenOut).toMatchObject({
      transferLoading: false,
      transferUnavailable: true,
    });
    expect(hasTokenTaxPills(view.tokenOut)).toBe(false);
  });

  it('omits a token row only when it has no buy, sell, or transfer evidence', () => {
    expect(hasTokenTaxPills({})).toBe(false);
    expect(hasTokenTaxPills({ buyTaxBps: 0 })).toBe(true);
    expect(hasTokenTaxPills({ transferTaxBps: 0 })).toBe(true);
    expect(hasTokenTaxPills({ transferLoading: true })).toBe(true);
    expect(hasTokenTaxPills({ transferUnavailable: true })).toBe(false);
  });
});
