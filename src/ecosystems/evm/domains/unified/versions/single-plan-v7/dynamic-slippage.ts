import { getAddress } from 'viem';
import { getChain, ZERO_ADDRESS } from '../../../../config/chains';
import type { QuoteResult } from '../../../quotes/quote-source';
import type { DynamicSlippageResolutionView } from '../../../quotes/dynamic-slippage';
import { AUTO_SLIPPAGE_EXTRA_BPS } from '../../../quotes/slippage-policy';
import type { Address, Token } from '../../../trading/types';
import type { SwapAllowanceSnapshot } from '../../../wallet/swap-allowance-snapshot';
import {
  isUnifiedV7RawQuote,
  type UnifiedV7RawQuote,
} from '../../core/types';

export const UNIFIED_DYNAMIC_DIAGNOSTIC_SLIPPAGE_BPS = 8_000;
export const UNIFIED_DYNAMIC_RETRY_MS = 15_000;
export const UNIFIED_DYNAMIC_RESULT_HYSTERESIS_BPS = 1;

export interface UnifiedDynamicSlippageRequest {
  identity: string;
  scopeKey: string;
  chainId: number;
  account: Address;
  recipient: Address;
  inputToken: Token;
  quote: QuoteResult;
  allowanceContextKey: string;
  allowanceRevision: number;
}

export interface UnifiedDynamicSlippageSnapshot {
  schemaVersion: 1;
  identity: string;
  scopeKey: string;
  chainId: number;
  account: Address;
  quoteFacade: Address;
  executor: Address;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: string;
  routeHash: `0x${string}`;
  recipient: Address;
  profileRevision: string;
  abiAdapterRevision: string;
  allowanceContextKey: string;
  allowanceRevision: number;
  diagnosticPlanHash: `0x${string}`;
  quotedAmountOut: string;
  simulatedAmountOut: string;
  dynamicDeductionBps: number;
  marketBufferBps: number;
  accountAutoSlippageBps: number;
  createdAt: number;
  expiresAt: number;
}

export type UnifiedDynamicSlippageState =
  | { status: 'idle' }
  | {
      status: 'simulating';
      identity: string;
      startedAt: number;
      lastKnownGood?: UnifiedDynamicSlippageSnapshot;
    }
  | { status: 'ready'; snapshot: UnifiedDynamicSlippageSnapshot }
  | {
      status: 'unavailable';
      identity: string;
      retryAt: number;
      lastKnownGood?: UnifiedDynamicSlippageSnapshot;
    }
  | {
      status: 'blocked';
      identity: string;
      reason: 'zero-output' | 'slippage-too-high';
      retryAt: number;
      dynamicDeductionBps?: number;
      accountAutoSlippageBps?: number;
    };

export type UnifiedDynamicSlippageResolution =
  | { status: 'ineligible' }
  | { status: 'pending'; identity: string; lastKnownGood?: UnifiedDynamicSlippageSnapshot }
  | { status: 'ready'; snapshot: UnifiedDynamicSlippageSnapshot }
  | {
      status: 'unavailable';
      identity: string;
      lastKnownGood?: UnifiedDynamicSlippageSnapshot;
    }
  | Extract<UnifiedDynamicSlippageState, { status: 'blocked' }>;

