import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import type { QuoteResult } from '../../quotes/quote-source';
import type { SwapAllowanceSnapshot } from '../../wallet/swap-allowance-snapshot';
import type { Address, Token } from '../../trading/types';
import { AUTO_SLIPPAGE_EXTRA_BPS } from '../../quotes/slippage-policy';
import { MAX_SLIPPAGE_BPS } from '../../../../../shared/settings/slippage';
import { computeDynamicAutoSlippage } from '../../quotes/dynamic-slippage';
import { isRouteFiOnchainRawQuote } from './quote-shape';

const ACCOUNT_AWARE_OUTPUT_CHAIN_ID = 56;

export interface AccountAwareOutputRequest {
  identity: string;
  scopeKey: string;
  chainId: number;
  account: Address;
  recipient: Address;
  inputToken: Token;
  quote: QuoteResult;
  allowanceContextKey: string;
  allowanceRevision: number;
  allowanceReady: boolean;
  allowanceSufficient: boolean;
  quotedAmountOut: bigint;
}

export interface AccountAwareOutputSnapshot {
  schemaVersion: 1;
  identity: string;
  chainId: number;
  account: Address;
  swapExecutor: Address;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: string;
  feeMode: number;
  routeHash: `0x${string}`;
  recipient: Address;
  seedQuoteKey: string;
  feeConfigVersion: string;
  allowanceContextKey: string;
  allowanceRevision: number;
  quotedAmountOut: string;
  simulatedAmountOut: string;
  dynamicDeductionBps: number;
  marketBufferBps: number;
  accountAutoSlippageBps: number;
  createdAt: number;
  expiresAt: number;
}

export type AccountAwareOutputState =
  | { status: 'idle' }
  | { status: 'waiting-allowance'; identity: string }
  | {
      status: 'simulating';
      identity: string;
      startedAt: number;
      lastKnownGood?: AccountAwareOutputSnapshot;
    }
  | { status: 'ready'; snapshot: AccountAwareOutputSnapshot }
  | {
      status: 'unavailable';
      identity: string;
      retryAt: number;
      lastKnownGood?: AccountAwareOutputSnapshot;
    }
  | {
      status: 'blocked';
      identity: string;
      reason: 'zero-output' | 'slippage-too-high';
      retryAt: number;
      dynamicDeductionBps?: number;
      accountAutoSlippageBps?: number;
    };

export type AccountAwareOutputResolution =
  | { status: 'ineligible' }
  | { status: 'pending'; identity: string; lastKnownGood?: AccountAwareOutputSnapshot }
  | { status: 'waiting-allowance'; identity: string }
  | { status: 'ready'; snapshot: AccountAwareOutputSnapshot }
  | {
      status: 'unavailable';
      identity: string;
      lastKnownGood?: AccountAwareOutputSnapshot;
    }
  | Extract<AccountAwareOutputState, { status: 'blocked' }>;

export interface AccountAwareAutoSlippageResult {
  dynamicDeductionBps: number;
  accountAutoSlippageBps: number;
  exceedsMaximum: boolean;
}

function translatedAccountOutputError(message: string, cause: Error): Error {
  const translated = new Error(message) as Error & { cause?: unknown };
  translated.cause = cause;
  return translated;
}

