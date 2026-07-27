import { useRef } from 'preact/hooks';
import type { SwapApprovalPlan } from '../../../domains/wallet/swap-approval-mode';
import type { SwapApprovalUiState } from '../tx/swap-cta-model';

interface RequiredApprovalSnapshot {
  contextKey: string;
  plan: SwapApprovalPlan;
}

export function useSwapApprovalUiState(
  contextKey: string,
  plan: SwapApprovalPlan | undefined,
  allowanceReady: boolean,
): SwapApprovalUiState {
  const lastRequired = useRef<RequiredApprovalSnapshot>();

  if (!contextKey) {
    lastRequired.current = undefined;
    return { kind: 'not-applicable' };
  }

  if (plan?.status === 'action-required') {
    lastRequired.current = {
      contextKey,
      plan,
    };
    return {
      kind: 'required',
      plan,
      refreshing: !allowanceReady,
    };
  }

  if (plan?.status === 'satisfied') {
    lastRequired.current = undefined;
    return { kind: 'satisfied' };
  }

  const previous = lastRequired.current;
  if (previous?.contextKey === contextKey) {
    return {
      kind: 'required',
      plan: previous.plan,
      refreshing: true,
    };
  }

  lastRequired.current = undefined;
  return { kind: 'checking' };
}
