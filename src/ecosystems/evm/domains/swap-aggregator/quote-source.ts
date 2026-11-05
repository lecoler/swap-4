import { parseUnits, type Address } from 'viem';
import { assertAdapterConfig, quoteConfigReady, waitForQuoteConfig } from './adapter-config';
import { checkAborted } from '../../../../shared/async/abort';
import { aggregatorRoutePresentation } from './route-details';
import { getQuoteCacheSoftTtlMs, getQuoteCacheTtlMs, getSwapRefreshIntervalMs, SWAP_REFRESH_POLICY } from '../../config/quote-lifetime';
import { QuoteUnsupportedError, toPreviewQuoteSide, type QuoteRequestContext, type QuoteRequestOptions, type QuoteResult, type QuoteSource } from '../quotes/quote-source';
import { AggregatorClient, planStructure, stableHash, type QuoteContext, type QuotePreparation, type TimedSearchResult } from './client';
import { createDiscoveryRequest, EMPTY_BOUNDARY } from './candidate-request';
import { matchesCommonRoutePlan, ROUTE_POLICY_REVISION } from './route-policy';
import { getAggregatorDeployment, isAggregatorChain } from './config';
import { getAggregatorProfile } from './config/profiles';
import { applyTransferObservations } from './transfer-observations';
import { excludeFailedLegs, FAILED_LEG_TTL_MS, FailedLegNoRouteError, failedLegContextScope, failedLegRevision, hasBlockedPlan, isBlockedLeg } from './failed-legs';
import { uniqueCandidateGroups } from './candidate-group-identity';
import type { LayeredCandidates } from './layered-types';
import { poolIdentity } from './pool-address';
import { beginPricePoolDiscovery, capturePricePoolHints, pricePoolScope, restorePricePoolHints } from './price-pools';
import { getMarketConfig } from './market-config';
import { waitForQuoteStage } from './quote-stage-wait';
import { beginAggregatorRouteRequest, getAggregatorRoute, saveAggregatorRoute, type AggregatorRouteRecord } from './route-cache';
import { AGGREGATOR_SOURCE_ID, type CandidateSelection, type Candidates, type AggregatorDeployment, type RawAggregatorQuote, type RouteQuote, type SwapRequest, type DiscoveryRequest, type Boundary, type Pool } from './types';
import type { CandidateStage, FastQuoteStage } from './types';
import { historyLegs, historyRouteId, type HistoryRoute } from './history-route';

export function aggregatorRouteKey(context: QuoteRequestContext, deployment: AggregatorDeployment): string {
  const profile = getAggregatorProfile(deployment.chainId);
  return `aggregator-v1:${stableHash([ROUTE_POLICY_REVISION, deployment, context.account?.toLowerCase() ?? '', (context.recipient ?? context.account)?.toLowerCase() ?? '', context.inputToken.address.toLowerCase(),
    context.outputToken.address.toLowerCase(), context.quoteSide, profile,
    profile.boundaries(context.inputToken.address, context.outputToken.address)])}`;
}

export function aggregatorSwapRequest(context: QuoteRequestContext, quote: RouteQuote, recipient: Address): SwapRequest {
  if (!Number.isSafeInteger(context.slippageBps) || context.slippageBps < 0 || context.slippageBps >= 10000) throw new Error('AGGREGATOR_INVALID_SLIPPAGE');
  const eo = context.quoteSide === 'exactOut';
  return {
    tokenIn: context.inputToken.address, tokenOut: context.outputToken.address, recipient,
    amount: eo ? quote.amountOut : quote.amountIn,
    limit: eo ? (quote.amountIn * BigInt(10000 + context.slippageBps) + 9999n) / 10000n
      : quote.amountOut * BigInt(10000 - context.slippageBps) / 10000n,
    plan: quote.plan,
  };
}

