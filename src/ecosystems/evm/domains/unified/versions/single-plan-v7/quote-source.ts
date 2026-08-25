import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  type Abi,
} from 'viem';
import { decimalToUnits } from '../../../../../../shared/amount';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { getCommonTokens } from '../../../tokens/common-tokens';
import type { Address, PreviewQuote, PreviewRequest } from '../../../routefi/types';
import type { RouteFiOnchainRoute, RouteFiOnchainRouteLeg } from '../../../routefi/onchain/types';
import {
  buildRouteFiProtocolLabels,
  buildRouteFiRouteLabel,
  ProtocolType,
  routeFiVenueKey,
} from '../../../routefi/onchain/protocol-label';
import type {
  InternalQuoteDetails,
  QuoteRequestContext,
  QuoteRequestOptions,
  QuoteResult,
  QuoteSource,
} from '../../../quotes/quote-source';
import { QuoteUnsupportedError, toRouteFiQuoteSide } from '../../../quotes/quote-source';
import { loadBscInternalAggregatorDetails } from '../../../quotes/internal/aggregator/bsc-internal-aggregator-details';
import { buildBscInternalAggregatorProtocolLabels } from '../../../quotes/internal/aggregator/bsc-internal-aggregator-route';
import {
  beginUnifiedRouteCacheRequest,
  deleteUnifiedRouteCache,
  getUnifiedRouteCache,
  isUnifiedRouteCacheRequestCurrent,
  setUnifiedRouteCache,
  type UnifiedRouteCacheIdentity,
  type UnifiedRouteCacheRequest,
} from '../../core/route-cache';
import { createUnifiedQuoteRpcClient } from '../../core/rpc-client';
import type {
  UnifiedChildRoutingHint,
  UnifiedExactInputRequest,
  UnifiedExactOutputPlan,
  UnifiedExactOutputRequest,
  UnifiedExecutionPlan,
  UnifiedTradeMode,
  UnifiedV7RawQuote,
} from '../../core/types';
import { BSC_UNIFIED_V7_PROFILE, isBscUnifiedV7Chain } from '../../chains/bsc/profile';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from './abi';
import { hashUnifiedV7RouteLegs } from './route-hash';
import type {
  UnifiedV7DiscardedQuoteComparison,
  UnifiedV7QuoteCandidateSource,
} from './development-diagnostic';

const QUOTE_GAS = 100_000_000n;
const BEST_REDISCOVERY_INTERVAL_MS = 30_000;
const FST_SWAP_VENUE_KEY = routeFiVenueKey('FST_SWAP').toLowerCase();
const DETERMINISTIC_ROUTE_FAILURES = new Set([
  'PLAN_STALE',
  'FIXED_LEG_FAILED',
  'INPUT_REQUOTE_FAILED',
  'INSUFFICIENT_OUTPUT',
]);

export function shouldRediscoverUnifiedV7Route(
  mode: UnifiedTradeMode,
  reason: string,
): boolean {
  return DETERMINISTIC_ROUTE_FAILURES.has(reason)
    // V7 当前对子母币 plan 执行 quoteCachedExact* 时可能返回 CHILD_PAIR_MISSING，
    // 但相同请求重新执行 quoteChildExact* 可以正常产出 plan。此时旧 plan 只可
    // 视为不可复用，不能把缓存刷新错误升级成用户可见的“无法询价”。
    || (mode === 'parent-child' && reason === 'CHILD_PAIR_MISSING');
}

type QuoteTuple<T> = readonly [boolean, T, `0x${string}`];

function normalizeToken(address: Address): Address {
  return getAddress(address === ZERO_ADDRESS ? BSC_UNIFIED_V7_PROFILE.wrappedNative : address);
}

function modeFor(context: QuoteRequestContext): UnifiedTradeMode {
  if (context.internalAggregatorIntent) return 'internal';
  if (context.inputToken.v2Routing || context.outputToken.v2Routing) return 'parent-child';
  return 'standard';
}

