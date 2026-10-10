import { SWAP_REFRESH_POLICY, getSwapRefreshIntervalMs } from '../../../../../config/quote-lifetime';
import { getCommonTokens } from '../../../../../domains/tokens/common-tokens';
import { getHotTokens } from '../../../../../domains/tokens/hot-tokens';
import { robinhoodRequiredBoundaries } from '../../../../../domains/swap-aggregator/config/robinhood/required-pools';
import { ROBINHOOD_V4_TEMPLATE_REVISION, robinhoodV4TemplatesForPair } from '../../../../../domains/swap-aggregator/config/robinhood/v4-template-policy';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';
import { ROBINHOOD_POOL_INIT_CODE_HASHES } from '../../../../../domains/swap-aggregator/config/robinhood/sources';
import { ROBINHOOD_AGGREGATOR_SOURCES } from '../../../../../domains/swap-aggregator/config/robinhood/sources';
import { ROBINHOOD_AGGREGATOR_PROFILE } from '../../../../../domains/swap-aggregator/config/robinhood/profile';
import { subgraphSources } from '../pool-sources/subgraph/config';
import type { SourceProfile } from '../pool-sources/types';
import { POOL_QUOTE_ENDPOINT } from '../pool-sources/connection';

export const ROBINHOOD_DISCOVERY_POLICY = {
  poolInitCodeHashes: ROBINHOOD_POOL_INIT_CODE_HASHES,
  v4PositionManagers: { '0x8366a39cc670b4001a1121b8f6a443a643e40951': '0x58daec3116aae6d93017baaea7749052e8a04fa7' },
  commonTokens: () => getCommonTokens(4663).map((token) => token.address),
  directoryExcludedTokens: () => getHotTokens(4663).map((token) => token.address),
  templateRevision: ROBINHOOD_V4_TEMPLATE_REVISION,
  v4TemplatesForPair: robinhoodV4TemplatesForPair,
  boundaries: robinhoodRequiredBoundaries,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;

export function robinhoodSourceProfile(): SourceProfile {
  const common = getCommonTokens(4663), hot = getHotTokens(4663), wrappedNative = ROBINHOOD_AGGREGATOR_PROFILE.wrappedNative;
  return { chainId: 4663, revision: `worker-proxy-sources-v1:${ROBINHOOD_V4_TEMPLATE_REVISION}`,
    common: common.map((t) => t.address), hot: hot.map((t) => t.address), wrappedNative,
    tokenDecimals: { ...Object.fromEntries([...common, ...hot].map((t) => [t.address.toLowerCase(), t.decimals])),
      '0x0000000000000000000000000000000000000000': 18, [wrappedNative.toLowerCase()]: 18 },
    managers: ROBINHOOD_AGGREGATOR_SOURCES.v4Sources.map((s) => s.manager), subgraphs: subgraphSources(4663),
    transit: { endpoint: POOL_QUOTE_ENDPOINT, sampleAmounts: {
      '0x0000000000000000000000000000000000000000': '1000000000000000', [wrappedNative.toLowerCase()]: '1000000000000000' } },
    networks: { dexscreener: 'robinhood', geckoterminal: 'robinhood', rhpools: 'robinhood', goplus: '4663' },
    lightMs: getSwapRefreshIntervalMs(4663, 'quote'), cacheMs: SWAP_REFRESH_POLICY.routeRediscoveryMs, timeoutMs: 5_000 };
}
