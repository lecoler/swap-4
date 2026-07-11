import { describe, expect, it } from 'vitest';
import { reduceSwapState } from '../../src/ecosystems/evm/features/swap/tx/swap-machine';
import { buildSwapAsyncContext, sameSwapAsyncContext } from '../../src/ecosystems/evm/features/swap/page/swap-async-context';

describe('swap state machine', () => {
  it('compares RouteFi async work by quote and account context', () => {
    const first = buildSwapAsyncContext({
      quoteKey: 'quote',
      account: '0x1111111111111111111111111111111111111111',
    });
    const next = buildSwapAsyncContext({
      quoteKey: 'other-quote',
      account: '0x1111111111111111111111111111111111111111',
    });

    expect(sameSwapAsyncContext(first, next)).toBe(false);
  });
  it('moves from preview to approval-required state', () => {
    let state = reduceSwapState({ status: 'idle' }, { type: 'PREVIEW_START' });
    state = reduceSwapState(state, { type: 'PREVIEW_OK' });
    state = reduceSwapState(state, { type: 'FINAL_START' });
    state = reduceSwapState(state, { type: 'FINAL_OK', needApprove: true });

    expect(state.status).toBe('needApprove');
  });

  it('handles rate limit as a degraded state', () => {
    const state = reduceSwapState({ status: 'previewReady' }, { type: 'RATE_LIMIT' });

    expect(state.status).toBe('rateLimited');
    expect(state.message).toContain('请求过快');
  });
});
