import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import { t } from '../../../../../shared/i18n';
import type { QuoteResult } from '../../quotes/quote-source';
import type { FinalQuote, Token, TxPayload } from '../types';
import { ERC20_ABI, SWAP_EXECUTOR_ABI } from './abi';
import type { QuoteParams, RouteFiOnchainRawQuote, RouteFiOnchainRoute } from './types';
import { MAX_UINT256_APPROVAL } from '../../wallet/approval';
import { readErc20Allowance, type AllowanceReadClient } from '../../wallet/allowance';
import { ensureAllowanceReady } from '../../wallet/allowance-readiness';
import { resolveRouteFiSubmissionBounds } from './submit-policy';

interface BuildRouteFiOnchainFinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  publicClient?: AllowanceReadClient;
  now?: () => number;
  executionMode?: RouteFiExecutionMode;
  baseSlippageBps?: number;
}

export type RouteFiExecutionMode = 'fixed-route' | 'fast-swap';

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
  executionMode: RouteFiExecutionMode,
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

  if (executionMode === 'fast-swap') {
    // Mode B 不传 route，由 SwapExecutor 在交易内重新寻找当前最优路线。
    return {
      to: raw.config.contracts.swapExecutor,
      data: encodeFunctionData({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapBestExactInput',
        args: [raw.params, bounds.amountOutMin, recipient, deadline],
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
): Promise<bigint> {
  if (isNativeToken(token)) return 0n;
  if (!publicClient) {
    return ensureAllowanceReady({
      chainId,
      token: token.address,
      owner,
      spender,
    });
  }
  return readErc20Allowance({
    chainId,
    token: token.address,
    owner,
    spender,
    client: publicClient,
  });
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
  });
  const allowance = await readAllowance(options.chainId, options.inputToken, options.account, spender, options.publicClient);
  // BNB 不走 ERC20 allowance；ERC20 只在当前授权不足时触发 approve，实际授权给 uint256.max。
  const needApprove = !isNativeToken(options.inputToken) && allowance < bounds.requiredInput;
  const deadline = getDeadline(raw, options.now ?? Date.now);
  const executionMode = options.executionMode ?? 'fixed-route';

  return {
    finalQuoteId: `onchain-${executionMode}-${options.quote.requestKey}`,
    needApprove,
    approveTx: needApprove ? buildApproveTx(options.inputToken, spender, MAX_UINT256_APPROVAL) : undefined,
    swapTx: buildSwapTx(raw, options.inputToken, recipient, deadline, executionMode, bounds),
    expiresAt: new Date(Number(deadline) * 1000).toISOString(),
  };
}
