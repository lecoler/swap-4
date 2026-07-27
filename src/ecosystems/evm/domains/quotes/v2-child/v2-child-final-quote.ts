import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import { loadEvmChainFeatureProfiles } from '../../../config/chain-feature-profiles';
import type { QuoteResult } from '../quote-source';
import { ERC20_ABI } from '../../routefi/onchain/abi';
import type { FinalQuote, Token, TxPayload } from '../../routefi/types';
import type { AllowanceReadClient } from '../../wallet/allowance';
import {
  buildSwapAllowanceContextKey,
  buildSwapApprovalDecisionKey,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshot,
} from '../../wallet/swap-allowance-snapshot';
import {
  resolveSwapApprovalPlan,
  type SwapApprovalMode,
} from '../../wallet/swap-approval-mode';
import { V2_ROUTER_SWAP_ABI } from './v2-routing-abi';
import { isV2ChildRawQuote } from './v2-child-types';

interface BuildV2ChildFinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  publicClient?: AllowanceReadClient;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
  approvalMode?: SwapApprovalMode;
  now?: () => number;
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function buildApproveTx(
  token: Token,
  spender: `0x${string}`,
  amount: bigint,
): TxPayload {
  return {
    to: token.address,
    data: encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [spender, amount],
    }),
  };
}

function buildSwapTx(input: {
  method: number;
  router: `0x${string}`;
  amountIn: bigint;
  amountOut: bigint;
  amountOutMin: bigint;
  amountInMax: bigint;
  path: `0x${string}`[];
  recipient: `0x${string}`;
  deadline: bigint;
  value: bigint;
}): TxPayload {
  const common = {
    abi: V2_ROUTER_SWAP_ABI,
    address: input.router,
  } as const;
  let data: `0x${string}`;
  if (input.method === 1) {
    data = encodeFunctionData({
      ...common,
      functionName: 'swapExactETHForTokensSupportingFeeOnTransferTokens',
      args: [input.amountOutMin, input.path, input.recipient, input.deadline],
    });
  } else if (input.method === 2) {
    data = encodeFunctionData({
      ...common,
      functionName: 'swapExactTokensForETHSupportingFeeOnTransferTokens',
      args: [
        input.amountIn,
        input.amountOutMin,
        input.path,
        input.recipient,
        input.deadline,
      ],
    });
  } else if (input.method === 3) {
    data = encodeFunctionData({
      ...common,
      functionName: 'swapExactTokensForTokensSupportingFeeOnTransferTokens',
      args: [
        input.amountIn,
        input.amountOutMin,
        input.path,
        input.recipient,
        input.deadline,
      ],
    });
  } else if (input.method === 4) {
    data = encodeFunctionData({
      ...common,
      functionName: 'swapETHForExactTokens',
      args: [input.amountOut, input.path, input.recipient, input.deadline],
    });
  } else if (input.method === 5) {
    data = encodeFunctionData({
      ...common,
      functionName: 'swapTokensForExactETH',
      args: [
        input.amountOut,
        input.amountInMax,
        input.path,
        input.recipient,
        input.deadline,
      ],
    });
  } else if (input.method === 6) {
    data = encodeFunctionData({
      ...common,
      functionName: 'swapTokensForExactTokens',
      args: [
        input.amountOut,
        input.amountInMax,
        input.path,
        input.recipient,
        input.deadline,
      ],
    });
  } else {
    throw new Error('V2_ROUTING_UNKNOWN_SWAP_METHOD');
  }
  return {
    to: input.router,
    data,
    value: input.value > 0n ? input.value.toString() : undefined,
  };
}

export async function buildV2ChildFinalQuote(
  options: BuildV2ChildFinalQuoteOptions,
): Promise<FinalQuote> {
  const raw = options.quote.raw;
  if (!isV2ChildRawQuote(raw)) throw new Error('V2_ROUTING_INVALID_QUOTE');
  const profiles = await loadEvmChainFeatureProfiles(options.chainId, [
    'handlerProfile',
    'routeFi',
  ]);
  const handler = profiles.handlerProfile?.v2RoutingHandler;
  if (
    !handler
    || handler.status !== 'deployed'
    || handler.address.toLowerCase() !== raw.handlerAddress.toLowerCase()
    || handler.abiVersion !== raw.abiVersion
  ) {
    throw new Error('V2_ROUTING_CONFIGURATION_CHANGED');
  }
  const deadlineSeconds = profiles.routeFi?.defaultDeadlineSeconds;
  if (!deadlineSeconds) throw new Error('V2_ROUTING_DEADLINE_UNAVAILABLE');

  const spender = raw.routerAddress;
  const requiredAmount = raw.quoteKind === 0
    ? raw.swap.amountIn
    : raw.swap.amountInMax;
  const nativeInput = isNativeToken(options.inputToken);
  const allowanceContext = {
    chainId: options.chainId,
    account: options.account,
    token: options.inputToken.address,
    spender,
  };
  const allowanceSnapshot = nativeInput
    ? {
        ...allowanceContext,
        status: 'ready' as const,
        allowance: 0n,
        revision: 0,
        observedAt: Date.now(),
      }
    : options.allowanceMode === 'cache-only'
      ? getSwapAllowanceSnapshot(allowanceContext)
      : await (
          options.allowanceMode === 'force'
            ? refreshSwapAllowanceSnapshot
            : ensureSwapAllowanceSnapshot
        )({
          ...allowanceContext,
          client: options.publicClient,
        });
  if (allowanceSnapshot.status !== 'ready') {
    throw new Error('V2_ROUTING_ALLOWANCE_NOT_READY');
  }

  const approvalMode = options.approvalMode ?? 'unlimited';
  const approvalPlan = resolveSwapApprovalPlan({
    chainId: options.chainId,
    token: options.inputToken.address,
    currentAllowance: allowanceSnapshot.allowance,
    requiredAmount,
    mode: approvalMode,
  });
  const approveTxs = nativeInput
    ? []
    : approvalPlan.approvalAmounts.map((amount) =>
        buildApproveTx(options.inputToken, spender, amount));
  const deadline = BigInt(
    Math.floor((options.now ?? Date.now)() / 1_000) + deadlineSeconds,
  );
  const allowanceContextKey = buildSwapAllowanceContextKey(allowanceContext);

  return {
    finalQuoteId: `v2-child-${options.quote.requestKey}`,
    needApprove: approveTxs.length > 0,
    approval: nativeInput
      ? undefined
      : {
          token: options.inputToken.address,
          spender,
          requiredAmount,
          mode: approvalMode,
          snapshotRevision: allowanceSnapshot.revision,
          decision: {
            plan: approvalPlan,
            allowanceContextKey,
            approvalDecisionKey: buildSwapApprovalDecisionKey({
              ...allowanceContext,
              sourceId: 'evm-v2-child',
              snapshotRevision: allowanceSnapshot.revision,
              mode: approvalMode,
              requiredAmount,
            }),
          },
        },
    approveTxs: approveTxs.length ? approveTxs : undefined,
    approveTx: approveTxs[0],
    swapTx: buildSwapTx({
      ...raw.swap,
      router: raw.routerAddress,
      recipient: options.recipient ?? options.account,
      deadline,
    }),
    expiresAt: new Date(Number(deadline) * 1_000).toISOString(),
  };
}
