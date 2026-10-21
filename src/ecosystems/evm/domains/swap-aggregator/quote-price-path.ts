import { decodeAbiParameters, parseAbiParameters, type Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { getAggregatorProfile } from './config/profiles';
import { computeV2PoolAddress, computeV3PoolAddress, INFINITY_HOP, orderedTokens } from './pool-address';
import type { PricePool } from './market-types';
import type { RawAggregatorQuote } from './types';
import { METRIC_HOP } from './metric';

const V2_HOP = parseAbiParameters('address');
const V3_HOP = parseAbiParameters('address,uint24');
const V4_HOP = parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)');
const same = (a:string, b:string) => a.toLowerCase() === b.toLowerCase();
interface PriceLeg { tokenIn: Address; tokenOut: Address; pool?: PricePool }

/** Decode the actual quoted pools, including cached and fast quotes without depth observations. */
export function quotedPriceLegs(raw:RawAggregatorQuote):readonly PriceLeg[] {
  const { deployment } = raw, profile = getAggregatorProfile(deployment.chainId), c = deployment.contracts;
  const adapterFor = (source:Address, fallback?:Address) => deployment.sourceAdapters?.[source.toLowerCase()] ?? fallback ?? ZERO_ADDRESS;
  return raw.quote.plan.segments.flatMap(({ segment }) => segment.params.hopData.map((data, i):PriceLeg => {
    const tokenIn = segment.params.tokens[i], tokenOut = segment.params.tokens[i + 1], adapter = segment.adapter;
    const leg:PriceLeg = { tokenIn, tokenOut };
    if (same(adapter, ZERO_ADDRESS)) return leg;
    const [currency0, currency1] = orderedTokens(tokenIn, tokenOut);
    const base:Omit<PricePool, 'protocol'> = { factory: ZERO_ADDRESS, pool: ZERO_ADDRESS, manager: ZERO_ADDRESS, stateView: ZERO_ADDRESS,
      key: { currency0, currency1, fee: 0, tickSpacing: 0, hooks: ZERO_ADDRESS } };
    try {
      if (deployment.metric && same(adapter, deployment.metric.adapter)) {
        const [hop] = decodeAbiParameters(METRIC_HOP, data);
        leg.pool = { ...base, protocol: 7, factory: deployment.metric.factory, pool: hop.pool };
        return leg;
      }
      const v2 = profile.sources.v2Sources.filter((s) => same(adapterFor(s.factory, c.UniswapV2Adapter), adapter));
      if (v2.length) {
        const [pool] = decodeAbiParameters(V2_HOP, data);
        const source = profile.v2Discovery === 'factory' && v2.length === 1 ? v2[0] : v2.find((s) => profile.initCodeHashes[s.factory.toLowerCase()] && same(pool,
          computeV2PoolAddress(s.factory, currency0, currency1, profile.initCodeHashes[s.factory.toLowerCase()])));
        if (source) leg.pool = { ...base, protocol: 1, factory: source.factory, pool };
        return leg;
      }
      const v3 = profile.sources.v3Sources.filter((s) => same(adapterFor(s.factory, c.UniswapV3Adapter), adapter));
      if (v3.length) {
        const [pool, fee] = decodeAbiParameters(V3_HOP, data);
        const source = v3.find((s) => profile.initCodeHashes[s.factory.toLowerCase()] && same(pool,
          computeV3PoolAddress(s.factory, currency0, currency1, fee, profile.initCodeHashes[s.factory.toLowerCase()], s.poolDeployer)));
        if (source) leg.pool = { ...base, protocol: 2, factory: source.factory, pool, key: { ...base.key, fee } };
        return leg;
      }
      const infinity = profile.sources.infinitySources?.filter((s) => same(adapterFor(s.manager,
        (s.protocol === 4 ? c.InfinityCLAdapter : c.InfinityBinAdapter) ?? ZERO_ADDRESS), adapter)) ?? [];
      if (infinity.length) {
        const [{ key }] = decodeAbiParameters(INFINITY_HOP, data);
        const source = infinity.find((s) => same(s.manager, key.poolManager));
        if (source && same(key.currency0, currency0) && same(key.currency1, currency1)) leg.pool = { ...base,
          protocol: source.protocol + 1, manager: source.manager, stateView: source.manager, parameters: key.parameters,
          key: { currency0, currency1, fee: key.fee, hooks: key.hooks, tickSpacing: Number(BigInt(key.parameters) >> 16n & 0xffffffn) } };
        return leg;
      }
      const v4 = profile.sources.v4Sources.filter((s) => same(adapterFor(s.manager, c.UniswapV4Adapter), adapter));
      if (v4.length === 1) {
        const [{ key }] = decodeAbiParameters(V4_HOP, data);
        if (same(key.currency0, currency0) && same(key.currency1, currency1))
          leg.pool = { ...base, protocol: 3, manager: v4[0].manager, stateView: v4[0].stateView, key };
      }
    } catch { /* An undecodable leg must not be replaced with another trading pool. */ }
    return leg;
  }));
}

