import { describe, expect, it, vi } from 'vitest';
import {
  AUTO_SLIPPAGE_EXTRA_BPS,
  getStoredAutoSlippageEnabled,
  resolveAutoSlippageBps,
  resolveAutoSlippageState,
  resolveEffectiveSlippage,
  storeAutoSlippageEnabled,
} from '../../src/ecosystems/evm/features/swap/page/auto-slippage';
import { resolveAdditionalTokenTaxBps } from '../../src/ecosystems/evm/components/additional-token-tax';

describe('auto slippage', () => {
  it('uses EO additional input cost without relabeling it as output tax or adding legacy tax again', () => {
    const accountOutput = { status: 'ready' as const, snapshot: { identity: 'aggregator-eo', inputCostBps: 250,
      marketBufferBps: 100, accountAutoSlippageBps: 350 } };
    const automatic = resolveEffectiveSlippage({ autoSlippageEnabled: true, manualSlippageBps: 50,
      legacyAuto: { available: true, slippageBps: 900, evidence: { bps: 800, source: 'path-simulation' } }, accountOutput });
    expect(automatic).toMatchObject({ slippageBps: 350, source: 'account-simulation', accountSimulationVerified: true });
    expect(automatic.evidence).toBeUndefined();
    expect(resolveEffectiveSlippage({ autoSlippageEnabled: false, manualSlippageBps: 50,
      legacyAuto: { available: false, slippageBps: 500 }, accountOutput })).toMatchObject({ slippageBps: 50, source: 'manual' });
  });

  it('uses current-direction Handler buy tax plus 1%', () => {
    expect(
      resolveAutoSlippageBps({
        fallbackBps: 50,
        handlerTaxDetails: {
          status: 'success',
          buyTaxBps: 250,
          sellTaxBps: 900,
          transferTaxBps: 400,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toBe(250 + AUTO_SLIPPAGE_EXTRA_BPS);
  });

  it('uses available buy tax even when a later Handler tax stage failed', () => {
    expect(
      resolveAutoSlippageBps({
        fallbackBps: 50,
        handlerTaxDetails: {
          status: 'failed',
          buyTaxBps: 250,
          sellTaxBps: null,
          transferTaxBps: null,
          failedStage: 2,
          statusBits: 1,
        },
      }),
    ).toBe(250 + AUTO_SLIPPAGE_EXTRA_BPS);
  });

  it('turns common token zero tax into 1% auto slippage', () => {
    expect(
      resolveAutoSlippageBps({
        fallbackBps: 50,
        handlerTaxDetails: {
          status: 'success',
          buyTaxBps: 0,
          sellTaxBps: 0,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toBe(100);
  });

  it('falls back to manual slippage when tax is unavailable', () => {
    expect(resolveAutoSlippageBps({ fallbackBps: 500, handlerTaxDetails: null })).toBe(500);
  });

  it('uses internal tax text plus 1% when Handler tax is absent', () => {
    expect(resolveAutoSlippageBps({ fallbackBps: 50, internalTaxBps: 200 })).toBe(300);
  });

  it('treats a confirmed zero internal tax as available auto slippage', () => {
    expect(resolveAutoSlippageState({
      fallbackBps: 50,
      internalTaxBps: 0,
    })).toMatchObject({ slippageBps: AUTO_SLIPPAGE_EXTRA_BPS, available: true });
  });

  it('preserves excessive automatic slippage for submission blocking', () => {
    expect(
      resolveAutoSlippageBps({
        fallbackBps: 50,
        handlerTaxDetails: {
          status: 'success',
          buyTaxBps: 9000,
          sellTaxBps: 0,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toBe(9100);
  });

  it('stores only the auto mode flag', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => values.set(key, value)),
    };

    expect(getStoredAutoSlippageEnabled(storage)).toBe(true);
    storeAutoSlippageEnabled(true, storage);
    expect(getStoredAutoSlippageEnabled(storage)).toBe(true);
    storeAutoSlippageEnabled(false, storage);
    expect(getStoredAutoSlippageEnabled(storage)).toBe(false);
  });

  it('uses third-party tax when the current Handler tax is unavailable', () => {
    expect(
      resolveAutoSlippageState({
        fallbackBps: 500,
        currentHandlerTaxDetails: {
          status: 'unavailable',
          buyTaxBps: null,
          sellTaxBps: null,
          transferTaxBps: null,
          failedStage: 0,
          statusBits: 0,
        },
        thirdPartyTaxBps: 250,
      }),
    ).toMatchObject({ evidence: { bps: 250, source: 'third-party' }, slippageBps: 350, available: true });
  });

  it('keeps auto slippage active when failed tax still contains a buy tax', () => {
    expect(
      resolveAutoSlippageState({
        fallbackBps: 500,
        currentHandlerTaxDetails: {
          status: 'failed',
          buyTaxBps: 250,
          sellTaxBps: null,
          transferTaxBps: null,
          failedStage: 2,
          statusBits: 1,
        },
      }),
    ).toMatchObject({ evidence: { bps: 250, source: 'path-simulation' as const }, slippageBps: 350, available: true });
  });

  it('does not use stale Handler tax for auto slippage', () => {
    expect(
      resolveAutoSlippageState({
        fallbackBps: 500,
        currentHandlerTaxDetails: {
          status: 'success',
          buyTaxBps: 250,
          sellTaxBps: 250,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
          freshness: 'stale',
        },
        thirdPartyTaxBps: 100,
      }),
    ).toMatchObject({ evidence: { bps: 100, source: 'third-party' }, slippageBps: 200, available: true });
  });

  it('reactivates auto slippage after unavailable tax recovers', () => {
    const unavailable = resolveAutoSlippageState({
      fallbackBps: 500,
      currentHandlerTaxDetails: {
        status: 'unavailable',
        buyTaxBps: null,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 0,
      },
    });
    const recovered = resolveAutoSlippageState({
      fallbackBps: 500,
      currentHandlerTaxDetails: {
        status: 'success',
        buyTaxBps: 250,
        sellTaxBps: 250,
        transferTaxBps: 0,
        failedStage: 0,
        statusBits: 7,
      },
    });

    expect(unavailable).toMatchObject({ slippageBps: 500, available: false });
    expect(recovered).toMatchObject({ evidence: { bps: 250, source: 'path-simulation' as const }, slippageBps: 350, available: true });
  });

  it('reports auto slippage unavailable when no tax source exists', () => {
    expect(resolveAutoSlippageState({ fallbackBps: 500 })).toMatchObject({ slippageBps: 500, available: false });
  });

  it('prefers account simulation, then legacy auto, then the stored manual fallback', () => {
    const legacy = { evidence: { bps: 250, source: 'path-simulation' as const }, slippageBps: 350, available: true };
    expect(resolveEffectiveSlippage({
      autoSlippageEnabled: true,
      manualSlippageBps: 50,
      legacyAuto: legacy,
      accountOutput: {
        status: 'ready',
        snapshot: { dynamicDeductionBps: 1101, accountAutoSlippageBps: 1_201 } as never,
      },
    })).toMatchObject({ slippageBps: 1_201, source: 'account-simulation' });
    expect(resolveEffectiveSlippage({
      autoSlippageEnabled: true,
      manualSlippageBps: 50,
      legacyAuto: legacy,
      accountOutput: {
        status: 'pending',
        identity: 'x',
        lastKnownGood: { dynamicDeductionBps: 1101, accountAutoSlippageBps: 1_201 } as never,
      },
    })).toMatchObject({
      slippageBps: 1_201,
      source: 'account-simulation',
      accountSimulationVerified: false,
    });
    expect(resolveEffectiveSlippage({
      autoSlippageEnabled: true,
      manualSlippageBps: 50,
      legacyAuto: legacy,
      accountOutput: {
        status: 'unavailable',
        identity: 'x',
        lastKnownGood: { dynamicDeductionBps: 1101, accountAutoSlippageBps: 1_201 } as never,
      },
    })).toMatchObject({
      slippageBps: 1_201,
      source: 'account-simulation',
      accountSimulationVerified: false,
    });
    expect(resolveEffectiveSlippage({
      autoSlippageEnabled: true,
      manualSlippageBps: 50,
      legacyAuto: legacy,
      accountOutput: { status: 'unavailable', identity: 'x' },
    })).toMatchObject({ slippageBps: 350, source: 'legacy-auto' });
    expect(resolveEffectiveSlippage({
      autoSlippageEnabled: true,
      manualSlippageBps: 50,
      legacyAuto: { slippageBps: 50, available: false },
      accountOutput: { status: 'unavailable', identity: 'x' },
    })).toMatchObject({ slippageBps: 50, source: 'manual-fallback' });
  });

  it('keeps the selected manual slippage even when a display-only account simulation is ready', () => {
    expect(resolveEffectiveSlippage({
      autoSlippageEnabled: false,
      manualSlippageBps: 300,
      legacyAuto: { evidence: { bps: 500, source: 'path-simulation' as const }, slippageBps: 600, available: true },
      accountOutput: {
        status: 'ready',
        snapshot: { dynamicDeductionBps: 1101, accountAutoSlippageBps: 1_201 } as never,
      },
    })).toMatchObject({
      slippageBps: 300,
      source: 'manual',
      autoPreferenceEnabled: false,
      accountSimulationVerified: false,
    });
  });

  it('shows only the account-simulated tax above the existing tax slippage', () => {
    const snapshot = { dynamicDeductionBps: 1101,
      accountAutoSlippageBps: 1_201,
      marketBufferBps: AUTO_SLIPPAGE_EXTRA_BPS,
    } as never;

    expect(resolveAdditionalTokenTaxBps({
      legacyAuto: { evidence: { bps: 500, source: 'path-simulation' as const }, slippageBps: 600, available: true },
      accountOutput: { status: 'ready', snapshot },
    })).toBe(601);
    expect(resolveAdditionalTokenTaxBps({
      legacyAuto: { slippageBps: 50, available: false },
      accountOutput: { status: 'pending', identity: 'x', lastKnownGood: snapshot },
    })).toBe(1_101);
    expect(resolveAdditionalTokenTaxBps({
      legacyAuto: { evidence: { bps: 1400, source: 'path-simulation' as const }, slippageBps: 1_500, available: true },
      accountOutput: { status: 'unavailable', identity: 'x', lastKnownGood: snapshot },
    })).toBe(0);
  });

  it('hides additional token tax until a successful read-only simulation exists', () => {
    const legacyAuto = { evidence: { bps: 500, source: 'path-simulation' as const }, slippageBps: 600, available: true };
    expect(resolveAdditionalTokenTaxBps({
      legacyAuto,
      accountOutput: { status: 'ineligible' },
    })).toBeUndefined();
    expect(resolveAdditionalTokenTaxBps({
      legacyAuto,
      accountOutput: { status: 'pending', identity: 'x' },
    })).toBeUndefined();
    expect(resolveAdditionalTokenTaxBps({
      legacyAuto,
      accountOutput: {
        status: 'blocked',
        identity: 'x',
        reason: 'zero-output',
        retryAt: 1,
      },
    })).toBeUndefined();
  });
});
