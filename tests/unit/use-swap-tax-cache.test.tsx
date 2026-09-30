import { renderHook } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { resolveEffectiveSlippage } from '../../src/ecosystems/evm/features/swap/page/auto-slippage';
import { useSwapTaxCache } from '../../src/ecosystems/evm/features/swap/page/use-swap-tax-cache';

type Input = Parameters<typeof useSwapTaxCache>[0];
const snapshot = { identity: 'amount-one', dynamicDeductionBps: 350, marketBufferBps: 100,
  accountAutoSlippageBps: 450, simulatedAmountOut: '965', quotedAmountOut: '1000' };
const input: Input = { contextKey: '56:account:recipient:token-in:token-out:pay', executionKey: 'unified:executor:v26',
  account: { status: 'ready', snapshot }, base: { available: false, slippageBps: 500 } };
const pending: Input['account'] = { status: 'pending', identity: 'amount-two' };

describe('session tax percentages', () => {
  it('retains EO input cost across amount refresh without inventing output tax and clears it on direction changes', () => {
    const eo = { identity: 'aggregator-eo', inputCostBps: 250, marketBufferBps: 100, accountAutoSlippageBps: 350,
      actualInputSpent: '1025', quotedInput: '1000' };
    const props: Input = { ...input, contextKey: '4663:account:recipient:token-in:token-out:receive',
      executionKey: 'aggregator:main:v1', account: { status: 'ready', snapshot: eo } };
    const view = renderHook(useSwapTaxCache, { initialProps: props });
    view.rerender({ ...props, account: pending });
    expect(view.result.current.account).toEqual({ ...pending, lastKnownGood: {
      identity: 'aggregator-eo', inputCostBps: 250, marketBufferBps: 100, accountAutoSlippageBps: 350 } });
    view.rerender({ ...props, contextKey: '4663:account:recipient:token-in:token-out:pay', account: pending });
    expect(view.result.current.account).toEqual(pending);
  });

  it('retains rates across a quote gap and amount/route refresh without copying old output amounts', () => {
    const view = renderHook(useSwapTaxCache, { initialProps: input });
    view.rerender({ ...input, executionKey: undefined, account: { status: 'ineligible' } });
    expect(view.result.current.account).toMatchObject({ status: 'pending', lastKnownGood: {
      identity: 'amount-one', dynamicDeductionBps: 350 } });
    view.rerender({ ...input, account: pending });
    expect(view.result.current.account).toEqual({ ...pending,
      lastKnownGood: { identity: 'amount-one', dynamicDeductionBps: 350, marketBufferBps: 100, accountAutoSlippageBps: 450 } });
    const automatic = resolveEffectiveSlippage({ autoSlippageEnabled: true, manualSlippageBps: 500,
      accountOutput: view.result.current.account, legacyAuto: view.result.current.base });
    expect(automatic).toMatchObject({ slippageBps: 450, accountSimulationVerified: false });
    expect(resolveEffectiveSlippage({ autoSlippageEnabled: false, manualSlippageBps: 500,
      accountOutput: view.result.current.account, legacyAuto: view.result.current.base })).toMatchObject({ source: 'manual', slippageBps: 500 });
    view.rerender({ ...input, account: { status: 'ready', snapshot: { ...snapshot, identity: 'amount-two', dynamicDeductionBps: 400, accountAutoSlippageBps: 500 } } });
    view.rerender({ ...input, account: { status: 'unavailable', identity: 'amount-three' } });
    expect(view.result.current.account).toMatchObject({ status: 'unavailable', lastKnownGood: { identity: 'amount-two', dynamicDeductionBps: 400 } });
  });

  it.each(['chain', 'account', 'recipient', 'token-pair', 'direction', 'mode'])('clears rates when the %s context changes', (contextKey) => {
    const view = renderHook(useSwapTaxCache, { initialProps: input });
    view.rerender({ ...input, contextKey, account: pending });
    expect(view.result.current.account).toEqual(pending);
    view.rerender({ ...input, account: pending });
    expect(view.result.current.account).toEqual(pending);
  });

  it('clears rates when the executor/profile changes, including across a quote gap', () => {
    const view = renderHook(useSwapTaxCache, { initialProps: input });
    view.rerender({ ...input, executionKey: undefined, account: pending });
    view.rerender({ ...input, executionKey: 'unified:other-executor:v27', account: pending });
    expect(view.result.current.account).toEqual(pending);
  });

  it('keeps the selected rate while building/sending and applies the background result afterwards', () => {
    const view = renderHook(useSwapTaxCache, { initialProps: input });
    const updated: Input = { ...input, frozen: true, account: { status: 'ready', snapshot: {
      ...snapshot, identity: 'updated', dynamicDeductionBps: 500, accountAutoSlippageBps: 600,
    } } };
    view.rerender(updated);
    expect(view.result.current.account).toMatchObject({ status: 'pending', lastKnownGood: { dynamicDeductionBps: 350 } });
    view.rerender({ ...updated, frozen: false });
    expect(view.result.current.account).toMatchObject({ status: 'ready', snapshot: { dynamicDeductionBps: 500 } });
  });

  it.each(['zero-output', 'slippage-too-high'] as const)('does not mask or revive a previous rate after %s', (reason) => {
    const view = renderHook(useSwapTaxCache, { initialProps: input });
    const blocked: Input['account'] = { status: 'blocked', identity: 'amount-two', reason, retryAt: 1000 };
    view.rerender({ ...input, account: blocked });
    expect(view.result.current.account).toEqual(blocked);
    view.rerender({ ...input, account: pending });
    expect(view.result.current.account).toEqual(pending);
  });

  it('retains base tax during refresh and falls back to the exact manual value when no evidence exists', () => {
    const base: Input['base'] = { available: true, slippageBps: 600, evidence: { source: 'path-simulation', bps: 500 } };
    const view = renderHook(useSwapTaxCache, { initialProps: { ...input, account: pending, base } });
    view.rerender({ ...input, account: pending });
    expect(view.result.current.base).toEqual(base);
    view.rerender({ ...input, account: pending, base: { available: true, slippageBps: 200,
      evidence: { source: 'third-party', bps: 100 } } });
    expect(view.result.current.base).toEqual(base);
    view.rerender({ ...input, account: pending, base: { ...base, slippageBps: 700,
      evidence: { source: 'path-simulation', bps: 600 } } });
    expect(view.result.current.base.slippageBps).toBe(700);
    view.rerender({ ...input, contextKey: '', account: pending });
    expect(resolveEffectiveSlippage({ autoSlippageEnabled: true, manualSlippageBps: 500,
      accountOutput: view.result.current.account, legacyAuto: view.result.current.base })).toMatchObject({ source: 'manual-fallback', slippageBps: 500 });
  });
});
