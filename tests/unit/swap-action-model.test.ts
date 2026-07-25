import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { resolveSwapAction, type SwapActionInput } from '../../src/ecosystems/evm/features/swap/tx/swap-action-model';
import { deriveQuoteActionSnapshot } from '../../src/ecosystems/evm/features/swap/tx/swap-quote-action-snapshot';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'TEST',
  decimals: 18,
};

const text = {
  submit: 'Swap',
  preparing: 'Preparing trade',
  batchSubmitting: 'Submitting batch',
  approve: 'Approve TEST',
  approving: 'Approving',
  approvalPending: 'Approval pending',
  ready: 'Confirm Swap',
  swapSubmitting: 'Submitting swap',
  selectToken: 'Select token',
  inputAmount: 'Enter amount',
  invalidAmount: 'Invalid amount',
  invalidRecipient: 'Invalid recipient',
  insufficientBalance: 'Insufficient balance',
  connectWallet: 'Connect wallet',
  routeSearching: 'Finding route',
  quoteUnavailable: 'No quote',
  launched: 'Launched',
  tradingUnavailable: 'Unavailable',
  rateLimited: 'Too many requests',
  error: 'Quote failed',
};

function readyInput(overrides: Partial<SwapActionInput> = {}): SwapActionInput {
  return {
    quote: { status: 'ready' },
    submitAttemptPhase: 'idle',
    tokenIn: token,
    tokenOut: token,
    payAmount: '1',
    payBalance: '10',
    walletConnected: true,
    text,
    ...overrides,
  };
}

describe('resolveSwapAction', () => {
  it('blocks a valid amount when the expert recipient is invalid', () => {
    expect(resolveSwapAction(readyInput({ recipientReady: false }))).toMatchObject({
      kind: 'blocked',
      label: 'Invalid recipient',
    });
  });

  it('keeps amount validation ahead of recipient validation', () => {
    expect(resolveSwapAction(readyInput({ payAmount: '', recipientReady: false }))).toMatchObject({
      kind: 'blocked',
      label: 'Enter amount',
    });
  });

  it('does not let clickable ready phases bypass recipient validation', () => {
    expect(resolveSwapAction(readyInput({ submitAttemptPhase: 'swapReady', recipientReady: false }))).toMatchObject({
      kind: 'blocked',
      label: 'Invalid recipient',
    });
  });

  it('gives an active submit session priority over quote failures', () => {
    expect(resolveSwapAction(readyInput({
      quote: { status: 'unavailable' },
      submitAttemptPhase: 'waitingDependencies',
    }))).toMatchObject({ kind: 'preparing', loading: true });
  });

  it('lets a resolved insufficient balance stop a waiting submit session', () => {
    expect(resolveSwapAction(readyInput({
      payAmount: '2',
      payBalance: '1.5',
      submitAttemptPhase: 'waitingDependencies',
    }))).toMatchObject({ kind: 'blocked', label: 'Insufficient balance', disabled: true });
  });

  it('gives disconnected wallet state priority over a stale submit session', () => {
    expect(resolveSwapAction(readyInput({
      walletConnected: false,
      submitAttemptPhase: 'swapSubmitting',
    }))).toMatchObject({ kind: 'connectWallet', disabled: false });
  });

  it('turns pending readiness into clickable submit intent when the display quote is ready', () => {
    expect(resolveSwapAction(readyInput({
      balanceReady: false,
      allowanceReady: false,
      gasPriceReady: false,
      capabilityReady: false,
    }))).toMatchObject({ kind: 'submitIntent', disabled: false });
  });

  it.each([
    [{ tokenOut: undefined }, 'Select token'],
    [{ payAmount: '' }, 'Enter amount'],
    [{ payAmount: '0' }, 'Enter amount'],
    [{ payAmount: '0.0.1212' }, 'Invalid amount'],
    [{ payAmount: '2', payBalance: '1.5' }, 'Insufficient balance'],
  ] satisfies Array<[Partial<SwapActionInput>, string]>)('blocks invalid form state %#', (overrides, label) => {
    expect(resolveSwapAction(readyInput(overrides))).toMatchObject({ kind: 'blocked', label, disabled: true });
  });

  it.each([
    [{ status: 'loading' } as const, undefined, 'Finding route'],
    [{ status: 'unavailable' } as const, 'No liquidity', 'No liquidity'],
    [{ status: 'launched' } as const, undefined, 'Launched'],
    [{ status: 'tradingUnavailable' } as const, undefined, 'Unavailable'],
    [{ status: 'rateLimited' } as const, undefined, 'Too many requests'],
    [{ status: 'error' } as const, 'RPC failed', 'RPC failed'],
  ])('maps quote state %# to a blocked semantic action', (quote, message, label) => {
    expect(resolveSwapAction(readyInput({ quote: { ...quote, message } }))).toMatchObject({
      kind: 'blocked',
      label,
      disabled: true,
    });
  });

  it.each([
    ['approveReady', 'approve'],
    ['approving', 'approving'],
    ['approvalPending', 'approvalPending'],
    ['swapReady', 'confirmSwap'],
    ['batchSubmitting', 'batchSubmitting'],
    ['swapSubmitting', 'swapSubmitting'],
    ['failed', 'failed'],
  ] as const)('renders submit phase %s without consulting quote state', (submitAttemptPhase, kind) => {
    expect(resolveSwapAction(readyInput({
      quote: { status: 'error' },
      submitAttemptPhase,
    })).kind).toBe(kind);
  });
});

describe('deriveQuoteActionSnapshot', () => {
  it('keeps a refresh-time display estimate actionable', () => {
    expect(deriveQuoteActionSnapshot({
      status: 'previewLoading',
      hasPendingQuoteEstimate: true,
    })).toEqual({ status: 'ready' });
  });

  it('keeps transaction compatibility statuses out of the CTA model', () => {
    expect(deriveQuoteActionSnapshot({
      status: 'approvalPending',
      hasPendingQuoteEstimate: false,
    })).toEqual({ status: 'ready' });
  });
});