export interface AggregatorQuoteOptions extends QuoteRequestOptions {
  /** Selection-only quote: stop at the first working route, without full-stage maintenance. */
  firstOnly?: boolean;
  beforeSearch?: () => void;
  /** Preparation can resolve the initially unknown market identity. */
  onPrepared?: () => void;
  sourceLease?: AbortSignal;
  /** Only metadata waiting; candidate reads and path RPCs must finish before takeover. */
  onSourceWait?: (waiting: boolean) => void;
}

export interface AggregatorCandidateOptions {
  current: () => boolean; signal?: AbortSignal; amount: bigint; exactOutput: boolean; context: QuoteContext; account?: Address;
  tokens: readonly QuoteRequestContext['inputToken'][];
  tokenDecimals?: Record<string, number>; fullOnly?: boolean; sourceLease?: AbortSignal; prepareFull?: boolean;
  /** Let an actual-amount request take over before starting a prequote fallback. */
  beforeSearch?: () => void;
  needsRecovery?: () => boolean; onSourceWait?: (waiting: boolean) => void;
  onCoverage?: (complete:boolean) => void;
  /** A completed fast RPC can publish while the full candidate RPC is in flight. */
  onFastQuote?: (stage: FastQuoteStage) => Promise<void>;
  onHistoryRoute?: (route: HistoryRoute) => Promise<void>;
  boundaries?: { first?: Boundary; last?: Boundary }; discoveryTokens?: readonly Address[]; discoveryPools?: readonly Pool[];
}

export class AggregatorQuoteSource implements QuoteSource {
  // Only settled attempts throttle refreshes. Cancelled work must remain resumable.
  private readonly pathRefreshes = new Map<string, { amount: string; at: number }>();
  private lastAmountQuote?: { pricingKey: string; raw: RawAggregatorQuote };
  /** One recent complete graph, reused only for user-triggered failed-leg recovery. No quote amounts are reused. */
  private recoveryCandidates?: { key: string; at: number; stage: LayeredCandidates };
  readonly id = AGGREGATOR_SOURCE_ID;
  readonly name = 'Swap Aggregator';
  readonly priority = 300;
  supports(context: QuoteRequestContext): boolean {
    return isAggregatorChain(context.chainId) && !context.internalIntent && !context.internalAggregatorIntent;
  }
  constructor(private readonly dependencies: {
    deployment?: (chainId: number) => AggregatorDeployment | undefined;
    client?: (deployment: AggregatorDeployment) => AggregatorClient;
    selectCandidates?: (candidates: Candidates, perPair?: 1 | 3) => CandidateSelection;
    discoveryRevision?: string | ((chainId: number) => string);
    candidateStages?: (request: DiscoveryRequest, client: AggregatorClient, options: AggregatorCandidateOptions) => AsyncIterable<CandidateStage>;
    serverQuotes?: (chainId: number) => boolean;
    discover?: (request: DiscoveryRequest, client: AggregatorClient, options: { current: () => boolean; signal?: AbortSignal; boundaries?: { first?: Boundary;last?: Boundary }; discoveryTokens?: readonly Address[]; discoveryPools?: readonly Pool[] }) => Promise<Candidates>;
    expandCandidates?: (request: DiscoveryRequest, client: AggregatorClient, candidates: Candidates,
      options: { current: () => boolean; signal?: AbortSignal; boundaries?: { first?: Boundary;last?: Boundary }; discoveryTokens?: readonly Address[] }) => Promise<Candidates | undefined>;
    prepare?: (context: QuoteRequestContext, options: QuoteRequestOptions) => Promise<QuotePreparation>;
  } = {}) {}

