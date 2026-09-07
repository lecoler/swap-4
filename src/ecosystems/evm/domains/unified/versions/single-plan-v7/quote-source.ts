import { describeUnifiedTrade } from '../../core/trade-presentation';
import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  type Abi,
} from 'viem';
import { decimalToUnits } from '../../../../../../shared/amount';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { getCommonTokens } from '../../../tokens/common-tokens';
import type { Address, PreviewQuote, PreviewRequest } from '../../../trading/types';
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
import { QuoteUnsupportedError, toPreviewQuoteSide } from '../../../quotes/quote-source';
import { buildBscInternalAggregatorProtocolLabels } from '../../../quotes/internal/aggregator/bsc-internal-aggregator-route';
import {
  beginUnifiedRouteCacheRequest,
  deleteUnifiedRouteCache,
  getUnifiedRouteCache,
  isUnifiedRouteCacheRequestCurrent,
  setUnifiedRouteCache,
  type UnifiedRouteCacheIdentity,
  type UnifiedRouteCacheRecord,
  type UnifiedRouteCacheRequest,
} from '../../core/route-cache';
import { createUnifiedQuoteRpcClient } from '../../core/rpc-client';
import type {
  UnifiedExactInputRequest,
  UnifiedExactOutputPlan,
  UnifiedExactOutputRequest,
  UnifiedExecutionPlan,
  UnifiedTradeMode,
  UnifiedV7RawQuote,
} from '../../core/types';
import {
  BSC_UNIFIED_V7_PROFILE,
  isBscUnifiedV7Chain,
  resolveBscUnifiedV7DeploymentLane,
  type BscUnifiedV7DeploymentLane,
} from '../../chains/bsc/profile';
import { resolveBscUnifiedV7ApprovalSpender } from '../../chains/bsc/internal-intent';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from './abi';
import { buildUnifiedV7ChildRoutingHints } from './child-routing-hints';
import { hashUnifiedV7RouteLegs } from './route-hash';

