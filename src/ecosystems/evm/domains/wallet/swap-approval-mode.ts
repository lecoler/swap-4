import { ZERO_ADDRESS } from '../../config/chains';
import type { UserPreferences } from '../../../../shared/preferences/user-preferences';
import { readUserPreferences, setUserPreference } from '../../../../shared/preferences/user-preferences';
import type { Address } from '../trading/types';
import { MAX_UINT256_APPROVAL } from './approval';
import {
  getErc20ApprovalStrategy,
  resolveErc20ApprovalAmounts,
  type Erc20ApprovalStrategy,
} from './approval-policy';

export type SwapApprovalMode = 'exact' | 'unlimited';

export interface SwapApprovalStepDecision {
  kind: 'reset' | 'approve';
  amount: bigint;
}

export interface SwapApprovalPlan {
  /** Compatibility discriminator for existing submission code. */
  kind: 'none' | 'approve';
  strategy: Erc20ApprovalStrategy;
  status: 'satisfied' | 'action-required';
  reason?: 'insufficient' | 'exceeds-precision-range';
  currentAllowance: bigint;
  requiredAmount: bigint;
  targetAmount: bigint;
  steps: readonly SwapApprovalStepDecision[];
  /** Compatibility projection; execution payloads are built from semantic steps. */
  approvalAmounts: readonly bigint[];
}

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'> & Partial<ReadStorage>;

function resolveStorage(storage?: ReadStorage): ReadStorage | undefined {
  if (storage) return storage;
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

export function readSwapApprovalMode(storage?: ReadStorage): SwapApprovalMode {
  const stored = readUserPreferences(resolveStorage(storage)).swap.approvalMode;
  return stored === 'exact' ? 'exact' : 'unlimited';
}

export function writeSwapApprovalMode(mode: SwapApprovalMode, storage?: WriteStorage): void {
  setUserPreference('swap', 'approvalMode', mode, storage);
}

export function preciseApprovalUpperBound(requiredAmount: bigint): bigint {
  if (requiredAmount <= 0n) return 0n;
  const margin = requiredAmount / 10n;
  return requiredAmount > MAX_UINT256_APPROVAL - margin
    ? MAX_UINT256_APPROVAL
    : requiredAmount + margin;
}

export function resolveSwapApprovalPlan(input: {
  chainId: number;
  token: Address;
  currentAllowance: bigint;
  requiredAmount: bigint;
  mode: SwapApprovalMode;
}): SwapApprovalPlan {
  const strategy = getErc20ApprovalStrategy(input.chainId, input.token);
  if (input.requiredAmount <= 0n || input.token.toLowerCase() === ZERO_ADDRESS) {
    return {
      kind: 'none',
      strategy,
      status: 'satisfied',
      currentAllowance: input.currentAllowance,
      requiredAmount: input.requiredAmount,
      targetAmount: 0n,
      steps: [],
      approvalAmounts: [],
    };
  }

  const upperBound = preciseApprovalUpperBound(input.requiredAmount);
  const insufficient = input.currentAllowance < input.requiredAmount;
  const excessive = input.mode === 'exact' && input.currentAllowance > upperBound;
  const satisfiedTarget = input.mode === 'unlimited'
    ? MAX_UINT256_APPROVAL
    : input.requiredAmount;
  if (!insufficient && !excessive) {
    return {
      kind: 'none',
      strategy,
      status: 'satisfied',
      currentAllowance: input.currentAllowance,
      requiredAmount: input.requiredAmount,
      targetAmount: satisfiedTarget,
      steps: [],
      approvalAmounts: [],
    };
  }

  const targetAmount = input.mode === 'unlimited'
    ? MAX_UINT256_APPROVAL
    : input.requiredAmount;
  const approvalAmounts = resolveErc20ApprovalAmounts({
    chainId: input.chainId,
    token: input.token,
    currentAllowance: input.currentAllowance,
    requiredAmount: input.requiredAmount,
    targetAmount,
    force: excessive,
  });
  if (!approvalAmounts.length) {
    return {
      kind: 'none',
      strategy,
      status: 'satisfied',
      currentAllowance: input.currentAllowance,
      requiredAmount: input.requiredAmount,
      targetAmount,
      steps: [],
      approvalAmounts: [],
    };
  }
  const steps = approvalAmounts.map((amount, index): SwapApprovalStepDecision => ({
    kind: strategy === 'reset-to-zero' && index === 0 && amount === 0n ? 'reset' : 'approve',
    amount,
  }));
  return {
    kind: 'approve',
    strategy,
    status: 'action-required',
    targetAmount,
    reason: insufficient ? 'insufficient' : 'exceeds-precision-range',
    currentAllowance: input.currentAllowance,
    requiredAmount: input.requiredAmount,
    steps,
    approvalAmounts,
  };
}

export function normalizeSwapApprovalMode(
  value: UserPreferences['swap']['approvalMode'],
): SwapApprovalMode {
  return value === 'exact' ? 'exact' : 'unlimited';
}
