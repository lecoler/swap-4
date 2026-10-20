import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { SwapApprovalPlan } from '../../src/ecosystems/evm/domains/wallet/swap-approval-mode';
import {
  hasInsufficientSwapBalance,
  resolveSwapAction,
  type SwapActionInput,
} from '../../src/ecosystems/evm/features/swap/tx/swap-action-model';
import { resolveSwapCtaModel } from '../../src/ecosystems/evm/features/swap/tx/swap-cta-model';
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
  approving: 'Approving',
  approvalPending: 'Approval pending',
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
  allowanceChecking: 'Checking approval',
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

  it('does not let a retryable failed phase bypass recipient validation', () => {
    expect(resolveSwapAction(readyInput({ submitAttemptPhase: 'failed', recipientReady: false }))).toMatchObject({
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
      payAmount: '1',
      payBalance: '0',
      submitAttemptPhase: 'waitingDependencies',
    }))).toMatchObject({ kind: 'blocked', label: 'Insufficient balance', disabled: true });
  });

  it('blocks the CTA when the visible amount field reports a precision error', () => {
    expect(resolveSwapAction(readyInput({ invalidInput: true }))).toMatchObject({
      kind: 'blocked',
      reason: 'invalidAmount',
      label: 'Invalid amount',
      disabled: true,
    });
  });

  it('gives disconnected wallet state priority over a stale submit session', () => {
    expect(resolveSwapAction(readyInput({
      walletConnected: false,
      submitAttemptPhase: 'swapSubmitting',
    }))).toMatchObject({ kind: 'connectWallet', disabled: false });
  });

  it('turns non-allowance pending readiness into clickable submit intent when the display quote is ready', () => {
    expect(resolveSwapAction(readyInput({
      balanceReady: false,
      allowanceReady: true,
      gasPriceReady: false,
      capabilityReady: false,
    }))).toMatchObject({ kind: 'submitIntent', disabled: false });
  });

  it('blocks submit while allowance readiness resolves', () => {
    expect(resolveSwapAction(readyInput({
      allowanceReady: false,
    }))).toMatchObject({
      kind: 'blocked',
      reason: 'allowanceChecking',
      label: 'Checking approval',
      disabled: true,
    });
  });

  it('keeps native or non-allowance trades actionable when allowance readiness does not apply', () => {
    expect(resolveSwapAction(readyInput({
      allowanceReady: undefined,
    }))).toMatchObject({ kind: 'submitIntent', label: 'Swap', disabled: false });
  });

  it('blocks a trade whose account simulation exceeds the protection limit', () => {
    expect(resolveSwapAction(readyInput({
      protectionBlocked: true,
    }))).toMatchObject({
      kind: 'blocked',
      reason: 'outputProtection',
      label: 'Unavailable',
    });
  });

  it.each([
    ['slippage', 1],
    ['price impact', 2],
    ['combined', 3],
  ] as const)('describes an actionable %s warning without blocking the trade', (_label, warning) => {
    expect(resolveSwapAction(readyInput({ warning }))).toMatchObject({
      kind: 'submitIntent',
      label: 'Swap',
      disabled: false,
      warning: true,
    });
  });

  it('keeps hard gates and dependency states ahead of warning copy', () => {
    expect(resolveSwapAction(readyInput({
      warning: 3,
      payBalance: '0',
    }))).toMatchObject({ kind: 'blocked', label: 'Insufficient balance', disabled: true });
    expect(resolveSwapAction(readyInput({
      warning: 3,
      allowanceReady: false,
    }))).toMatchObject({
      kind: 'blocked',
      reason: 'allowanceChecking',
      label: 'Checking approval',
      disabled: true,
      warning: true,
    });
    expect(resolveSwapAction(readyInput({
      warning: 3,
      submitAttemptPhase: 'waitingDependencies',
    }))).toMatchObject({ kind: 'preparing', label: 'Preparing trade', loading: true });
  });

  it.each([
    [{ tokenOut: undefined }, 'Select token'],
    [{ payAmount: '' }, 'Enter amount'],
    [{ payAmount: '0' }, 'Enter amount'],
    [{ payAmount: '0.0.1212' }, 'Invalid amount'],
    [{ payAmount: '1', payBalance: '0' }, 'Insufficient balance'],
    [{ payAmount: '2', payBalance: '1.5' }, 'Insufficient balance'],
  ] satisfies Array<[Partial<SwapActionInput>, string]>)('blocks invalid form state %#', (overrides, label) => {
    expect(resolveSwapAction(readyInput(overrides))).toMatchObject({ kind: 'blocked', label, disabled: true });
  });

  it.each([
    [{ status: 'loading' } as const, 'Finding route'],
    [{ status: 'unavailable' } as const, 'No quote'],
    [{ status: 'launched' } as const, 'Launched'],
    [{ status: 'tradingUnavailable' } as const, 'Unavailable'],
    [{ status: 'rateLimited' } as const, 'Too many requests'],
    [{ status: 'error' } as const, 'Quote failed'],
  ])('maps quote state %# to a short blocked semantic action', (quote, label) => {
    expect(resolveSwapAction(readyInput({ quote }))).toMatchObject({
      kind: 'blocked',
      label,
      disabled: true,
    });
  });

  it.each([
    ['approving', 'approving'],
    ['approvalPending', 'approvalPending'],
    ['batchSubmitting', 'batchSubmitting'],
    ['swapSubmitting', 'swapSubmitting'],
  ] as const)('renders submit phase %s without consulting quote state', (submitAttemptPhase, kind) => {
    expect(resolveSwapAction(readyInput({
      quote: { status: 'error' },
      submitAttemptPhase,
    })).kind).toBe(kind);
  });

  it.each(['loading', 'unavailable', 'error'] as const)('does not enable a failed submit attempt while the replacement quote is %s', (status) => {
    for (const approval of [{ kind: 'satisfied' }, { kind: 'required', plan: approvalPlan(), refreshing: false }] as const) {
      expect(resolveSwapCtaModel({
        action: readyInput({ quote: { status }, submitAttemptPhase: 'failed' }),
        approval, allowanceFlowEnabled: true, gasSavingEnabled: false, submitIntent: 'swap',
      })).toMatchObject({ layout: 'single', action: { kind: 'blocked', disabled: true } });
    }
  });

  it('allows a manual retry once a replacement quote is ready', () => {
    expect(resolveSwapAction(readyInput({ submitAttemptPhase: 'failed' })))
      .toMatchObject({ kind: 'failed', disabled: false });
  });
});

