import type { Address, Hex } from 'viem';
import { computeV4PoolId } from '../../../../../domains/swap-aggregator/pool-address';
import { addr, id, keyOf, mergePools } from './identity';
import { sourceScope } from './scope';
import type { PoolSourceRequest, SourceId, SourcePool, SourcePair, SourceProfile, SourceState } from './types';
import { checkAborted } from './compat';
import { marketSourceOptions } from '../../../../../../../shared/http/source-http';
import { SourceHttp } from '../../../../../../../shared/http/source-http';
import type { GoPlusReader } from '../../../../../domains/token-security/goplus-source';
import type { HoneypotPairsData, HoneypotPairsReader } from '../../../../../domains/token-security/honeypot-pairs-source';
import { isHoneypotSupported } from '../../../../../domains/token-security/honeypot-support';
import { parseTransitPools, transitSample } from './transit';
import { pancakePair, parsePancakePools } from './pancake';
import { parseQuote3Pairs } from './quote3';
import { parseSubgraphPools, subgraphRequest } from './subgraph/provider';
export { SourceHttp };

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const rows = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const field = (v: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((x, key) => obj(x)[key], v);
const protocol = (v: unknown): 0 | 1 | 2 | undefined => /(?:^|[-_ ])(?:uni)?v?2(?:$|[-_ ])/i.test(String(v)) ? 0
  : /(?:^|[-_ ])(?:uni)?v?3(?:$|[-_ ])/i.test(String(v)) ? 1 : /(?:^|[-_ ])(?:uni)?v?4(?:$|[-_ ])/i.test(String(v)) ? 2 : undefined;
const decimal = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(String(v))
  && Number.isFinite(Number(v)) ? String(v) : undefined;
const tokenFromId = (v: unknown) => typeof v === 'string' ? addr(v.slice(v.lastIndexOf('_') + 1)) : undefined;

/** Explicit projection: never retain API calldata, spender or HookData. */
export function parseSourcePools(source: SourceId, body: unknown, token: Address | undefined, profile: SourceProfile, at = Date.now()): SourcePool[] {
  const b = obj(body);let input: unknown[];
  if (source === 'dexscreener') { if (!Array.isArray(body)) throw new Error('INVALID_RESPONSE');input = body; } else if (source === 'geckoterminal') { if (!Array.isArray(b.data)) throw new Error('INVALID_RESPONSE');input = b.data; } else if (source === 'goplus') {
    const record = obj(Object.entries(obj(b.result)).find(([a]) => a.toLowerCase() === token)?.[1]);
    if (Number(b.code) !== 1 || !Array.isArray(record.dex)) throw new Error('TOKEN_DATA_UNAVAILABLE');input = record.dex;
  } else if (source === 'rhpools') {
    if (Number(b.chain_id) !== profile.chainId || !Array.isArray(b.pools)) throw new Error('INVALID_RESPONSE');input = b.pools;
  } else return [];
  const result: SourcePool[] = [];
  for (const value of input) {
    const r = obj(value); let identity: Hex | undefined, t0: Address | undefined, t1: Address | undefined, manager: Address | undefined;
    let fee: number | undefined, key, liquid, kind: 0 | 1 | 2 | undefined;
    let infinity = false;
    if (source === 'dexscreener') {
      if (r.chainId !== profile.networks.dexscreener) continue;
      identity = id(r.pairAddress);t0 = addr(field(r, 'baseToken', 'address'));t1 = addr(field(r, 'quoteToken', 'address'));
      kind = protocol(rows(r.labels).join(' '));liquid = field(r, 'liquidity', 'usd');
      infinity = identity?.length === 66 && /pancake/i.test(String(r.dexId));
      if (identity?.length === 66 && r.dexId === 'uniswap' && profile.managers.length === 1) { kind = 2;manager = profile.managers[0]; }
    } else if (source === 'geckoterminal') {
      identity = id(field(r, 'attributes', 'address'));t0 = tokenFromId(field(r, 'relationships', 'base_token', 'data', 'id'));
      t1 = tokenFromId(field(r, 'relationships', 'quote_token', 'data', 'id'));
      const dex = String(field(r, 'relationships', 'dex', 'data', 'id'));kind = protocol(dex);liquid = field(r, 'attributes', 'reserve_in_usd');
      infinity = identity?.length === 66 && /pancake/i.test(dex);
      if (identity?.length === 66 && /uniswap/i.test(dex) && profile.managers.length === 1) { kind = 2;manager = profile.managers[0]; }
    } else if (source === 'goplus') {
      kind = r.liquidity_type === 'UniV2' ? 0 : r.liquidity_type === 'UniV3' ? 1 : undefined;
      if (kind === undefined) continue;identity = id(r.pair);liquid = r.liquidity;
      if (decimal(r.pool_fee)) fee = Math.round(Number(r.pool_fee) * 1_000_000);
    } else {
      kind = protocol(r.protocol);
      identity = id(kind === 2 ? r.pool_id : r.pool_address);
      t0 = addr(field(r, 'currency0', 'address') ?? r.currency0);
      t1 = addr(field(r, 'currency1', 'address') ?? r.currency1);
      if (kind === 2) {
        manager = addr(r.manager_address);
        const k = obj(r.pool_key);
        key = keyOf(t0, t1, k.fee_raw ?? k.fee ?? r.fee, k.tickSpacing ?? k.tick_spacing ?? r.tick_spacing, k.hooks ?? r.hooks);
        if (!key || !manager || computeV4PoolId(key) !== identity) continue;
      }
      const f = Number(field(r, 'fee', 'configured_raw'));
      if (r.fee != null && Number.isSafeInteger(f) && f >= 0 && f <= 1_000_000) fee = f;
    }
    if (!identity || !infinity && (kind !== 2 && identity.length !== 42 || kind === 2 && identity.length !== 66)) continue;
    if (t0 && t1 && t0 > t1) [t0, t1] = [t1, t0];
    if (t0 && t0 === t1 || token && t0 && t1 && token !== t0 && token !== t1) continue;
    const usd = decimal(liquid);
    const observations: SourcePool['observations'] = usd ? [{ source, metric: 'usd', value: usd, fetchedAt: at }] : [];
    if (infinity) {
      // API labels are hints. Both configured managers may be queried; only a full on-chain key hash is accepted.
      for (const venue of profile.infinitySources ?? []) result.push({ id: identity, ...venue, token0: t0, token1: t1,
        queriedTokens: token ? [token] : [], sources: [source], observations });
      continue;
    }
    if (source === 'rhpools' && field(r, 'liquidity', 'status') === 'available') {
      const timestamp = Number(field(b, 'snapshot', 'timestamp')) * 1000;
      for (const [metric, name] of [['reserve0', 'reserve0_raw'], ['reserve1', 'reserve1_raw'], ['liquidity', 'active_liquidity_raw']] as const) {
        const value = field(r, 'liquidity', name);
        if (typeof value === 'string' && /^\d+$/.test(value)) observations.push({ source, metric, value, fetchedAt: at,
          updatedAt: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : undefined });
      }
    }
    result.push({ id: identity, protocol: kind, manager, token0: t0, token1: t1, key, fee: key?.fee ?? fee,
      queriedTokens: token ? [token] : [], sources: [source], observations });
  }
  return mergePools([result]);
}

export function honeypotPools(data: HoneypotPairsData, token: Address): SourcePool[] {
  return data.pairs.flatMap((p) => {
    if (!p.tokens) return [];
    // The exchange prefix is only a protocol hint; factory/CREATE2 identity is checked later.
    const kind = protocol(p.name?.split(':')[0]);
    if (kind !== 0 && kind !== 1) return [];
    return [{ id: p.address as Address, protocol: kind, token0: p.tokens[0] as Address, token1: p.tokens[1] as Address,
      queriedTokens: [token], sources: ['honeypot'], observations: p.liquidity === undefined ? []
        : [{ source: 'honeypot' as const, metric: 'usd' as const, value: String(p.liquidity), fetchedAt: data.fetchedAt }] }];
  });
}

export interface ProviderContext {
  request: PoolSourceRequest; profile: SourceProfile; signal: AbortSignal; http: SourceHttp;
  goPlus: GoPlusReader; honeypot: HoneypotPairsReader;
  update: (pools: SourcePool[], state: SourceState, pairs?: SourcePair[]) => void;
}
export async function runProvider(source: SourceId, ctx: ProviderContext) {
  const { request: r, profile: p, signal, http } = ctx, scope = sourceScope(r, p);
  const state: SourceState = { source, status: 'pending', pages: 0, pools: 0, coverage: 'unknown' };
  let pools: SourcePool[] = [];
  let pairs: SourcePair[] | undefined;
  const publish = () => { state.pools = pools.length;ctx.update(pools, { ...state }, pairs); };
  const get = async (url: string, init: RequestInit = {}, cache = p.cacheMs) => {
    const failureScope = source === 'subgraph' ? new URL(url).pathname : source === 'transit' || source === 'pancake' || source === 'quote3' ? source : undefined;
    const response = await http.response(url, init, signal, cache, failureScope,
      { ...marketSourceOptions(url), timeoutMs: p.timeoutMs });checkAborted(signal);state.pages++;return response;
  };
  try {
    if (source === 'quote3') {
      const sample = transitSample(r, p, p.quote3?.sampleAmounts);
      if (!p.quote3 || !sample) { state.status = 'skipped';return; }
      const url = new URL(p.quote3.endpoint);
      for (const [name, value] of Object.entries({ chainId: p.chainId, ...sample })) url.searchParams.set(name, String(value));
      const response = await get(url.toString());
      pairs = parseQuote3Pairs(response.text, sample, r, p);state.pairs = pairs.length;
      state.coverage = 'partial';state.status = 'ready';return;
    }
    if (source === 'honeypot') {
      if (!p.networks.honeypot || !isHoneypotSupported(p.chainId) || !scope.targets.length) { state.status = 'skipped';return; }
      const controller = new AbortController(), cancel = () => controller.abort();
      signal.addEventListener('abort', cancel, { once: true });
      const timer = setTimeout(cancel, 2000);
      try {
        checkAborted(signal);
        const results = await Promise.allSettled(scope.targets.map(async (token) => {
          const data = await ctx.honeypot(p.chainId, token, p.cacheMs, controller.signal);
          checkAborted(controller.signal);state.pages++;
          pools = mergePools([pools, honeypotPools(data, token)]);publish();
        }));
        state.coverage = 'partial';
        state.status = results.some((r) => r.status === 'fulfilled') ? 'ready' : 'error';
        if (results.some((r) => r.status === 'rejected')) state.error = 'HONEYPOT_UNAVAILABLE';
      } finally { clearTimeout(timer);signal.removeEventListener('abort', cancel); }
      return;
    }
    if (source === 'pancake') {
      const pair = pancakePair(r);
      if (!p.pancake || !pair) { state.status = 'skipped';return; }
      const url = new URL(p.pancake.endpoint);
      for (const [name, value] of Object.entries({ chainId: p.chainId, ...pair })) url.searchParams.set(name, String(value));
      const response = await get(url.toString());
      pools = parsePancakePools(response.text, r, p, response.at);state.coverage = 'partial';state.status = 'ready';return;
    }
    if (source === 'transit') {
      const sample = transitSample(r, p);
      if (!p.transit || !sample) { state.status = 'skipped';return; }
      const url = new URL(p.transit.endpoint);
      for (const [name, value] of Object.entries({ chainId: p.chainId, ...sample })) url.searchParams.set(name, String(value));
      const response = await get(url.toString());
      pools = parseTransitPools(response.text, sample, p);state.coverage = 'partial';state.status = 'ready';return;
    }
    if (source === 'subgraph') {
      const sources = p.subgraphs?.filter((s) => s.chainId === p.chainId) ?? [];
      if (!sources.length) { state.status = 'skipped';return; }
      // Separate protocol failures: a broken V4 index cannot erase valid V2/V3.
      const results = await Promise.allSettled(sources.map(async (s) => {
        const response = await get(s.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(subgraphRequest(r, p, s)) });
        pools = mergePools([pools, parseSubgraphPools(response.text, r, p, s, response.at)]);publish();
      }));
      state.coverage = 'partial';
      if (results.some((result) => result.status === 'rejected')) {
        state.error = signal.aborted ? 'DEADLINE_OR_CANCELLED' : 'SUBGRAPH_PARTIAL_FAILURE';
        if (results.every((result) => result.status === 'rejected')) throw new Error(state.error);
      }
      state.status = 'ready';return;
    }
    if (!p.networks[source] || !scope.targets.length) { state.status = 'skipped';return; }
    for (const token of scope.targets) {
      if (source === 'goplus') {
        const result = await ctx.goPlus(p.chainId, token, p.cacheMs, signal);
        const body = { code: 1, result: { [token]: result.payload } };
        pools = mergePools([pools, parseSourcePools(source, body, token, p, result.fetchedAt)]);publish();continue;
      }
      let offset: number | undefined = 0, page = 1;
      do {
        checkAborted(signal);
        const url = source === 'dexscreener' ? `https://api.dexscreener.com/token-pairs/v1/${p.networks[source]}/${token}`
          : source === 'rhpools' ? `https://rhpools.lol/api/v1/pools?token=${token}&offset=${offset}&limit=100`
              : `https://api.geckoterminal.com/api/v2/networks/${p.networks[source]}/tokens/${token}/pools?page=${page}`;
        const response = await get(url), b = JSON.parse(response.text);
        pools = mergePools([pools, parseSourcePools(source, b, token, p, response.at)]);publish();
        if (source === 'rhpools') {
          const next = obj(b).next_offset;if (next === null) offset = undefined;
          else if (Number.isSafeInteger(next) && Number(next) > offset!) offset = Number(next);else throw new Error('INVALID_PAGINATION');
        } else if (source === 'geckoterminal' && field(b, 'links', 'next')) { if (++page > 100) throw new Error('PAGINATION_LIMIT'); } else offset = undefined;
      } while (offset !== undefined);
    }
    state.status = 'ready';
  } catch (error) { state.status = 'error';state.coverage = 'partial';state.error = signal.aborted ? 'DEADLINE_OR_CANCELLED' : String(error).slice(0, 120); } finally { if (state.status === 'pending') state.status = 'error';publish(); }
}
