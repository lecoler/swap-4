import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { orderedTokens } from './pool-address';

/** Bounded four-hop graph: endpoint/base, hot/common and common/common; no hot clique. */
export function localPairScope(input: Address, output: Address, common: readonly Address[], hot: readonly Address[],
  wrappedNative: Address, blocked: readonly Address[] = []) {
  const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? wrappedNative : a).toLowerCase() as Address;
  const excluded = new Set(blocked.map(normal));
  const bases = new Set(common.map(normal).filter((a) => a !== ZERO_ADDRESS && !excluded.has(a)));
  if (wrappedNative !== ZERO_ADDRESS && !excluded.has(normal(wrappedNative))) bases.add(normal(wrappedNative));
  const endpoints = new Set([normal(input), normal(output)]);
  const currencies = [...new Set([...endpoints, ...bases, ...hot.map(normal)])]
    .filter((a) => a !== ZERO_ADDRESS && !excluded.has(a)).sort();
  const pairs: [Address, Address][] = [];
  const keys = new Set<string>();
  for (let i = 0; i < currencies.length; i++) for (let j = i + 1; j < currencies.length; j++) {
    const a = currencies[i], b = currencies[j];
    if (endpoints.has(a) || endpoints.has(b) || bases.has(a) || bases.has(b)) {
      pairs.push([a, b]);keys.add(orderedTokens(a, b).join(':'));
    }
  }
  return { currencies, pairs, allowed: (a: Address, b: Address) => keys.has(orderedTokens(normal(a), normal(b)).join(':')) };
}
