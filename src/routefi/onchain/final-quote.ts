import { encodeFunctionData } from 'viem';
import { getChain, toViemChain, ZERO_ADDRESS } from '../../config/chains';
import { t } from '../../i18n';
import type { QuoteResult } from '../../quotes/quote-source';
import type { FinalQuote, Token, TxPayload } from '../types';
import { ERC20_ABI, SWAP_EXECUTOR_ABI } from './abi';
import type { QuoteParams, RouteFiOnchainRawQuote, RouteFiOnchainRoute } from './types';
import { MAX_UINT256_APPROVAL } from '../../wallet/approval';

interface RouteFiOnchainReadClient {
  readContract(request: {
    address: `0x${string}`;
    abi: typeof ERC20_ABI;
    functionName: 'allowance';
    args: readonly [`0x${string}`, `0x${string}`];
  }): Promise<bigint>;
}

interface BuildRouteFiOnchainFinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  publicClient?: RouteFiOnchainReadClient;
  now?: () => number;
  executionMode?: RouteFiExecutionMode;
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

function getRequiredInput(raw: RouteFiOnchainRawQuote): bigint {
  return isExactOutput(raw.params) ? raw.quote.maxAmountIn : raw.params.amountIn;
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
): TxPayload {
  const nativeValue = isNativeToken(inputToken) ? getRequiredInput(raw).toString() : undefined;
  if (isExactOutput(raw.params)) {
    return {
      to: raw.config.contracts.swapExecutor,
      data: encodeFunctionData({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactOutputWithRoute',
        args: [raw.params, raw.quote.route, raw.params.amountOut, raw.quote.maxAmountIn, recipient, deadline],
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
        args: [raw.params, raw.quote.amountOutMin, recipient, deadline],
      }),
      value: nativeValue,
    };
  }

  return {
    to: raw.config.contracts.swapExecutor,
    data: encodeFunctionData({
      abi: SWAP_EXECUTOR_ABI,
      functionName: 'swapExactInputWithRoute',
      args: [raw.params, raw.quote.route, raw.quote.amountOutMin, recipient, deadline],
    }),
    value: nativeValue,
  };
}

async function getPublicClient(chainId: number): Promise<RouteFiOnchainReadClient> {
  const { createPublicClient, http } = await import('viem');
  const chain = getChain(chainId);
  return createPublicClient({
    chain: toViemChain(chain),
    transport: http(chain.rpcUrls[0]),
  }) as unknown as RouteFiOnchainReadClient;
}

async function readAllowance(
  chainId: number,
  token: Token,
  owner: `0x${string}`,
  spender: `0x${string}`,
  publicClient?: RouteFiOnchainReadClient,
): Promise<bigint> {
  if (isNativeToken(token)) return 0n;
  const client = publicClient ?? await getPublicClient(chainId);
  return client.readContract({
    address: token.address,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [owner, spender],
  });
}

function assertHasRoute(route: RouteFiOnchainRoute): void {
  if (!route.legs.length) throw new Error('NO_ROUTE');
}

export async function buildRouteFiOnchainFinalQuote(options: BuildRouteFiOnchainFinalQuoteOptions): Promise<FinalQuote> {
  const raw = options.quote.raw;
  if (!isRouteFiOnchainRawQuote(raw)) throw new Error(t('swap.unsupportedQuoteSource'));
  assertHasRoute(raw.quote.route);

  const recipient = options.recipient ?? options.account;
  const spender = raw.config.contracts.swapExecutor;
  const requiredInput = getRequiredInput(raw);
  const allowance = await readAllowance(options.chainId, options.inputToken, options.account, spender, options.publicClient);
  // BNB 不走 ERC20 allowance；ERC20 只在当前授权不足时触发 approve，实际授权给 uint256.max。
  const needApprove = !isNativeToken(options.inputToken) && allowance < requiredInput;
  const deadline = getDeadline(raw, options.now ?? Date.now);
  const executionMode = options.executionMode ?? 'fixed-route';

  return {
    finalQuoteId: `onchain-${executionMode}-${options.quote.requestKey}`,
    needApprove,
    approveTx: needApprove ? buildApproveTx(options.inputToken, spender, MAX_UINT256_APPROVAL) : undefined,
    swapTx: buildSwapTx(raw, options.inputToken, recipient, deadline, executionMode),
    expiresAt: new Date(Number(deadline) * 1000).toISOString(),
  };
}