export function resolveUnifiedV7QuoteFunctionName(
  mode: UnifiedTradeMode,
  quoteSide: QuoteRequestContext['quoteSide'],
  cached: boolean,
): string {
  if (cached) {
    if (quoteSide === 'exactOut') return 'quoteCachedExactOutputV7';
    return mode === 'internal' ? 'quoteCachedInternalExactInputV7' : 'quoteCachedExactInputV7';
  }
  if (mode === 'internal') return quoteSide === 'exactIn'
    ? 'quoteInternalExactInputV7'
    : 'quoteInternalExactOutputV7';
  if (mode === 'parent-child') return quoteSide === 'exactIn'
    ? 'quoteChildExactInputV7'
    : 'quoteChildExactOutputV7';
  return quoteSide === 'exactIn' ? 'quoteBestExactInputV7' : 'quoteBestExactOutputV7';
}

function identityFor(context: QuoteRequestContext, mode: UnifiedTradeMode): UnifiedRouteCacheIdentity {
  return {
    chainId: context.chainId,
    protocolVersion: BSC_UNIFIED_V7_PROFILE.protocolVersion,
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    tokenIn: normalizeToken(context.inputToken.address),
    tokenOut: normalizeToken(context.outputToken.address),
    quoteSide: context.quoteSide,
    mode,
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
  };
}

function decodeReason(reason: `0x${string}`): string {
  const body = reason.slice(2).replace(/(?:00)+$/, '');
  if (!body) return 'QUOTE_FAILED';
  try {
    const bytes = Uint8Array.from(body.match(/.{1,2}/g) ?? [], (byte) => Number.parseInt(byte, 16));
    return new TextDecoder().decode(bytes).replace(/[^\x20-\x7e]/g, '') || reason;
  } catch {
    return reason;
  }
}

async function callQuote<T>(functionName: string, args: readonly unknown[]): Promise<QuoteTuple<T>> {
  const data = encodeFunctionData({
    abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as Abi,
    functionName,
    args,
  });
  const response = await createUnifiedQuoteRpcClient(56).call({
    to: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    data,
    gas: QUOTE_GAS,
    batch: false,
  });
  if (!response.data) throw new Error('UNIFIED_RPC_EMPTY_RESULT');
  return decodeFunctionResult({
    abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as Abi,
    functionName,
    data: response.data,
  }) as QuoteTuple<T>;
}

export function buildUnifiedV7ChildHints(
  context: Pick<QuoteRequestContext, 'inputToken' | 'outputToken'>,
): UnifiedChildRoutingHint[] {
  return [context.inputToken, context.outputToken]
    .filter((token) => token.v2Routing)
    .slice(0, 2)
    .map((token) => {
      const childAddress = token.address.toLowerCase();
      return {
        childToken: getAddress(token.address),
        router: getAddress(token.v2Routing!.routerAddress),
        // V7 的 baseTokens 是该子币配置的母币候选。母币本身可以是当前交易端点，
        // 因此这里只排除 native sentinel 和子币自己，不能把 tokenIn/tokenOut 一并排除。
        baseTokens: [...new Map(token.v2Routing!.additionalBaseAddresses
          .map((address) => getAddress(address))
          .filter((address) => address.toLowerCase() !== ZERO_ADDRESS
            && address.toLowerCase() !== childAddress)
          .map((address) => [address.toLowerCase(), address] as const)).values()].slice(0, 8),
      };
    });
}

function fallbackInternalDetails(context: QuoteRequestContext): InternalQuoteDetails | undefined {
  const intent = context.internalAggregatorIntent;
  if (!intent) return undefined;
  const mainToken = intent.direction === 'sell' ? context.inputToken : context.outputToken;
  const raisedToken = [context.inputToken, context.outputToken]
    .find((token) => token.address.toLowerCase() === intent.actualRaisedTokenAddress.toLowerCase());
  return {
    kind: intent.kind,
    availableSymbol: mainToken.symbol,
    availableTokenAddress: intent.mainTokenAddress,
    raisedSymbol: raisedToken?.symbol,
    raisedTokenAddress: intent.actualRaisedTokenAddress,
  };
}

