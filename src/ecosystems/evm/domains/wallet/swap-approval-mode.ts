import { ZERO_ADDRESS } from '../../config/chains';
import type { UserPreferences } from '../../../../shared/preferences/user-preferences';
import { readUserPreferences, setUserPreference } from '../../../../shared/preferences/user-preferences';
import type { Address } from '../routefi/types';
import { MAX_UINT256_APPROVAL } from './approval';
import { resolveErc20ApprovalAmounts } from './approval-policy';

export type SwapApprovalMode = 'exact' | 'unlimited';

export type SwapApprovalPlan =
  | { kind: 'none'; approvalAmounts: readonly [] }
  | {
      kind: 'approve';
      targetAmount: bigint;
      approvalAmounts: readonly [bigint, ...bigint[]];
      reason: 'insufficient' | 'exceeds-precision-range';
    };

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'> & Partial<ReadStorage>;

function resolveStorage(storage?: ReadStorage): ReadStorage | undefined {
  if (storage) return storage;
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

export function readSwapApprovalMode(storage?: ReadStorage): SwapApprovalMode {
  const stored = readUserPreferences(resolveStorage(storage)).swap.approvalMode;
  return stored === 'unlimited' ? 'unlimited' : 'exact';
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
  if (input.requiredAmount <= 0n || input.token.toLowerCase() === ZERO_ADDRESS) {
    return { kind: 'none', approvalAmounts: [] };
  }

  const upperBound = preciseApprovalUpperBound(input.requiredAmount);
  const insufficient = input.currentAllowance < input.requiredAmount;
  const excessive = input.mode === 'exact' && input.currentAllowance > upperBound;
  if (!insufficient && !excessive) return { kind: 'none', approvalAmounts: [] };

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
  if (!approvalAmounts.length) return { kind: 'none', approvalAmounts: [] };
  return {
    kind: 'approve',
    targetAmount,
    approvalAmounts: approvalAmounts as [bigint, ...bigint[]],
    reason: insufficient ? 'insufficient' : 'exceeds-precision-range',
  };
}

export function normalizeSwapApprovalMode(
  value: UserPreferences['swap']['approvalMode'],
): SwapApprovalMode {
  return value === 'unlimited' ? 'unlimited' : 'exact';
}
