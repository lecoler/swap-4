import type { Address } from '../trading/types';
import type { SwapApprovalMode } from './swap-approval-mode';

export interface SwapAllowanceContext {
  chainId: number;
  account: Address;
  token: Address;
  spender: Address;
  contextRevision?: string;
}

export type SwapAllowanceSnapshot =
  | (SwapAllowanceContext & {
      status: 'ready';
      allowance: bigint;
      revision: number;
      observedAt: number;
    })
  | (SwapAllowanceContext & {
      status: 'stale';
      revision: number;
      invalidatedAt: number;
    })
  | (SwapAllowanceContext & {
      status: 'unknown';
      revision: number;
      reason: 'missing' | 'read-failed';
    });

export interface SwapApprovalDecisionKey extends SwapAllowanceContext {
  sourceId: string;
  snapshotRevision: number;
  mode: SwapApprovalMode;
  requiredAmount: bigint;
}

export function normalizeSwapAllowanceContext(
  context: SwapAllowanceContext,
): SwapAllowanceContext {
  return {
    chainId: context.chainId,
    account: context.account.toLowerCase() as Address,
    token: context.token.toLowerCase() as Address,
    spender: context.spender.toLowerCase() as Address,
    contextRevision: context.contextRevision || '1',
  };
}

export function buildSwapAllowanceContextKey(context: SwapAllowanceContext): string {
  const normalized = normalizeSwapAllowanceContext(context);
  return [
    normalized.chainId,
    normalized.account,
    normalized.token,
    normalized.spender,
    normalized.contextRevision,
  ].join(':');
}

export function buildSwapApprovalDecisionKey(input: SwapApprovalDecisionKey): string {
  return [
    buildSwapAllowanceContextKey(input),
    input.sourceId,
    input.mode,
    input.requiredAmount.toString(),
    input.snapshotRevision,
  ].join(':');
}

export function buildSwapTradeContextKey(input: {
  approvalDecisionKey: string;
  tokenOut: Address;
  quoteSide: string;
  recipient: Address;
  slippageBps: number;
  executableKey: string;
  protectionSource?: string;
  protectionDigest?: string;
}): string {
  return [
    input.approvalDecisionKey,
    input.tokenOut.toLowerCase(),
    input.quoteSide,
    input.recipient.toLowerCase(),
    input.slippageBps,
    input.executableKey,
    input.protectionSource ?? '',
    input.protectionDigest ?? '',
  ].join(':');
}