async function loadUnifiedV7InternalDetails(
  context: QuoteRequestContext,
  amountIn: bigint,
): Promise<InternalQuoteDetails | undefined> {
  const intent = context.internalAggregatorIntent;
  if (!intent) return undefined;
  try {
    return await loadBscInternalAggregatorDetails({
      context,
      match: {
        kind: intent.kind,
        mainTokenAddress: intent.mainTokenAddress,
        raisedTokenAddress: intent.actualRaisedTokenAddress,
        isSell: intent.direction === 'sell',
      },
      intent,
      internalAmountIn: amountIn,
      // 只有 OpenFour 的展示费率依赖此样本值；主报价和执行始终仍由 V7 plan 决定。
      settlementAmountIn: Promise.resolve(amountIn),
    });
  } catch {
    // 详情读取失败不能把已经成功的 Unified 报价降级成普通币模式。
    return fallbackInternalDetails(context);
  }
}

function requestFor(context: QuoteRequestContext): UnifiedExactInputRequest | UnifiedExactOutputRequest {
  if (!Number.isInteger(context.slippageBps) || context.slippageBps < 0 || context.slippageBps > 9999) {
    throw new Error('UNIFIED_SLIPPAGE_OUT_OF_RANGE');
  }
  if (context.quoteSide === 'exactIn') {
    return {
      tokenIn: getAddress(context.inputToken.address),
      tokenOut: getAddress(context.outputToken.address),
      amountIn: BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals)),
      slippageBps: context.slippageBps,
    };
  }
  return {
    tokenIn: getAddress(context.inputToken.address),
    tokenOut: getAddress(context.outputToken.address),
    amountOut: BigInt(decimalToUnits(context.receiveAmount, context.outputToken.decimals)),
    slippageBps: context.slippageBps,
  };
}

async function discoverStandardSegment(
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<readonly RouteFiOnchainRouteLeg[]> {
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) return [];
  const [ok, plan, reason] = await callQuote<UnifiedExecutionPlan>('quoteBestExactInputV7', [{
    tokenIn,
    tokenOut,
    amountIn: amountIn > 0n ? amountIn : 1n,
    slippageBps: BSC_UNIFIED_V7_PROFILE.defaultSlippageBps,
  }]);
  if (!ok || !plan.mainRoute.legs.length) throw new Error(decodeReason(reason));
  return plan.mainRoute.legs;
}

async function buildInternalRoute(
  context: QuoteRequestContext,
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
): Promise<RouteFiOnchainRoute> {
  const intent = context.internalAggregatorIntent;
  if (!intent) throw new QuoteUnsupportedError('UNIFIED_INTERNAL_INTENT_MISSING');
  const routeIn = normalizeToken(intent.routeInputTokenAddress);
  const routeOut = normalizeToken(intent.routeOutputTokenAddress);
  const settlement = normalizeToken(intent.settlementRouteTokenAddress);
  const main = normalizeToken(intent.mainTokenAddress);
  const exactOutputProbeUnit = 10n ** BigInt(context.inputToken.decimals);
  const discoveryAmountIn = context.quoteSide === 'exactIn'
    ? (request as UnifiedExactInputRequest).amountIn
    : context.inputToken.address.toLowerCase() === ZERO_ADDRESS
      ? exactOutputProbeUnit / 1000n
      : exactOutputProbeUnit;
  const prefix = intent.direction === 'buy'
    ? await discoverStandardSegment(routeIn, settlement, discoveryAmountIn)
    : [];
  const internal: RouteFiOnchainRouteLeg = {
    protocolType: ProtocolType.INTERNAL_MARKET,
    venueKey: intent.venueKey,
    adapter: intent.adapterAddress,
    tokenIn: intent.direction === 'buy' ? settlement : main,
    tokenOut: intent.direction === 'buy' ? main : settlement,
    pool: main,
    fee: 0,
    adapterData: intent.adapterData,
    poolHops: 1,
  };
  const settlementToken = getCommonTokens(56)
    .find((token) => token.address.toLowerCase() === settlement.toLowerCase());
  const suffix = intent.direction === 'sell'
    ? await discoverStandardSegment(
        settlement,
        routeOut,
        10n ** BigInt(settlementToken?.decimals ?? 18),
      )
    : [];
  const legs = [...prefix, internal, ...suffix];
  if (legs.length > 4) throw new Error('UNIFIED_INTERNAL_ROUTE_TOO_LONG');
  return hashUnifiedV7RouteLegs(legs);
}

