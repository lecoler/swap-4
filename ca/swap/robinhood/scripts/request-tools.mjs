// ABI preparation for CLI/local EVM fixtures. Product selection belongs to the mode module.
import { encodeAbiParameters, parseAbiParameters, keccak256 } from 'viem';
export const poolId = p => keccak256(encodeAbiParameters(parseAbiParameters(p.protocol === 2
  ? 'address,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)' : 'address'), p.protocol === 2 ? [p.source, p.key] : [p.pool]));
export function prepareSearchRequest(r, perPair = 3) {
  const c = r.candidates;
  if (c.pools.length !== c.depths.length || c.pools.length !== c.depthStates.length || c.pools.length !== r.bindings.length) throw Error('Candidate fields misaligned');
  const groups = new Map(), keep = new Set(), largestPoolIds = [];
  c.pools.forEach((p, i) => { const key = `${p.key.currency0.toLowerCase()}:${p.key.currency1.toLowerCase()}`; const group = groups.get(key) ?? []; group.push(i); groups.set(key, group); });
  for (const group of groups.values()) {
    group.sort((a, b) => (c.depthStates[a] === 3 ? 1 : 0) - (c.depthStates[b] === 3 ? 1 : 0)
      || (c.depths[a] === c.depths[b] ? a - b : c.depths[a] > c.depths[b] ? -1 : 1));
    largestPoolIds.push(poolId(c.pools[group[0]])); for (const i of group.slice(0, perPair)) keep.add(i);
  }
  for (const b of [c.first, c.last]) if (b.enabled && !b.internalMarket) {
    const i = c.pools.findIndex(p => poolId(p) === poolId(b.pool)); if (i >= 0) keep.add(i);
  }
  const indices = c.pools.map((_, i) => i).filter(i => keep.has(i));
  return { candidates: { ...c, pools: indices.map(i => c.pools[i]), depths: indices.map(i => c.depths[i]), depthStates: indices.map(i => c.depthStates[i]) },
    bindings: indices.map(i => r.bindings[i]), amount: r.amount,
    largestPoolIds, depthFiltered: indices.length !== c.pools.length,
    context: r.context };
}
