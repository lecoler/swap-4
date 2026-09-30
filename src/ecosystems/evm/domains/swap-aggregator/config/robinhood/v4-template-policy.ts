import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import type { V4TemplatesForPair } from '../../candidate-discovery';
import { robinhoodHookData } from './hooks';
import scoped from './v4-scoped-templates.json';

// Generic protocol defaults, not a complete enumeration of possible V4 pools.
export const ROBINHOOD_GENERIC_V4_TEMPLATES = [[100, 1], [500, 10], [3000, 60], [10000, 200]]
  .map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS as Address }));
export const ROBINHOOD_V4_TEMPLATE_REVISION = scoped.revision;
const pairs: Readonly<Record<string, readonly number[]>> = scoped.pairs;

/** Special templates are tried only for their observed common/hot token pair. */
export const robinhoodV4TemplatesForPair: V4TemplatesForPair = (source, a, b) => {
  if (source.manager.toLowerCase() !== scoped.manager) return source.templates;
  const key = [a.toLowerCase(), b.toLowerCase()].sort().join(':');
  const special = (pairs[key] ?? []).map((i) => scoped.templates[i])
    .filter((t) => robinhoodHookData(t.hooks as Address) !== undefined)
    .map((t) => ({ ...t, hooks: t.hooks as Address }));
  return [...source.templates, ...special];
};
