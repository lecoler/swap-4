import { AggregatorQuoteSource, type AggregatorCandidateOptions } from '../../../../domains/swap-aggregator/quote-source';
import { AggregatorClient, stableHash } from '../../../../domains/swap-aggregator/client';
import { getAggregatorProfile } from '../../../../domains/swap-aggregator/config/profiles';
import { selectAmountAwareCandidates } from './candidate-selection';
import { createAmountRouteSelector } from './amount-route-selection';
import { getAggregatorDeployment } from '../../../../domains/swap-aggregator/config';
import { getMarketConfig } from '../../../../domains/swap-aggregator/market-config';
import { marketBoundary, marketPool, marketDiscoveryTokens, MARKET_BRANDS } from '../../../../domains/swap-aggregator/market-mapper';
import { candidatePoolKey, isManagerPool, managerPoolId } from '../../../../domains/swap-aggregator/pool-address';
import { prepareMarketSelection } from './selection';
import { getMarketClient } from '../../../../domains/swap-aggregator/market-client';
import { withSelectionQuote } from './selection-quote';
import { instantLaunchBrand } from './instant-launch';
import { prepareRouterMarkets } from './router-markets';
import { getTaxSimulatorDeployment } from '../../../../domains/swap-aggregator/tax-simulator-config';
import type { Address } from 'viem';
import type { CandidateStage, DiscoveryRequest, KnownPoolRoutes, FastQuoteStage, Pool, RawAggregatorQuote } from '../../../../domains/swap-aggregator/types';
import { checkAborted } from './pool-sources/compat';
import { pricePoolScope, rememberPriceSourceMetadata } from '../../../../domains/swap-aggregator/price-pools';
import { marketFeeScope } from '../../../../domains/swap-aggregator/market-fees';
import { prepareChildRouting } from './child-routing';
import { ROUTE_POLICY_REVISION } from '../../../../domains/swap-aggregator/route-policy';
import { CANDIDATE_SERVICES } from '../../../../domains/swap-aggregator/deployments/candidate-services';
import { FAST_QUOTERS } from '../../../../domains/swap-aggregator/deployments/fast-quoters';
import { failedLegContextScope, failedLegRevision } from '../../../../domains/swap-aggregator/failed-legs';
import { BSC_FAST_ROUTE_CONFIG } from './bsc-fast-routes/config';

export interface AggregatorSourceChain {
  chainId: number;
  localOnly?: boolean;
  candidateService?: import('../../../../domains/swap-aggregator/layered-types').CandidateServiceConfig;
  /** Read-only comparison tools can supply their own candidate stream. */
  candidateStages?: (request: DiscoveryRequest, client: AggregatorClient, options: AggregatorCandidateOptions) => AsyncIterable<CandidateStage>;
  revision?: string;
  fastRoutes?: (request: DiscoveryRequest, client: AggregatorClient, options: AggregatorCandidateOptions) => Promise<KnownPoolRoutes | FastQuoteStage | undefined>;
}
const contractFastQuote: NonNullable<AggregatorSourceChain['fastRoutes']> = async (request, client, options) =>
  (await import('./fast-quote')).fastQuote(request, client, options);
const legacyBscFastRoutes: NonNullable<AggregatorSourceChain['fastRoutes']> = async (request, client, options) =>
  (await import('./bsc-fast-routes')).bscLegacyFastRoutes(request, client, { ...options,
    childHints: options.tokens.filter((token) => token.v2Routing).map((token) => ({
      childToken: token.address, router: token.v2Routing!.routerAddress, baseTokens: token.v2Routing!.additionalBaseAddresses,
    })) });
const ALL_CHAINS: readonly AggregatorSourceChain[] = [
  ...Object.entries(CANDIDATE_SERVICES).map(([id, candidateService]) => ({
    chainId: Number(id), candidateService,
    fastRoutes: Number(id) === 56 ? legacyBscFastRoutes : FAST_QUOTERS[Number(id)] ? contractFastQuote : undefined,
    revision: Number(id) === 56 ? BSC_FAST_ROUTE_CONFIG.revision : FAST_QUOTERS[Number(id)]?.revision,
  })),
  { chainId: 860621, localOnly: true },
];

