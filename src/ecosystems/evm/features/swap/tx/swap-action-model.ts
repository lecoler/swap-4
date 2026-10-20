import type { Token } from '../../../domains/trading/types';
import type { SubmitAttemptPhase } from './swap-submit-attempt';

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
  /** A display estimate is available, but the current amount still needs a quote. */
  pending?: boolean;
}

/** Bitmask: 1 = high slippage, 2 = high price impact, 3 = both. */
export type SwapCtaWarningReason = 0 | 1 | 2 | 3;

export interface SwapActionText {
  submit: string;
  preparing: string;
  batchSubmitting: string;
  approving: string;
  approvalPending: string;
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
  allowanceChecking: string;
}

export type SwapBlockReason =
  | 'selectToken'
  | 'invalidAmount'
  | 'inputAmount'
  | 'invalidRecipient'
  | 'insufficientBalance'
  | 'quotePending'
  | 'quoteUnavailable'
  | 'launched'
  | 'tradingUnavailable'
  | 'rateLimited'
  | 'quoteError'
  | 'allowanceChecking'
  | 'outputProtection';

export type SwapAction =
  | { kind: 'connectWallet'; label: string; disabled: false; warning: boolean }
  | { kind: 'blocked'; reason: SwapBlockReason; label: string; disabled: true; warning: boolean }
  | { kind: 'submitIntent'; label: string; disabled: false; warning: boolean }
  | { kind: 'preparing'; label: string; disabled: true; loading: true }
  | { kind: 'approving' | 'approvalPending' | 'batchSubmitting' | 'swapSubmitting'; label: string; disabled: true; loading: true }
  | { kind: 'failed'; label: string; disabled: false };

export interface SwapActionInput {
  quote: QuoteActionSnapshot;
  submitAttemptPhase: SubmitAttemptPhase;
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  invalidInput?: boolean;
  payBalance?: string;
  /** `0` means the wallet is connected on another network. */
  walletConnected?: boolean | 0;
  balanceReady?: boolean;
  allowanceReady?: boolean;
  gasPriceReady?: boolean;
  capabilityReady?: boolean;
  recipientReady?: boolean;
  protectionBlocked?: boolean;
  text: SwapActionText;
  warning?: SwapCtaWarningReason;
}

type ParsedAmount = { whole: string; fraction: string };

function parseDecimal(value: string): ParsedAmount | 'empty' | 'invalid' {
  const trimmed = value.trim();
  if (!trimmed) return 'empty';
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) return 'invalid';
  const [rawWhole = '0', rawFraction = ''] = trimmed.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '') || '0';
  const fraction = rawFraction.replace(/0+$/, '');
  return { whole, fraction };
}

function parsePositiveDecimal(value: string): ParsedAmount | 'empty' | 'invalid' {
  const parsed = parseDecimal(value);
  if (parsed === 'empty' || parsed === 'invalid') return parsed;
  return parsed.whole === '0' && !parsed.fraction ? 'empty' : parsed;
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
  // Zero is a resolved balance, not an empty/loading state. Keep the positive-only
  // parser for user input, but accept non-negative zero for the wallet balance.
  const parsedBalance = parseDecimal(balance);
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
    case 'approving':
      return { kind: 'approving', label: input.text.approving, disabled: true, loading: true };
    case 'approvalPending':
      return { kind: 'approvalPending', label: input.text.approvalPending, disabled: true, loading: true };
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

  const blocked = (reason: SwapBlockReason, label: string): SwapAction => ({
    kind: 'blocked',
    reason,
    label,
    disabled: true,
    warning: Boolean(input.warning),
  });
  if (!input.tokenIn || !input.tokenOut) return blocked('selectToken', input.text.selectToken);
  if (input.invalidInput) return blocked('invalidAmount', input.text.invalidAmount);

  const amount = parsePositiveDecimal(input.payAmount);
  if (amount === 'invalid') return blocked('invalidAmount', input.text.invalidAmount);
  if (amount === 'empty') return blocked('inputAmount', input.text.inputAmount);
  if (input.recipientReady === false) return blocked('invalidRecipient', input.text.invalidRecipient);
  if (hasInsufficientSwapBalance(input.payAmount, input.payBalance)) {
    return blocked('insufficientBalance', input.text.insufficientBalance);
  }
  if (input.protectionBlocked) {
    return blocked('outputProtection', input.text.tradingUnavailable);
  }
  if (activeAttempt && input.submitAttemptPhase !== 'failed') return activeAttempt;

  switch (input.quote.status) {
    case 'loading':
    case 'idle':
      return blocked('quotePending', input.text.routeSearching);
    case 'unavailable':
      return blocked('quoteUnavailable', input.text.quoteUnavailable);
    case 'launched':
      return blocked('launched', input.text.launched);
    case 'tradingUnavailable':
      return blocked('tradingUnavailable', input.text.tradingUnavailable);
    case 'rateLimited':
      return blocked('rateLimited', input.text.rateLimited);
    case 'error':
      return blocked('quoteError', input.text.error);
    default:
      break;
  }

  if (activeAttempt) return activeAttempt;

  if (input.allowanceReady === false) {
    // Keep the cached quote's trade label while its route is repriced for the new
    // amount. This display estimate still cannot authorize or execute a trade.
    if (input.quote.pending) return blocked('quotePending', input.text.submit);
    return blocked('allowanceChecking', input.text.allowanceChecking);
  }

  // Readiness is background work. Once the form and display quote are usable, the
  // click represents submit intent and the controller waits for balance, capability
  // and gas work before it can build or send any transaction. Allowance is excluded:
  // its decision controls the CTA layout and must resolve before the button is enabled.
  const readinessPending = [
    input.balanceReady,
    input.allowanceReady,
    input.gasPriceReady,
    input.capabilityReady,
  ].some((value) => value === false);
  if (readinessPending && input.quote.status !== 'ready') {
    return blocked('quotePending', input.text.routeSearching);
  }
  return { kind: 'submitIntent', label: input.text.submit, disabled: false, warning: Boolean(input.warning) };
}
