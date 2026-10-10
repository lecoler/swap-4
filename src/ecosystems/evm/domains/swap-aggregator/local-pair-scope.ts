import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { orderedTokens } from './pool-address';
import { createStaticDiscoveryCache } from './static-discovery-cache';

interface PairScope {
  readonly signature: string;
  readonly currencies: readonly Address[];
  readonly allowed: (a: Address, b: Address) => boolean;
}
const scopes = createStaticDiscoveryCache<PairScope>(48);

/** Bounded four-hop graph: endpoint/base, hot/common and common/common; no hot clique. */
export function localPairScope(input: Address, output: Address, common: readonly Address[], hot: readonly Address[],
  wrappedNative: Address, blocked: readonly Address[] = []) {
  const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? wrappedNative : a).toLowerCase() as Address;
  const normalized = (values: readonly Address[]) => [...new Set(values.map(normal))].sort();
  const endpoints = new Set(normalized([input, output]));
  const bases = new Set(normalized([...common, wrappedNative]));
  const hotTokens = normalized(hot), excluded = new Set(normalized(blocked));
  const scopeKey = JSON.stringify([[...endpoints], [...bases], hotTokens, normal(wrappedNative), [...excluded]]);
  return scopes(scopeKey, () => {
    const currencies = [...new Set([...endpoints, ...bases, ...hotTokens])]
      .filter((a) => a !== ZERO_ADDRESS && !excluded.has(a)).sort();
    const members = new Set(currencies);
    return { signature: scopeKey, currencies, allowed(a, b) {
      a = normal(a);b = normal(b);
      return a !== b && members.has(a) && members.has(b) && (endpoints.has(a) || endpoints.has(b) || bases.has(a) || bases.has(b));
    } };
  });
}

interface PairConnections {
  readonly pairs: readonly (readonly [Address, Address])[];
  readonly allowed: PairScope['allowed'];
  readonly targets: (a: Address) => readonly Address[];
}
const connections = createStaticDiscoveryCache<PairConnections>(48);

/** Allowed edges only. Actual connectivity must still be rebuilt from fresh pool state. */
export function mergedPairConnections(currencies: readonly Address[], sourcePairs: ReadonlySet<string>, wrappedNative: Address, local?: PairScope): PairConnections {
  const key = JSON.stringify([currencies, [...sourcePairs].sort(), wrappedNative.toLowerCase(), local?.signature]);
  return connections(key, () => {
    const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? wrappedNative : a).toLowerCase() as Address;
    const evidence = new Set(sourcePairs);
    const allowed = (a: Address, b: Address) => evidence.has(orderedTokens(normal(a), normal(b)).join(':')) || !!local?.allowed(a, b);
    const pairs: [Address, Address][] = [];
    const adjacent = currencies.map((): Address[] => []);
    for (let i = 0; i < currencies.length; i++) for (let j = i; j < currencies.length; j++) {
      const a = currencies[i], b = currencies[j];
      if (!allowed(a, b)) continue;
      adjacent[i].push(b);
      if (i !== j) { pairs.push([a, b]);adjacent[j].push(a); }
    }
    const targets = new Map(currencies.map((a, i) => [a.toLowerCase(), adjacent[i]]));
    return { pairs, allowed, targets: (a) => targets.get(a.toLowerCase()) ?? [] };
  });
}