async function discover(
  context: QuoteRequestContext,
  mode: UnifiedTradeMode,
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
): Promise<UnifiedExecutionPlan | UnifiedExactOutputPlan> {
  const functionName = resolveUnifiedV7QuoteFunctionName(mode, context.quoteSide, false);
  let args: readonly unknown[];
  if (mode === 'internal') {
    args = [request, await buildInternalRoute(context, request)];
  } else if (mode === 'parent-child') {
    args = [request, buildUnifiedV7ChildHints(context)];
  } else {
    args = [request];
  }
  const [ok, plan, reason] = await callQuote<UnifiedExecutionPlan | UnifiedExactOutputPlan>(functionName, args);
  if (!ok) throw new Error(decodeReason(reason));
  return plan;
}

async function refreshCached(
  context: QuoteRequestContext,
  mode: UnifiedTradeMode,
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): Promise<UnifiedExecutionPlan | UnifiedExactOutputPlan> {
  const functionName = resolveUnifiedV7QuoteFunctionName(mode, context.quoteSide, true);
  const [ok, next, reason] = await callQuote<UnifiedExecutionPlan | UnifiedExactOutputPlan>(functionName, [request, plan]);
  if (!ok) throw new Error(decodeReason(reason));
  return next;
}

function executionPlan(
  side: QuoteRequestContext['quoteSide'],
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): UnifiedExecutionPlan {
  return side === 'exactIn'
    ? plan as UnifiedExecutionPlan
    : (plan as UnifiedExactOutputPlan).executionPlan;
}

function routeHashFor(
  side: QuoteRequestContext['quoteSide'],
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): `0x${string}` {
  return executionPlan(side, plan).mainRoute.routeHash;
}

interface UnifiedV7QuoteCandidate {
  source: UnifiedV7QuoteCandidateSource;
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
}

const CACHED_ROUTE_SOURCE = 0;
const LATEST_CONTRACT_QUOTE_SOURCE = 1;
const CACHED_ROUTE_CHANGED_SOURCE = 2;
const CACHED_ROUTE_SLIPPAGE_SOURCE = 3;

export function selectPreferredUnifiedV7Plan(
  side: QuoteRequestContext['quoteSide'],
  cachedPlan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
  discoveredPlan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): UnifiedExecutionPlan | UnifiedExactOutputPlan {
  if (side === 'exactIn') {
    return (discoveredPlan as UnifiedExecutionPlan).expectedUserAmountOut
      > (cachedPlan as UnifiedExecutionPlan).expectedUserAmountOut
      ? discoveredPlan
      : cachedPlan;
  }
  return (discoveredPlan as UnifiedExactOutputPlan).requiredAmountIn
    < (cachedPlan as UnifiedExactOutputPlan).requiredAmountIn
    ? discoveredPlan
    : cachedPlan;
}

