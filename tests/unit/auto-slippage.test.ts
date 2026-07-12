import { describe, expect, it, vi } from 'vitest';
import {
  AUTO_SLIPPAGE_EXTRA_BPS,
  getStoredAutoSlippageEnabled,
  resolveAutoSlippageBps,
  resolveAutoSlippageState,
  storeAutoSlippageEnabled,
} from '../../src/ecosystems/evm/features/swap/page/auto-slippage';

describe('auto slippage', () => {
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
    expect(resolveAutoSlippageBps({ fallbackBps: 50, internalTaxRateText: '2%' })).toBe(300);
  });

  it('clamps auto slippage to max slippage', () => {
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
    ).toBe(8000);
  });

  it('stores only the auto mode flag', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => values.set(key, value)),
    };

    expect(getStoredAutoSlippageEnabled(storage)).toBe(false);
    storeAutoSlippageEnabled(true, storage);
    expect(getStoredAutoSlippageEnabled(storage)).toBe(true);
    storeAutoSlippageEnabled(false, storage);
    expect(getStoredAutoSlippageEnabled(storage)).toBe(false);
  });

  it('suspends auto slippage when the current tax is explicitly unavailable', () => {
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
        cachedHandlerTaxDetails: {
          status: 'success',
          buyTaxBps: 250,
          sellTaxBps: 250,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toEqual({ slippageBps: 500, available: false });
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
    ).toEqual({ slippageBps: 350, available: true });
  });

  it('uses a cached tax while the current tax has not resolved', () => {
    expect(
      resolveAutoSlippageState({
        fallbackBps: 500,
        currentHandlerTaxDetails: null,
        cachedHandlerTaxDetails: {
          status: 'success',
          buyTaxBps: 250,
          sellTaxBps: 250,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toEqual({ slippageBps: 350, available: true });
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

    expect(unavailable).toEqual({ slippageBps: 500, available: false });
    expect(recovered).toEqual({ slippageBps: 350, available: true });
  });

  it('reports auto slippage unavailable when no tax source exists', () => {
    expect(resolveAutoSlippageState({ fallbackBps: 500 })).toEqual({ slippageBps: 500, available: false });
  });
});
