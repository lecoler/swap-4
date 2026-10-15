import { ETHEREUM_TOKEN_PROFILE } from '../../../../../config/profiles/ethereum/tokens';
import { ETHEREUM_WETH_ADDRESS, ZERO_ADDRESS } from '../../../../../config/chain-addresses';
import { subgraphSources } from '../pool-sources/subgraph/config';
import { POOL_QUOTE_ENDPOINT } from '../pool-sources/connection';
import type { SourceProfile } from '../pool-sources/types';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';
import { ETHEREUM_AGGREGATOR_SOURCES, ETHEREUM_POOL_INIT_CODE_HASHES, ETHEREUM_V4_POSITION_MANAGERS, ethereumV4TemplatesForPair } from '../../../../../domains/swap-aggregator/config/ethereum';

export const ETHEREUM_DISCOVERY_POLICY = {
  poolInitCodeHashes: ETHEREUM_POOL_INIT_CODE_HASHES,
  v4PositionManagers: ETHEREUM_V4_POSITION_MANAGERS,
  commonTokens: () => ETHEREUM_TOKEN_PROFILE.commonTokens.map((token) => token.address),
  templateRevision: 'ethereum-common-v1', v4TemplatesForPair: ethereumV4TemplatesForPair,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;

// Pool discovery can be validated before this chain has an Executor deployment.
// Registering a source does not select or replace the chain's trading engine.
export function ethereumSourceProfile(): SourceProfile {
  const tokens = ETHEREUM_TOKEN_PROFILE.commonTokens, v2 = ETHEREUM_AGGREGATOR_SOURCES.v2Sources[0], v3 = ETHEREUM_AGGREGATOR_SOURCES.v3Sources[0];
  const subgraphs = subgraphSources(1).map((source) => source.protocol === 0 ? { ...source,
    v2PoolLookup: { ...v2, initCodeHash: ETHEREUM_POOL_INIT_CODE_HASHES[v2.factory.toLowerCase()] },
  } : source.protocol === 1 ? { ...source,
    v3PoolLookup: { ...v3, initCodeHash: ETHEREUM_POOL_INIT_CODE_HASHES[v3.factory.toLowerCase()] },
  } : source);
  return {
    chainId: 1, revision: 'ethereum-pool-quote-v6',
    common: tokens.map((token) => token.address), hot: [], wrappedNative: ETHEREUM_WETH_ADDRESS,
    tokenDecimals: Object.fromEntries(tokens.map((token) => [token.address.toLowerCase(), token.decimals])),
    managers: subgraphs.flatMap((source) => source.manager ? [source.manager] : []), subgraphs,
    transit: { endpoint: POOL_QUOTE_ENDPOINT, sampleAmounts: {
      [ZERO_ADDRESS]: '1000000000000000', [ETHEREUM_WETH_ADDRESS.toLowerCase()]: '1000000000000000' } },
    networks: { honeypot: '1' }, lightMs: 5000, timeoutMs: 5000, cacheMs: 30000,
  };
}
