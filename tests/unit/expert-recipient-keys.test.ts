import { describe, expect, it } from 'vitest';
import { buildSubmitIntentKey } from '../../src/ecosystems/evm/features/swap/tx/swap-submit-attempt';

const input = {
  chainId: 56,
  account: '0x1111111111111111111111111111111111111111',
  tokenIn: '0x2222222222222222222222222222222222222222',
  tokenOut: '0x3333333333333333333333333333333333333333',
  editedSide: 'pay' as const,
  payAmount: '1',
  receiveAmount: '2',
};

describe('expert recipient identity keys', () => {
  it('includes the default approval mode when no recipient is supplied', () => {
    expect(buildSubmitIntentKey(input)).toBe(
      '56:0x1111111111111111111111111111111111111111:0x2222222222222222222222222222222222222222:0x3333333333333333333333333333333333333333:pay:1:unlimited',
    );
  });

  it('adds a normalized recipient only for expert submissions', () => {
    expect(buildSubmitIntentKey({
      ...input,
      recipient: '0x4444444444444444444444444444444444444444',
    })).toBe(`${buildSubmitIntentKey(input)}:0x4444444444444444444444444444444444444444`);
  });

  it('changes the submit intent when approval mode changes', () => {
    expect(buildSubmitIntentKey({ ...input, approvalMode: 'exact' })).not.toBe(
      buildSubmitIntentKey({ ...input, approvalMode: 'unlimited' }),
    );
  });
});
