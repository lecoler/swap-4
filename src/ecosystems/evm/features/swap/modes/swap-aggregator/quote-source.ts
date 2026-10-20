import { XLAYER_DISCOVERY_POLICY, xlayerSourceProfile } from './config/xlayer';
import { PGP_DISCOVERY_POLICY, pgpSourceProfile } from './config/pgp';
import { AggregatorQuoteSource, type AggregatorCandidateOptions } from '../../../../domains/swap-aggregator/quote-source';
import { AggregatorClient, stableHash } from '../../../../domains/swap-aggregator/client';
import { getAggregatorProfile } from '../../../../domains/swap-aggregator/config/profiles';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import { createPoolSourceService } from './pool-sources/service';
import type { PoolSourceService, SourceProfile } from './pool-sources/types';
import { createSourceCandidates } from './source-candidates';
import { selectAmountAwareCandidates } from './candidate-selection';
import { createAmountRouteSelector } from './amount-route-selection';
import { ETHEREUM_DISCOVERY_POLICY, ethereumSourceProfile } from './config/ethereum';
import { ARBITRUM_DISCOVERY_POLICY, arbitrumSourceProfile } from './config/arbitrum';
import { BASE_DISCOVERY_POLICY, baseSourceProfile } from './config/base';
import { BSC_DISCOVERY_POLICY, bscSourceProfile } from './config/bsc';
import { ROBINHOOD_DISCOVERY_POLICY, robinhoodSourceProfile } from './config/robinhood';
import { getAggregatorDeployment } from '../../../../domains/swap-aggregator/config';
import { getMarketConfig } from '../../../../domains/swap-aggregator/market-config';
import { marketBoundary, marketPool, marketDiscoveryTokens, MARKET_BRANDS } from '../../../../domains/swap-aggregator/market-mapper';
import { isManagerPool, managerPoolId } from '../../../../domains/swap-aggregator/pool-address';
import { prepareMarketSelection, selectedMarkets } from './selection';
import { withSelectionQuote } from './selection-quote';
import { instantLaunchBrand } from './instant-launch';
import { prepareRouterMarkets } from './router-markets';
import { getTaxSimulatorDeployment } from '../../../../domains/swap-aggregator/tax-simulator-config';
import type { Address } from 'viem';
import type { DiscoveryRequest, KnownPoolRoutes, RawAggregatorQuote } from '../../../../domains/swap-aggregator/types';
import { checkAborted } from './pool-sources/compat';
import { pricePoolScope, rememberPriceSourceMetadata } from '../../../../domains/swap-aggregator/price-pools';
import { marketFeeScope } from '../../../../domains/swap-aggregator/market-fees';
import { prepareChildRouting } from './child-routing';
import { ROUTE_POLICY_REVISION } from '../../../../domains/swap-aggregator/route-policy';
import { CANDIDATE_SERVICES } from '../../../../domains/swap-aggregator/deployments/candidate-services';

export interface AggregatorSourceChain {
  chainId: number;
  localOnly?: boolean;
  candidateService?: import('../../../../domains/swap-aggregator/layered-types').CandidateServiceConfig;
  policy: Omit<DirectoryDiscoveryConfig, 'directory'>;
  sourceProfile: () => SourceProfile;
  fastRoutes?: (request: DiscoveryRequest, client: AggregatorClient, options: AggregatorCandidateOptions) => Promise<KnownPoolRoutes | undefined>;
}
const bscFastRoutes: NonNullable<AggregatorSourceChain['fastRoutes']> = async (request, client, options) =>
  (await import('./bsc-legacy-fast-routes')).bscLegacyFastRoutes(request, client, { ...options,
    childHints: options.tokens.flatMap((token) => token.v2Routing ? [{ childToken: token.address,
      router: token.v2Routing.routerAddress, baseTokens: [...token.v2Routing.additionalBaseAddresses] }] : []) });
