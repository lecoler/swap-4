import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type { QuoteResult } from '../../../quotes/quote-source';
import type { FinalQuote, Token, TxPayload } from '../../../routefi/types';
import type { AllowanceReadClient } from '../../../wallet/allowance';
import {
  buildSwapAllowanceContextKey,
  buildSwapApprovalDecisionKey,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshot,
} from '../../../wallet/swap-allowance-snapshot';
import { buildErc20ApprovalTransaction } from '../../../wallet/approval-transaction';
import { resolveSwapApprovalPlan, type SwapApprovalMode } from '../../../wallet/swap-approval-mode';
import { isUnifiedV7RawQuote, type UnifiedV7RawQuote } from '../../core/types';
import { BSC_UNIFIED_V7_PROFILE } from '../../chains/bsc/profile';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI } from './abi';

interface BuildUnifiedV7FinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  publicClient?: AllowanceReadClient;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
  approvalMode?: SwapApprovalMode;
}

function isNative(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

export function buildUnifiedV7SwapTx(
  raw: UnifiedV7RawQuote,
  inputToken: Token,
  recipient: `0x${string}`,
  userLimit?: bigint,
): TxPayload {
  if (raw.quoteSide === 'exactIn') {
    const amountIn = 'amountIn' in raw.request ? raw.request.amountIn : 0n;
    const minOut = userLimit ?? raw.executionPlan.userAmountOutMin;
    if (amountIn <= 0n || minOut <= 0n) throw new Error('UNIFIED_EXECUTION_BOUNDS_INVALID');
    return {
      to: raw.executor,
      data: encodeFunctionData({
        abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
        functionName: 'swapExactInputV7',
        args: [raw.request, raw.plan, recipient, minOut, BSC_UNIFIED_V7_PROFILE.attemptGasLimit],
      }),
      value: isNative(inputToken) ? amountIn.toString() : undefined,
    };
  }
  const maxAmountIn = userLimit ?? ('maxAmountIn' in raw.plan ? raw.plan.maxAmountIn : 0n);
  if (maxAmountIn <= 0n) throw new Error('UNIFIED_EXECUTION_BOUNDS_INVALID');
  return {
    to: raw.executor,
    data: encodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
      functionName: 'swapExactOutputV7',
      args: [raw.request, raw.plan, recipient, maxAmountIn, BSC_UNIFIED_V7_PROFILE.attemptGasLimit],
    }),
    value: isNative(inputToken) ? maxAmountIn.toString() : undefined,
  };
}

async function allowance(input: {
  chainId: number;
  token: Token;
  owner: `0x${string}`;
  spender: `0x${string}`;
  client?: AllowanceReadClient;
  mode: 'refresh-if-needed' | 'cache-only' | 'force';
}) {
  const context = { chainId: input.chainId, token: input.token.address, account: input.owner, spender: input.spender };
  if (isNative(input.token)) return { ...context, status: 'ready' as const, allowance: 0n, revision: 0, observedAt: Date.now() };
  if (input.mode === 'cache-only') {
    const snapshot = getSwapAllowanceSnapshot(context);
    if (snapshot.status !== 'ready') throw new Error('UNIFIED_ALLOWANCE_NOT_READY');
    return snapshot;
  }
  return (input.mode === 'force' ? refreshSwapAllowanceSnapshot : ensureSwapAllowanceSnapshot)({
    ...context,
    client: input.client,
  });
}

export async function buildUnifiedV7FinalQuote(
  options: BuildUnifiedV7FinalQuoteOptions,
): Promise<FinalQuote> {
  if (!isUnifiedV7RawQuote(options.quote.raw) || options.chainId !== 56) {
    throw new Error('UNIFIED_V7_QUOTE_REQUIRED');
  }
  const raw = options.quote.raw;
  const requiredAmount = raw.quoteSide === 'exactIn'
    ? ('amountIn' in raw.request ? raw.request.amountIn : 0n)
    : ('maxAmountIn' in raw.plan ? raw.plan.maxAmountIn : 0n);
  if (requiredAmount <= 0n) throw new Error('UNIFIED_REQUIRED_INPUT_INVALID');
  const snapshot = await allowance({
    chainId: options.chainId,
    token: options.inputToken,
    owner: options.account,
    spender: raw.approvalSpender,
    client: options.publicClient,
    mode: options.allowanceMode ?? 'refresh-if-needed',
  });
  if (snapshot.status !== 'ready') throw new Error('UNIFIED_ALLOWANCE_NOT_READY');
  const mode = options.approvalMode ?? 'unlimited';
  const approvalPlan = resolveSwapApprovalPlan({
    chainId: options.chainId,
    token: options.inputToken.address,
    currentAllowance: snapshot.allowance,
    requiredAmount,
    mode,
  });
  const approveTxs = approvalPlan.approvalAmounts.map((amount) => (
    buildErc20ApprovalTransaction(options.inputToken.address, raw.approvalSpender, amount)
  ));
  const allowanceContext = {
    chainId: options.chainId,
    account: options.account,
    token: options.inputToken.address,
    spender: raw.approvalSpender,
  };
  return {
    finalQuoteId: `unified-v7-${raw.profileRevision}-${options.quote.requestKey}-${raw.executionPlan.planHash}`,
    needApprove: approveTxs.length > 0,
    approval: isNative(options.inputToken) ? undefined : {
      token: options.inputToken.address,
      spender: raw.approvalSpender,
      requiredAmount,
      mode,
      snapshotRevision: snapshot.revision,
      decision: {
        plan: approvalPlan,
        allowanceContextKey: buildSwapAllowanceContextKey(allowanceContext),
        approvalDecisionKey: buildSwapApprovalDecisionKey({
          ...allowanceContext,
          sourceId: 'unified-v7',
          snapshotRevision: snapshot.revision,
          mode,
          requiredAmount,
        }),
      },
    },
    approveTxs: approveTxs.length ? approveTxs : undefined,
    approveTx: approveTxs[0],
    swapTx: buildUnifiedV7SwapTx(raw, options.inputToken, options.recipient ?? options.account),
  };
}
