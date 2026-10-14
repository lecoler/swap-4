import { X_LAYER_TOKEN_PROFILE } from '../../../../../config/profiles/xlayer/tokens';
import { X_LAYER_WOKB_ADDRESS } from '../../../../../config/chain-addresses';
import type { SourceProfile } from '../pool-sources/types';
import type { DirectoryDiscoveryConfig } from '../directory-discovery';
import { XLAYER_AGGREGATOR_SOURCES, XLAYER_POOL_INIT_CODE_HASHES, XLAYER_V4_POSITION_MANAGERS, xlayerV4TemplatesForPair } from '../../../../../domains/swap-aggregator/config/xlayer';

export const XLAYER_DISCOVERY_POLICY = {
  poolInitCodeHashes: XLAYER_POOL_INIT_CODE_HASHES, v4PositionManagers: XLAYER_V4_POSITION_MANAGERS,
  commonTokens: () => X_LAYER_TOKEN_PROFILE.commonTokens.map((token) => token.address),
  templateRevision: 'xlayer-common-v1', v4TemplatesForPair: xlayerV4TemplatesForPair,
} satisfies Omit<DirectoryDiscoveryConfig, 'directory'>;

export function xlayerSourceProfile(): SourceProfile {
  const tokens = X_LAYER_TOKEN_PROFILE.commonTokens;
  return { chainId: 196, revision: 'xlayer-common-v1',
    common: tokens.map((t) => t.address), hot: [], wrappedNative: X_LAYER_WOKB_ADDRESS,
    tokenDecimals: Object.fromEntries(tokens.map((t) => [t.address.toLowerCase(), t.decimals])),
    managers: XLAYER_AGGREGATOR_SOURCES.v4Sources.map((s) => s.manager),
    networks: { dexscreener: 'xlayer', geckoterminal: 'x-layer' },
    lightMs: 5000, timeoutMs: 5000, cacheMs: 30000 };
}
