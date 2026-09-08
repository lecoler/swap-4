import { describe, expect, it } from 'vitest';
import { guardSwapSubmitContext, SwapSubmitContextChanged } from '../../src/ecosystems/evm/features/swap/page/swap-submit-context';
import type { UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';

describe('click context guard', () => {
  const initial = { chainId: 1, wallet: { account: '0xabc' }, tokenIn: { address: '0x1' }, tokenOut: { address: '0x2' },
    editedSide: 'pay', payAmount: '1', receiveAmount: '2', quoteResult: { sourceId: 'external:first' } } as unknown as UseSwapSubmitInput;
  it.each([
    { chainId: 56 }, { wallet: { account: '0xdef' } }, { tokenOut: { address: '0x3' } },
    { payAmount: '2' }, { editedSide: 'receive' }, { onchainRecipient: '0x4' }, { quoteResult: { sourceId: 'external:second' } },
  ])('invalidates a changed active transaction intent: %j', (change) => {
    let current = initial;
    const read = guardSwapSubmitContext(() => current);
    current = { ...initial, ...change } as UseSwapSubmitInput;
    expect(read).toThrow(SwapSubmitContextChanged);
  });
  it('allows passive quote updates and temporary refresh gaps', () => {
    let current = initial;
    const read = guardSwapSubmitContext(() => current);
    current = { ...initial, receiveAmount: '2.1', slippageBps: 110, quoteResult: undefined };
    expect(read()).toBe(current);
    current = { ...current, quoteResult: initial.quoteResult };
    expect(read()).toBe(current);
  });
});
