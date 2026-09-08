import { useRef } from 'preact/hooks';
import type { SwapApprovalPlan } from '../../../domains/wallet/swap-approval-mode';
import type { SwapApprovalUiState } from '../tx/swap-cta-model';

interface ApprovalUiSnapshot {
  contextKey: string;
  plan?: SwapApprovalPlan;
}

export function useSwapApprovalUiState(
  contextKey: string,
  plan: SwapApprovalPlan | undefined,
  allowanceReady: boolean,
  needApprove?: boolean,
): SwapApprovalUiState {
  const lastDecision = useRef<ApprovalUiSnapshot>();

  if (!contextKey) {
    lastDecision.current = undefined;
    return { kind: 'not-applicable' };
  }

  if (plan?.status === 'action-required') {
    lastDecision.current = {
      contextKey,
      plan,
    };
    return {
      kind: 'required',
      plan,
      refreshing: !allowanceReady,
    };
  }

  if (plan?.status === 'satisfied' || needApprove === false) {
    lastDecision.current = { contextKey };
    return { kind: 'satisfied' };
  }

  const previous = lastDecision.current;
  if (previous?.contextKey === contextKey) {
    if (!previous.plan) return { kind: 'refreshing-satisfied' };
    return {
      kind: 'required',
      plan: previous.plan,
      refreshing: true,
    };
  }

  lastDecision.current = undefined;
  return { kind: 'checking' };
}
