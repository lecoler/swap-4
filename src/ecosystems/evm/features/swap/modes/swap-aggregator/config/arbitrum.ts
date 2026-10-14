import { ARBITRUM_TOKEN_PROFILE } from '../../../../../config/profiles/arbitrum/tokens';
import { ARBITRUM_WETH_ADDRESS } from '../../../../../config/chain-addresses';
import { subgraphSources } from '../pool-sources/subgraph/config';
import type { SourceProfile } from '../pool-sources/types';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';
import { ARBITRUM_AGGREGATOR_SOURCES, ARBITRUM_POOL_INIT_CODE_HASHES, ARBITRUM_V4_POSITION_MANAGERS, arbitrumV4TemplatesForPair } from '../../../../../domains/swap-aggregator/config/arbitrum';

export const ARBITRUM_DISCOVERY_POLICY = {
  poolInitCodeHashes: ARBITRUM_POOL_INIT_CODE_HASHES,
  v4PositionManagers: ARBITRUM_V4_POSITION_MANAGERS,
  commonTokens: () => ARBITRUM_TOKEN_PROFILE.commonTokens.map((token) => token.address),
  templateRevision: 'arbitrum-common-v1', v4TemplatesForPair: arbitrumV4TemplatesForPair,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;

export function arbitrumSourceProfile(): SourceProfile {
  const tokens = ARBITRUM_TOKEN_PROFILE.commonTokens, v2 = ARBITRUM_AGGREGATOR_SOURCES.v2Sources[0], v3 = ARBITRUM_AGGREGATOR_SOURCES.v3Sources[0];
  const subgraphs = subgraphSources(42161).map((source) => source.protocol === 0 ? { ...source,
    v2PoolLookup: { ...v2, initCodeHash: ARBITRUM_POOL_INIT_CODE_HASHES[v2.factory] },
  } : source.protocol === 1 ? { ...source,
    v3PoolLookup: { ...v3, initCodeHash: ARBITRUM_POOL_INIT_CODE_HASHES[v3.factory] },
  } : source);
  return {
    chainId: 42161, revision: 'arbitrum-subgraph-common-cache-v2',
    common: tokens.map((token) => token.address), hot: [], wrappedNative: ARBITRUM_WETH_ADDRESS,
    tokenDecimals: Object.fromEntries(tokens.map((token) => [token.address.toLowerCase(), token.decimals])),
    managers: subgraphs.flatMap((source) => source.manager ? [source.manager] : []), subgraphs,
    networks: {}, lightMs: 5000, timeoutMs: 5000, cacheMs: 30000,
  };
}
