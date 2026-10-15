import { BASE_TOKEN_PROFILE } from '../../../../../config/profiles/base/tokens';
import { BASE_WETH_ADDRESS, ZERO_ADDRESS } from '../../../../../config/chain-addresses';
import { subgraphSources } from '../pool-sources/subgraph/config';
import { POOL_QUOTE_ENDPOINT } from '../pool-sources/connection';
import type { SourceProfile } from '../pool-sources/types';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';
import { BASE_AGGREGATOR_SOURCES, BASE_POOL_INIT_CODE_HASHES, BASE_V4_POSITION_MANAGERS, baseV4TemplatesForPair } from '../../../../../domains/swap-aggregator/config/base';

export const BASE_DISCOVERY_POLICY = {
  poolInitCodeHashes: BASE_POOL_INIT_CODE_HASHES,
  v4PositionManagers: BASE_V4_POSITION_MANAGERS,
  commonTokens: () => BASE_TOKEN_PROFILE.commonTokens.map((token) => token.address),
  templateRevision: 'base-common-v1', v4TemplatesForPair: baseV4TemplatesForPair,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;

export function baseSourceProfile(): SourceProfile {
  const tokens = BASE_TOKEN_PROFILE.commonTokens, v2 = BASE_AGGREGATOR_SOURCES.v2Sources[0], v3 = BASE_AGGREGATOR_SOURCES.v3Sources[0];
  const subgraphs = subgraphSources(8453).map((source) => source.protocol === 0 ? { ...source,
    v2PoolLookup: { ...v2, initCodeHash: BASE_POOL_INIT_CODE_HASHES[v2.factory] },
  } : source.protocol === 1 ? { ...source,
    v3PoolLookup: { ...v3, initCodeHash: BASE_POOL_INIT_CODE_HASHES[v3.factory] },
  } : source);
  return {
    chainId: 8453, revision: 'base-pool-quote-v3',
    common: tokens.map((token) => token.address), hot: [], wrappedNative: BASE_WETH_ADDRESS,
    tokenDecimals: Object.fromEntries(tokens.map((token) => [token.address.toLowerCase(), token.decimals])),
    managers: subgraphs.flatMap((source) => source.manager ? [source.manager] : []), subgraphs,
    transit: { endpoint: POOL_QUOTE_ENDPOINT, sampleAmounts: {
      [ZERO_ADDRESS]: '1000000000000000', [BASE_WETH_ADDRESS.toLowerCase()]: '1000000000000000' } },
    networks: { honeypot: '8453' }, lightMs: 5000, timeoutMs: 5000, cacheMs: 30000,
  };
}
