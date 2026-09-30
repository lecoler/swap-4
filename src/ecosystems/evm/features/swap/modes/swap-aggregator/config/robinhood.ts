import { SWAP_REFRESH_POLICY } from '../../../../../config/quote-lifetime';
import { getCommonTokens } from '../../../../../domains/tokens/common-tokens';
import { getHotTokens } from '../../../../../domains/tokens/hot-tokens';
import { robinhoodHookData } from '../../../../../domains/swap-aggregator/config/robinhood/hooks';
import { robinhoodRequiredBoundaries } from '../../../../../domains/swap-aggregator/config/robinhood/required-pools';
import type { PoolDirectoryConfig } from '../pool-directory';
import { ROBINHOOD_V4_TEMPLATE_REVISION, robinhoodV4TemplatesForPair } from '../../../../../domains/swap-aggregator/config/robinhood/v4-template-policy';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';

/** User-provided test backend; replacing this endpoint does not change contract addresses. */
export const ROBINHOOD_POOL_DIRECTORY: PoolDirectoryConfig = {
  chainId: 4663,
  endpoint: 'https://curliness-unsnap-smoked.ngrok-free.dev/v1/chains/4663/v4/pools',
  headers: { 'ngrok-skip-browser-warning': 'true' },
  pageSize: 500,
  cacheMs: SWAP_REFRESH_POLICY.routeRediscoveryMs,
  timeoutMs: 20_000,
};
export const ROBINHOOD_DIRECTORY_POLICY = {
  commonTokens: () => getCommonTokens(4663).map((token) => token.address),
  hotTokens: () => getHotTokens(4663).map((token) => token.address),
  templateRevision: ROBINHOOD_V4_TEMPLATE_REVISION,
  v4TemplatesForPair: robinhoodV4TemplatesForPair,
  hookData: robinhoodHookData,
  boundaries: robinhoodRequiredBoundaries,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;