describe('hasInsufficientSwapBalance', () => {
  it.each(['0', '0.0', '0.000000', '.0'])(
    'treats a formatted zero balance (%s) as insufficient for a positive amount',
    (balance) => {
      expect(hasInsufficientSwapBalance('0.0000001', balance)).toBe(true);
    },
  );

  it('allows an amount exactly equal to the resolved balance', () => {
    expect(hasInsufficientSwapBalance('1', '1.0000')).toBe(false);
  });

  it.each([undefined, '', '--'])(
    'does not mislabel an unavailable balance (%s) as insufficient',
    (balance) => {
      expect(hasInsufficientSwapBalance('1', balance)).toBe(false);
    },
  );
});

describe('deriveQuoteActionSnapshot', () => {
  it('keeps a refresh-time display estimate actionable', () => {
    expect(deriveQuoteActionSnapshot({
      status: 'previewLoading',
      hasPendingQuoteEstimate: true,
    })).toEqual({ status: 'ready', pending: true });
  });

  it('keeps transaction compatibility statuses out of the CTA model', () => {
    expect(deriveQuoteActionSnapshot({
      status: 'approvalPending',
      hasPendingQuoteEstimate: false,
    })).toEqual({ status: 'ready' });
  });

  it('keeps quote diagnostics out of the CTA snapshot', () => {
    expect(deriveQuoteActionSnapshot({
      status: 'quoteUnavailable',
      hasPendingQuoteEstimate: false,
      quoteBlockingMessage: 'Contract reverted with selector 0x3baf1d2a',
    })).toEqual({ status: 'unavailable' });

    expect(deriveQuoteActionSnapshot({
      status: 'error',
      hasPendingQuoteEstimate: false,
    })).toEqual({ status: 'error' });
  });
});

function approvalPlan(
  overrides: Partial<SwapApprovalPlan> = {},
): SwapApprovalPlan {
  return {
    kind: 'approve',
    strategy: 'direct',
    status: 'action-required',
    reason: 'insufficient',
    currentAllowance: 0n,
    requiredAmount: 100n,
    targetAmount: 100n,
    steps: [{ kind: 'approve', amount: 100n }],
    approvalAmounts: [100n],
    ...overrides,
  };
}

