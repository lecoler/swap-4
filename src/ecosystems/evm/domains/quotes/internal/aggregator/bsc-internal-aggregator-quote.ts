import { decimalToUnits } from '../../../../../../shared/amount';
import { t } from '../../../../../../shared/i18n';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type { QuoteRequestContext, QuoteResult } from '../../quote-source';
import type { InternalPoolMatch } from '../internal-pool-types';
import {
  buildBscInternalAggregatorRouteCacheContext,
  deleteBscInternalAggregatorRouteCacheEntry,
  getBscInternalAggregatorRouteCacheEntry,
  requestBscInternalAggregatorSeed,
  runBscInternalAggregatorBackgroundSingleFlight,
  runBscInternalAggregatorUserSingleFlight,
  setBscInternalAggregatorRouteCacheEntry,
  type BscInternalAggregatorRouteCacheContext,
  type BscInternalAggregatorRouteCacheEntry,
} from '../../../../features/swap/quote/bsc-internal-aggregator-route-cache';
import { loadBscInternalAggregatorProfile } from './bsc-internal-aggregator-config';
import {
  hashBscInternalAggregatorRoute,
  quoteBestBscInternalAggregatorExactInput,
  quoteBscInternalAggregatorFixedRoute,
} from './bsc-internal-aggregator-client';
import { loadBscInternalAggregatorDetails } from './bsc-internal-aggregator-details';
import {
  appendBscInternalMarketLeg,
  bscInternalAggregatorPlatformLabel,
  buildBscInternalAggregatorProtocolLabels,
  buildBscInternalOnlyRoute,
  projectBscInternalAggregatorRouteTokens,
  validateBscInternalOnlyRoute,
  validateBscInternalAggregatorRoute,
} from './bsc-internal-aggregator-route';
import {
  BSC_INTERNAL_AGGREGATOR_FEE_MODE,
  BSC_INTERNAL_AGGREGATOR_PROVIDER,
  type BscInternalAggregatorIntent,
  type BscInternalAggregatorProfile,
  type BscInternalAggregatorQuoteParams,
  type BscInternalAggregatorQuoteResult,
  type BscInternalAggregatorRawQuote,
  type BscInternalAggregatorRoute,
} from './bsc-internal-aggregator-types';
import { canFallbackBscInternalAggregatorToOfficial } from './bsc-internal-aggregator-errors';
import { reprojectBscInternalAggregatorProtection } from './bsc-internal-aggregator-protection';
import { resolveBscInternalAggregatorApprovalSpender } from './bsc-internal-aggregator-intent';

const QUOTE_TTL_MS = 15_000;
const RECENT_ROUTE_DISCOVERY_REUSE_MS = 1_000;

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
}

