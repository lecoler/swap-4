import { PGP_TOKEN_PROFILE } from '../../../config/profiles/pgp/tokens';
import { PGP_WPGA_ADDRESS } from '../../../config/chain-addresses';
import type { AggregatorChainProfile } from './profiles';

export const PGP_FACTORY = '0x0f7a4ebda3e4b70493bc7b10e77299e4a0ef8681';
export const PGP_AGGREGATOR_PROFILE: AggregatorChainProfile = {
  chainId: 860621, wrappedNative: PGP_WPGA_ADDRESS,
  intermediates: PGP_TOKEN_PROFILE.commonTokens.map((t) => t.address),
  maxHops: 4, dynamicTaxRevision: 3, v2Discovery: 'factory',
  sources: { v2Sources: [{ factory: PGP_FACTORY }], v3Sources: [], v4Sources: [] },
  initCodeHashes: {}, v2FeePips: { [PGP_FACTORY]: 3000 }, hookData: {},
  v4TemplatesForPair: () => [], boundaries: () => ({}),
};
