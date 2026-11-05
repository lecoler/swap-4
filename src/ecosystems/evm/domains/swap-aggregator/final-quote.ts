import { encodeFunctionData, type Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { getQuoteCacheTtlMs } from '../../config/quote-lifetime';
import type { BuildTradeInput } from '../trading/trade-adapter';
import type { FinalQuote, TxPayload } from '../trading/types';
import { buildErc20ApprovalTransaction } from '../wallet/approval-transaction';
import { buildSwapAllowanceContextKey, buildSwapApprovalDecisionKey, ensureSwapAllowanceSnapshot, getSwapAllowanceSnapshot, refreshSwapAllowanceSnapshot } from '../wallet/swap-allowance-snapshot';
import { resolveSwapApprovalPlan } from '../wallet/swap-approval-mode';
import { EXECUTOR_ABI } from './abi/SwapExecutor';
import { aggregatorSwapRequest } from './quote-source';
import { AggregatorClient, planStructure, stableHash } from './client';
import { applyTransferObservations } from './transfer-observations';
import { failedLegScope, hasBlockedPlan, FailedLegRecoveryError } from './failed-legs';
import { AGGREGATOR_SOURCE_ID, isAggregatorQuote, type RawAggregatorQuote } from './types';
import { assertAdapterConfig } from './adapter-config';

export function aggregatorSwapTx(raw: RawAggregatorQuote, recipient: Address = raw.request.recipient): TxPayload {
  assertAdapterConfig(raw.deployment.chainId);
  const eo = raw.context.quoteSide === 'exactOut';
  if (raw.request.amount <= 0n || raw.request.limit <= 0n) throw new Error('AGGREGATOR_EXECUTION_BOUNDS_INVALID');
  return {
    to: raw.deployment.contracts.SwapExecutor,
    data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: eo ? 'swapExactOutput' : 'swapExactInput', args: [{ ...raw.request, recipient }] }),
    value: raw.request.tokenIn === ZERO_ADDRESS ? (eo ? raw.request.limit : raw.request.amount).toString() : undefined,
  };
}

export async function buildAggregatorFinalQuote(input: BuildTradeInput): Promise<FinalQuote> {
  assertAdapterConfig(input.chainId);
  if (input.quote.sourceId !== AGGREGATOR_SOURCE_ID || !isAggregatorQuote(input.quote.raw)) throw new Error('AGGREGATOR_QUOTE_REQUIRED');
  let raw = input.quote.raw;
  if (!raw.serverQuote && hasBlockedPlan(raw.request.plan, failedLegScope(raw))) throw new FailedLegRecoveryError(raw);
  if (input.chainId !== raw.deployment.chainId || input.inputToken.chainId !== input.chainId || input.outputToken.chainId !== input.chainId
    || input.inputToken.address.toLowerCase() !== raw.request.tokenIn.toLowerCase() || input.outputToken.address.toLowerCase() !== raw.request.tokenOut.toLowerCase()
    || input.account.toLowerCase() !== raw.context.account?.toLowerCase()) throw new Error('AGGREGATOR_QUOTE_CONTEXT_CHANGED');
  if (Date.now() - raw.createdAt > getQuoteCacheTtlMs(input.chainId)) throw new Error('AGGREGATOR_QUOTE_EXPIRED');
  if (input.baseSlippageBps !== undefined) {
    const context = { ...raw.context, slippageBps: input.baseSlippageBps };
    raw = { ...raw, context, request: aggregatorSwapRequest(context, raw.quote, raw.request.recipient) };
  }
  const recipient = input.recipient ?? input.account;
  if (recipient.toLowerCase() !== raw.request.recipient.toLowerCase()) throw new Error('AGGREGATOR_QUOTE_CONTEXT_CHANGED');
  if (input.quote.presentation?.recipientPolicy === 'payer' && recipient.toLowerCase() !== input.account.toLowerCase()) throw new Error('AGGREGATOR_RECIPIENT_INVALID');
  if (raw.context.quoteSide === 'exactOut' && stableHash(applyTransferObservations(raw.request.plan, {
    deployment: raw.deployment, account: input.account, recipient, amount: raw.request.amount,
  })) !== stableHash(raw.request.plan)) throw new Error('AGGREGATOR_QUOTE_CONTEXT_CHANGED');
  if (recipient === ZERO_ADDRESS || recipient.toLowerCase() === raw.deployment.contracts.SwapExecutor.toLowerCase()) throw new Error('AGGREGATOR_RECIPIENT_INVALID');
  if (raw.context.quoteSide === 'exactOut' && input.purpose === 'submission') {
    // Frozen executors consume explicit per-segment quantities. Refresh them
    // together, retaining the user's original maximum (never add slippage again).
    const quote = await new AggregatorClient(raw.deployment).requote(raw.request.plan, raw.request.amount, true,
      { account: input.account, context: raw.quoteContext });
    if (quote.amountIn <= 0n || quote.amountIn > raw.request.limit || quote.amountOut !== raw.request.amount
      || stableHash(planStructure(quote.plan)) !== stableHash(planStructure(raw.request.plan))) {
      throw new Error('AGGREGATOR_QUOTE_CONTEXT_CHANGED');
    }
    raw = { ...raw, quote, request: { ...raw.request, plan: quote.plan } };
  }
  const requiredAmount = raw.context.quoteSide === 'exactOut' ? raw.request.limit : raw.request.amount;
  const native = raw.request.tokenIn === ZERO_ADDRESS;
  const spender = raw.approvalSpender ?? raw.deployment.contracts.SwapExecutor;
  const context = { chainId: input.chainId, token: input.inputToken.address, account: input.account, spender };
  const snapshot = native ? { status: 'ready' as const, allowance: 0n, revision: 0 }
    : input.allowanceMode === 'cache-only' ? getSwapAllowanceSnapshot(context)
      : await (input.allowanceMode === 'force' ? refreshSwapAllowanceSnapshot : ensureSwapAllowanceSnapshot)({ ...context, client: input.publicClient });
  if (snapshot.status !== 'ready') throw new Error('AGGREGATOR_ALLOWANCE_NOT_READY');
  const approvalPlan = resolveSwapApprovalPlan({ chainId: input.chainId, token: input.inputToken.address,
    currentAllowance: snapshot.allowance, requiredAmount, mode: input.approvalMode });
  const approveTxs = approvalPlan.approvalAmounts.map((amount) => buildErc20ApprovalTransaction(input.inputToken.address, spender, amount));
  return {
    finalQuoteId: `${AGGREGATOR_SOURCE_ID}:${raw.deployment.revision}:${input.quote.requestKey}:${stableHash(raw.request)}`,
    needApprove: approveTxs.length > 0,
    approval: native ? undefined : {
      token: input.inputToken.address, spender, requiredAmount, mode: input.approvalMode, snapshotRevision: snapshot.revision,
      decision: { plan: approvalPlan, allowanceContextKey: buildSwapAllowanceContextKey(context),
        approvalDecisionKey: buildSwapApprovalDecisionKey({ ...context, sourceId: AGGREGATOR_SOURCE_ID, snapshotRevision: snapshot.revision, mode: input.approvalMode, requiredAmount }) },
    },
    approveTxs: approveTxs.length ? approveTxs : undefined, approveTx: approveTxs[0], swapTx: aggregatorSwapTx(raw, recipient),
  };
}