describe('resolveSwapCtaModel', () => {
  function ctaModel(
    plan: SwapApprovalPlan,
    overrides: Partial<Parameters<typeof resolveSwapCtaModel>[0]> = {},
  ) {
    return resolveSwapCtaModel({
      action: readyInput(),
      approval: { kind: 'required', plan, refreshing: false },
      allowanceFlowEnabled: true,
      gasSavingEnabled: false,
      ...overrides,
    });
  }

  it('keeps trade blocked until a direct approval plan is satisfied', () => {
    expect(ctaModel(approvalPlan())).toMatchObject({
      layout: 'approval',
      actions: {
      resetApproval: { kind: 'hidden' },
      approval: { kind: 'required', update: false },
      trade: { kind: 'blocked' },
      },
    });
  });

  it('requires reset before target approval for reset-to-zero tokens', () => {
    const plan = approvalPlan({
      strategy: 'reset-to-zero',
      currentAllowance: 10n,
      steps: [
        { kind: 'reset', amount: 0n },
        { kind: 'approve', amount: 100n },
      ],
      approvalAmounts: [0n, 100n],
    });
    expect(ctaModel(plan)).toMatchObject({
      layout: 'approval',
      actions: {
        resetApproval: { kind: 'required' },
        approval: { kind: 'blockedByReset' },
        trade: { kind: 'blocked' },
      },
    });
  });

  it('does not reserve a reset action when a reset-to-zero token currently needs only approval', () => {
    const plan = approvalPlan({
      strategy: 'reset-to-zero',
      currentAllowance: 0n,
      steps: [{ kind: 'approve', amount: 100n }],
      approvalAmounts: [100n],
    });
    expect(ctaModel(plan)).toMatchObject({
      layout: 'approval',
      actions: {
        resetApproval: { kind: 'hidden' },
        approval: { kind: 'required' },
        trade: { kind: 'blocked' },
      },
    });
  });

  it('uses the single trade action after the allowance plan is satisfied', () => {
    expect(resolveSwapCtaModel({
      action: readyInput(),
      approval: { kind: 'satisfied' },
      allowanceFlowEnabled: true,
      gasSavingEnabled: false,
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'submitIntent' },
    });
  });

  it('attributes a failed submit attempt to its explicit intent', () => {
    expect(ctaModel(approvalPlan(), {
      action: readyInput({ submitAttemptPhase: 'failed' }),
      submitIntent: 'approve',
    })).toMatchObject({
      layout: 'approval',
      actions: {
        approval: { kind: 'failed' },
        trade: { kind: 'blocked' },
      },
    });
  });

  it('keeps the approval layout mounted while the same decision refreshes', () => {
    const plan = approvalPlan();
    expect(ctaModel(plan, {
      approval: { kind: 'required', plan, refreshing: true },
    })).toMatchObject({
      layout: 'approval',
      actions: {
        approval: { kind: 'checking' },
        trade: { kind: 'blocked' },
      },
    });
  });

  it('keeps an ERC-20 trade blocked until its amount-specific approval decision is ready', () => {
    expect(resolveSwapCtaModel({
      action: readyInput({ allowanceReady: true }),
      approval: { kind: 'checking' },
      allowanceFlowEnabled: true,
      gasSavingEnabled: false,
    })).toMatchObject({
      layout: 'single',
      action: {
        kind: 'preparing',
        label: 'Preparing trade',
        disabled: true,
      },
    });
  });

  it('also waits for the approval decision before an atomic approval batch', () => {
    expect(resolveSwapCtaModel({
      action: readyInput({ allowanceReady: true }),
      approval: { kind: 'checking' },
      allowanceFlowEnabled: true,
      gasSavingEnabled: true,
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'preparing', disabled: true },
    });
  });

  it.each([true, false])('keeps a previously actionable trade clickable during quote/decision refresh (quote pending=%s)', (pending) => {
    const action = readyInput({ quote: { status: 'ready', pending }, allowanceReady: false });
    const input = { action, approval: { kind: 'refreshing-satisfied' as const }, allowanceFlowEnabled: true, gasSavingEnabled: false };
    expect(resolveSwapCtaModel(input)).toMatchObject({ layout: 'single', action: { kind: 'submitIntent', disabled: false } });
    expect(action.allowanceReady).toBe(false);
    expect(resolveSwapCtaModel({ ...input, action: { ...action, payBalance: '0' } })).toMatchObject({
      layout: 'single', action: { kind: 'blocked', reason: 'insufficientBalance' },
    });
    expect(resolveSwapCtaModel({ ...input, action: { ...action, protectionBlocked: true } })).toMatchObject({
      layout: 'single', action: { kind: 'blocked', reason: 'outputProtection' },
    });
    expect(resolveSwapCtaModel({ ...input, action: { ...action, submitAttemptPhase: 'waitingDependencies' } })).toMatchObject({
      layout: 'single', action: { kind: 'preparing', disabled: true },
    });
  });

  it.each([false, true])('keeps cached-route repricing silent with allowanceReady=%s', (allowanceReady) => {
    const quote = deriveQuoteActionSnapshot({ status: 'previewLoading', hasPendingQuoteEstimate: true });
    expect(resolveSwapCtaModel({
      action: readyInput({ quote, allowanceReady }),
      approval: { kind: 'checking' },
      allowanceFlowEnabled: true,
      gasSavingEnabled: false,
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'blocked', reason: 'quotePending', label: 'Swap', disabled: true },
    });
  });

  it('shows route searching only when there is no cached quote or estimate', () => {
    const quote = deriveQuoteActionSnapshot({ status: 'previewLoading', hasPendingQuoteEstimate: false });
    expect(resolveSwapCtaModel({
      action: readyInput({ quote, allowanceReady: false }),
      approval: { kind: 'checking' },
      allowanceFlowEnabled: true,
      gasSavingEnabled: false,
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'blocked', reason: 'quotePending', label: 'Finding route', disabled: true },
    });
  });

  it('still shows checking for an unresolved allowance after the quote arrives', () => {
    expect(resolveSwapCtaModel({
      action: readyInput({ allowanceReady: false }),
      approval: { kind: 'checking' },
      allowanceFlowEnabled: true,
      gasSavingEnabled: false,
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'blocked', reason: 'allowanceChecking', disabled: true },
    });
  });

  it('does not relabel a retained approval plan as a new allowance read during preparation', () => {
    const plan = approvalPlan();
    expect(ctaModel(plan, {
      action: readyInput({ allowanceReady: true }),
      approval: { kind: 'required', plan, refreshing: true },
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'preparing', label: 'Preparing trade', disabled: true },
    });
  });

  it('does not apply approval-decision gating to native input', () => {
    expect(resolveSwapCtaModel({
      action: readyInput({
        tokenIn: { ...token, address: '0x0000000000000000000000000000000000000000' },
      }),
      approval: { kind: 'checking' },
      allowanceFlowEnabled: true,
      gasSavingEnabled: false,
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'submitIntent' },
    });
  });

  it('keeps an on-chain approval pending state ahead of the allowance refresh label', () => {
    const plan = approvalPlan();
    expect(ctaModel(plan, {
      action: readyInput({ submitAttemptPhase: 'approvalPending' }),
      approval: { kind: 'required', plan, refreshing: true },
      submitIntent: 'approve',
    })).toMatchObject({
      layout: 'approval',
      actions: {
        approval: { kind: 'pending' },
        trade: { kind: 'blocked' },
      },
    });
  });

  it('shows trade preparation instead of checking approval after the receipt succeeds', () => {
    const plan = approvalPlan();
    expect(ctaModel(plan, {
      action: readyInput({ submitAttemptPhase: 'waitingDependencies' }),
      approval: { kind: 'required', plan, refreshing: true },
      submitIntent: 'approve',
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'preparing', label: 'Preparing trade' },
    });
  });

  it('does not let a failed approval follow-up remain masked as checking', () => {
    const plan = approvalPlan();
    expect(ctaModel(plan, {
      action: readyInput({ submitAttemptPhase: 'failed' }),
      approval: { kind: 'required', plan, refreshing: true },
      submitIntent: 'approve',
    })).toMatchObject({
      layout: 'approval',
      actions: {
        approval: { kind: 'failed' },
      },
    });
  });

  it('suppresses approval actions behind hard form gates', () => {
    expect(ctaModel(approvalPlan(), {
      action: readyInput({ payAmount: '' }),
    })).toMatchObject({
      layout: 'single',
      action: { kind: 'blocked', label: 'Enter amount' },
    });
  });
});