function normalize(address: Address): string {
  return getAddress(address).toLowerCase();
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

export function unifiedDynamicSlippageAmountIn(raw: UnifiedV7RawQuote): bigint | undefined {
  if (raw.quoteSide === 'exactIn') {
    return 'amountIn' in raw.request && raw.request.amountIn > 0n
      ? raw.request.amountIn
      : undefined;
  }
  return 'requiredAmountIn' in raw.plan && raw.plan.requiredAmountIn > 0n
    ? raw.plan.requiredAmountIn
    : undefined;
}

export function buildUnifiedDynamicSlippageRequest(input: {
  enabled: boolean;
  scopeKey: string;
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
}): UnifiedDynamicSlippageRequest | undefined {
  const raw = isUnifiedV7RawQuote(input.quote?.raw) ? input.quote.raw : undefined;
  const amountIn = raw ? unifiedDynamicSlippageAmountIn(raw) : undefined;
  const expectedQuoteSide = input.editedSide === 'pay' ? 'exactIn' : 'exactOut';
  if (
    !input.enabled
    || input.chainId !== 56
    || input.walletChainId !== input.chainId
    || !input.account
    || !input.currentQuoteKey
    || input.currentQuoteKey !== input.executablePreviewKey
    || input.quote?.requestKey !== input.currentQuoteKey
    || !input.inputToken
    || !input.outputToken
    || !input.balanceReady
    || !input.balanceSufficient
    || !raw
    || raw.quoteSide !== expectedQuoteSide
    || raw.mode === 'internal'
    || !amountIn
    || raw.executionPlan.expectedUserAmountOut <= 0n
    || !raw.executionPlan.mainRoute.legs.length
    || raw.config.chainId !== input.chainId
    || input.inputToken.chainId !== input.chainId
    || input.outputToken.chainId !== input.chainId
    || normalize(raw.request.tokenIn) !== normalize(
      input.inputToken.address === ZERO_ADDRESS ? raw.request.tokenIn : input.inputToken.address,
    )
    || normalize(raw.request.tokenOut) !== normalize(input.outputToken.address)
  ) return undefined;

  const native = isNativeToken(input.inputToken);
  const allowanceReady = native || input.allowanceSnapshot?.status === 'ready';
  const allowanceSufficient = native || Boolean(
    input.allowanceSnapshot?.status === 'ready'
    && input.allowanceSnapshot.allowance >= amountIn,
  );
  if (!allowanceReady || !allowanceSufficient || (!native && !input.allowanceContextKey)) return undefined;

  const allowanceContextKey = native
    ? `${input.chainId}:${normalize(input.account)}:native`
    : input.allowanceContextKey!;
  const allowanceRevision = native ? 0 : input.allowanceSnapshot?.revision ?? 0;
  const recipient = input.recipient ?? input.account;
  const identity = [
    'unified-dynamic-v1',
    input.chainId,
    raw.profileRevision,
    raw.abiAdapterRevision,
    normalize(raw.quoteFacade),
    normalize(raw.executor),
    normalize(raw.request.tokenIn),
    normalize(raw.request.tokenOut),
    raw.quoteSide,
    amountIn.toString(),
    raw.executionPlan.mainRoute.routeHash.toLowerCase(),
    normalize(input.account),
    normalize(recipient),
    allowanceContextKey,
    allowanceRevision,
  ].join(':');
  return {
    identity,
    scopeKey: input.scopeKey,
    chainId: input.chainId,
    account: input.account,
    recipient,
    inputToken: input.inputToken,
    quote: input.quote,
    allowanceContextKey,
    allowanceRevision,
  };
}

export function isUnifiedDynamicSlippageSnapshotCompatible(
  request: UnifiedDynamicSlippageRequest,
  snapshot: UnifiedDynamicSlippageSnapshot,
): boolean {
  if (!isUnifiedV7RawQuote(request.quote.raw)) return false;
  const raw = request.quote.raw;
  const amountIn = unifiedDynamicSlippageAmountIn(raw);
  if (!amountIn) return false;
  return snapshot.chainId === request.chainId
    && snapshot.scopeKey === request.scopeKey
    && normalize(snapshot.account) === normalize(request.account)
    && normalize(snapshot.quoteFacade) === normalize(raw.quoteFacade)
    && normalize(snapshot.executor) === normalize(raw.executor)
    && normalize(snapshot.tokenIn) === normalize(raw.request.tokenIn)
    && normalize(snapshot.tokenOut) === normalize(raw.request.tokenOut)
    && snapshot.routeHash.toLowerCase() === raw.executionPlan.mainRoute.routeHash.toLowerCase()
    && normalize(snapshot.recipient) === normalize(request.recipient)
    && snapshot.profileRevision === raw.profileRevision
    && snapshot.abiAdapterRevision === raw.abiAdapterRevision
    && snapshot.allowanceContextKey === request.allowanceContextKey
    && snapshot.allowanceRevision === request.allowanceRevision;
}

export function stabilizeUnifiedDynamicSlippageOutcome(
  previous: UnifiedDynamicSlippageSnapshot | undefined,
  outcome: UnifiedDynamicSlippageState,
): UnifiedDynamicSlippageState {
  if (
    outcome.status !== 'ready'
    || !previous
    || previous.scopeKey !== outcome.snapshot.scopeKey
    || Math.abs(previous.dynamicDeductionBps - outcome.snapshot.dynamicDeductionBps)
      > UNIFIED_DYNAMIC_RESULT_HYSTERESIS_BPS
  ) return outcome;

  return {
    ...outcome,
    snapshot: {
      ...outcome.snapshot,
      dynamicDeductionBps: previous.dynamicDeductionBps,
      accountAutoSlippageBps: previous.accountAutoSlippageBps,
    },
  };
}

export function resolveUnifiedDynamicSlippageState(
  request: UnifiedDynamicSlippageRequest | undefined,
  state: UnifiedDynamicSlippageState,
  now = Date.now(),
): UnifiedDynamicSlippageResolution {
  if (!request) return { status: 'ineligible' };
  if (state.status === 'ready' && state.snapshot.identity === request.identity) {
    return state.snapshot.expiresAt > now
      ? { status: 'ready', snapshot: state.snapshot }
      : { status: 'pending', identity: request.identity, lastKnownGood: state.snapshot };
  }
  if (state.status === 'ready' && isUnifiedDynamicSlippageSnapshotCompatible(request, state.snapshot)) {
    return { status: 'pending', identity: request.identity, lastKnownGood: state.snapshot };
  }
  if (state.status === 'simulating' && state.identity === request.identity) {
    const lastKnownGood = state.lastKnownGood
      && isUnifiedDynamicSlippageSnapshotCompatible(request, state.lastKnownGood)
      ? state.lastKnownGood
      : undefined;
    return { status: 'pending', identity: request.identity, lastKnownGood };
  }
  if (state.status === 'unavailable' && state.identity === request.identity) {
    const lastKnownGood = state.lastKnownGood
      && isUnifiedDynamicSlippageSnapshotCompatible(request, state.lastKnownGood)
      ? state.lastKnownGood
      : undefined;
    if (state.retryAt > now) return { status: 'unavailable', identity: request.identity, lastKnownGood };
    return { status: 'pending', identity: request.identity, lastKnownGood };
  }
  if (state.status === 'blocked' && state.identity === request.identity) {
    return state.retryAt > now ? state : { status: 'pending', identity: request.identity };
  }
  return { status: 'pending', identity: request.identity };
}

export function unifiedDynamicSlippageResolutionKey(
  resolution: UnifiedDynamicSlippageResolution,
): string {
  switch (resolution.status) {
    case 'ready':
      return `ready:${resolution.snapshot.identity}:${resolution.snapshot.accountAutoSlippageBps}`;
    case 'unavailable':
      return resolution.lastKnownGood
        ? `unavailable:${resolution.identity}:${resolution.lastKnownGood.accountAutoSlippageBps}`
        : `unavailable:${resolution.identity}`;
    case 'blocked':
      return `blocked:${resolution.identity}:${resolution.reason}`;
    case 'pending':
      return resolution.lastKnownGood
        ? `pending:${resolution.identity}:${resolution.lastKnownGood.accountAutoSlippageBps}`
        : `pending:${resolution.identity}`;
    default:
      return 'ineligible';
  }
}

export function unifiedDynamicSlippageFreshnessMs(chainId: number): number {
  return Math.min(30_000, Math.max(15_000, getChain(chainId).expectedBlockTimeMs * 2));
}

export function isUnifiedDynamicSlippageResolution(
  value: DynamicSlippageResolutionView,
): value is UnifiedDynamicSlippageResolution {
  return value.status !== 'waiting-allowance';
}

export const UNIFIED_DYNAMIC_MARKET_BUFFER_BPS = AUTO_SLIPPAGE_EXTRA_BPS;