function assertProfileIdentity(
  profile: BscInternalAggregatorProfile,
  intent: BscInternalAggregatorIntent,
): void {
  const approvalSpender = resolveBscInternalAggregatorApprovalSpender({
    profile,
    kind: intent.kind,
    direction: intent.direction,
  });
  if (
    !profile.enabled
    || profile.chainId !== 56
    || profile.protocolType !== 7
    || profile.abiVersion !== 'bsc-internal-market-v1'
    || profile.configVersion !== intent.configVersion
    || !sameAddress(profile.contracts.quoteEngine, intent.quoteEngineAddress)
    || !sameAddress(profile.contracts.swapExecutor, intent.swapExecutorAddress)
    || !sameAddress(profile.contracts.approvalSpender, intent.swapExecutorAddress)
    || !sameAddress(approvalSpender, intent.approvalSpenderAddress)
    || !sameAddress(profile.contracts.internalMarketAdapter, intent.adapterAddress)
    || profile.venues[intent.kind].venueKey.toLowerCase() !== intent.venueKey.toLowerCase()
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_CONFIG_CHANGED');
}

function assertContextIdentity(input: {
  context: QuoteRequestContext;
  match: InternalPoolMatch;
  intent: BscInternalAggregatorIntent;
}): void {
  const { context, intent, match } = input;
  if (
    context.chainId !== 56
    || intent.chainId !== 56
    || intent.provider !== BSC_INTERNAL_AGGREGATOR_PROVIDER
    || context.quoteSide !== 'exactIn'
    || intent.kind !== match.kind
    || intent.direction !== (match.isSell ? 'sell' : 'buy')
    || intent.quoteSide !== 'exactIn'
    || context.inputToken.chainId !== 56
    || context.outputToken.chainId !== 56
    || !sameAddress(context.inputToken.address, intent.selectedInputTokenAddress)
    || !sameAddress(context.outputToken.address, intent.selectedOutputTokenAddress)
    || !sameAddress(match.mainTokenAddress, intent.mainTokenAddress)
    || !sameAddress(match.raisedTokenAddress, intent.actualRaisedTokenAddress)
    || intent.nativeIn !== sameAddress(context.inputToken.address, ZERO_ADDRESS)
    || intent.nativeOut !== sameAddress(context.outputToken.address, ZERO_ADDRESS)
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_EXECUTION_IDENTITY_CHANGED');
}

function buildParams(
  intent: BscInternalAggregatorIntent,
  amountIn: bigint,
  tokenOut = intent.quoteParamTokenOutAddress,
  tokenIn = intent.quoteParamTokenInAddress,
): BscInternalAggregatorQuoteParams {
  return {
    tokenIn,
    tokenOut,
    amountIn,
    amountOut: 0n,
    feeMode: BSC_INTERNAL_AGGREGATOR_FEE_MODE,
  };
}

const ZERO_BYTES32 = `0x${'00'.repeat(32)}` as const;

export function assertSuccessfulBscInternalAggregatorQuote(input: {
  quote: BscInternalAggregatorQuoteResult;
  params: BscInternalAggregatorQuoteParams;
  route: BscInternalAggregatorRoute;
  intent: BscInternalAggregatorIntent;
}): void {
  if (!input.quote.ok) throw new Error('BSC_INTERNAL_AGGREGATOR_NO_ROUTE');
  if (input.quote.reason.toLowerCase() !== ZERO_BYTES32) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_QUOTE_REASON_UNEXPECTED');
  }
  validateBscInternalAggregatorRoute(input.route, input.intent, input.route.routeHash);
  validateBscInternalAggregatorRoute(input.quote.route, input.intent, input.route.routeHash);
  if (
    input.params.amountIn <= 0n
    || input.quote.amountIn !== input.params.amountIn
    || input.quote.amountOut <= 0n
    || !sameAddress(input.params.tokenIn, input.intent.quoteParamTokenInAddress)
    || !sameAddress(input.params.tokenOut, input.intent.quoteParamTokenOutAddress)
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_QUOTE_INVALID');
  const feeToken = input.quote.feeToken;
  if (
    !sameAddress(feeToken, ZERO_ADDRESS)
    && !input.route.legs.some((leg) => (
      sameAddress(feeToken, leg.tokenIn) || sameAddress(feeToken, leg.tokenOut)
    ))
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_FEE_TOKEN_INVALID');
}

function assertSuccessfulBscInternalAggregatorSellStage(input: {
  quote: BscInternalAggregatorQuoteResult;
  params: BscInternalAggregatorQuoteParams;
  route: BscInternalAggregatorRoute;
  intent: BscInternalAggregatorIntent;
}): void {
  if (!input.quote.ok) throw new Error('BSC_INTERNAL_AGGREGATOR_NO_INTERNAL_SELL_ROUTE');
  if (input.quote.reason.toLowerCase() !== ZERO_BYTES32) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_QUOTE_REASON_UNEXPECTED');
  }
  validateBscInternalOnlyRoute(input.route, input.intent, input.route.routeHash);
  validateBscInternalOnlyRoute(input.quote.route, input.intent, input.route.routeHash);
  if (
    input.intent.direction !== 'sell'
    || input.params.amountIn <= 0n
    || input.quote.amountIn !== input.params.amountIn
    || input.quote.amountOut <= 0n
    || !sameAddress(input.params.tokenIn, input.intent.mainTokenAddress)
    || !sameAddress(input.params.tokenOut, input.intent.settlementRouteTokenAddress)
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_INTERNAL_SELL_QUOTE_INVALID');
  const feeToken = input.quote.feeToken;
  if (
    !sameAddress(feeToken, ZERO_ADDRESS)
    && !input.route.legs.some((leg) => (
      sameAddress(feeToken, leg.tokenIn) || sameAddress(feeToken, leg.tokenOut)
    ))
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_FEE_TOKEN_INVALID');
}

async function quoteFixedRoute(input: {
  profile: BscInternalAggregatorProfile;
  intent: BscInternalAggregatorIntent;
  params: BscInternalAggregatorQuoteParams;
  route: BscInternalAggregatorRoute;
  slippageBps: number;
  account?: `0x${string}`;
  signal?: AbortSignal;
}): Promise<BscInternalAggregatorQuoteResult> {
  validateBscInternalAggregatorRoute(input.route, input.intent, input.route.routeHash);
  const quote = await quoteBscInternalAggregatorFixedRoute(input);
  assertSuccessfulBscInternalAggregatorQuote({ quote, params: input.params, route: input.route, intent: input.intent });
  return quote;
}

async function discoverRouteAndQuote(input: {
  profile: BscInternalAggregatorProfile;
  intent: BscInternalAggregatorIntent;
  params: BscInternalAggregatorQuoteParams;
  slippageBps: number;
  account?: `0x${string}`;
  signal?: AbortSignal;
  cacheContext: BscInternalAggregatorRouteCacheContext;
  shouldCommit?: () => boolean;
}): Promise<{
  route: BscInternalAggregatorRoute;
  quote: BscInternalAggregatorQuoteResult;
  settlementAmountIn: bigint;
}> {
  assertNotAborted(input.signal);
  const direct = sameAddress(
    input.intent.direction === 'sell'
      ? input.intent.routeOutputTokenAddress
      : input.intent.routeInputTokenAddress,
    input.intent.settlementRouteTokenAddress,
  );
  let ordinaryLegs: BscInternalAggregatorRoute['legs'] | undefined;
  let settlementAmountIn = input.params.amountIn;
  if (!direct && input.intent.direction === 'buy') {
    const discoveryParams = buildParams(
      input.intent,
      input.params.amountIn,
      input.intent.settlementRouteTokenAddress,
    );
    const discovered = await quoteBestBscInternalAggregatorExactInput({
      profile: input.profile,
      params: discoveryParams,
      slippageBps: input.slippageBps,
      account: input.account,
      signal: input.signal,
    });
    if (
      !discovered.ok
      || discovered.amountIn !== input.params.amountIn
      || discovered.amountOut <= 0n
      || !discovered.route.legs.length
    ) throw new Error('BSC_INTERNAL_AGGREGATOR_NO_SETTLEMENT_ROUTE');
    ordinaryLegs = discovered.route.legs;
    settlementAmountIn = discovered.amountOut;
  }
  if (!direct && input.intent.direction === 'sell') {
    const internalUnhashedRoute = buildBscInternalOnlyRoute(input.intent);
    const internalRouteHash = await hashBscInternalAggregatorRoute({
      profile: input.profile,
      route: internalUnhashedRoute,
      account: input.account,
      signal: input.signal,
    });
    const internalRoute = validateBscInternalOnlyRoute(
      { ...internalUnhashedRoute, routeHash: internalRouteHash },
      input.intent,
      internalRouteHash,
    );
    const internalParams = buildParams(
      input.intent,
      input.params.amountIn,
      input.intent.settlementRouteTokenAddress,
      input.intent.mainTokenAddress,
    );
    const internalQuote = await quoteBscInternalAggregatorFixedRoute({
      profile: input.profile,
      params: internalParams,
      route: internalRoute,
      slippageBps: input.slippageBps,
      account: input.account,
      signal: input.signal,
    });
    assertSuccessfulBscInternalAggregatorSellStage({
      quote: internalQuote,
      params: internalParams,
      route: internalRoute,
      intent: input.intent,
    });
    settlementAmountIn = internalQuote.amountOut;
    const discoveryParams = buildParams(
      input.intent,
      settlementAmountIn,
      input.intent.quoteParamTokenOutAddress,
      input.intent.settlementRouteTokenAddress,
    );
    const discovered = await quoteBestBscInternalAggregatorExactInput({
      profile: input.profile,
      params: discoveryParams,
      slippageBps: input.slippageBps,
      account: input.account,
      signal: input.signal,
    });
    if (
      !discovered.ok
      || discovered.amountIn !== settlementAmountIn
      || discovered.amountOut <= 0n
      || !discovered.route.legs.length
    ) throw new Error('BSC_INTERNAL_AGGREGATOR_NO_SETTLEMENT_ROUTE');
    ordinaryLegs = discovered.route.legs;
  }
  const unhashedRoute = appendBscInternalMarketLeg({ intent: input.intent, ordinaryLegs });
  const routeHash = await hashBscInternalAggregatorRoute({
    profile: input.profile,
    route: unhashedRoute,
    account: input.account,
    signal: input.signal,
  });
  const route = validateBscInternalAggregatorRoute(
    { ...unhashedRoute, routeHash },
    input.intent,
    routeHash,
  );
  const quote = await quoteFixedRoute({ ...input, route });
  if (direct && input.intent.direction === 'sell') settlementAmountIn = quote.amountOut;
  assertNotAborted(input.signal);
  if (input.shouldCommit?.() !== false) {
    await setBscInternalAggregatorRouteCacheEntry({
      context: input.cacheContext,
      route,
      amountIn: quote.amountIn,
      amountOut: quote.amountOut,
      settlementAmountIn,
    });
  }
  return { route, quote, settlementAmountIn };
}

async function resolveRouteAndQuote(input: {
  profile: BscInternalAggregatorProfile;
  intent: BscInternalAggregatorIntent;
  params: BscInternalAggregatorQuoteParams;
  slippageBps: number;
  account?: `0x${string}`;
  signal?: AbortSignal;
  cacheContext: BscInternalAggregatorRouteCacheContext;
  shouldCommit?: () => boolean;
}): Promise<{
  route: BscInternalAggregatorRoute;
  quote: BscInternalAggregatorQuoteResult;
  settlementAmountIn: bigint;
  cacheEntry?: BscInternalAggregatorRouteCacheEntry;
}> {
  const cached = await getBscInternalAggregatorRouteCacheEntry(input.cacheContext);
  if (cached) {
    try {
      const route = validateBscInternalAggregatorRoute(cached.route, input.intent, cached.route.routeHash);
      const quote = await quoteFixedRoute({ ...input, route });
      const settlementAmountIn = sameAddress(
        input.intent.direction === 'sell'
          ? input.intent.routeOutputTokenAddress
          : input.intent.routeInputTokenAddress,
        input.intent.settlementRouteTokenAddress,
      )
        ? (input.intent.direction === 'sell' ? quote.amountOut : input.params.amountIn)
        : ((cached.baselineSettlementAmountIn * input.params.amountIn) / cached.baselineAmountIn) || 1n;
      return { route, quote, settlementAmountIn, cacheEntry: cached };
    } catch (error) {
      if (error instanceof Error && /CONFIG|IDENTITY|ROUTE_|LEG_|QUOTE_INVALID|NO_ROUTE/.test(error.message)) {
        await deleteBscInternalAggregatorRouteCacheEntry(input.cacheContext);
      } else {
        throw error;
      }
    }
  }
  return discoverRouteAndQuote(input);
}

/**
 * Re-discovers the best ordinary-market segment for the current amount.
 *
 * The foreground quote can immediately reuse a cached route, while this lane
 * updates that route in the background. A successful latest discovery asks the
 * page to quote the new cache entry again so the refreshed route is applied,
 * rather than merely becoming available for the next amount change.
 */
export async function refreshBscInternalAggregatorBestRoute(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  signal?: AbortSignal;
}): Promise<boolean> {
  const intent = input.context.internalAggregatorIntent;
  if (!intent) return false;
  assertContextIdentity({ context: input.context, match: input.match, intent });
  const routeBoundaryToken = intent.direction === 'sell'
    ? intent.routeOutputTokenAddress
    : intent.routeInputTokenAddress;
  if (sameAddress(routeBoundaryToken, intent.settlementRouteTokenAddress)) return false;

  const profile = await loadBscInternalAggregatorProfile(input.context.chainId);
  if (!profile?.enabled) return false;
  assertProfileIdentity(profile, intent);
  const amountIn = BigInt(decimalToUnits(
    input.context.payAmount,
    input.context.inputToken.decimals,
  ));
  if (amountIn <= 0n) return false;
  const cacheContext = buildBscInternalAggregatorRouteCacheContext(intent);
  const cached = await getBscInternalAggregatorRouteCacheEntry(cacheContext);
  // A cache miss is already doing foreground discovery. Do not enqueue a second
  // discovery that would supersede its cache commit merely because it ran longer
  // than the UI debounce.
  if (!cached) return false;
  if (
    cached.baselineAmountIn === amountIn
    && Date.now() - cached.updatedAt < RECENT_ROUTE_DISCOVERY_REUSE_MS
  ) return false;

  const params = buildParams(intent, amountIn);
  const requestIdentity = [
    input.requestKey,
    amountIn.toString(),
    input.context.slippageBps,
    input.context.account?.toLowerCase() ?? '',
    'best-route',
  ].join('|');
  const outcome = await runBscInternalAggregatorBackgroundSingleFlight(
    cacheContext,
    requestIdentity,
    async (isLatest) => {
      await discoverRouteAndQuote({
        profile,
        intent,
        params,
        slippageBps: input.context.slippageBps,
        account: input.context.account,
        signal: input.signal,
        cacheContext,
        shouldCommit: isLatest,
      });
      return { latest: isLatest() };
    },
  );
  assertNotAborted(input.signal);
  return outcome?.latest === true;
}

function executableIdentity(input: {
  context: QuoteRequestContext;
  intent: BscInternalAggregatorIntent;
  amountIn: bigint;
  route: BscInternalAggregatorRoute;
}): string {
  return [
    input.intent.provider,
    input.intent.chainId,
    input.context.account?.toLowerCase() ?? '',
    input.intent.kind,
    input.intent.direction,
    input.intent.quoteSide,
    input.intent.selectedInputTokenAddress.toLowerCase(),
    input.intent.selectedOutputTokenAddress.toLowerCase(),
    input.intent.nativeIn ? 1 : 0,
    input.intent.nativeOut ? 1 : 0,
    input.intent.quoteParamTokenInAddress.toLowerCase(),
    input.intent.quoteParamTokenOutAddress.toLowerCase(),
    input.intent.routeInputTokenAddress.toLowerCase(),
    input.intent.routeOutputTokenAddress.toLowerCase(),
    input.intent.mainTokenAddress.toLowerCase(),
    input.intent.actualRaisedTokenAddress.toLowerCase(),
    input.intent.settlementRouteTokenAddress.toLowerCase(),
    input.amountIn.toString(),
    input.intent.venueKey.toLowerCase(),
    input.intent.adapterAddress.toLowerCase(),
    input.intent.adapterDataHash.toLowerCase(),
    input.intent.quoteEngineAddress.toLowerCase(),
    input.intent.swapExecutorAddress.toLowerCase(),
    input.intent.approvalSpenderAddress.toLowerCase(),
    input.intent.capabilityRevision,
    input.intent.configVersion,
    input.route.routeHash.toLowerCase(),
  ].join('|');
}

export async function tryQuoteBscInternalAggregator(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  signal?: AbortSignal;
  enableBackgroundSeed?: boolean;
}): Promise<QuoteResult | undefined> {
  const intent = input.context.internalAggregatorIntent;
  if (!intent) return undefined;
  assertContextIdentity({ context: input.context, match: input.match, intent });
  const profile = await loadBscInternalAggregatorProfile(input.context.chainId);
  if (!profile?.enabled) return undefined;
  assertProfileIdentity(profile, intent);
  const amountIn = BigInt(decimalToUnits(
    input.context.payAmount,
    input.context.inputToken.decimals,
  ));
  if (amountIn <= 0n) throw new Error('BSC_INTERNAL_AGGREGATOR_AMOUNT_IN_INVALID');
  const params = buildParams(intent, amountIn);
  const cacheContext = buildBscInternalAggregatorRouteCacheContext(intent);
  const requestIdentity = [
    input.requestKey,
    amountIn.toString(),
    input.context.slippageBps,
    input.context.account?.toLowerCase() ?? '',
  ].join('|');
  const routePromise = runBscInternalAggregatorUserSingleFlight(
    cacheContext,
    requestIdentity,
    (isLatest) => resolveRouteAndQuote({
      profile,
      intent,
      params,
      slippageBps: input.context.slippageBps,
      account: input.context.account,
      signal: input.signal,
      cacheContext,
      shouldCommit: isLatest,
    }),
  );
  const detailsPromise = loadBscInternalAggregatorDetails({
    context: input.context,
    match: input.match,
    intent,
    settlementAmountIn: routePromise.then((resolved) => resolved.settlementAmountIn),
    internalAmountIn: amountIn,
  });
  const [{ route, quote, cacheEntry }, internalDetails] = await Promise.all([
    routePromise,
    detailsPromise,
  ]);
  assertNotAborted(input.signal);
  if (input.enableBackgroundSeed && cacheEntry && route.legs.length > 1) {
    void requestBscInternalAggregatorSeed({
      context: cacheContext,
      entry: cacheEntry,
      task: async (isLatest) => {
        await discoverRouteAndQuote({
          profile,
          intent,
          params,
          slippageBps: input.context.slippageBps,
          account: input.context.account,
          cacheContext,
          shouldCommit: isLatest,
        });
      },
    });
  }
  const executionIdentityBase = executableIdentity({ context: input.context, intent, amountIn, route });
  const localProtection = reprojectBscInternalAggregatorProtection({
    amountOut: quote.amountOut,
    effectiveSlippageBps: input.context.slippageBps,
    executableIdentity: executionIdentityBase,
  });
  const routeCacheIdentity = cacheContext.key;
  const raw: BscInternalAggregatorRawQuote = {
    executionProvider: BSC_INTERNAL_AGGREGATOR_PROVIDER,
    kind: intent.kind,
    match: input.match,
    intent,
    selectedInputToken: intent.selectedInputTokenAddress,
    selectedOutputToken: intent.selectedOutputTokenAddress,
    nativeIn: intent.nativeIn,
    nativeOut: intent.nativeOut,
    quoteParamTokenIn: intent.quoteParamTokenInAddress,
    quoteParamTokenOut: intent.quoteParamTokenOutAddress,
    routeInputToken: intent.routeInputTokenAddress,
    routeOutputToken: intent.routeOutputTokenAddress,
    mainToken: intent.mainTokenAddress,
    actualRaisedToken: intent.actualRaisedTokenAddress,
    settlementRouteToken: intent.settlementRouteTokenAddress,
    params,
    route,
    quote,
    effectiveSlippageBps: input.context.slippageBps,
    previewAmountOutMin: localProtection.amountOutMin,
    quoteEngine: profile.contracts.quoteEngine,
    swapExecutor: profile.contracts.swapExecutor,
    approvalSpender: intent.approvalSpenderAddress,
    adapter: profile.contracts.internalMarketAdapter,
    venueKey: intent.venueKey,
    adapterDataHash: intent.adapterDataHash,
    capabilityRevision: intent.capabilityRevision,
    configVersion: profile.configVersion,
    routeCacheIdentity,
    executionIdentityBase,
    executableIdentity: localProtection.protectionIdentity,
    recipient: input.context.account,
    quotedAt: Date.now(),
  };
  if (quote.feeAmount > 0n) {
    internalDetails.aggregatorFeeAmount = quote.feeAmount.toString();
    internalDetails.aggregatorFeeTokenAddress = quote.feeToken;
    internalDetails.aggregatorFeeSymbol = [input.context.inputToken, input.context.outputToken]
      .find((token) => sameAddress(token.address, quote.feeToken))?.symbol;
  }
  const routeLabel = t('Internal market aggregate · {{platform}}', {
    platform: bscInternalAggregatorPlatformLabel(intent.kind),
  });
  const routeTokens = projectBscInternalAggregatorRouteTokens(route);
  const routeProtocols = buildBscInternalAggregatorProtocolLabels(route, intent);
  const expiresAt = new Date(raw.quotedAt + QUOTE_TTL_MS).toISOString();
  return {
    sourceId: intent.kind,
    requestKey: input.requestKey,
    inputAmount: amountIn.toString(),
    outputAmount: quote.amountOut.toString(),
    routeLabel,
    routeTokens,
    dexType: routeLabel,
    minReceiveAmount: localProtection.amountOutMin.toString(),
    internalDetails,
    preview: {
      previewQuoteId: `internal-aggregator-${intent.kind}-${input.requestKey}`,
      routeSnapshotKey: route.routeHash,
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: quote.amountOut.toString(),
      amountOutMin: localProtection.amountOutMin.toString(),
      route: {
        label: routeLabel,
        path: routeTokens,
        protocols: routeProtocols,
      },
      source: intent.kind,
      cacheStatus: cacheEntry ? 'hit' : 'miss',
      ttlMs: QUOTE_TTL_MS,
      expiresAt,
    },
    raw,
  };
}

export async function quoteBscInternalAggregatorOrOfficialFallback(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  signal?: AbortSignal;
  enableBackgroundSeed?: boolean;
}): Promise<QuoteResult | undefined> {
  try {
    return await tryQuoteBscInternalAggregator(input);
  } catch (error) {
    if (canFallbackBscInternalAggregatorToOfficial({ error, context: input.context })) {
      return undefined;
    }
    throw error;
  }
}
