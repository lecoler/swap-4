import type { SubmitStateInput } from './submit-state';
import { resolveSubmitState } from './submit-state';
import type { SubmitAttemptPhase } from './swap-submit-attempt';

export type SwapAction =
  | { kind: 'connectWallet'; label: string; disabled: false; warning: boolean }
  | { kind: 'blocked'; label: string; disabled: true; warning: boolean }
  | { kind: 'submitIntent'; label: string; disabled: false; warning: boolean }
  | { kind: 'preparing'; label: string; disabled: true; loading: true }
  | { kind: 'approve'; label: string; disabled: false }
  | { kind: 'confirmSwap'; label: string; disabled: false; warning: boolean }
  | { kind: 'approving' | 'approvalPending' | 'batchSubmitting' | 'swapSubmitting'; label: string; disabled: true; loading: true }
  | { kind: 'failed'; label: string; disabled: false };

export interface SwapActionInput extends SubmitStateInput {
  submitAttemptPhase: SubmitAttemptPhase;
  warning?: boolean;
}

function attemptAction(input: SwapActionInput): SwapAction | undefined {
  switch (input.submitAttemptPhase) {
    case 'waitingDependencies':
    case 'buildingTransaction':
      return { kind: 'preparing', label: input.text.finalLoading, disabled: true, loading: true };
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
  if (activeAttempt) return activeAttempt;

  // Readiness is background work. Once the form and display quote are usable, the
  // click represents submit intent and the controller waits for the existing work.
  const base = resolveSubmitState({
    ...input,
    balanceReady: undefined,
    allowanceReady: undefined,
    gasPriceReady: undefined,
    capabilityReady: undefined,
  });
  if (base.disabled) return { kind: 'blocked', label: base.text, disabled: true, warning: Boolean(input.warning) };
  const readinessPending = [
    input.balanceReady,
    input.allowanceReady,
    input.gasPriceReady,
    input.capabilityReady,
  ].some((value) => value === false);
  const hasSubmitIntentQuote = input.hasPendingQuoteEstimate
    || ['previewReady', 'previewLoading', 'approveReady', 'readyToSwap', 'batchReady', 'needApprove'].includes(input.status);
  if (readinessPending && !hasSubmitIntentQuote) {
    return { kind: 'blocked', label: input.text.routeSearching, disabled: true, warning: Boolean(input.warning) };
  }
  if (input.status === 'approveReady') return { kind: 'approve', label: input.text.approve, disabled: false };
  if (input.status === 'readyToSwap') {
    return { kind: 'confirmSwap', label: input.text.ready, disabled: false, warning: Boolean(input.warning) };
  }
  return { kind: 'submitIntent', label: base.text, disabled: false, warning: Boolean(input.warning) };
}