export function computeAccountAwareAutoSlippage(input: {
  quotedAmountOut: bigint;
  simulatedAmountOut: bigint;
  marketBufferBps?: number;
  maxSlippageBps?: number;
}): AccountAwareAutoSlippageResult {
  try {
    return computeDynamicAutoSlippage({
      ...input,
      marketBufferBps: input.marketBufferBps ?? AUTO_SLIPPAGE_EXTRA_BPS,
      maxSlippageBps: input.maxSlippageBps ?? MAX_SLIPPAGE_BPS,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'DYNAMIC_SLIPPAGE_QUOTE_INVALID') {
      throw translatedAccountOutputError('ACCOUNT_OUTPUT_QUOTE_INVALID', error);
    }
    if (error instanceof Error && error.message === 'DYNAMIC_SLIPPAGE_ZERO_OUTPUT') {
      throw translatedAccountOutputError('ACCOUNT_OUTPUT_ZERO', error);
    }
    throw error;
  }
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function normalize(value: string): string {
  return value.toLowerCase();
}

export function buildAccountAwareOutputRequest(input: {
  enabled: boolean;
  chainId: number;
  walletChainId?: number;
  account?: Address;
  recipient?: Address;
  editedSide: 'pay' | 'receive';
  currentQuoteKey: string;
  executablePreviewKey: string;
  quote?: QuoteResult;
  inputToken?: Token;
  outputToken?: Token;
  balanceReady: boolean;
  balanceSufficient: boolean;
  allowanceContextKey?: string;
  allowanceSnapshot?: SwapAllowanceSnapshot;
}): AccountAwareOutputRequest | undefined {
  if (
    !input.enabled
    || input.chainId !== ACCOUNT_AWARE_OUTPUT_CHAIN_ID
    || input.walletChainId !== input.chainId
    || !input.account
    || input.editedSide !== 'pay'
    || !input.currentQuoteKey
    || input.currentQuoteKey !== input.executablePreviewKey
    || input.quote?.sourceId !== 'routefi'
    || input.quote.requestKey !== input.currentQuoteKey
    || !input.inputToken
    || !input.outputToken
    || !input.balanceReady
    || !input.balanceSufficient
    || !isRouteFiOnchainRawQuote(input.quote.raw)
  ) return undefined;

  const raw = input.quote.raw;
  if (
    raw.config.chainId !== input.chainId
    || input.inputToken.chainId !== input.chainId
    || input.outputToken.chainId !== input.chainId
    || normalize(raw.params.tokenIn) !== normalize(input.inputToken.address)
    || normalize(raw.params.tokenOut) !== normalize(input.outputToken.address)
    || raw.params.amountIn <= 0n
    || raw.params.amountOut !== 0n
    || raw.quote.amountOut <= 0n
    || !raw.quote.route.legs.length
  ) return undefined;

  const native = isNativeToken(input.inputToken);
  if (!native && !input.allowanceContextKey) return undefined;
  const snapshot = input.allowanceSnapshot;
  const allowanceReady = native || snapshot?.status === 'ready';
  const allowanceSufficient = native || Boolean(
    snapshot?.status === 'ready' && snapshot.allowance >= raw.params.amountIn,
  );
  // ERC-20 未完成足额授权时不能执行真实账户 eth_call。此时不创建账户动态模拟请求，
  // 由上层直接采用独立 Simulator / 第三方税率，授权完成后再自动恢复账户模拟。
  if (!allowanceReady || !allowanceSufficient) return undefined;
  const allowanceContextKey = native ? `${input.chainId}:${normalize(input.account)}:native` : input.allowanceContextKey!;
  const allowanceRevision = native ? 0 : snapshot?.revision ?? 0;
  const recipient = input.recipient ?? input.account;
  const feeConfigVersion = getChain(input.chainId).feeConfigVersion;
  const identityParts = [
    1,
    input.chainId,
    normalize(input.account),
    normalize(raw.config.contracts.swapExecutor),
    normalize(raw.params.tokenIn),
    normalize(raw.params.tokenOut),
    raw.params.amountIn.toString(),
    raw.params.feeMode,
    normalize(raw.quote.route.routeHash),
    normalize(recipient),
    input.currentQuoteKey,
    feeConfigVersion,
    allowanceContextKey,
    allowanceRevision,
    raw.quote.amountOut.toString(),
  ];
  return {
    identity: identityParts.join(':'),
    scopeKey: `${input.chainId}:${normalize(input.account)}`,
    chainId: input.chainId,
    account: input.account,
    recipient,
    inputToken: input.inputToken,
    quote: input.quote,
    allowanceContextKey,
    allowanceRevision,
    allowanceReady,
    allowanceSufficient,
    quotedAmountOut: raw.quote.amountOut,
  };
}

export function isAccountAwareOutputSnapshotCompatible(
  request: AccountAwareOutputRequest,
  snapshot: AccountAwareOutputSnapshot,
): boolean {
  if (!isRouteFiOnchainRawQuote(request.quote.raw)) return false;
  const raw = request.quote.raw;
  return snapshot.chainId === request.chainId
    && normalize(snapshot.account) === normalize(request.account)
    && normalize(snapshot.swapExecutor) === normalize(raw.config.contracts.swapExecutor)
    && normalize(snapshot.tokenIn) === normalize(raw.params.tokenIn)
    && normalize(snapshot.tokenOut) === normalize(raw.params.tokenOut)
    && snapshot.amountIn === raw.params.amountIn.toString()
    && snapshot.feeMode === raw.params.feeMode
    && normalize(snapshot.routeHash) === normalize(raw.quote.route.routeHash)
    && normalize(snapshot.recipient) === normalize(request.recipient)
    && snapshot.seedQuoteKey === request.quote.requestKey
    && snapshot.feeConfigVersion === getChain(request.chainId).feeConfigVersion
    && snapshot.allowanceContextKey === request.allowanceContextKey
    && snapshot.allowanceRevision === request.allowanceRevision;
}

export function resolveAccountAwareOutputState(
  request: AccountAwareOutputRequest | undefined,
  state: AccountAwareOutputState,
  now = Date.now(),
): AccountAwareOutputResolution {
  if (!request) return { status: 'ineligible' };
  if (state.status === 'ready' && state.snapshot.identity === request.identity) {
    return state.snapshot.expiresAt > now
      ? { status: 'ready', snapshot: state.snapshot }
      : {
          status: 'pending',
          identity: request.identity,
          // 兼容执行上下文的 stale-while-revalidate 快照继续用于展示、FinalQuote 和提交；
          // 新结果只在重验完成后替换它。
          lastKnownGood: state.snapshot,
        };
  }
  if (
    state.status === 'ready'
    && isAccountAwareOutputSnapshotCompatible(request, state.snapshot)
  ) {
    return {
      status: 'pending',
      identity: request.identity,
      lastKnownGood: state.snapshot,
    };
  }
  if (state.status === 'unavailable' && state.identity === request.identity) {
    const lastKnownGood = state.lastKnownGood
      && isAccountAwareOutputSnapshotCompatible(request, state.lastKnownGood)
      ? state.lastKnownGood
      : undefined;
    if (!lastKnownGood) {
      return state.retryAt > now
        ? { status: 'unavailable', identity: request.identity }
        : { status: 'pending', identity: request.identity };
    }
    return state.retryAt > now
      ? { status: 'unavailable', identity: request.identity, lastKnownGood }
      : { status: 'pending', identity: request.identity, lastKnownGood };
  }
  if (state.status === 'blocked' && state.identity === request.identity) {
    return state.retryAt > now
      ? state
      : { status: 'pending', identity: request.identity };
  }
  if (state.status === 'simulating' && state.identity === request.identity) {
    const lastKnownGood = state.lastKnownGood
      && isAccountAwareOutputSnapshotCompatible(request, state.lastKnownGood)
      ? state.lastKnownGood
      : undefined;
    return {
      status: 'pending',
      identity: request.identity,
      lastKnownGood,
    };
  }
  if (state.status === 'waiting-allowance' && state.identity === request.identity) return state;
  return { status: 'pending', identity: request.identity };
}

export function accountAwareOutputResolutionKey(resolution: AccountAwareOutputResolution): string {
  switch (resolution.status) {
    case 'ready':
      return `ready:${resolution.snapshot.identity}:${resolution.snapshot.accountAutoSlippageBps}`;
    case 'unavailable':
      return resolution.lastKnownGood
        ? `unavailable:${resolution.identity}:${resolution.lastKnownGood.accountAutoSlippageBps}`
        : `unavailable:${resolution.identity}`;
    case 'blocked':
      return `blocked:${resolution.identity}:${resolution.reason}`;
    case 'waiting-allowance':
      return `pending:${resolution.identity}`;
    case 'pending':
      return resolution.lastKnownGood
        ? `pending:${resolution.identity}:${resolution.lastKnownGood.accountAutoSlippageBps}`
        : `pending:${resolution.identity}`;
    default:
      return 'ineligible';
  }
}
