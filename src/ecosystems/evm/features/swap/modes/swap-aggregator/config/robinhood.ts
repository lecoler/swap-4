import { SWAP_REFRESH_POLICY, getSwapRefreshIntervalMs } from '../../../../../config/quote-lifetime';
import { getCommonTokens } from '../../../../../domains/tokens/common-tokens';
import { getHotTokens } from '../../../../../domains/tokens/hot-tokens';
import { robinhoodRequiredBoundaries } from '../../../../../domains/swap-aggregator/config/robinhood/required-pools';
import type { PoolDirectoryConfig } from '../pool-directory';
import { ROBINHOOD_V4_TEMPLATE_REVISION, robinhoodV4TemplatesForPair } from '../../../../../domains/swap-aggregator/config/robinhood/v4-template-policy';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';
import { ROBINHOOD_POOL_INIT_CODE_HASHES } from '../../../../../domains/swap-aggregator/config/robinhood/sources';
import { ROBINHOOD_AGGREGATOR_SOURCES } from '../../../../../domains/swap-aggregator/config/robinhood/sources';
import { ROBINHOOD_AGGREGATOR_PROFILE } from '../../../../../domains/swap-aggregator/config/robinhood/profile';
import type { SourceProfile } from '../pool-sources/types';

/** User-provided test backend; replacing this endpoint does not change contract addresses. */
export const ROBINHOOD_POOL_DIRECTORY: PoolDirectoryConfig = {
  chainId: 4663,
  endpoint: 'https://curliness-unsnap-smoked.ngrok-free.dev/v2/chains/4663/v4/pools',
  headers: { 'ngrok-skip-browser-warning': 'true' },
  pageSize: 1000,
  cacheMs: SWAP_REFRESH_POLICY.routeRediscoveryMs,
  timeoutMs: 20_000,
};
export const ROBINHOOD_DIRECTORY_POLICY = {
  poolInitCodeHashes: ROBINHOOD_POOL_INIT_CODE_HASHES,
  commonTokens: () => getCommonTokens(4663).map((token) => token.address),
  directoryExcludedTokens: () => getHotTokens(4663).map((token) => token.address),
  templateRevision: ROBINHOOD_V4_TEMPLATE_REVISION,
  v4TemplatesForPair: robinhoodV4TemplatesForPair,
  boundaries: robinhoodRequiredBoundaries,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;

export function robinhoodSourceProfile(directory = ROBINHOOD_POOL_DIRECTORY): SourceProfile {
  return { chainId: 4663, revision: `worker-schema5-shapes-v1:${ROBINHOOD_V4_TEMPLATE_REVISION}`,
    common: getCommonTokens(4663).map(t => t.address), hot: getHotTokens(4663).map(t => t.address),
    wrappedNative: ROBINHOOD_AGGREGATOR_PROFILE.wrappedNative,
    managers: ROBINHOOD_AGGREGATOR_SOURCES.v4Sources.map(s => s.manager), directory,
    networks: { dexscreener: 'robinhood', geckoterminal: 'robinhood', rhpools: 'robinhood', goplus: '4663', transit: 'ethereum' },
    lightMs: getSwapRefreshIntervalMs(4663, 'quote'), cacheMs: directory.cacheMs, timeoutMs: directory.timeoutMs };
}
