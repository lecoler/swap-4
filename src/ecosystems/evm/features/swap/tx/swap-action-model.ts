import type { Token } from '../../../domains/routefi/types';
import type { SubmitAttemptPhase } from './swap-submit-attempt';
import type { SwapSubmitIntent } from './swap-submit-attempt';
import type { SwapApprovalPlan } from '../../../domains/wallet/swap-approval-mode';

export type QuoteActionStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'launched'
  | 'tradingUnavailable'
  | 'rateLimited'
  | 'error';

export interface QuoteActionSnapshot {
  status: QuoteActionStatus;
  message?: string;
}

export interface SwapActionText {
  submit: string;
  preparing: string;
  batchSubmitting: string;
  approve: string;
  approving: string;
  approvalPending: string;
  ready: string;
  swapSubmitting: string;
  selectToken: string;
  inputAmount: string;
  invalidAmount: string;
  invalidRecipient: string;
  insufficientBalance: string;
  connectWallet: string;
  routeSearching: string;
  quoteUnavailable: string;
  launched: string;
  tradingUnavailable: string;
  rateLimited: string;
  error: string;
}

export type SwapAction =
  | { kind: 'connectWallet'; label: string; disabled: false; warning: boolean }
  | { kind: 'blocked'; label: string; disabled: true; warning: boolean }
  | { kind: 'submitIntent'; label: string; disabled: false; warning: boolean }
  | { kind: 'preparing'; label: string; disabled: true; loading: true }
  | { kind: 'approve'; label: string; disabled: false }
  | { kind: 'confirmSwap'; label: string; disabled: false; warning: boolean }
  | { kind: 'approving' | 'approvalPending' | 'batchSubmitting' | 'swapSubmitting'; label: string; disabled: true; loading: true }
  | { kind: 'failed'; label: string; disabled: false };

export interface SwapActionInput {
  quote: QuoteActionSnapshot;
  submitAttemptPhase: SubmitAttemptPhase;
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  payBalance?: string;
  /** `0` means the wallet is connected on another network. */
  walletConnected?: boolean | 0;
  balanceReady?: boolean;
  allowanceReady?: boolean;
  gasPriceReady?: boolean;
  capabilityReady?: boolean;
  recipientReady?: boolean;
  text: SwapActionText;
  warning?: boolean;
}

type ParsedAmount = { whole: string; fraction: string };

function parsePositiveDecimal(value: string): ParsedAmount | 'empty' | 'invalid' {
  const trimmed = value.trim();
  if (!trimmed) return 'empty';
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) return 'invalid';
  const [rawWhole = '0', rawFraction = ''] = trimmed.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '') || '0';
  const fraction = rawFraction.replace(/0+$/, '');
  if (whole === '0' && !fraction) return 'empty';
  return { whole, fraction };
}

function isGreaterDecimal(left: ParsedAmount, right: ParsedAmount): boolean {
  if (left.whole.length !== right.whole.length) return left.whole.length > right.whole.length;
  if (left.whole !== right.whole) return left.whole > right.whole;
  const maxFractionLength = Math.max(left.fraction.length, right.fraction.length);
  return left.fraction.padEnd(maxFractionLength, '0') > right.fraction.padEnd(maxFractionLength, '0');
}

export function hasInsufficientSwapBalance(amount: string, balance: string | undefined): boolean {
  if (balance === undefined) return false;
  const parsedAmount = parsePositiveDecimal(amount);
  const parsedBalance = parsePositiveDecimal(balance);
  if (
    parsedAmount === 'empty'
    || parsedAmount === 'invalid'
    || parsedBalance === 'empty'
    || parsedBalance === 'invalid'
  ) return false;
  return isGreaterDecimal(parsedAmount, parsedBalance);
}

