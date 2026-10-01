import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { ROBINHOOD_TOKEN_PROFILE } from '../../../../config/profiles/robinhood/tokens';
import type { V4TemplatesForPair } from '../../candidate-discovery';
import scoped from './v4-scoped-templates.json';

// Generic protocol defaults, not a complete enumeration of possible V4 pools.
export const ROBINHOOD_GENERIC_V4_TEMPLATES = [[100, 1], [500, 10], [3000, 60], [10000, 200]]
  .map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS as Address }));
export const ROBINHOOD_V4_TEMPLATE_REVISION = `generic-common-side-v1:${scoped.revision}`;
const common = new Set<string>(ROBINHOOD_TOKEN_PROFILE.commonTokens.map((token) => token.address.toLowerCase()));
const hot = new Set<string>(ROBINHOOD_TOKEN_PROFILE.hotTokens.map((token) => token.address.toLowerCase()));
const pairs: Readonly<Record<string, readonly number[]>> = scoped.pairs;

/** Generic defaults need a common side; custom Hooks need their configured hot pair. */
export const robinhoodV4TemplatesForPair: V4TemplatesForPair = (source, a, b) => {
  const x = a.toLowerCase(), y = b.toLowerCase();
  const generic = common.has(x) || common.has(y) ? ROBINHOOD_GENERIC_V4_TEMPLATES : [];
  if (source.manager.toLowerCase() !== scoped.manager || !hot.has(x) && !hot.has(y)) return generic;
  const special = (pairs[[x, y].sort().join(':')] ?? []).map((i) => scoped.templates[i])
    .filter((t) => t.hooks !== ZERO_ADDRESS).map((t) => ({ ...t, hooks: t.hooks as Address }));
  return [...generic, ...special];
};