function quotedCurrencyPaths(legs:readonly PriceLeg[], token:Address, anchors:readonly Address[], wrapped:Address) {
  const normalize = (a:Address) => (same(a, ZERO_ADDRESS) ? wrapped : a).toLowerCase();
  const targets = new Set(anchors.map(normalize)), start = normalize(token);
  const paths:{ here: Address; pools: PricePool[]; seen: Set<string> }[] = [];
  const visit = (here:Address, pools:PricePool[], seen:Set<string>) => {
    if (targets.has(normalize(here))) { paths.unshift({ here, pools, seen });return; }
    let advanced = false;
    for (const leg of legs) {
      if (!leg.pool) continue;
      const next = normalize(leg.tokenIn) === normalize(here) ? leg.tokenOut : normalize(leg.tokenOut) === normalize(here) ? leg.tokenIn : undefined;
      if (!next || seen.has(normalize(next))) continue;
      advanced = true;visit(next, [...pools, leg.pool], new Set([...seen, normalize(next)]));
    }
    if (!advanced && pools.length) paths.push({ here, pools, seen });
  };
  visit(token, [], new Set([start]));
  // A non-USD quote endpoint can be the funding currency itself. After trying
  // the selected pools, allow its own USD bridge without walking back via its child.
  if (paths.length && !targets.has(start)) paths.push({ here: token, pools: [],
    seen: new Set(paths.flatMap((p) => [...p.seen]).filter((currency) => !targets.has(currency))) });
  return { paths, normalize, targets, start };
}

/** Unknown adapters and disconnected legs provide no evidence for a price bridge. */
export function quotePriceBridgeTokens(legs:readonly PriceLeg[], token:Address, anchors:readonly Address[], wrapped:Address):readonly Address[] {
  const { paths, targets, normalize } = quotedCurrencyPaths(legs, token, anchors, wrapped);
  if (paths.some((p) => targets.has(normalize(p.here)))) return [];
  return [...new Set(paths.map((p) => p.here.toLowerCase() as Address))];
}

/** Keep the quoted target market; its USD reference bridge may differ from the execution bridge. */
export function quotePricePath(legs:readonly PriceLeg[], token:Address, anchors:readonly Address[], wrapped:Address,
  bridge:(token:Address, excluded:readonly Address[]) => readonly PricePool[] | undefined, preferredBridges:readonly Address[] = []):readonly PricePool[] | undefined {
  const { paths, normalize, targets, start } = quotedCurrencyPaths(legs, token, anchors, wrapped);
  if (targets.has(start)) return [];
  const preferred = new Set(preferredBridges.map(normalize));
  paths.sort((a, b) => Number(preferred.has(normalize(b.here))) - Number(preferred.has(normalize(a.here))));
  const append = (path:typeof paths[number]):readonly PricePool[] | undefined => {
    const tail = bridge(path.here, [...path.seen].filter((t) => t !== normalize(path.here)) as Address[]);if (!tail) return;
    let here = normalize(path.here), valid = true;
    const seen = new Set(path.seen);
    for (const pool of tail) {
      const a = normalize(pool.key.currency0), b = normalize(pool.key.currency1);
      const next = a === here ? b : b === here ? a : undefined;
      if (!next || seen.has(next)) { valid = false;break; }
      seen.add(next);here = next;
    }
    if (valid && targets.has(here)) return [...path.pools, ...tail];
  };
  const startPath = paths.find((p) => !p.pools.length);
  if (preferred.has(start) && startPath) {
    const independent = append(startPath);if (independent) return independent;
  }
  const seenFirst = new Set<PricePool>();
  for (const path of paths) {
    const first = path.pools[0];if (!first || seenFirst.has(first)) continue;
    seenFirst.add(first);
    const here = normalize(first.key.currency0) === start ? first.key.currency1 : first.key.currency0;
    if (targets.has(normalize(here))) return [first];
    const independent = append({ here, pools: [first], seen: new Set([start, normalize(here)]) });
    if (independent) return independent;
  }
  const anchored = paths.find((p) => targets.has(normalize(p.here)));
  if (anchored) return anchored.pools;
  for (const path of paths) { const found = append(path);if (found) return found; }
  return undefined;
}