function attemptAction(input: SwapActionInput): SwapAction | undefined {
  switch (input.submitAttemptPhase) {
    case 'waitingDependencies':
    case 'buildingTransaction':
      return { kind: 'preparing', label: input.text.preparing, disabled: true, loading: true };
    case 'approveReady':
      return { kind: 'approve', label: input.text.approve, disabled: false };
    case 'approving':
      return { kind: 'approving', label: input.text.approving, disabled: true, loading: true };
    case 'approvalPending':
      return { kind: 'approvalPending', label: input.text.approvalPending, disabled: true, loading: true };
    case 'swapReady':
      return { kind: 'confirmSwap', label: input.text.ready, disabled: false, warning: Boolean(input.warning) };
    case 'batchSubmitting':
      return { kind: 'batchSubmitting', label: input.text.batchSubmitting, disabled: true, loading: true };
    case 'swapSubmitting':
      return { kind: 'swapSubmitting', label: input.text.swapSubmitting, disabled: true, loading: true };
    case 'failed':
      return { kind: 'failed', label: input.text.submit, disabled: false };
    default:
      return undefined;
  }
}

export function resolveSwapAction(input: SwapActionInput): SwapAction {
  if (input.walletConnected === false) {
    return { kind: 'connectWallet', label: input.text.connectWallet, disabled: false, warning: Boolean(input.warning) };
  }

  const activeAttempt = attemptAction(input);
  const executionOwnsAction = [
    'buildingTransaction',
    'approving',
    'approvalPending',
    'batchSubmitting',
    'swapSubmitting',
  ].includes(input.submitAttemptPhase);
  if (activeAttempt && executionOwnsAction) return activeAttempt;

  const blocked = (label: string): SwapAction => ({
    kind: 'blocked',
    label,
    disabled: true,
    warning: Boolean(input.warning),
  });
  if (!input.tokenIn || !input.tokenOut) return blocked(input.text.selectToken);

  const amount = parsePositiveDecimal(input.payAmount);
  if (amount === 'invalid') return blocked(input.text.invalidAmount);
  if (amount === 'empty') return blocked(input.text.inputAmount);
  if (input.recipientReady === false) return blocked(input.text.invalidRecipient);
  if (hasInsufficientSwapBalance(input.payAmount, input.payBalance)) return blocked(input.text.insufficientBalance);
  if (activeAttempt) return activeAttempt;

  switch (input.quote.status) {
    case 'loading':
    case 'idle':
      return blocked(input.text.routeSearching);
    case 'unavailable':
      return blocked(input.quote.message || input.text.quoteUnavailable);
    case 'launched':
      return blocked(input.text.launched);
    case 'tradingUnavailable':
      return blocked(input.text.tradingUnavailable);
    case 'rateLimited':
      return blocked(input.quote.message || input.text.rateLimited);
    case 'error':
      return blocked(input.quote.message || input.text.error);
    default:
      break;
  }

  // Readiness is background work. Once the form and display quote are usable, the
  // click represents submit intent and the controller waits for the existing work.
  // Allowance is the exception: the trade action stays disabled until its current
  // snapshot has resolved whether an approval step is required.
  if (input.allowanceReady === false) return blocked(input.text.submit);
  const readinessPending = [
    input.balanceReady,
    input.gasPriceReady,
    input.capabilityReady,
  ].some((value) => value === false);
  if (readinessPending && input.quote.status !== 'ready') return blocked(input.text.routeSearching);
  return { kind: 'submitIntent', label: input.text.submit, disabled: false, warning: Boolean(input.warning) };
}

export type ResetApprovalAction =
  | { kind: 'hidden' }
  | { kind: 'checking' }
  | { kind: 'notRequired' }
  | { kind: 'required' }
  | { kind: 'submitting' }
  | { kind: 'pending' }
  | { kind: 'completed' }
  | { kind: 'failed' };

export type ApprovalAction =
  | { kind: 'checking' }
  | { kind: 'blockedByReset' }
  | { kind: 'required'; update: boolean }
  | { kind: 'submitting' }
  | { kind: 'pending' }
  | { kind: 'approved' }
  | { kind: 'failed' };