const CHAINS: readonly AggregatorSourceChain[] = [{ chainId: 196, policy: XLAYER_DISCOVERY_POLICY, sourceProfile: xlayerSourceProfile }, { chainId: 42161, policy: ARBITRUM_DISCOVERY_POLICY, sourceProfile: arbitrumSourceProfile }, { chainId: 56, policy: BSC_DISCOVERY_POLICY, sourceProfile: bscSourceProfile, fastRoutes: bscFastRoutes }, { chainId: 4663, policy: ROBINHOOD_DISCOVERY_POLICY, sourceProfile: robinhoodSourceProfile }, { chainId: 1, policy: ETHEREUM_DISCOVERY_POLICY, sourceProfile: ethereumSourceProfile }, { chainId: 8453, policy: BASE_DISCOVERY_POLICY, sourceProfile: baseSourceProfile }];
let sharedService: PoolSourceService | undefined;
const LOCAL_CHAINS: readonly AggregatorSourceChain[] = [{ chainId: 860621, localOnly: true, policy: PGP_DISCOVERY_POLICY, sourceProfile: pgpSourceProfile }];
const ALL_CHAINS = [...CHAINS.map((chain) => ({ ...chain, candidateService: CANDIDATE_SERVICES[chain.chainId] })), ...LOCAL_CHAINS];

export function createAggregatorModeQuoteSource(chains: readonly AggregatorSourceChain[] = ALL_CHAINS, suppliedService?: PoolSourceService) {
  const profiles = new Map(chains.map((c) => [c.chainId, c.sourceProfile]));
  const createService = () => chains === ALL_CHAINS ? createPoolSourceService() : createPoolSourceService((chainId) => profiles.get(chainId)?.());
  const service = suppliedService ?? (chains === ALL_CHAINS ? sharedService ??= createService() : createService());
  const discoveries = new Map(chains.filter((c) => !c.localOnly && !c.candidateService).map(({ chainId, policy, sourceProfile }) => [chainId, createSourceCandidates(service, sourceProfile, policy)]));
  const discoveryRevision = (selectedChain: number) => `source-fast-routes-v10:${stableHash(chains.filter((c) => c.chainId === selectedChain).map(({ chainId, sourceProfile, policy, fastRoutes, candidateService }) =>
    [chainId, !!fastRoutes, candidateService, sourceProfile().revision, policy.templateRevision, policy.commonTokens(), policy.directoryExcludedTokens?.() ?? [], policy.v2V3Intermediates?.() ?? [], policy.poolInitCodeHashes, policy.v4PositionManagers]))}`;
  return withSelectionQuote(new AggregatorQuoteSource({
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
      const child = await prepareChildRouting([context.inputToken, context.outputToken], profile);
      checkAborted(options.signal);
      const childRevision = child ? stableHash(child.revision) : '';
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
      if (chains.find((c) => c.chainId === client.deployment.chainId)?.localOnly) {
        yield await client.discover({ ...request, intermediates: [...new Set([...request.intermediates, ...options.discoveryTokens ?? []])] },
          { ...options.boundaries, knownAddressPools: options.discoveryPools, current: options.current });
        return;
      }
      const configured = chains.find((c) => c.chainId === client.deployment.chainId);
      if (configured?.candidateService) {
        const { backendCandidates } = await import('./backend-candidates');
        yield* backendCandidates(request, client, options, configured.candidateService,
          configured.fastRoutes && !options.fullOnly && options.needsRecovery?.() !== false ? configured.fastRoutes(request, client, options) : undefined);
        return;
      }
      const discover = discoveries.get(client.deployment.chainId);
      if (!discover) throw new Error('AGGREGATOR_SOURCE_CHAIN_UNSUPPORTED');
      const fast = chains.find((c) => c.chainId === client.deployment.chainId)?.fastRoutes;
      yield* discover(request, client, { ...options, fastRoutes: fast && !options.fullOnly && options.needsRecovery?.() !== false
        ? fast(request, client, options) : undefined });
    },
  }), (context) => stableHash([ROUTE_POLICY_REVISION, getAggregatorDeployment(context.chainId), discoveryRevision(context.chainId),
    context.inputToken.address.toLowerCase(), context.inputToken.decimals, context.inputToken.v2Routing,
    context.outputToken.address.toLowerCase(), context.outputToken.decimals, context.outputToken.v2Routing,
    context.account?.toLowerCase(), (context.recipient ?? context.account)?.toLowerCase(), context.quoteSide, context.feeMode, context.feeConfigVersion,
    selectedMarkets(context.chainId, context.inputToken.address, context.outputToken.address)?.revision]));
}
