import { BSC_TOKEN_PROFILE } from '../../../../../config/profiles/bsc/tokens';
import { BSC_AGGREGATOR_PROFILE as p } from '../../../../../domains/swap-aggregator/config/bsc';
import type { SourceProfile } from '../pool-sources/types';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';
import { subgraphSources } from '../pool-sources/subgraph/config';

export const BSC_DISCOVERY_POLICY = {
  poolInitCodeHashes: p.initCodeHashes,
  v4PositionManagers: { '0x28e2ea090877bf75740558f6bfb36a5ffee9e9df': '0x7a4a5c919ae2541aed11041a1aeee68f1287f95b' as const },
  commonTokens: () => BSC_TOKEN_PROFILE.commonTokens.map((t) => t.address),
  templateRevision: 'bsc-uniswap-pancake-fst-infinity-v2', v4TemplatesForPair: p.v4TemplatesForPair,
  infinityTemplatesForPair: p.infinityTemplatesForPair,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;
export function bscSourceProfile(): SourceProfile {
  const tokens = BSC_TOKEN_PROFILE.commonTokens;
  const subgraphs = subgraphSources(56).map((s) => s.protocol === 0 ? { ...s, v2PoolLookup: { ...p.sources.v2Sources[1], initCodeHash: p.initCodeHashes[p.sources.v2Sources[1].factory] } }
    : s.protocol === 1 ? { ...s, v3PoolLookup: { ...p.sources.v3Sources[1], initCodeHash: p.initCodeHashes[p.sources.v3Sources[1].factory] } } : s);
  return { chainId: 56, revision: 'bsc-quote3-pairs-v4', common: tokens.map((t) => t.address), hot: [], wrappedNative: p.wrappedNative,
    tokenDecimals: Object.fromEntries(tokens.map((t) => [t.address.toLowerCase(), t.decimals])),
    managers: p.sources.v4Sources.map((s) => s.manager), infinitySources: p.sources.infinitySources, subgraphs,
    transit: { endpoint: 'https://api.muskswap.club/pools/quote' },
    pancake: { endpoint: 'https://api.muskswap.club/pools/quote2' },
    quote3: { endpoint: 'https://api.muskswap.club/pools/quote3' },
    networks: { dexscreener: 'bsc', geckoterminal: 'bsc', goplus: '56', honeypot: '56' }, lightMs: 5000, timeoutMs: 5000, cacheMs: 30000 };
}