function selectPreferredUnifiedV7Candidate(
  context: QuoteRequestContext,
  left: UnifiedV7QuoteCandidate,
  right: UnifiedV7QuoteCandidate,
  developmentComparisons: UnifiedV7DiscardedQuoteComparison[],
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
): UnifiedExecutionPlan | UnifiedExactOutputPlan {
  const side = context.quoteSide;
  const selectedPlan = selectPreferredUnifiedV7Plan(side, left.plan, right.plan);
  if (import.meta.env.DEV) {
    const selected = selectedPlan === left.plan ? left : right;
    const discarded = selectedPlan === left.plan ? right : left;
    developmentComparisons.push({
      side,
      selected,
      discarded,
      request,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      tokenSymbols: Object.fromEntries([
        ...getCommonTokens(context.chainId),
        context.inputToken,
        context.outputToken,
      ].map((token) => [token.address.toLowerCase(), token.symbol])),
    });
  }
  return selectedPlan;
}

function assertQuoteRequestActive(
  options: QuoteRequestOptions,
  request: UnifiedRouteCacheRequest,
): void {
  if (options.signal?.aborted || !isUnifiedRouteCacheRequestCurrent(request)) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

export function buildUnifiedV7ProtocolLabels(
  mode: UnifiedTradeMode,
  route: RouteFiOnchainRoute,
  intent: QuoteRequestContext['internalAggregatorIntent'],
): string[] {
  return mode === 'internal' && intent
    ? buildBscInternalAggregatorProtocolLabels(route, intent)
    : buildRouteFiProtocolLabels(route.legs);
}

function assertPlan(context: QuoteRequestContext, plan: UnifiedExecutionPlan | UnifiedExactOutputPlan): void {
  const execution = executionPlan(context.quoteSide, plan);
  if (!execution.mainRoute.legs.length || execution.mainRoute.poolHopCount <= 0) throw new Error('UNIFIED_ROUTE_INVALID');
  if (execution.mainRoute.legs[0]?.tokenIn.toLowerCase() !== normalizeToken(context.inputToken.address).toLowerCase()) {
    throw new Error('UNIFIED_ROUTE_INPUT_MISMATCH');
  }
  if (execution.mainRoute.legs[execution.mainRoute.legs.length - 1]?.tokenOut.toLowerCase()
    !== normalizeToken(context.outputToken.address).toLowerCase()) {
    throw new Error('UNIFIED_ROUTE_OUTPUT_MISMATCH');
  }
  if (context.quoteSide === 'exactIn') {
    if (execution.expectedUserAmountOut <= 0n || execution.userAmountOutMin <= 0n) throw new Error('UNIFIED_OUTPUT_INVALID');
  } else {
    const exactOutput = plan as UnifiedExactOutputPlan;
    if (exactOutput.requiredAmountIn <= 0n || exactOutput.maxAmountIn < exactOutput.requiredAmountIn) {
      throw new Error('UNIFIED_INPUT_INVALID');
    }
  }
}

export class UnifiedSinglePlanV7QuoteSource implements QuoteSource {
  readonly id = 'unified-v7' as const;
  readonly name = 'Unified Single Plan V7';
  readonly priority = 200;

  supports(context: QuoteRequestContext): boolean {
    return isBscUnifiedV7Chain(context.chainId)
      && context.inputToken.address.toLowerCase() !== context.outputToken.address.toLowerCase();
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    if (!this.supports(context)) throw new QuoteUnsupportedError();
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const mode = modeFor(context);
    const request = requestFor(context);
    const identity = identityFor(context, mode);
    const cacheRequest = beginUnifiedRouteCacheRequest(identity);
    const developmentComparisons: UnifiedV7DiscardedQuoteComparison[] = [];
    const cached = await getUnifiedRouteCache(identity);
    assertQuoteRequestActive(options, cacheRequest);
    let plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
    let bestDiscoveredAt = cached?.lastPriceBestDiscoveredAt;
    if (cached && Date.now() - (cached.lastPriceBestDiscoveredAt ?? 0) < BEST_REDISCOVERY_INTERVAL_MS) {
      try {
        plan = await refreshCached(context, mode, request, cached.plan);
        assertQuoteRequestActive(options, cacheRequest);
        assertPlan(context, plan);
        if (routeHashFor(context.quoteSide, plan).toLowerCase() !== cached.routeHash.toLowerCase()) {
          try {
            const discovered = await discover(context, mode, request);
            assertQuoteRequestActive(options, cacheRequest);
            assertPlan(context, discovered);
            plan = selectPreferredUnifiedV7Candidate(
              context,
              { source: CACHED_ROUTE_CHANGED_SOURCE, plan },
              { source: LATEST_CONTRACT_QUOTE_SOURCE, plan: discovered },
              developmentComparisons,
              request,
            );
            bestDiscoveredAt = Date.now();
          } catch {
            // quoteCached 已返回有效候选时，best discovery 单独失败不应使整次报价失败。
            assertQuoteRequestActive(options, cacheRequest);
          }
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!shouldRediscoverUnifiedV7Route(mode, reason)) throw error;
        assertQuoteRequestActive(options, cacheRequest);
        await deleteUnifiedRouteCache(identity, { request: cacheRequest });
        assertQuoteRequestActive(options, cacheRequest);
        plan = await discover(context, mode, request);
        assertQuoteRequestActive(options, cacheRequest);
        bestDiscoveredAt = Date.now();
      }
    } else if (cached) {
      // 周期 best discovery 不能无条件覆盖仍可执行的固定路线。V7 在部分金额区间
      // 会返回一个产出更低的“best”候选；同区块、同金额并行复算旧路线后只接受
      // 经济结果更好的 plan。旧路线失效时仍自然切换到新发现路线。
      const rediscoveredAt = Date.now();
      const [cachedOutcome, discoveredOutcome] = await Promise.allSettled([
        refreshCached(context, mode, request, cached.plan).then((candidate) => {
          assertPlan(context, candidate);
          return candidate;
        }),
        discover(context, mode, request).then((candidate) => {
          assertPlan(context, candidate);
          return candidate;
        }),
      ]);
      assertQuoteRequestActive(options, cacheRequest);
      bestDiscoveredAt = rediscoveredAt;
      if (cachedOutcome.status === 'fulfilled' && discoveredOutcome.status === 'fulfilled') {
        plan = selectPreferredUnifiedV7Candidate(
          context,
          { source: CACHED_ROUTE_SOURCE, plan: cachedOutcome.value },
          { source: LATEST_CONTRACT_QUOTE_SOURCE, plan: discoveredOutcome.value },
          developmentComparisons,
          request,
        );
      } else if (cachedOutcome.status === 'fulfilled') {
        plan = cachedOutcome.value;
      } else if (discoveredOutcome.status === 'fulfilled') {
        plan = discoveredOutcome.value;
      } else {
        const cachedReason = cachedOutcome.reason instanceof Error
          ? cachedOutcome.reason.message
          : String(cachedOutcome.reason);
        if (shouldRediscoverUnifiedV7Route(mode, cachedReason)) {
          await deleteUnifiedRouteCache(identity, { request: cacheRequest });
          assertQuoteRequestActive(options, cacheRequest);
        }
        throw discoveredOutcome.reason;
      }
    } else {
      plan = await discover(context, mode, request);
      assertQuoteRequestActive(options, cacheRequest);
      bestDiscoveredAt = Date.now();
    }
    assertPlan(context, plan);
    const visibleSlippageBps = request.slippageBps;
    const currentExecution = executionPlan(context.quoteSide, plan);
    if (
      request.slippageBps < 1000
      && currentExecution.mainRoute.legs.some((leg) => leg.venueKey.toLowerCase() === FST_SWAP_VENUE_KEY)
    ) {
      const protectedRequest = { ...request, slippageBps: 1000 };
      const previousPlan = plan;
      plan = await refreshCached(context, mode, protectedRequest, previousPlan);
      assertQuoteRequestActive(options, cacheRequest);
      assertPlan(context, plan);
      if (routeHashFor(context.quoteSide, plan).toLowerCase()
        !== routeHashFor(context.quoteSide, previousPlan).toLowerCase()) {
        try {
          const discovered = await discover(context, mode, protectedRequest);
          assertQuoteRequestActive(options, cacheRequest);
          assertPlan(context, discovered);
          plan = selectPreferredUnifiedV7Candidate(
            context,
            { source: CACHED_ROUTE_SLIPPAGE_SOURCE, plan },
            { source: LATEST_CONTRACT_QUOTE_SOURCE, plan: discovered },
            developmentComparisons,
            protectedRequest,
          );
          bestDiscoveredAt = Date.now();
        } catch {
          // 保护滑点下的固定路线候选有效时，best discovery 失败只省略经济性对比。
          assertQuoteRequestActive(options, cacheRequest);
        }
      }
      Object.assign(request, protectedRequest);
    }
    const execution = executionPlan(context.quoteSide, plan);
    const internalAmountIn = context.quoteSide === 'exactIn'
      ? (request as UnifiedExactInputRequest).amountIn
      : (plan as UnifiedExactOutputPlan).requiredAmountIn;
    const internalDetails = mode === 'internal'
      ? await loadUnifiedV7InternalDetails(context, internalAmountIn)
      : undefined;
    assertQuoteRequestActive(options, cacheRequest);
    const cacheWrite = await setUnifiedRouteCache({
      identity,
      plan,
      routeHash: execution.mainRoute.routeHash,
      origin: 'trade',
      lastUsedAt: Date.now(),
      lastPriceBestDiscoveredAt: bestDiscoveredAt,
      lastExecutionQuoteAt: Date.now(),
    }, { request: cacheRequest });
    if (cacheWrite !== 'committed') throw new DOMException('Aborted', 'AbortError');
    assertQuoteRequestActive(options, cacheRequest);
    if (import.meta.env.DEV) {
      const {
        buildUnifiedV7DiscardedQuoteDiagnostic,
        recheckUnifiedV7DiscardedQuoteComparisons,
        retainUnifiedV7DevelopmentDiagnostic,
      } = await import('./development-diagnostic');
      await recheckUnifiedV7DiscardedQuoteComparisons(
        developmentComparisons,
        async (comparison) => {
          const rechecked = await refreshCached(
            context,
            mode,
            comparison.request,
            comparison.discarded.plan,
          );
          assertQuoteRequestActive(options, cacheRequest);
          assertPlan(context, rechecked);
          return rechecked;
        },
      );
      assertQuoteRequestActive(options, cacheRequest);
      const nextDiagnostic = developmentComparisons
        .map(buildUnifiedV7DiscardedQuoteDiagnostic)
        .filter((message): message is string => Boolean(message))
        .join('\n\n') || undefined;
      retainUnifiedV7DevelopmentDiagnostic(cacheRequest.key, nextDiagnostic);
    }
    const result = buildResult(
      context,
      options.requestKey,
      mode,
      request,
      plan,
      visibleSlippageBps,
      internalDetails,
    );
    return result;
  }
}

function buildResult(
  context: QuoteRequestContext,
  requestKey: string,
  mode: UnifiedTradeMode,
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
  visibleSlippageBps = request.slippageBps,
  internalDetails?: InternalQuoteDetails,
): QuoteResult {
  const exactInput = context.quoteSide === 'exactIn';
  const execution = executionPlan(context.quoteSide, plan);
  const exactOutput = exactInput ? undefined : plan as UnifiedExactOutputPlan;
  const amountIn = exactInput ? (request as UnifiedExactInputRequest).amountIn : exactOutput!.requiredAmountIn;
  const amountOut = exactInput ? execution.expectedUserAmountOut : (request as UnifiedExactOutputRequest).amountOut;
  const displayAmountOutMin = exactInput
    ? request.slippageBps === visibleSlippageBps
      ? execution.userAmountOutMin
      : amountOut * BigInt(10_000 - visibleSlippageBps) / 10_000n
    : undefined;
  const previewRequest: PreviewRequest = {
    chainId: context.chainId,
    tokenIn: request.tokenIn,
    tokenOut: request.tokenOut,
    quoteSide: toRouteFiQuoteSide(context.quoteSide),
    slippageBps: visibleSlippageBps,
    feeMode: 'FROM_OUTPUT_CONVERT',
    feeConfigVersion: context.feeConfigVersion,
    user: context.account,
    ...(exactInput ? { amountIn: amountIn.toString() } : { amountOut: amountOut.toString() }),
  };
  const route = execution.mainRoute;
  const routeTokens = route.legs.length
    ? [route.legs[0]!.tokenIn, ...route.legs.map((leg) => leg.tokenOut)]
    : [request.tokenIn, request.tokenOut];
  const routeLabel = buildRouteFiRouteLabel(route.legs);
  const routeProtocols = buildUnifiedV7ProtocolLabels(mode, route, context.internalAggregatorIntent);
  const preview: PreviewQuote = {
    previewQuoteId: `unified-v7-${requestKey}`,
    routeSnapshotKey: route.routeHash,
    quoteSide: previewRequest.quoteSide,
    expectedAmountOut: exactInput ? amountOut.toString() : undefined,
    amountOutMin: displayAmountOutMin?.toString(),
    requiredAmountIn: exactInput ? amountIn.toString() : exactOutput!.requiredAmountIn.toString(),
    maxAmountIn: exactInput ? undefined : exactOutput!.maxAmountIn.toString(),
    requestedAmountOut: exactInput ? undefined : amountOut.toString(),
    rawExpectedAmountOut: exactInput ? amountOut.toString() : undefined,
    route: {
      label: routeLabel,
      path: routeTokens,
      protocols: routeProtocols,
      poolAddress: route.legs[0]?.pool,
      legs: route.legs,
    },
    source: 'unified-single-plan-v7',
  };
  const raw: UnifiedV7RawQuote = {
    kind: 'unified-single-plan-v7',
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    mode,
    quoteSide: context.quoteSide,
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    approvalSpender: BSC_UNIFIED_V7_PROFILE.executor,
    request,
    plan,
    executionPlan: execution,
    route,
    quotedAt: Date.now(),
    params: {
      tokenIn: request.tokenIn,
      tokenOut: request.tokenOut,
      amountIn: exactInput ? amountIn : 0n,
      amountOut: exactInput ? 0n : amountOut,
      feeMode: 2,
    },
    quote: {
      ok: true,
      route,
      amountIn,
      amountOut,
      amountOutMin: exactInput ? execution.userAmountOutMin : 0n,
      requiredAmountIn: exactOutput?.requiredAmountIn ?? amountIn,
      maxAmountIn: exactOutput?.maxAmountIn ?? amountIn,
      feeAmount: execution.sourceFeeAmount,
      feeToken: execution.feeAnchor,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: `0x${'0'.repeat(64)}`,
    },
    config: {
      enabled: true,
      chainId: 56,
      chainName: 'BNB Smart Chain',
      nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
      contracts: {
        quoteEngine: BSC_UNIFIED_V7_PROFILE.quoteFacade,
        swapExecutor: BSC_UNIFIED_V7_PROFILE.executor,
      },
      defaultSlippageBps: BSC_UNIFIED_V7_PROFILE.defaultSlippageBps,
      defaultDeadlineSeconds: 0,
    },
  };
  return {
    sourceId: 'unified-v7',
    requestKey,
    inputAmount: amountIn.toString(),
    outputAmount: amountOut.toString(),
    routeLabel,
    routeTokens,
    dexType: routeLabel,
    minReceiveAmount: displayAmountOutMin?.toString(),
    maxPayAmount: exactOutput?.maxAmountIn.toString(),
    previewRequest,
    preview,
    internalDetails,
    raw,
  };
}
