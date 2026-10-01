import { AggregatorQuoteSource } from '../../../../domains/swap-aggregator/quote-source';
import { AggregatorClient, stableHash } from '../../../../domains/swap-aggregator/client';
import { ROBINHOOD_V2_FEE_PIPS, ROBINHOOD_POOL_INIT_CODE_HASHES } from '../../../../domains/swap-aggregator/config/robinhood/sources';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import type { PoolDirectoryConfig } from './pool-directory';
import { createPoolSourceService } from './pool-sources/service';
import type { PoolSourceService, SourceProfile } from './pool-sources/types';
import { createSourceCandidates } from './source-candidates';
import { selectAmountAwareCandidates } from './candidate-selection';
import { createAmountRouteSelector } from './amount-route-selection';
import { ROBINHOOD_DIRECTORY_POLICY, ROBINHOOD_POOL_DIRECTORY, robinhoodSourceProfile } from './config/robinhood';
import { getAggregatorDeployment } from '../../../../domains/swap-aggregator/config';
import { getMarketConfig } from '../../../../domains/swap-aggregator/market-config';
import { marketBoundary, marketPool, marketDiscoveryTokens, MARKET_BRANDS } from '../../../../domains/swap-aggregator/market-mapper';
import { computeV4PoolId } from '../../../../domains/swap-aggregator/pool-address';
import { prepareMarketSelection } from './selection';
import { instantLaunchBrand } from './instant-launch';
import { ROBINHOOD_AGGREGATOR_SOURCES } from '../../../../domains/swap-aggregator/config/robinhood/sources';
import { getTaxSimulatorDeployment } from '../../../../domains/swap-aggregator/tax-simulator-config';
import type { Address } from 'viem';
import type { RawAggregatorQuote } from '../../../../domains/swap-aggregator/types';
import { checkAborted } from './pool-sources/compat';

export interface AggregatorDirectoryChain {
  directory: PoolDirectoryConfig;
  policy: Omit<DirectoryDiscoveryConfig, 'directory'>;
  sourceProfile?: () => SourceProfile;
}
const CHAINS: readonly AggregatorDirectoryChain[] = [{ directory: ROBINHOOD_POOL_DIRECTORY, policy: ROBINHOOD_DIRECTORY_POLICY,
  sourceProfile: () => robinhoodSourceProfile() }];
let sharedService: PoolSourceService | undefined;

export function createAggregatorModeQuoteSource(chains: readonly AggregatorDirectoryChain[] = CHAINS, suppliedService?: PoolSourceService) {
  const profiles = new Map(chains.map(c => [c.directory.chainId, c.sourceProfile ?? (() => {
    if (c.directory.chainId !== 4663) throw new Error('AGGREGATOR_SOURCE_PROFILE_REQUIRED');
    return robinhoodSourceProfile(c.directory);
  })]));
  const createService = () => createPoolSourceService(chainId => profiles.get(chainId)?.());
  const service = suppliedService ?? (chains === CHAINS ? sharedService ??= createService() : createService());
  const discoveries = new Map(chains.map(({ directory, policy }) => [directory.chainId,
    createSourceCandidates(service, profiles.get(directory.chainId)!, policy)]));
  return new AggregatorQuoteSource({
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
      const quoteContext = { recipient: context.account ?? deployment.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
      const config = getMarketConfig(context.chainId);if (!config) return { account: context.account, context: quoteContext,
        revision: taxSimulator?.revision, pathTaxProbe, presentation: { market: 'ordinary', revision: taxSimulator?.revision, probeTransferTax } };
      const selection = await prepareMarketSelection(context.chainId, context.inputToken.address, context.outputToken.address, options.signal);
      const values = [selection.input, selection.output];
      const poolSources = { v3Sources: ROBINHOOD_AGGREGATOR_SOURCES.v3Sources, initCodeHashes: ROBINHOOD_POOL_INIT_CODE_HASHES };
      const first = marketBoundary(selection.input, true, config.deployment, poolSources), last = marketBoundary(selection.output, false, config.deployment, poolSources);
      return { account: context.account, context: quoteContext, pathTaxProbe, revision: `${selection.revision}${taxSimulator ? `:${taxSimulator.revision}` : ''}`,
        boundaries: first || last ? { first, last } : undefined,
        discoveryTokens: marketDiscoveryTokens(values),
        presentation: { market: selection.internal ? 'internal' : 'ordinary', recipientPolicy: selection.supportsRecipient ? 'custom' : 'payer',
          revision: taxSimulator?.revision, probeTransferTax },
        decorateRoute(route) {
          const legs = route.legs.map((leg) => {
            const matched = values.find((c) => {
              const p = marketPool(c, poolSources);
              if (p) return p.protocol === 2 ? leg.adapter.toLowerCase() === deployment.contracts.UniswapV4Adapter.toLowerCase() && leg.poolId === computeV4PoolId(p.key)
                : p.pool.toLowerCase() === leg.poolAddress?.toLowerCase();
              const b = marketBoundary(c, c.token.toLowerCase() === leg.tokenIn.toLowerCase(), config.deployment, poolSources);
              return b?.internalMarket && b.adapter.toLowerCase() === leg.adapter.toLowerCase() && b.tokenIn.toLowerCase() === leg.tokenIn.toLowerCase() && b.tokenOut.toLowerCase() === leg.tokenOut.toLowerCase();
            });
            const brand = matched && MARKET_BRANDS[matched.platformId];
            if (brand) return { ...leg, protocolLabel: matched.executionProtocol === 4 ? brand.label : `${brand.label}（${leg.protocolLabel}）`, protocolIconSrc: brand.icon };
            const decoded = leg.decoded;
            const instant = leg.protocolType === 4 && leg.poolId && decoded && decoded.currency0 === '0x0000000000000000000000000000000000000000' && decoded.hooks === '0x0000000000000000000000000000000000000000'
              ? instantLaunchBrand(context.chainId, ROBINHOOD_AGGREGATOR_SOURCES.v4Sources[0].manager, leg.poolId, decoded.currency1 as Address, Number(decoded.tickSpacing)) : undefined;
            return instant ? { ...leg, protocolLabel: instant.label, protocolIconSrc: instant.icon } : leg;
          });
          return { ...route, legs, protocols: legs.filter((l) => l.protocolType !== 0).map((l) => l.protocolLabel), advancedDetails: { ...route.advancedDetails, legs } };
        },
      };
    },
    selectCandidates: selectAmountAwareCandidates,
    client: (deployment) => new AggregatorClient(deployment, undefined, createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS)),
    discoveryRevision: () => `worker-schema5-shapes-v1:${stableHash(chains.map(({ directory, policy }) =>
      [directory, policy.templateRevision, policy.commonTokens(), policy.directoryExcludedTokens?.() ?? [], policy.v2V3Intermediates?.() ?? [], policy.poolInitCodeHashes]))}`,
    candidateStages(request, client, options) {
      const discover = discoveries.get(client.deployment.chainId);
      if (!discover) throw new Error('AGGREGATOR_DIRECTORY_CHAIN_UNSUPPORTED');
      return discover(request, client, options);
    },
  });
}
