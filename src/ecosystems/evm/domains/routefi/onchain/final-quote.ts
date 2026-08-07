import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import { t } from '../../../../../shared/i18n';
import type { QuoteResult } from '../../quotes/quote-source';
import type { FinalQuote, Token, TxPayload } from '../types';
import { ERC20_ABI, SWAP_EXECUTOR_ABI } from './abi';
import type { QuoteParams, RouteFiOnchainRawQuote, RouteFiOnchainRoute } from './types';
import type { AllowanceReadClient } from '../../wallet/allowance';
import {
  buildSwapAllowanceContextKey,
  buildSwapApprovalDecisionKey,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshot,
} from '../../wallet/swap-allowance-snapshot';
import { resolveSwapApprovalPlan, type SwapApprovalMode } from '../../wallet/swap-approval-mode';
import { resolveRouteFiSubmissionBounds } from './submit-policy';

interface BuildRouteFiOnchainFinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  publicClient?: AllowanceReadClient;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
  approvalMode?: SwapApprovalMode;
  now?: () => number;
  baseSlippageBps?: number;
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function isRouteFiOnchainRawQuote(value: unknown): value is RouteFiOnchainRawQuote {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<RouteFiOnchainRawQuote>;
  return Boolean(raw.config?.enabled && raw.params && raw.quote?.route && Array.isArray(raw.quote.route.legs));
}

function isExactOutput(params: QuoteParams): boolean {
  return params.amountIn === 0n && params.amountOut > 0n;
}

function getDeadline(raw: RouteFiOnchainRawQuote, now: () => number): bigint {
  return BigInt(Math.floor(now() / 1000) + raw.config.defaultDeadlineSeconds);
}

function buildApproveTx(token: Token, spender: `0x${string}`, amount: bigint): TxPayload {
  return {
    to: token.address,
    data: encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [spender, amount],
    }),
  };
}

function buildSwapTx(
  raw: RouteFiOnchainRawQuote,
  inputToken: Token,
  recipient: `0x${string}`,
  deadline: bigint,
  bounds: { amountOutMin: bigint; maxAmountIn: bigint; requiredInput: bigint },
): TxPayload {
  const nativeValue = isNativeToken(inputToken) ? bounds.requiredInput.toString() : undefined;
  if (isExactOutput(raw.params)) {
    return {
      to: raw.config.contracts.swapExecutor,
      data: encodeFunctionData({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactOutputWithRoute',
        args: [raw.params, raw.quote.route, raw.params.amountOut, bounds.maxAmountIn, recipient, deadline],
      }),
      value: nativeValue,
    };
  }

  return {
    to: raw.config.contracts.swapExecutor,
    data: encodeFunctionData({
      abi: SWAP_EXECUTOR_ABI,
      functionName: 'swapExactInputWithRoute',
      args: [raw.params, raw.quote.route, bounds.amountOutMin, recipient, deadline],
    }),
    value: nativeValue,
  };
}

async function readAllowance(
  chainId: number,
  token: Token,
  owner: `0x${string}`,
  spender: `0x${string}`,
  publicClient?: AllowanceReadClient,
  mode: 'refresh-if-needed' | 'cache-only' | 'force' = 'refresh-if-needed',
): Promise<ReturnType<typeof getSwapAllowanceSnapshot>> {
  const context = { chainId, token: token.address, account: owner, spender };
  if (isNativeToken(token)) {
    return {
      ...context,
      status: 'ready',
      allowance: 0n,
      revision: 0,
      observedAt: Date.now(),
    };
  }
  if (mode === 'cache-only') {
    const snapshot = getSwapAllowanceSnapshot(context);
    if (snapshot.status !== 'ready') throw new Error('ROUTEFI_ALLOWANCE_NOT_READY');
    return snapshot;
  }
  const read = mode === 'force' ? refreshSwapAllowanceSnapshot : ensureSwapAllowanceSnapshot;
  return read({ ...context, client: publicClient });
}

function assertHasRoute(route: RouteFiOnchainRoute): void {
  if (!route.legs.length) throw new Error('NO_ROUTE');
}

export async function buildRouteFiOnchainFinalQuote(options: BuildRouteFiOnchainFinalQuoteOptions): Promise<FinalQuote> {
  const raw = options.quote.raw;
  if (!isRouteFiOnchainRawQuote(raw)) throw new Error(t('This quote source does not support the current trade.'));
  assertHasRoute(raw.quote.route);

  const recipient = options.recipient ?? options.account;
  const spender = raw.config.contracts.swapExecutor;
  const bounds = resolveRouteFiSubmissionBounds({
    params: raw.params,
    quote: raw.quote,
    baseSlippageBps: options.baseSlippageBps,
    exactOutputCompatibility: raw.exactOutputCompatibility,
  });
  const allowanceSnapshot = await readAllowance(
    options.chainId,
    options.inputToken,
    options.account,
    spender,
    options.publicClient,
    options.allowanceMode,
  );
  if (allowanceSnapshot.status !== 'ready') throw new Error('ROUTEFI_ALLOWANCE_NOT_READY');
  const approvalPlan = resolveSwapApprovalPlan({
    chainId: options.chainId,
    token: options.inputToken.address,
    currentAllowance: allowanceSnapshot.allowance,
    requiredAmount: bounds.requiredInput,
    mode: options.approvalMode ?? 'unlimited',
  });
  const approvalAmounts = approvalPlan.approvalAmounts;
  const approveTxs = approvalAmounts.map((amount) => (
    buildApproveTx(options.inputToken, spender, amount)
  ));
  const needApprove = approveTxs.length > 0;
  const deadline = getDeadline(raw, options.now ?? Date.now);
  const allowanceContext = {
    chainId: options.chainId,
    account: options.account,
    token: options.inputToken.address,
    spender,
  };
  const allowanceContextKey = buildSwapAllowanceContextKey(allowanceContext);

  return {
    finalQuoteId: `onchain-fixed-route-${options.quote.requestKey}`,
    needApprove,
    approval: isNativeToken(options.inputToken) ? undefined : {
      token: options.inputToken.address,
      spender,
      requiredAmount: bounds.requiredInput,
      mode: options.approvalMode ?? 'unlimited',
      snapshotRevision: allowanceSnapshot.revision,
      decision: {
        plan: approvalPlan,
        allowanceContextKey,
        approvalDecisionKey: buildSwapApprovalDecisionKey({
          ...allowanceContext,
          sourceId: 'routefi',
          snapshotRevision: allowanceSnapshot.revision,
          mode: options.approvalMode ?? 'unlimited',
          requiredAmount: bounds.requiredInput,
        }),
      },
    },
    approveTxs: needApprove ? approveTxs : undefined,
    approveTx: approveTxs[0],
    swapTx: buildSwapTx(raw, options.inputToken, recipient, deadline, bounds),
    expiresAt: new Date(Number(deadline) * 1000).toISOString(),
  };
}
