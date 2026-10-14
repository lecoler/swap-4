import { PGP_AGGREGATOR_PROFILE } from '../../../../../domains/swap-aggregator/config/pgp';
import type { SourceProfile } from '../pool-sources/types';

export const PGP_DISCOVERY_POLICY = { commonTokens: () => PGP_AGGREGATOR_PROFILE.intermediates,
  templateRevision: 'pgp-factory-v1', v4TemplatesForPair: PGP_AGGREGATOR_PROFILE.v4TemplatesForPair };
// Currency configuration only: the local mode never subscribes to a Worker.
export const pgpSourceProfile = (): SourceProfile => ({ chainId: 860621, revision: 'pgp-factory-v1',
  common: [...PGP_AGGREGATOR_PROFILE.intermediates], hot: [], wrappedNative: PGP_AGGREGATOR_PROFILE.wrappedNative,
  managers: [], networks: {}, lightMs: 0, timeoutMs: 0, cacheMs: 0 });