export function createAggregatorModeQuoteSource(chains: readonly AggregatorSourceChain[] = ALL_CHAINS) {
  // Pool identities only: amounts and depths are always evaluated by the current quote flow.
  const fastPools = new Map<string, readonly Pool[]>();
  const mergePools = (pools: readonly Pool[]) => [...new Map(pools.map((pool) => [candidatePoolKey(pool), pool])).values()];
  const discoveryRevision = (selectedChain: number) => `backend-candidates-v11:${stableHash(chains.filter((c) => c.chainId === selectedChain)
    .map(({ chainId, localOnly, fastRoutes, candidateService, revision }) => [chainId, localOnly, !!fastRoutes, candidateService, revision]))}`;
  return withSelectionQuote(new AggregatorQuoteSource({
    serverQuotes: chainId => !!chains.find(c => c.chainId === chainId)?.candidateService?.quoteEndpoint,
    async prepare(context, options) {
      const deployment = getAggregatorDeployment(context.chainId);if (!deployment) throw new Error('AGGREGATOR_DEPLOYMENT_UNAVAILABLE');
      const taxSimulator = getTaxSimulatorDeployment(deployment);
      const pathTaxProbe = taxSimulator ? (raw: RawAggregatorQuote) => ({
        key: stableHash([deployment.revision, taxSimulator, raw.routeHash, context.account?.toLowerCase(), context.quoteSide]),
        async measure(signal: AbortSignal) {
          checkAborted(signal);
          const { probeAggregatorPathTax } = await import('./tax-simulation');
          return probeAggregatorPathTax(raw, signal);
        },
      }) : undefined;
      const probeTransferTax = taxSimulator ? async (token: import('../../../../domains/trading/types').Token, account: Address) => {
        const { probeAggregatorTransferTax } = await import('./tax-simulation');
        return probeAggregatorTransferTax(deployment, token, account);
      } : undefined;
      const quoteContext = { recipient: context.recipient ?? context.account ?? deployment.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
      const profile = getAggregatorProfile(context.chainId);
      // FastPathQuoter checks child router identity inside its own call.
      // The full backend stream prepares its child identities independently.
      const contractFast = chains.find((c) => c.chainId === context.chainId)?.fastRoutes === contractFastQuote;
      const child = contractFast ? undefined : await prepareChildRouting([context.inputToken, context.outputToken], profile);
      checkAborted(options.signal);
      const childRevision = contractFast ? stableHash([context.inputToken.v2Routing, context.outputToken.v2Routing]) : child ? stableHash(child.revision) : '';
      const config = getMarketConfig(context.chainId);if (!config?.sources.length) return { account: context.account, context: quoteContext,
        revision: `${taxSimulator?.revision ?? ''}:${childRevision}`, pathTaxProbe, filterCandidates: child?.filterCandidates,
        discoveryPools: child?.discoveryPools, discoveryTokens: child?.discoveryTokens,
        presentation: { market: 'ordinary', revision: taxSimulator?.revision, probeTransferTax } };
      const selection = await prepareMarketSelection(context.chainId, context.inputToken.address, context.outputToken.address, options.signal);
      const values = [selection.input, selection.output];
      const poolSources = { v3Sources: profile.sources.v3Sources, initCodeHashes: profile.initCodeHashes };
      const router = await prepareRouterMarkets(deployment, context.inputToken.address, context.outputToken.address, options.signal);
      const first = marketBoundary(selection.input, true, config.deployment, poolSources) ?? router.first,
        last = marketBoundary(selection.output, false, config.deployment, poolSources) ?? router.last;
      const markets = values.flatMap((c) => { const pool = marketPool(c, poolSources);return pool ? [{ pool, marketTokens: [c.token] }] : []; });
      rememberPriceSourceMetadata(pricePoolScope(deployment), markets);
      return { account: context.account, context: quoteContext, pathTaxProbe, filterCandidates: child?.filterCandidates,
        revision: `${selection.revision}${taxSimulator ? `:${taxSimulator.revision}` : ''}:${childRevision}:${stableHash(router.markets)}`,
        boundaries: first || last ? { first, last } : undefined,
        discoveryTokens: [...new Set([...marketDiscoveryTokens(values), ...child?.discoveryTokens ?? []])],
        discoveryPools: [...markets.map((m) => m.pool), ...child?.discoveryPools ?? []],
        taxScopes(route) {
          const scopes:Record<string, string> = {};
          for (const c of values) {
            const p = marketPool(c, poolSources);
            const adapter = p && (deployment.sourceAdapters?.[p.source.toLowerCase()] ?? (p.protocol === 2 ? deployment.contracts.UniswapV4Adapter : undefined));
            if (p && isManagerPool(p.protocol) && adapter && route.legs.some((leg) =>
              leg.adapter.toLowerCase() === adapter.toLowerCase() && leg.poolId === managerPoolId(p) &&
              [leg.tokenIn.toLowerCase(), leg.tokenOut.toLowerCase()].includes(c.token.toLowerCase()))) scopes[c.token.toLowerCase()] = marketFeeScope(c);
          }
          return scopes;
        },
        presentation: { market: selection.internal ? 'internal' : 'ordinary', recipientPolicy: selection.supportsRecipient ? 'custom' : 'payer',
          approvalSpender: first?.internalMarket && MARKET_BRANDS[selection.input.platformId]?.id === 'fourmeme' ? selection.input.marketRef.market : undefined,
          revision: taxSimulator?.revision, probeTransferTax },
        decorateRoute(route) {
          const legs = route.legs.map((leg) => {
            const routed = router.markets.find((m) => m.source.adapter.toLowerCase() === leg.adapter.toLowerCase());
            if (routed) return { ...leg, protocolLabel: routed.source.label, poolAddress: routed.pool, decodeStatus: 'ok' as const };
            const matched = values.find((c) => {
              const p = marketPool(c, poolSources);
              if (p) {
                const adapter = deployment.sourceAdapters?.[p.source.toLowerCase()] ?? (p.protocol === 2 ? deployment.contracts.UniswapV4Adapter : undefined);
                return isManagerPool(p.protocol) ? !!adapter && leg.adapter.toLowerCase() === adapter.toLowerCase() && leg.poolId === managerPoolId(p)
                  : p.pool.toLowerCase() === leg.poolAddress?.toLowerCase();
              }
              const b = marketBoundary(c, c.token.toLowerCase() === leg.tokenIn.toLowerCase(), config.deployment, poolSources);
              return b?.internalMarket && b.adapter.toLowerCase() === leg.adapter.toLowerCase() && b.tokenIn.toLowerCase() === leg.tokenIn.toLowerCase() && b.tokenOut.toLowerCase() === leg.tokenOut.toLowerCase();
            });
            const brand = matched && MARKET_BRANDS[matched.platformId];
            if (brand) return { ...leg, protocolLabel: matched.executionProtocol === 4 ? brand.label : `${brand.label}（${leg.protocolLabel}）`, protocolIconSrc: brand.icon };
            const decoded = leg.decoded;
            const instant = leg.protocolType === 4 && leg.poolId && decoded && decoded.currency0 === '0x0000000000000000000000000000000000000000' && decoded.hooks === '0x0000000000000000000000000000000000000000'
              ? instantLaunchBrand(context.chainId, profile.sources.v4Sources[0].manager, leg.poolId, decoded.currency1 as Address, Number(decoded.tickSpacing)) : undefined;
            return instant ? { ...leg, protocolLabel: instant.label, protocolIconSrc: instant.icon } : leg;
          });
          return { ...route, legs, protocols: legs.filter((l) => l.protocolType !== 0).map((l) => l.protocolLabel), advancedDetails: { ...route.advancedDetails, legs } };
        },
      };
    },
    selectCandidates: selectAmountAwareCandidates,
    client: (deployment) => {
      const service = chains.find((c) => c.chainId === deployment.chainId)?.candidateService;
      return new AggregatorClient(service ? { ...deployment, contracts: { ...deployment.contracts, LayeredPathQuoter: service.quoter } } : deployment,
        undefined, createAmountRouteSelector(getAggregatorProfile(deployment.chainId).v2FeePips));
    },
    discoveryRevision,
    async *candidateStages(request, client, options) {
      const configured = chains.find((c) => c.chainId === client.deployment.chainId);
      if (configured?.localOnly) {
        yield await client.discover({ ...request, intermediates: [...new Set([...request.intermediates, ...options.discoveryTokens ?? []])] },
          { ...options.boundaries, knownAddressPools: options.discoveryPools, current: options.current });
        return;
      }
      if (configured?.candidateService) {
        const { backendCandidates } = await import('./backend-candidates');
        const poolScope = stableHash([client.deployment.chainId, client.deployment.revision, configured.revision,
          request.tokenIn.toLowerCase(), request.tokenOut.toLowerCase(), options.boundaries,
          options.tokens.map((token) => [token.address.toLowerCase(), token.v2Routing])]);
        // Snapshot before starting fast: never hold or restart an HTTP request for its result.
        const known = mergePools([...options.discoveryPools ?? [], ...fastPools.get(poolScope) ?? []]);
        if (configured.candidateService.quoteEndpoint) {
          const { backendQuotes } = await import('./backend-quotes');
          const child = await prepareChildRouting(options.tokens, getAggregatorProfile(client.deployment.chainId));
          yield* backendQuotes(request, client, options, configured.candidateService.quoteEndpoint,
            mergePools([...child?.discoveryPools ?? [], ...known]));
          return;
        }
        let fast = configured.fastRoutes && !options.fullOnly && options.needsRecovery?.() !== false
          ? configured.fastRoutes(request, client, options).then((stage) => {
            if (stage?.pools.length && options.current() && !options.signal?.aborted) {
              fastPools.delete(poolScope);
              fastPools.set(poolScope, mergePools([...known, ...stage.pools]));
              while (fastPools.size > 48) fastPools.delete(fastPools.keys().next().value!);
            }
            return stage;
          }) : undefined;
        if (options.prepareFull === false && fast) {
          // A selection prequote closes this iterator after its first usable result.
          // Only a failed/unusable fast quote reaches backend preparation below.
          const stage = await fast.catch(() => undefined);
          checkAborted(options.signal);
          if (!options.current()) throw new DOMException('Quote superseded', 'AbortError');
          if (stage) yield stage;
          options.beforeSearch?.();
          checkAborted(options.signal);
          fast = undefined;
        }
        const knownPools = configured.fastRoutes === contractFastQuote
          ? prepareChildRouting(options.tokens, getAggregatorProfile(client.deployment.chainId))
            .then((child) => mergePools([...child?.discoveryPools ?? [], ...known]))
          : Promise.resolve(known);
        yield* backendCandidates(request, client, options, configured.candidateService, fast, fetch, knownPools);
        return;
      }
      if (!configured?.candidateStages) throw new Error('AGGREGATOR_SOURCE_CHAIN_UNSUPPORTED');
      yield* configured.candidateStages(request, client, options);
    },
  }), (context) => stableHash([ROUTE_POLICY_REVISION, getAggregatorDeployment(context.chainId), discoveryRevision(context.chainId),
    context.inputToken.address.toLowerCase(), context.inputToken.decimals, context.inputToken.v2Routing,
    context.outputToken.address.toLowerCase(), context.outputToken.decimals, context.outputToken.v2Routing,
    context.account?.toLowerCase(), (context.recipient ?? context.account)?.toLowerCase(), context.quoteSide, context.feeMode, context.feeConfigVersion,
    getMarketClient(context.chainId)?.routingRevision(context.inputToken.address, context.outputToken.address),
    !chains.find(c => c.chainId === context.chainId)?.candidateService?.quoteEndpoint &&
      getAggregatorDeployment(context.chainId) && failedLegRevision(failedLegContextScope(context, getAggregatorDeployment(context.chainId)!))]));
}