  async quote(context: QuoteRequestContext, options: AggregatorQuoteOptions): Promise<QuoteResult> {
    if (!quoteConfigReady()) await waitForQuoteConfig(context.chainId);
    assertAdapterConfig(context.chainId);
    const deployment = (this.dependencies.deployment ?? getAggregatorDeployment)(context.chainId);
    if (!deployment || context.inputToken.chainId !== deployment.chainId || context.outputToken.chainId !== deployment.chainId
      || context.internalIntent || context.internalAggregatorIntent) throw new QuoteUnsupportedError();
    const finishDiscovery = beginPricePoolDiscovery(pricePoolScope(deployment), [context.inputToken.address, context.outputToken.address]);
    try {
      const revision = this.dependencies.discoveryRevision;
      checkAborted(options.signal);
      const prepare: QuotePreparation = await this.dependencies.prepare?.(context, options) ?? {
        account: context.account,
        context: { recipient: context.recipient ?? context.account ?? deployment.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 },
      };
      // A cancelled preparation must not supersede a newer request for the same pair.
      checkAborted(options.signal);
      options.onPrepared?.();
      const identity = `${aggregatorRouteKey(context, deployment)}:${(typeof revision === 'function' ? revision(context.chainId) : revision) ?? 'templates-v1'}:${prepare.revision ?? ''}${prepare.discoveryTokens?.length ? `:${stableHash(prepare.discoveryTokens)}` : ''}`;
      const failureScope = { ...failedLegContextScope(context, deployment), recipient: prepare.context.recipient };
      const serverQuote = this.dependencies.serverQuotes?.(context.chainId) ?? false;
      const exclusions = serverQuote ? '' : failedLegRevision(failureScope);
      const generation = beginAggregatorRouteRequest(identity);
      const current = () => generation.current() && !options.signal?.aborted && (serverQuote || failedLegRevision(failureScope) === exclusions);
      const active = () => { assertAdapterConfig(context.chainId);if (!current()) throw new DOMException('Quote superseded', 'AbortError'); };
      const client = this.dependencies.client?.(deployment) ?? new AggregatorClient(deployment);
      const eo = context.quoteSide === 'exactOut';
      const amount = parseUnits(eo ? context.receiveAmount : context.payAmount, eo ? context.outputToken.decimals : context.inputToken.decimals);
      if (amount <= 0n) throw new Error('AGGREGATOR_AMOUNT_INVALID');
      prepare.allowLeg = exclusions ? (leg) => !isBlockedLeg(leg, failureScope) : undefined;
      prepare.excludedLegRevision = exclusions;
      const planAllowed = (plan: RouteQuote['plan']) => serverQuote || !hasBlockedPlan(plan, failureScope);
      active();
      const pricingKey = stableHash([identity, amount, eo, exclusions, prepare.context, prepare.account, prepare.boundaries,
        context.feeMode, context.feeConfigVersion]);
      const recoveryKey = stableHash([identity, amount, eo, prepare.context, prepare.account, prepare.boundaries, context.feeMode, context.feeConfigVersion]);
      const makeResult = (quote: RouteQuote, diagnostics: AggregatorRouteRecord['diagnostics'], createdAt: number) => {
        active();
        if (!planAllowed(quote.plan)) throw new DOMException('Execution leg excluded', 'AbortError');
        if (quote.amountIn <= 0n || quote.amountOut <= 0n) throw new Error('AGGREGATOR_EMPTY_QUOTE');
        const routeHash = stableHash(planStructure(quote.plan));
        const request = aggregatorSwapRequest(context, quote, prepare.context.recipient);
        const raw: RawAggregatorQuote = { kind: 'swap-aggregator-v1', serverQuote, deployment, context, quoteContext: prepare.context, quote, request,
          createdAt, routeHash, approvalSpender: prepare.presentation?.approvalSpender, ...diagnostics };
        this.lastAmountQuote = { pricingKey, raw };
        const inputAmount = quote.amountIn.toString();
        const outputAmount = quote.amountOut.toString();
        const minReceiveAmount = eo ? undefined : request.limit.toString();
        const maxPayAmount = eo ? request.limit.toString() : undefined;
        const plainRoute = aggregatorRoutePresentation(quote, deployment, routeHash, getAggregatorProfile(deployment.chainId).wrappedNative);
        const route = prepare.decorateRoute?.(plainRoute) ?? plainRoute;
        const routeTokens = route.path; const protocols = route.protocols;
        return {
          sourceId: this.id, requestKey: options.requestKey, provisional: false, amountQuoteConfirmed: true, inputAmount, outputAmount, minReceiveAmount, maxPayAmount,
          routeLabel: protocols.join(' → '), routeTokens, raw,
          presentation: { market: 'ordinary', ...prepare.presentation, executionKind: 'onchain',
            taxScopes: prepare.taxScopes?.(route),
            pathTaxProbe: prepare.pathTaxProbe?.(raw),
            revision: `${deployment.revision}:${routeHash}${prepare.presentation?.revision ? `:${prepare.presentation.revision}` : ''}`, approvalSpender: raw.approvalSpender ?? deployment.contracts.SwapExecutor },
          previewRequest: { chainId: context.chainId, tokenIn: request.tokenIn, tokenOut: request.tokenOut,
            quoteSide: toPreviewQuoteSide(context.quoteSide), slippageBps: context.slippageBps, feeMode: context.feeMode, user: context.account, recipient: context.recipient,
            amountIn: quote.amountIn.toString(), amountOut: quote.amountOut.toString() },
          preview: { source: 'swap-aggregator', previewQuoteId: `${options.requestKey}:${routeHash}`, routeSnapshotKey: identity, quoteSide: toPreviewQuoteSide(context.quoteSide),
            expectedAmountOut: quote.amountOut.toString(), requiredAmountIn: eo ? undefined : quote.amountIn.toString(),
            requestedAmountOut: eo ? quote.amountOut.toString() : undefined, amountOutMin: eo ? undefined : request.limit.toString(),
            maxAmountIn: eo ? request.limit.toString() : undefined, expiresAt: new Date(createdAt + getQuoteCacheTtlMs(context.chainId)).toISOString(),
            route },
        } satisfies QuoteResult;
      };
      const profile = getAggregatorProfile(deployment.chainId);
      const boundaries = { ...profile.boundaries(context.inputToken.address, context.outputToken.address), ...prepare.boundaries };
      const saved = await getAggregatorRoute(identity, current, amount);
      const cached = saved && planAllowed(saved.plan) && matchesCommonRoutePlan(saved.plan, {
        tokenIn: context.inputToken.address, tokenOut: context.outputToken.address,
        wrappedNative: profile.wrappedNative, commonTokens: profile.intermediates,
        first: boundaries.first ?? EMPTY_BOUNDARY, last: boundaries.last ?? EMPTY_BOUNDARY,
      }) ? saved : undefined;
      if (cached) restorePricePoolHints(pricePoolScope(deployment), cached.pricePools);
      const lastPathRefresh = this.pathRefreshes.get(identity);
      const pathAmount = lastPathRefresh?.amount ?? cached?.selectedAmount;
      const pathRefreshedAt = lastPathRefresh?.at ?? cached?.searchedAt ?? 0;
      const pathRefreshDue = pathAmount !== amount.toString() || Date.now() < pathRefreshedAt
        || Date.now() - pathRefreshedAt >= SWAP_REFRESH_POLICY.routeRediscoveryMs;
      let refreshed: QuoteResult | undefined;
      let best: RouteQuote | undefined;
      let bestQuotedAt = 0;
      let diagnostics = cached?.diagnostics;
      let sourceCoverage:boolean | undefined, layeredComplete = true;
      const persist = (searchedAt = cached?.searchedAt ?? Date.now(), selectedAmount = cached?.selectedAmount) => {
        if (!best || !diagnostics) return;
        const market = getMarketConfig(context.chainId);
        const pricePools = market ? capturePricePoolHints(pricePoolScope(deployment), [context.inputToken.address, context.outputToken.address],
          market.priceBases, market.priceSources.wrappedNative) : undefined;
        void saveAggregatorRoute({ id: identity, plan: best.plan, pricePools, diagnostics, searchedAt, lastUsedAt: Date.now(),
          ...(selectedAmount ? { selectedAmount } : {}) }, current).catch(() => undefined);
      };
      const better = (a: RouteQuote, b: RouteQuote) => eo ? a.amountIn < b.amountIn : a.amountOut > b.amountOut;
      const accept = (quote: RouteQuote, next: AggregatorRouteRecord['diagnostics'], quotedAt: number) => {
        const changed = !best || bestQuotedAt !== quotedAt || best !== quote;
        best = quote; bestQuotedAt = quotedAt; diagnostics = next; refreshed = makeResult(quote, next, bestQuotedAt); persist(0, amount.toString());
        if (changed) options.onProgress?.({ ...refreshed, provisional: true });
      };
      const diagnostic = (found: { evaluationComplete: boolean; prunedByK: boolean; liquidityFiltered: boolean; depthFiltered: boolean }) => ({
        evaluationComplete: found.evaluationComplete, prunedByK: found.prunedByK, liquidityFiltered: found.liquidityFiltered, depthFiltered: found.depthFiltered,
      });
      const settle = async (): Promise<QuoteResult> => {
        if (refreshed && Date.now() >= bestQuotedAt && Date.now() - bestQuotedAt < getQuoteCacheTtlMs(context.chainId)) return refreshed;
        // A slow/failed full stage cannot renew the timestamp of an expired light quote.
        refreshed = undefined;
        if (!best || !diagnostics) throw new Error('AGGREGATOR_EMPTY_QUOTE');
        const currentQuote = await client.requote(best.plan, amount, eo, prepare);active();
        accept(currentQuote, diagnostics, Date.now());return refreshed!;
      };
      if (cached) {
        try {
          options.beforeSearch?.();active();
          const previous = this.lastAmountQuote, cachedHash = stableHash(planStructure(cached.plan));
          let fresh: RawAggregatorQuote | undefined;
          if (previous?.pricingKey === pricingKey) {
            const age = Date.now() - previous.raw.createdAt;
            if (age >= 0 && age < getSwapRefreshIntervalMs(context.chainId, 'quote') && previous.raw.routeHash === cachedHash) {
              const plan = previous.raw.quote.plan;
              const prepared = eo ? applyTransferObservations(plan, { deployment, account: context.account, recipient: prepare.context.recipient, amount }) : plan;
              // Check after the cache await; reuse never renews the quote timestamp.
              if (prepared === plan || stableHash(planStructure(prepared)) === cachedHash) fresh = previous.raw;
            }
          }
          const q = fresh ? fresh.quote : await client.requote(cached.plan, amount, eo, prepare);
          bestQuotedAt = fresh ? fresh.createdAt : Date.now();
          refreshed = makeResult(q, cached.diagnostics, bestQuotedAt); best = q;
          if ((refreshed.raw as RawAggregatorQuote).routeHash !== cachedHash) {
            // Publish newly measured transfer contexts on their existing route before another background replacement.
            // Otherwise the same refresh can discard the route whose account simulation just completed.
            persist();
            return refreshed;
          }
          if (options.firstOnly || !pathRefreshDue) return refreshed;
          // The public refresh runtime displays this current-amount quote immediately;
          // a path refresh may improve it without blocking the cached-route preview.
          options.onProgress?.({ ...refreshed, provisional: true });
        } catch (error) { active(); if (error instanceof DOMException && error.name === 'AbortError') throw error; }
      }
      active();
      const searchStartedAt = Date.now();
      try {
        const request = createDiscoveryRequest(context.chainId, context.inputToken.address, context.outputToken.address);
        if (!this.dependencies.selectCandidates) throw new Error('AGGREGATOR_SELECTION_REQUIRED');
        const select = this.dependencies.selectCandidates;
        const publishedFast = new WeakSet<FastQuoteStage>();
        const historical = new Set<string>();
        // Refreshes use the same candidate budget as the initial quote, not an expanded top-three search.
        const search = async (selected: CandidateStage) => {
          if ('kind' in selected && selected.kind === 'fast-quote' && publishedFast.has(selected)) return false;
          options.beforeSearch?.();active();
          if (!('kind' in selected && selected.kind === 'fast-quote')) selected = prepare.filterCandidates?.(selected) ?? selected;
          if ('kind' in selected && selected.kind === 'layered') {
            selected = { ...selected, groups: excludeFailedLegs(selected.groups, failureScope) };
            if (!selected.groups.length) return true;
          }
          // A disconnected local/light graph cannot produce a quote. Wait for
          // the next source stage instead of sending an empty route RPC.
          if (!('kind' in selected) && selected.hasRoute === false) return selected.discoveryComplete;
          let processed: { quote: RouteQuote; quotedAt?: number; prepared: RouteQuote['plan']; priced: RouteQuote; pricedAt: number } | undefined;
          const publish = async (found: TimedSearchResult) => {
            active();
            if (found.status !== 0 || !planAllowed(found.quote.plan)) return;
            const prepared = eo ? applyTransferObservations(found.quote.plan, { deployment, account: context.account, recipient: prepare.context.recipient, amount }) : found.quote.plan;
            const reused = processed?.quote === found.quote && processed.quotedAt === found.quotedAt
              && stableHash(planStructure(processed.prepared)) === stableHash(planStructure(prepared)) ? processed : undefined;
            // A continuation can return the same winner from its pinned block. A newer,
            // already tax-corrected quote of that exact route need not be corrected again.
            const corrected = prepared !== found.quote.plan && best && bestQuotedAt >= (found.quotedAt ?? Date.now())
              && Date.now() >= bestQuotedAt && Date.now() - bestQuotedAt < getQuoteCacheSoftTtlMs(context.chainId)
              && stableHash(planStructure(prepared)) === stableHash(planStructure(best.plan)) ? best : undefined;
            let pricedAt = corrected ? bestQuotedAt : reused?.pricedAt ?? found.quotedAt ?? Date.now();
            const stale = Date.now() < pricedAt || Date.now() - pricedAt >= getQuoteCacheSoftTtlMs(context.chainId);
            const reprice = (!reused && !corrected && prepared !== found.quote.plan) || stale;
            let priced = reprice ? await client.requote(prepared, amount, eo, prepare) : corrected ?? reused?.priced ?? found.quote;
            if (reprice) pricedAt = Date.now();
            const sameRoute = best && stableHash(planStructure(priced.plan)) === stableHash(planStructure(best.plan));
            if (best && !sameRoute && (Date.now() < bestQuotedAt || Date.now() - bestQuotedAt >= getQuoteCacheSoftTtlMs(context.chainId))) {
              // The path result has just been priced. Only an aged cached alternative needs another read.
              best = await client.requote(best.plan, amount, eo, prepare);
              active(); bestQuotedAt = Date.now(); refreshed = makeResult(best, diagnostics!, bestQuotedAt);
              if (Date.now() < pricedAt || Date.now() - pricedAt >= getQuoteCacheSoftTtlMs(context.chainId)) {
                priced = await client.requote(priced.plan, amount, eo, prepare);pricedAt = Date.now();
              }
            }
            active();
            processed = { quote: found.quote, quotedAt: found.quotedAt, prepared, priced, pricedAt };
            // An older stream result cannot replace a fresher fixed refresh of
            // that route. A different route still competes after freshness checks.
            if (!best || sameRoute && pricedAt >= bestQuotedAt || !sameRoute && better(priced, best)) accept(priced, diagnostic(found), pricedAt);
            else persist(0, amount.toString());
          };
          let found: TimedSearchResult;
          if ('kind' in selected && selected.kind === 'fast-quote') found = { ...selected.result, quotedAt: selected.quotedAt };
          else {
            try {
              found = await client.search('kind' in selected ? selected : select(selected, 1), amount, eo, prepare, current, publish);
            } catch (error) {
              active();
              // Locally excluded/disconnected pools are an empty stage, not an RPC failure.
              // Continue later sources; only their final coverage can establish no alternative.
              if (error instanceof Error && error.message === 'AGGREGATOR_NO_SOURCE_ROUTE') {
                return 'kind' in selected || selected.discoveryComplete;
              }
              throw error;
            }
          }
          if ('kind' in selected && selected.kind === 'layered' && !found.evaluationComplete)layeredComplete = false;
          await publish(found);
          if ('kind' in selected && selected.kind === 'fast-quote') publishedFast.add(selected);
          // Only a completed NO_ROUTE / ALL_QUOTES_FAILED result can justify expansion.
          return found.evaluationComplete && (found.status === 1 || found.status === 2);
        };
        const discoveryOptions = { tokenDecimals: { [context.inputToken.address.toLowerCase()]: context.inputToken.decimals,
          [context.outputToken.address.toLowerCase()]: context.outputToken.decimals }, current, signal: options.signal, boundaries: prepare.boundaries, discoveryTokens: prepare.discoveryTokens, discoveryPools: prepare.discoveryPools };
        if (this.dependencies.candidateStages) {
          let previous: string | undefined;
          let stageFailure: unknown;
          let collected: LayeredCandidates | undefined;
          const graph = this.recoveryCandidates;
          const replay = exclusions && graph?.key === recoveryKey && Date.now() >= graph.at && Date.now() - graph.at < FAILED_LEG_TTL_MS ? graph.stage : undefined;
          if (replay) sourceCoverage = true;
          const stages = replay ? (async function* () { yield replay; })() : this.dependencies.candidateStages(request, client, { ...discoveryOptions, amount, exactOutput: eo, context: prepare.context, account: prepare.account,
            tokens: [context.inputToken, context.outputToken],
            fullOnly: !!refreshed && pathAmount === amount.toString() && !!cached?.searchedAt,
            sourceLease: options.sourceLease, prepareFull: !options.firstOnly, beforeSearch: options.beforeSearch,
            needsRecovery: () => !best, onSourceWait: options.onSourceWait,
            onFastQuote: async (stage) => { await search(stage); },
            onHistoryRoute: async (route) => {
              active();
              const id = historyRouteId(route.legs);
              if (historical.has(id)) return;
              historical.add(id);
              if (best && Date.now() >= bestQuotedAt && Date.now() - bestQuotedAt < getQuoteCacheSoftTtlMs(context.chainId)) {
                if (historyRouteId(historyLegs(best.plan, deployment)) === id) return;
              }
              options.beforeSearch?.();active();
              const quotedAt = Date.now();
              const quote = await client.quoteHistory(route.legs, amount, eo, prepare);active();
              await search({ kind: 'fast-quote', tokenIn: request.tokenIn, tokenOut: request.tokenOut, wrappedNative: request.wrappedNative,
                maxHops: request.maxHops, first: boundaries.first ?? EMPTY_BOUNDARY, last: boundaries.last ?? EMPTY_BOUNDARY,
                pools: [], quotedAt, result: { status: 0, quote, evaluationComplete: false, prunedByK: false,
                  liquidityFiltered: false, depthFiltered: false, failures: [] } });
            },
            onCoverage: (complete) => { sourceCoverage = complete; } });
          const iterator = stages[Symbol.asyncIterator]();
          try {
            for (;;) {
              const next = await waitForQuoteStage(iterator.next(), { signal: options.signal, active,
                refreshIn: () => best ? Math.max(getSwapRefreshIntervalMs(context.chainId, 'quote'),
                  getQuoteCacheTtlMs(context.chainId) - getQuoteCacheSoftTtlMs(context.chainId)) - (Date.now() - bestQuotedAt) : undefined,
                refresh: async () => {
                  const quote = await client.requote(best!.plan, amount, eo, prepare);active();
                  best = quote;bestQuotedAt = Date.now();refreshed = makeResult(quote, diagnostics!, bestQuotedAt);
                  options.onProgress?.({ ...refreshed, provisional: true });
                },
              });
              if (next.done) break;
              const candidates = next.value;active();finishDiscovery();
              if (!replay && 'kind' in candidates && candidates.kind === 'layered') {
                const pools = new Map([...collected?.pools ?? [], ...candidates.pools].map((pool) => [`${pool.source.toLowerCase()}:${poolIdentity(pool)}`, pool]));
                collected = { ...candidates, pools: [...pools.values()],
                  groups: uniqueCandidateGroups([...collected?.groups ?? [], ...candidates.groups], new Set()) };
              }
              const fingerprint = stableHash([candidates.pools, 'currencyPaths' in candidates ? candidates.currencyPaths : undefined, candidates.first, candidates.last,
                'kind' in candidates && candidates.kind === 'layered' ? candidates.groups.map((g) => [g.id, g.revision]) : undefined,
                'kind' in candidates && candidates.kind === 'fast-quote' ? [candidates.result.quote, candidates.quotedAt] : undefined,
                'kind' in candidates ? candidates.kind : [candidates.depths, candidates.depthStates, candidates.snapshots]]);
              if (previous === fingerprint && best && Date.now() - bestQuotedAt < getQuoteCacheSoftTtlMs(context.chainId)) continue;
              previous = fingerprint;
              try { await search(candidates); } catch (error) { active();stageFailure = error; /* Full may still supply another usable route. */ }
              if (options.firstOnly && refreshed) {
                // A light seed supplies a reusable route, not a completed full search.
                persist(0, amount.toString());
                return refreshed;
              }
            }
          } finally { await iterator.return?.(); }
          if (collected && sourceCoverage === true) this.recoveryCandidates = { key: recoveryKey, at: Date.now(), stage: collected };
          if (sourceCoverage !== undefined && best && diagnostics) {
            diagnostics = { ...diagnostics, evaluationComplete: sourceCoverage && layeredComplete && !stageFailure };
            refreshed = makeResult(best, diagnostics, bestQuotedAt);
          }
          if (!best && stageFailure) throw stageFailure;
        } else {
          const candidates = await (this.dependencies.discover ? this.dependencies.discover(request, client, discoveryOptions) : client.discover(request, { current, ...prepare.boundaries }));
          finishDiscovery();active();
          const mayExpand = await search(candidates);
          if (!best && mayExpand && this.dependencies.expandCandidates) {
            const expanded = await this.dependencies.expandCandidates(request, client, candidates, discoveryOptions);
            active();if (expanded) await search(expanded);
          }
        }
        active();
        if (refreshed) {
          const completed = await settle();active();
          persist(Date.now(), amount.toString());return completed;
        }
        if (exclusions && sourceCoverage === true && layeredComplete) throw new FailedLegNoRouteError();
        throw new Error(exclusions ? 'AGGREGATOR_FAILED_LEG_QUOTE_INCOMPLETE' : 'AGGREGATOR_SEARCH_INCOMPLETE_OR_NO_ROUTE');
      } catch (error) {
        active();
        if (refreshed) return await settle();
        // Recovery must distinguish exhausted alternatives from an interrupted search.
        if (exclusions) throw error;
        throw Object.assign(new Error('NO_ROUTE'), { cause: error });
      } finally {
        // A completed failure still observes the normal retry interval, while an
        // aborted/superseded light quote cannot suppress the replacement's full search.
        if (current() && !options.firstOnly) {
          this.pathRefreshes.set(identity, { amount: amount.toString(), at: searchStartedAt });
          if (this.pathRefreshes.size > 48) this.pathRefreshes.delete(this.pathRefreshes.keys().next().value!);
        }
      }
    } finally { finishDiscovery(); }
  }
}
