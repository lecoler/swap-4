import { ZERO_ADDRESS } from '../../../config/chains';
import type { SwapApprovalPlan } from '../../../domains/wallet/swap-approval-mode';
import {
  resolveSwapAction,
  type SwapAction,
  type SwapActionInput,
} from './swap-action-model';
import type {
  SubmitAttemptPhase,
  SwapSubmitIntent,
} from './swap-submit-attempt';

export type SwapApprovalUiState =
  | { kind: 'not-applicable' }
  | { kind: 'checking' }
  | { kind: 'satisfied' }
  /** 最近可交易；当前金额的授权决策仍由提交控制器重新确认。 */
  | { kind: 'refreshing-satisfied' }
  | {
      kind: 'required';
      plan: SwapApprovalPlan;
      refreshing: boolean;
    };

export type ResetApprovalAction =
  | { kind: 'hidden' }
  | { kind: 'checking' }
  | { kind: 'notRequired' }
  | { kind: 'required' }
  | { kind: 'submitting' }
  | { kind: 'pending' }
  | { kind: 'failed' };

export type ApprovalAction =
  | { kind: 'checking' }
  | { kind: 'blockedByReset' }
  | { kind: 'required'; update: boolean }
  | { kind: 'submitting' }
  | { kind: 'pending' }
  | { kind: 'failed' };

export type TradeAction =
  | { kind: 'blocked'; base: SwapAction }
  | { kind: 'preparing' }
  | { kind: 'submitting' }
  | { kind: 'failed' };

export interface SeparatedSwapActions {
  resetApproval: ResetApprovalAction;
  approval: ApprovalAction;
  trade: TradeAction;
}

export type SwapCtaModel =
  | {
      layout: 'single';
      action: SwapAction;
    }
  | {
      layout: 'approval';
      plan: SwapApprovalPlan;
      baseAction: SwapAction;
      actions: SeparatedSwapActions;
    };

function resolveSeparatedSwapActions(input: {
  plan: SwapApprovalPlan;
  refreshing: boolean;
  baseAction: SwapAction;
  submitAttemptPhase: SubmitAttemptPhase;
  submitIntent?: SwapSubmitIntent;
}): SeparatedSwapActions {
  const requiresReset = input.plan.steps[0]?.kind === 'reset';
  const resetHidden = !requiresReset && input.submitIntent !== 'resetApproval';
  const checking: SeparatedSwapActions = {
    resetApproval: resetHidden ? { kind: 'hidden' } : { kind: 'checking' },
    approval: { kind: 'checking' },
    trade: { kind: 'blocked', base: input.baseAction },
  };

  const intent = input.submitIntent;
  const phase = input.submitAttemptPhase;
  const approvalTransactionActive = phase === 'approving'
    || phase === 'approvalPending';
  if (phase === 'failed') {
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
        : requiresReset
          ? { kind: 'blockedByReset' }
          : { kind: 'required', update: input.plan.reason === 'exceeds-precision-range' },
      trade: intent === 'swap'
        ? { kind: 'failed' }
        : { kind: 'blocked', base: input.baseAction },
    };
  }

  if (input.refreshing && !approvalTransactionActive) return checking;

  if (phase !== 'idle') {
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
        : requiresReset
          ? { kind: 'blockedByReset' }
          : { kind: 'required', update: input.plan.reason === 'exceeds-precision-range' },
      trade: intent === 'swap'
        ? { kind: phase === 'swapSubmitting' ? 'submitting' : 'preparing' }
        : { kind: 'blocked', base: input.baseAction },
    };
  }

  return {
    resetApproval: resetHidden
      ? { kind: 'hidden' }
      : input.plan.currentAllowance === 0n
        ? { kind: 'notRequired' }
        : { kind: 'required' },
    approval: requiresReset
      ? { kind: 'blockedByReset' }
      : { kind: 'required', update: input.plan.reason === 'exceeds-precision-range' },
    trade: { kind: 'blocked', base: input.baseAction },
  };
}

export function resolveSwapCtaModel(input: {
  action: SwapActionInput;
  approval: SwapApprovalUiState;
  allowanceFlowEnabled: boolean;
  gasSavingEnabled: boolean;
  submitIntent?: SwapSubmitIntent;
}): SwapCtaModel {
  const baseAction = resolveSwapAction(input.approval.kind === 'refreshing-satisfied'
    ? { ...input.action, allowanceReady: undefined }
    : input.action);
  const approvalIntentActive = input.submitIntent === 'resetApproval'
    || input.submitIntent === 'approve';
  const postApprovalReadinessActive = approvalIntentActive
    && input.action.submitAttemptPhase === 'waitingDependencies'
    && input.approval.kind === 'required'
    && input.approval.refreshing;
  if (postApprovalReadinessActive) {
    return { layout: 'single', action: baseAction };
  }
  const approvalApplicable = Boolean(
    input.action.tokenIn
    && input.action.tokenIn.address.toLowerCase() !== ZERO_ADDRESS
    && input.allowanceFlowEnabled,
  );
  const independentApproval = approvalApplicable && !input.gasSavingEnabled;
  const formAllowsApproval = baseAction.kind !== 'connectWallet'
    && (baseAction.kind !== 'blocked' || baseAction.reason === 'allowanceChecking')
    && baseAction.kind !== 'batchSubmitting'
    && baseAction.kind !== 'swapSubmitting'
    && (baseAction.kind !== 'preparing' || approvalIntentActive)
    && (baseAction.kind !== 'failed' || approvalIntentActive);

  if (
    approvalApplicable
    && (input.approval.kind === 'checking'
      || (input.approval.kind === 'required' && input.approval.refreshing && input.action.allowanceReady === true))
    && baseAction.kind === 'submitIntent'
  ) {
    // A quote refresh can temporarily remove its spender/decision without reading
    // allowance again. Once allowance is known, final calldata and tax simulation
    // are trade preparation; keep the action disabled until that decision settles.
    if (!input.action.quote.pending && input.action.allowanceReady === true) {
      return {
        layout: 'single',
        action: { kind: 'preparing', label: input.action.text.preparing, disabled: true, loading: true },
      };
    }
    return {
      layout: 'single',
      action: {
        kind: 'blocked',
        reason: input.action.quote.pending ? 'quotePending' : 'allowanceChecking',
        label: input.action.quote.pending ? input.action.text.submit : input.action.text.allowanceChecking,
        disabled: true,
        warning: baseAction.warning,
      },
    };
  }

  if (
    independentApproval
    && formAllowsApproval
    && input.approval.kind === 'required'
  ) {
    return {
      layout: 'approval',
      plan: input.approval.plan,
      baseAction,
      actions: resolveSeparatedSwapActions({
        plan: input.approval.plan,
        refreshing: input.approval.refreshing,
        baseAction,
        submitAttemptPhase: input.action.submitAttemptPhase,
        submitIntent: input.submitIntent,
      }),
    };
  }

  return { layout: 'single', action: baseAction };
}
