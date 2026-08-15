import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../../../config/swap-transaction-policy';
import type { QuoteResult } from '../../quote-source';
import type { FinalQuote, Token } from '../../../routefi/types';
import {
  buildSwapAllowanceContextKey,
  buildSwapApprovalDecisionKey,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshot,
} from '../../../wallet/swap-allowance-snapshot';
import { buildErc20ApprovalTransaction } from '../../../wallet/approval-transaction';
import { resolveSwapApprovalPlan, type SwapApprovalMode } from '../../../wallet/swap-approval-mode';
import { computeExactInputAmountOutMin } from '../../exact-input-min-receive';
import { loadBscInternalAggregatorProfile } from './bsc-internal-aggregator-config';
import { BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI } from './bsc-internal-aggregator-executor-abi';
import { validateBscInternalAggregatorRoute } from './bsc-internal-aggregator-route';
import { isBscInternalAggregatorRawQuote } from './bsc-internal-aggregator-types';
import { reprojectBscInternalAggregatorProtection } from './bsc-internal-aggregator-protection';
import { resolveBscInternalAggregatorApprovalSpender } from './bsc-internal-aggregator-intent';

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function isNative(token: Token): boolean {
  return sameAddress(token.address, ZERO_ADDRESS);
}

export async function buildBscInternalAggregatorFinalQuote(input: {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  effectiveSlippageBps?: number;
  approvalMode?: SwapApprovalMode;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
  now?: () => number;
}): Promise<FinalQuote> {
  const raw = input.quote.raw;
  if (!isBscInternalAggregatorRawQuote(raw)) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_QUOTE_REQUIRED');
  }
  const profile = await loadBscInternalAggregatorProfile(input.chainId);
  const recipient = input.recipient ?? input.account;
  const slippageBps = input.effectiveSlippageBps ?? raw.effectiveSlippageBps;
  const now = input.now ?? Date.now;
  const approvalSpender = profile?.enabled
    ? resolveBscInternalAggregatorApprovalSpender({
        profile,
        kind: raw.kind,
        direction: raw.intent.direction,
      })
    : undefined;
  if (
    !profile?.enabled
    || input.chainId !== 56
    || input.inputToken.chainId !== 56
    || input.outputToken.chainId !== 56
    || input.quote.sourceId !== raw.kind
    || !sameAddress(input.inputToken.address, raw.selectedInputToken)
    || !sameAddress(input.outputToken.address, raw.selectedOutputToken)
    || !sameAddress(recipient, input.account)
    || !sameAddress(raw.recipient ?? '', input.account)
    || raw.nativeIn !== isNative(input.inputToken)
    || raw.nativeOut !== isNative(input.outputToken)
    || raw.intent.direction !== (raw.match.isSell ? 'sell' : 'buy')
    || raw.params.amountIn <= 0n
    || raw.params.amountOut !== 0n
    || !sameAddress(raw.params.tokenIn, raw.quoteParamTokenIn)
    || !sameAddress(raw.params.tokenOut, raw.quoteParamTokenOut)
    || raw.quote.amountIn !== raw.params.amountIn
    || raw.quote.amountOut <= 0n
    || raw.effectiveSlippageBps !== slippageBps
    || now() - raw.quotedAt > 30_000
    || profile.configVersion !== raw.configVersion
    || !sameAddress(profile.contracts.quoteEngine, raw.quoteEngine)
    || !sameAddress(profile.contracts.swapExecutor, raw.swapExecutor)
    || !approvalSpender
    || !sameAddress(approvalSpender, raw.approvalSpender)
    || !sameAddress(raw.intent.approvalSpenderAddress, raw.approvalSpender)
    || !sameAddress(profile.contracts.internalMarketAdapter, raw.adapter)
    || profile.venues[raw.kind].venueKey.toLowerCase() !== raw.venueKey.toLowerCase()
    || raw.capabilityRevision !== raw.intent.capabilityRevision
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_EXECUTION_IDENTITY_CHANGED');
  validateBscInternalAggregatorRoute(raw.route, raw.intent, raw.route.routeHash);
  validateBscInternalAggregatorRoute(raw.quote.route, raw.intent, raw.route.routeHash);
  const userMinOut = computeExactInputAmountOutMin(raw.quote.amountOut, slippageBps);
  const protection = reprojectBscInternalAggregatorProtection({
    amountOut: raw.quote.amountOut,
    effectiveSlippageBps: slippageBps,
    executableIdentity: raw.executionIdentityBase,
  });
  if (
    userMinOut !== raw.previewAmountOutMin
    || protection.amountOutMin !== raw.previewAmountOutMin
    || protection.protectionIdentity !== raw.executableIdentity
  ) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_PROTECTION_CHANGED');
  }

  const allowanceContext = {
    chainId: 56,
    token: input.inputToken.address,
    account: input.account,
    spender: raw.approvalSpender,
  } as const;
  const allowanceSnapshot = isNative(input.inputToken)
    ? { ...allowanceContext, status: 'ready' as const, allowance: 0n, revision: 0, observedAt: now() }
    : input.allowanceMode === 'cache-only'
      ? getSwapAllowanceSnapshot(allowanceContext)
      : await (input.allowanceMode === 'force'
          ? refreshSwapAllowanceSnapshot(allowanceContext)
          : ensureSwapAllowanceSnapshot(allowanceContext));
  if (allowanceSnapshot.status !== 'ready') {
    throw new Error('BSC_INTERNAL_AGGREGATOR_ALLOWANCE_NOT_READY');
  }
  const approvalMode = input.approvalMode ?? 'unlimited';
  const approvalPlan = resolveSwapApprovalPlan({
    chainId: 56,
    token: input.inputToken.address,
    currentAllowance: allowanceSnapshot.allowance,
    requiredAmount: raw.params.amountIn,
    mode: approvalMode,
  });
  const approveTxs = approvalPlan.approvalAmounts.map((amount) => (
    buildErc20ApprovalTransaction(input.inputToken.address, raw.approvalSpender, amount)
  ));
  const deadline = BigInt(
    Math.floor(now() / 1_000) + EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
  );
  const allowanceContextKey = buildSwapAllowanceContextKey(allowanceContext);
  const needApprove = approveTxs.length > 0;
  return {
    finalQuoteId: `bsc-internal-aggregator-${raw.kind}-${input.quote.requestKey}-${raw.route.routeHash}`,
    needApprove,
    approval: isNative(input.inputToken) ? undefined : {
      token: input.inputToken.address,
      spender: raw.approvalSpender,
      requiredAmount: raw.params.amountIn,
      mode: approvalMode,
      snapshotRevision: allowanceSnapshot.revision,
      decision: {
        plan: approvalPlan,
        allowanceContextKey,
        approvalDecisionKey: buildSwapApprovalDecisionKey({
          ...allowanceContext,
          sourceId: raw.kind,
          snapshotRevision: allowanceSnapshot.revision,
          mode: approvalMode,
          requiredAmount: raw.params.amountIn,
        }),
      },
    },
    approveTxs: needApprove ? approveTxs : undefined,
    approveTx: approveTxs[0],
    swapTx: {
      to: raw.swapExecutor,
      data: encodeFunctionData({
        abi: BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI,
        functionName: 'swapExactInputWithRoute',
        args: [raw.params, raw.route, userMinOut, input.account, deadline],
      }),
      value: raw.nativeIn ? raw.params.amountIn.toString() : undefined,
    },
    expiresAt: new Date(Number(deadline) * 1_000).toISOString(),
  };
}