const FST_SWAP_VENUE_KEY = routeFiVenueKey('FST_SWAP').toLowerCase();
const DETERMINISTIC_ROUTE_FAILURES = new Set([
  'PLAN_STALE',
  'FIXED_LEG_FAILED',
  'INPUT_REQUOTE_FAILED',
  'INSUFFICIENT_OUTPUT',
  'SMALL_POOL',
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

function identityFor(
  context: QuoteRequestContext,
  mode: UnifiedTradeMode,
  lane: BscUnifiedV7DeploymentLane,
): UnifiedRouteCacheIdentity {
  return {
    chainId: context.chainId,
    protocolVersion: BSC_UNIFIED_V7_PROFILE.protocolVersion,
    quoteFacade: lane.quoteFacade,
    executor: lane.executor,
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

async function callQuote<T>(
  lane: BscUnifiedV7DeploymentLane,
  functionName: string,
  args: readonly unknown[],
): Promise<QuoteTuple<T>> {
  const data = encodeFunctionData({
    abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as Abi,
    functionName,
    args,
  });
  const response = await createUnifiedQuoteRpcClient(56).call({
    to: lane.quoteFacade,
    data,
    gas: lane.quoteCallGas,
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
): ReturnType<typeof buildUnifiedV7ChildRoutingHints> {
  return buildUnifiedV7ChildRoutingHints([context.inputToken, context.outputToken]);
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
    const { loadBscInternalAggregatorDetails } = await import('../../../quotes/internal/aggregator/bsc-internal-aggregator-details');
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
  lane: BscUnifiedV7DeploymentLane,
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<readonly RouteFiOnchainRouteLeg[]> {
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) return [];
  const [ok, plan, reason] = await callQuote<UnifiedExecutionPlan>(lane, 'quoteBestExactInputV7', [{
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
  lane: BscUnifiedV7DeploymentLane,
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
    ? await discoverStandardSegment(lane, routeIn, settlement, discoveryAmountIn)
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
        lane,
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
  lane: BscUnifiedV7DeploymentLane,
): Promise<UnifiedExecutionPlan | UnifiedExactOutputPlan> {
  const functionName = resolveUnifiedV7QuoteFunctionName(mode, context.quoteSide, false);
  let args: readonly unknown[];
  if (mode === 'internal') {
    args = [request, await buildInternalRoute(context, request, lane)];
  } else if (mode === 'parent-child') {
    args = [request, buildUnifiedV7ChildHints(context)];
  } else {
    args = [request];
  }
  const [ok, plan, reason] = await callQuote<UnifiedExecutionPlan | UnifiedExactOutputPlan>(
    lane,
    functionName,
    args,
  );
  if (!ok) throw new Error(decodeReason(reason));
  return plan;
}

async function refreshCached(
  context: QuoteRequestContext,
  mode: UnifiedTradeMode,
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
  lane: BscUnifiedV7DeploymentLane,
): Promise<UnifiedExecutionPlan | UnifiedExactOutputPlan> {
  const functionName = resolveUnifiedV7QuoteFunctionName(mode, context.quoteSide, true);
  const [ok, next, reason] = await callQuote<UnifiedExecutionPlan | UnifiedExactOutputPlan>(
    lane,
    functionName,
    [request, plan],
  );
  if (!ok) throw new Error(decodeReason(reason));
  return next;
}

async function verifyDiscoveredInternalExactOutput(
  context: QuoteRequestContext,
  mode: UnifiedTradeMode,
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
  discoveredPlan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
  lane: BscUnifiedV7DeploymentLane,
  options: QuoteRequestOptions,
  cacheRequest: UnifiedRouteCacheRequest,
): Promise<UnifiedExecutionPlan | UnifiedExactOutputPlan> {
  if (mode !== 'internal' || context.quoteSide !== 'exactOut') return discoveredPlan;

  // quoteInternalExactOutputV7 负责完整寻路，但其返回的 requiredAmountIn 仍需按已选
  // 固定 Route 即时重报价。未复核的数量会让接收框编辑后短暂出现错误价格影响，直到
  // 下一轮缓存 Route 刷新才自行恢复。
  const discoveredRouteHash = executionPlan(context.quoteSide, discoveredPlan)
    .mainRoute.routeHash.toLowerCase();
  const verifiedPlan = await refreshCached(context, mode, request, discoveredPlan, lane);
  assertQuoteRequestActive(options, cacheRequest);
  assertPlan(context, verifiedPlan);
  if (
    executionPlan(context.quoteSide, verifiedPlan).mainRoute.routeHash.toLowerCase()
      !== discoveredRouteHash
  ) {
    throw new Error('UNIFIED_DISCOVERED_ROUTE_VERIFICATION_MISMATCH');
  }
  return verifiedPlan;
}

function executionPlan(
  side: QuoteRequestContext['quoteSide'],
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): UnifiedExecutionPlan {
  return side === 'exactIn'
    ? plan as UnifiedExecutionPlan
    : (plan as UnifiedExactOutputPlan).executionPlan;
}

export function buildUnifiedV7BestDiscoveryAmountKey(
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
): string {
  return 'amountIn' in request
    ? `exactIn:${request.amountIn}`
    : `exactOut:${request.amountOut}`;
}

export function shouldRunUnifiedV7BestDiscovery(
  cached: Pick<UnifiedRouteCacheRecord,
    'lastBestDiscoveryAmountKey' | 'lastBestDiscoveryAttemptedAt' | 'lastPriceBestDiscoveredAt'> | undefined,
  amountKey: string,
  now = Date.now(),
): boolean {
  if (!cached || cached.lastBestDiscoveryAmountKey !== amountKey) return true;
  const lastAttemptedAt = cached.lastBestDiscoveryAttemptedAt
    ?? cached.lastPriceBestDiscoveredAt
    ?? 0;
  return now - lastAttemptedAt >= SWAP_REFRESH_POLICY.routeRediscoveryMs;
}

function assertQuoteRequestActive(
  options: QuoteRequestOptions,
  request: UnifiedRouteCacheRequest,
): void {
  if (options.signal?.aborted || !isUnifiedRouteCacheRequestCurrent(request)) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

interface PreparedUnifiedV7Quote {
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest;
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
  visibleSlippageBps: number;
  internalDetails?: InternalQuoteDetails;
}

async function prepareUnifiedV7Quote(
  context: QuoteRequestContext,
  mode: UnifiedTradeMode,
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest,
  initialPlan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
  lane: BscUnifiedV7DeploymentLane,
  options: QuoteRequestOptions,
  cacheRequest: UnifiedRouteCacheRequest,
): Promise<PreparedUnifiedV7Quote> {
  let plan = initialPlan;
  let effectiveRequest: UnifiedExactInputRequest | UnifiedExactOutputRequest = { ...request };
  const visibleSlippageBps = request.slippageBps;
  const currentExecution = executionPlan(context.quoteSide, plan);
  if (
    request.slippageBps < 1000
    && currentExecution.mainRoute.legs.some((leg) => leg.venueKey.toLowerCase() === FST_SWAP_VENUE_KEY)
  ) {
    effectiveRequest = { ...request, slippageBps: 1000 };
    plan = await refreshCached(context, mode, effectiveRequest, plan, lane);
    assertQuoteRequestActive(options, cacheRequest);
    assertPlan(context, plan);
  }
  const internalAmountIn = context.quoteSide === 'exactIn'
    ? (effectiveRequest as UnifiedExactInputRequest).amountIn
    : (plan as UnifiedExactOutputPlan).requiredAmountIn;
  const internalDetails = mode === 'internal'
    ? await loadUnifiedV7InternalDetails(context, internalAmountIn)
    : undefined;
  assertQuoteRequestActive(options, cacheRequest);
  return { request: effectiveRequest, plan, visibleSlippageBps, internalDetails };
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
    const lane = resolveBscUnifiedV7DeploymentLane(mode, context.quoteSide);
    const request = requestFor(context);
    const identity = identityFor(context, mode, lane);
    const cacheRequest = beginUnifiedRouteCacheRequest(identity);
    const cached = await getUnifiedRouteCache(identity);
    assertQuoteRequestActive(options, cacheRequest);
    const amountKey = buildUnifiedV7BestDiscoveryAmountKey(request);
    const runBestDiscovery = shouldRunUnifiedV7BestDiscovery(cached, amountKey);
    let prepared: PreparedUnifiedV7Quote;
    let bestDiscoveredAt = cached?.lastPriceBestDiscoveredAt;
    let bestDiscoveryAmountKey = cached?.lastBestDiscoveryAmountKey;
    let bestDiscoveryAttemptedAt = cached?.lastBestDiscoveryAttemptedAt;
    if (cached && runBestDiscovery) {
      let discoveryCompleted = false;
      const cachedOutcome = refreshCached(context, mode, request, cached.plan, lane)
        .then(async (plan) => {
          assertQuoteRequestActive(options, cacheRequest);
          assertPlan(context, plan);
          const next = await prepareUnifiedV7Quote(
            context,
            mode,
            request,
            plan,
            lane,
            options,
            cacheRequest,
          );
          if (!discoveryCompleted && options.onProgress) {
            try {
              options.onProgress(buildResult(
                context,
                options.requestKey,
                mode,
                next.request,
                next.plan,
                next.visibleSlippageBps,
                next.internalDetails,
                lane,
                true,
              ));
            } catch {
              // 过渡报价只用于保持当前金额的缓存 Route 展示；消费方异常不能阻断最终完整寻路。
            }
          }
          return { prepared: next } as const;
        })
        .catch((error: unknown) => ({ error }) as const);
      bestDiscoveryAmountKey = amountKey;
      bestDiscoveryAttemptedAt = Date.now();
      try {
        const discoveredPlan = await discover(context, mode, request, lane);
        assertQuoteRequestActive(options, cacheRequest);
        assertPlan(context, discoveredPlan);
        const plan = await verifyDiscoveredInternalExactOutput(
          context,
          mode,
          request,
          discoveredPlan,
          lane,
          options,
          cacheRequest,
        );
        discoveryCompleted = true;
        prepared = await prepareUnifiedV7Quote(
          context,
          mode,
          request,
          plan,
          lane,
          options,
          cacheRequest,
        );
        bestDiscoveredAt = Date.now();
      } catch (discoveryError) {
        discoveryCompleted = true;
        assertQuoteRequestActive(options, cacheRequest);
        const fallback = await cachedOutcome;
        assertQuoteRequestActive(options, cacheRequest);
        if ('prepared' in fallback) {
          prepared = fallback.prepared;
        } else {
          const cachedReason = fallback.error instanceof Error
            ? fallback.error.message
            : String(fallback.error);
          if (shouldRediscoverUnifiedV7Route(mode, cachedReason)) {
            await deleteUnifiedRouteCache(identity, { request: cacheRequest });
          }
          throw discoveryError;
        }
      }
    } else if (cached) {
      try {
        const plan = await refreshCached(context, mode, request, cached.plan, lane);
        assertQuoteRequestActive(options, cacheRequest);
        assertPlan(context, plan);
        prepared = await prepareUnifiedV7Quote(
          context,
          mode,
          request,
          plan,
          lane,
          options,
          cacheRequest,
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!shouldRediscoverUnifiedV7Route(mode, reason)) throw error;
        assertQuoteRequestActive(options, cacheRequest);
        await deleteUnifiedRouteCache(identity, { request: cacheRequest });
        assertQuoteRequestActive(options, cacheRequest);
        bestDiscoveryAmountKey = amountKey;
        bestDiscoveryAttemptedAt = Date.now();
        const discoveredPlan = await discover(context, mode, request, lane);
        assertQuoteRequestActive(options, cacheRequest);
        assertPlan(context, discoveredPlan);
        const plan = await verifyDiscoveredInternalExactOutput(
          context,
          mode,
          request,
          discoveredPlan,
          lane,
          options,
          cacheRequest,
        );
        prepared = await prepareUnifiedV7Quote(
          context,
          mode,
          request,
          plan,
          lane,
          options,
          cacheRequest,
        );
        bestDiscoveredAt = Date.now();
      }
    } else {
      bestDiscoveryAmountKey = amountKey;
      bestDiscoveryAttemptedAt = Date.now();
      const discoveredPlan = await discover(context, mode, request, lane);
      assertQuoteRequestActive(options, cacheRequest);
      assertPlan(context, discoveredPlan);
      const plan = await verifyDiscoveredInternalExactOutput(
        context,
        mode,
        request,
        discoveredPlan,
        lane,
        options,
        cacheRequest,
      );
      prepared = await prepareUnifiedV7Quote(
        context,
        mode,
        request,
        plan,
        lane,
        options,
        cacheRequest,
      );
      bestDiscoveredAt = Date.now();
    }
    const execution = executionPlan(context.quoteSide, prepared.plan);
    assertQuoteRequestActive(options, cacheRequest);
    const cacheWrite = await setUnifiedRouteCache({
      identity,
      plan: prepared.plan,
      routeHash: execution.mainRoute.routeHash,
      origin: 'trade',
      lastUsedAt: Date.now(),
      lastPriceBestDiscoveredAt: bestDiscoveredAt,
      lastBestDiscoveryAmountKey: bestDiscoveryAmountKey,
      lastBestDiscoveryAttemptedAt: bestDiscoveryAttemptedAt,
      lastExecutionQuoteAt: Date.now(),
    }, { request: cacheRequest });
    if (cacheWrite !== 'committed') throw new DOMException('Aborted', 'AbortError');
    assertQuoteRequestActive(options, cacheRequest);
    const result = buildResult(
      context,
      options.requestKey,
      mode,
      prepared.request,
      prepared.plan,
      prepared.visibleSlippageBps,
      prepared.internalDetails,
      lane,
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
  lane: BscUnifiedV7DeploymentLane = resolveBscUnifiedV7DeploymentLane(mode, context.quoteSide),
  provisional = false,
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
    quoteSide: toPreviewQuoteSide(context.quoteSide),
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
  const approvalSpender = context.internalAggregatorIntent
    ? resolveBscUnifiedV7ApprovalSpender({
      kind: context.internalAggregatorIntent.kind,
      direction: context.internalAggregatorIntent.direction,
      configuredSpender: context.internalAggregatorIntent.approvalSpenderAddress,
      executor: lane.executor,
    })
    : lane.executor;
  const raw: UnifiedV7RawQuote = {
    kind: 'unified-single-plan-v7',
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    mode,
    quoteSide: context.quoteSide,
    deploymentLane: lane.id,
    quoteFacade: lane.quoteFacade,
    executor: lane.executor,
    approvalSpender,
    attemptGasLimit: lane.attemptGasLimit,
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
        quoteEngine: lane.quoteFacade,
        swapExecutor: lane.executor,
      },
      defaultSlippageBps: BSC_UNIFIED_V7_PROFILE.defaultSlippageBps,
      defaultDeadlineSeconds: 0,
    },
  };
  return {
    sourceId: 'unified-v7',
    presentation: describeUnifiedTrade(raw),
    requestKey,
    ...(provisional ? { provisional: true } : {}),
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
