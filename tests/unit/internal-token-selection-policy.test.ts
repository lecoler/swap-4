import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { resolveInternalTokenSelectionAction } from '../../src/ecosystems/evm/features/swap/page/internal-token-selection-policy';

const token = (suffix: string, decimals = 18): Token => ({ chainId: 56,
  address: `0x${suffix.padStart(40, '0')}`, symbol: suffix, decimals });
const main = token('1');
const raised = token('2');
const other = token('3', 6);
const input = { chainId: 56, activeSwapMode: 'swap-aggregator-internal' as const,
  tokenIn: raised, tokenOut: main, availableTokens: [main, raised, other],
  payAmount: '1.123456789', receiveAmount: '2.987654321' };

describe('aggregator token selection', () => {
  it('preserves a selected funding token instead of replacing it with the old native settlement', () => {
    const action = resolveInternalTokenSelectionAction({ ...input, side: 'pay', selectedToken: other, editedSide: 'pay' });
    expect(action.nextPair).toMatchObject({ first: other, second: main });
    expect(action.clearAmounts).toBe(false);
    expect(action.nextPayAmount).toBe('1.123456');
  });
  it('retains exact output when changing an internal settlement token', () => {
    const action = resolveInternalTokenSelectionAction({ ...input, tokenIn: main, tokenOut: raised,
      side: 'receive', selectedToken: other, editedSide: 'receive' });
    expect(action.nextPair).toMatchObject({ first: main, second: other });
    expect(action.clearAmounts).toBe(false);
    expect(action.nextReceiveAmount).toBe('2.987654');
  });
  it('clears quantities when duplicate-token selection swaps both ends', () => {
    const action = resolveInternalTokenSelectionAction({ ...input, side: 'pay', selectedToken: main, editedSide: 'pay' });
    expect(action.nextPair).toMatchObject({ first: main, second: raised });
    expect(action.clearAmounts).toBe(true);
    expect(action.nextPayAmount).toBeUndefined();
  });
});