export type TradeAction =
  | { kind: 'blocked'; base: SwapAction }
  | { kind: 'ready'; base: SwapAction }
  | { kind: 'preparing' }
  | { kind: 'submitting' }
  | { kind: 'failed' };

export interface SeparatedSwapActions {
  resetApproval: ResetApprovalAction;
  approval: ApprovalAction;
  trade: TradeAction;
}

export function resolveSeparatedSwapActions(input: {
  plan?: SwapApprovalPlan;
  baseAction: SwapAction;
  allowanceReady: boolean;
  submitAttemptPhase: SubmitAttemptPhase;
  submitIntent?: SwapSubmitIntent;
}): SeparatedSwapActions {
  const resetHidden = input.plan?.steps[0]?.kind !== 'reset'
    && input.submitIntent !== 'resetApproval';
  const checking: SeparatedSwapActions = {
    resetApproval: resetHidden ? { kind: 'hidden' } : { kind: 'checking' },
    approval: { kind: 'checking' },
    trade: { kind: 'blocked', base: input.baseAction },
  };
  if (!input.allowanceReady || !input.plan) return checking;

  const intent = input.submitIntent;
  const phase = input.submitAttemptPhase;
  if (phase === 'failed') {
    const requiresReset = input.plan.steps[0]?.kind === 'reset';
    const satisfied = input.plan.status === 'satisfied';
    return {
      resetApproval: resetHidden
        ? { kind: 'hidden' }
        : intent === 'resetApproval'
          ? { kind: 'failed' }
          : input.plan.currentAllowance === 0n || !requiresReset
            ? { kind: 'notRequired' }
            : { kind: 'required' },
      approval: intent === 'approve'
        ? { kind: 'failed' }
        : satisfied
          ? { kind: 'approved' }
          : requiresReset
            ? { kind: 'blockedByReset' }
            : { kind: 'required', update: input.plan.reason === 'exceeds-precision-range' },
      trade: intent === 'swap'
        ? { kind: 'failed' }
        : satisfied
          ? { kind: 'ready', base: input.baseAction }
          : { kind: 'blocked', base: input.baseAction },
    };
  }
  const intentBusy = phase !== 'idle' && phase !== 'approveReady' && phase !== 'swapReady';
  if (intentBusy) {
    const activeKind = phase === 'approvalPending' ? 'pending' : 'submitting';
    return {
      resetApproval: resetHidden
        ? { kind: 'hidden' }
        : intent === 'resetApproval'
          ? { kind: activeKind }
          : input.plan.currentAllowance === 0n
            ? { kind: 'notRequired' }
            : { kind: 'required' },
      approval: intent === 'approve'
        ? { kind: activeKind }
        : input.plan.steps[0]?.kind === 'reset'
          ? { kind: 'blockedByReset' }
          : input.plan.status === 'satisfied'
            ? { kind: 'approved' }
            : { kind: 'required', update: input.plan.reason === 'exceeds-precision-range' },
      trade: intent === 'swap'
        ? { kind: phase === 'swapSubmitting' ? 'submitting' : 'preparing' }
        : { kind: 'blocked', base: input.baseAction },
    };
  }

  const requiresReset = input.plan.steps[0]?.kind === 'reset';
  const satisfied = input.plan.status === 'satisfied';
  return {
    resetApproval: resetHidden
      ? { kind: 'hidden' }
      : input.plan.currentAllowance === 0n
        ? { kind: 'notRequired' }
        : requiresReset
          ? { kind: 'required' }
          : { kind: 'notRequired' },
    approval: satisfied
      ? { kind: 'approved' }
      : requiresReset
        ? { kind: 'blockedByReset' }
        : { kind: 'required', update: input.plan.reason === 'exceeds-precision-range' },
    trade: satisfied
      ? { kind: 'ready', base: input.baseAction }
      : { kind: 'blocked', base: input.baseAction },
  };
}
