import type { Address, Hex } from 'viem';
import { computeV4PoolId } from '../../../../../domains/swap-aggregator/pool-address';
import { parseFilteredDirectoryPage, type DirectorySnapshot } from '../pool-directory';
import { addr, id, keyOf, mergePools, pair, unique } from './identity';
import { directoryQueries, sourceScope } from './scope';
import type { PoolSourceRequest, SourceId, SourcePool, SourceProfile, SourceState } from './types';
import { checkAborted } from './compat';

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
  if (source === 'dexscreener') { if (!Array.isArray(body)) throw new Error('INVALID_RESPONSE');input = body; }
  else if (source === 'geckoterminal') { if (!Array.isArray(b.data)) throw new Error('INVALID_RESPONSE');input = b.data; }
  else if (source === 'goplus') {
    const record = obj(Object.entries(obj(b.result)).find(([a]) => a.toLowerCase() === token)?.[1]);
    if (Number(b.code) !== 1 || !Array.isArray(record.dex)) throw new Error('TOKEN_DATA_UNAVAILABLE');input = record.dex;
  } else if (source === 'rhpools') {
    if (Number(b.chain_id) !== profile.chainId || !Array.isArray(b.pools)) throw new Error('INVALID_RESPONSE');input = b.pools;
  } else if (source === 'transit') {
    const data = field(b, 'data', 'simulate', 'data', 'data');
    if (!field(data, 'pool_info_map')) throw new Error('POOL_METADATA_UNAVAILABLE');
    input = Object.entries(obj(field(data, 'pool_info_map'))).map(([identity, pool]) => ({ ...obj(pool), v4: obj(field(data, 'v4_pool_info_map'))[identity] }));
  } else return [];
  const result: SourcePool[] = [];
  for (const value of input) {
    const r = obj(value); let identity: Hex | undefined, t0: Address | undefined, t1: Address | undefined, manager: Address | undefined;
    let fee: number | undefined, key, liquid, kind: 0 | 1 | 2 | undefined;
    if (source === 'dexscreener') {
      if (r.chainId !== profile.networks.dexscreener) continue;
      identity = id(r.pairAddress);t0 = addr(field(r, 'baseToken', 'address'));t1 = addr(field(r, 'quoteToken', 'address'));
      kind = protocol(rows(r.labels).join(' '));liquid = field(r, 'liquidity', 'usd');
      if (identity?.length === 66 && r.dexId === 'uniswap' && profile.managers.length === 1) { kind = 2;manager = profile.managers[0]; }
    } else if (source === 'geckoterminal') {
      identity = id(field(r, 'attributes', 'address'));t0 = tokenFromId(field(r, 'relationships', 'base_token', 'data', 'id'));
      t1 = tokenFromId(field(r, 'relationships', 'quote_token', 'data', 'id'));
      const dex = String(field(r, 'relationships', 'dex', 'data', 'id'));kind = protocol(dex);liquid = field(r, 'attributes', 'reserve_in_usd');
      if (identity?.length === 66 && /uniswap/i.test(dex) && profile.managers.length === 1) { kind = 2;manager = profile.managers[0]; }
    } else if (source === 'goplus') {
      kind = r.liquidity_type === 'UniV2' ? 0 : r.liquidity_type === 'UniV3' ? 1 : undefined;
      if (kind === undefined) continue;identity = id(r.pair);liquid = r.liquidity;
      if (decimal(r.pool_fee)) fee = Math.round(Number(r.pool_fee) * 1_000_000);
    } else {
      kind = protocol(source === 'rhpools' ? r.protocol : r.pair_type);
      identity = id(source === 'rhpools' ? kind === 2 ? r.pool_id : r.pool_address : r.pair_address);
      t0 = addr(source === 'rhpools' ? field(r, 'currency0', 'address') ?? r.currency0 : r.token0);
      t1 = addr(source === 'rhpools' ? field(r, 'currency1', 'address') ?? r.currency1 : r.token1);
      if (kind === 2) {
        manager = addr(source === 'rhpools' ? r.manager_address : r.factory_address);
        const k = obj(source === 'rhpools' ? r.pool_key : r.v4);
        key = keyOf(t0, t1, k.fee_raw ?? k.fee ?? r.fee, k.tickSpacing ?? k.tick_spacing ?? r.tick_spacing, k.hooks ?? r.hooks);
        if (!key || !manager || computeV4PoolId(key) !== identity) continue;
      }
      const f = Number(source === 'rhpools' ? field(r, 'fee', 'configured_raw') : r.fee);
      if (r.fee != null && Number.isSafeInteger(f) && f >= 0 && f <= 1_000_000) fee = f;
    }
    if (!identity || kind !== 2 && identity.length !== 42 || kind === 2 && identity.length !== 66) continue;
    if (t0 && t1 && t0 > t1) [t0, t1] = [t1, t0];
    if (t0 && t0 === t1 || token && t0 && t1 && token !== t0 && token !== t1) continue;
    const usd = decimal(liquid);
    const observations: SourcePool['observations'] = usd ? [{ source, metric: 'usd', value: usd, fetchedAt: at }] : [];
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

export class SourceHttp {
  private cache = new Map<string, { text: string; at: number }>();
  private pending = new Map<string, { promise: Promise<{ text: string; at: number }>; controller: AbortController; users: number }>();
  private cooldown = new Map<string, number>();
  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}
  async read(url: string, init: RequestInit, signal: AbortSignal, ttl: number): Promise<string> {
    return (await this.response(url, init, signal, ttl)).text;
  }
  async response(url: string, init: RequestInit, signal: AbortSignal, ttl: number): Promise<{ text: string; at: number }> {
    checkAborted(signal);const key = JSON.stringify([url, init.method ?? 'GET', init.body ?? '', init.headers]);
    const cached = this.cache.get(key);if (cached && Date.now() - cached.at < ttl) return cached;
    const host = new URL(url).host;if ((this.cooldown.get(host) ?? 0) > Date.now()) throw new Error('RATE_LIMITED');
    let pending = this.pending.get(key);
    if (!pending || pending.controller.signal.aborted) {
      const controller = new AbortController();
      const entry = { controller, users: 0, promise: undefined as unknown as Promise<{ text: string; at: number }> };
      entry.promise = (async () => {
        const response = await this.fetcher(url, { ...init, signal: controller.signal, credentials: 'omit' });
        if (response.status === 429) {
          const header = response.headers.get('retry-after'), seconds = header && /^\d+$/.test(header) ? Number(header) : undefined;
          this.cooldown.set(host, seconds !== undefined ? Date.now() + seconds * 1000 : Math.max(Date.now() + 15000, Date.parse(header ?? '') || 0));
        }
        if (!response.ok) throw new Error(`HTTP_${response.status}`);
        const text = await response.text();if (text.length > 8 * 1024 * 1024) throw new Error('RESPONSE_TOO_LARGE');
        const value = { text, at: Date.now() };
        if (ttl > 0) { this.cache.set(key, value);while (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!); }
        return value;
      })().finally(() => { if (this.pending.get(key) === entry) this.pending.delete(key); });
      pending = entry;this.pending.set(key, entry);
    }
    const shared = pending;shared.users++;
    return new Promise((resolve, reject) => {
      let settled = false;
      const release = () => { if (settled) return false;settled = true;signal.removeEventListener('abort', abort);
        if (--shared.users === 0) shared.controller.abort();return true; };
      const abort = () => { if (release()) reject(new DOMException('Source request cancelled', 'AbortError')); };
      signal.addEventListener('abort', abort);
      shared.promise.then(value => { if (release()) resolve(value); }, error => { if (release()) reject(error); });
      if (signal.aborted) abort();
    });
  }
}
export interface ProviderContext {
  request: PoolSourceRequest; profile: SourceProfile; signal: AbortSignal; http: SourceHttp;
  allPools: () => readonly SourcePool[];
  waitForEvidence?: () => Promise<void>;
  update: (pools: SourcePool[], state: SourceState, coveredPairs?: string[]) => void;
}
export async function runProvider(source: SourceId, ctx: ProviderContext) {
  const { request: r, profile: p, signal, http } = ctx, scope = sourceScope(r, p);
  const state: SourceState = { source, status: 'pending', pages: 0, pools: 0, coverage: 'unknown' };
  let pools: SourcePool[] = [];
  const publish = (covered?: string[]) => { state.pools = pools.length;ctx.update(pools, { ...state }, covered); };
  const get = async (url: string, init: RequestInit = {}, cache = p.cacheMs) => {
    const response = await http.response(url, init, signal, cache);checkAborted(signal);state.pages++;return response;
  };
  try {
    if (source === 'directory') {
      if (!p.directory) { state.status = 'skipped';return; }
      const attempted = new Set<string>(), covered = new Set<string>();
      // One initial scope and one evidence-driven supplement; never recursively expand counterparts.
      for (let phase = 0; phase < 2; phase++) {
        if (phase) await ctx.waitForEvidence?.();
        const pendingQueries = new Map<string, { tokens: Address[]; counterparts: Address[] }>();
        for (const q of directoryQueries(r, p, ctx.allPools())) for (const token of q.tokens) {
          const counterparts = q.counterparts.filter(other => !attempted.has(pair(token, other)));
          if (!counterparts.length) continue;
          const k = counterparts.join(':');const grouped = pendingQueries.get(k) ?? { tokens: [], counterparts };
          grouped.tokens.push(token);pendingQueries.set(k, grouped);
          for (const other of counterparts) attempted.add(pair(token, other));
        }
        for (const q of pendingQueries.values()) {
        for (let ti = 0; ti < q.tokens.length; ti += 32) for (let ci = 0; ci < q.counterparts.length; ci += 256) {
          const tokens = unique(q.tokens.slice(ti, ti + 32)), counterparts = unique(q.counterparts.slice(ci, ci + 256));
          let contribution: SourcePool[] = [];
          for (let restart = 0; ; restart++) {
            let snapshot: DirectorySnapshot | undefined, cursor: string | null = null;const seen = new Set<string>(), identities = new Set<string>();
            try {
              for (;;) {
                const url = new URL(p.directory.endpoint);url.searchParams.set('pageSize', String(p.directory.pageSize));if (cursor) url.searchParams.set('cursor', cursor);
                const { text } = await get(url.toString(), { method: 'POST', headers: { ...p.directory.headers, 'Content-Type': 'application/json' },
                  body: JSON.stringify({ tokens, counterpartTokens: counterparts }) }, 0);
                const page = parseFilteredDirectoryPage(text, p.chainId, tokens, counterparts, p.directory.pageSize, snapshot);snapshot = page.snapshot;
                for (const pool of page.pools) {
                  const next: SourcePool = { id: pool.poolId, manager: pool.poolManager, protocol: 2, key: pool.key,
                    token0: pool.key.currency0, token1: pool.key.currency1, fee: pool.key.fee, queriedTokens: tokens, sources: ['directory'], observations: [] };
                  const identity = `${next.manager}:${next.id}`;
                  if (identities.has(identity)) throw new Error('DUPLICATE_POOL');identities.add(identity);contribution.push(next);
                }
                ctx.update(mergePools([pools, contribution]), { ...state, pools: pools.length + contribution.length });
                cursor = page.cursor;if (cursor === null) break;
                if (seen.has(cursor) || seen.size >= 2048) throw new Error('INVALID_CURSOR');seen.add(cursor);
              }
              break;
            } catch (error) {
              if (restart === 0 && /HTTP_409|SNAPSHOT_CHANGED/.test(String(error))) { contribution = [];publish([...covered]);continue; }
              pools = mergePools([pools, contribution]);throw error;
            }
          }
          pools = mergePools([pools, contribution]);for (const a of tokens) for (const b of counterparts) if (a !== b) covered.add(pair(a, b));publish([...covered]);
        }
        }
      }
      state.coverage = 'complete';state.status = 'ready';publish([...covered]);return;
    }
    if (!p.networks[source] || source !== 'transit' && !scope.targets.length) { state.status = 'skipped';return; }
    if (source === 'transit') {
      const c = r.quoteContext;
      if (!c || c.side !== 'EI' || r.marketContext?.fixedHops || !/^\d+$/.test(c.amount) || BigInt(c.amount) <= 0n) { state.status = 'skipped';return; }
      const url = new URL('https://aggserver.mytokenpocket.vip/v3/transit/swap');
      const params = { token0: r.tokenIn, token1: r.tokenOut, decimal0: String(c.inputDecimals), decimal1: String(c.outputDecimals), impact: '500', part: '5', amountIn: c.amount,
        amountOutMin: '0', to: '0x0000000000000000000000000000000000000456', issuer: '0x0000000000000000000000000000000000000456', ns: p.networks.transit!,
        chainId: String(p.chainId), channel: 'web', liquiditySources: '' };
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      const response = await get(url.toString());
      pools = parseSourcePools(source, JSON.parse(response.text), undefined, p, response.at);publish();
    } else for (const token of scope.targets) {
      let offset: number | undefined = 0, page = 1;
      do {
        checkAborted(signal);
        const url = source === 'dexscreener' ? `https://api.dexscreener.com/token-pairs/v1/${p.networks[source]}/${token}`
          : source === 'goplus' ? `https://api.gopluslabs.io/api/v1/token_security/${p.chainId}?contract_addresses=${token}`
            : source === 'rhpools' ? `https://rhpools.lol/api/v1/pools?token=${token}&offset=${offset}&limit=100`
              : `https://api.geckoterminal.com/api/v2/networks/${p.networks[source]}/tokens/${token}/pools?page=${page}`;
        const response = await get(url), b = JSON.parse(response.text);
        pools = mergePools([pools, parseSourcePools(source, b, token, p, response.at)]);publish();
        if (source === 'rhpools') {
          const next = obj(b).next_offset;if (next === null) offset = undefined;
          else if (Number.isSafeInteger(next) && Number(next) > offset!) offset = Number(next);else throw new Error('INVALID_PAGINATION');
        } else if (source === 'geckoterminal' && field(b, 'links', 'next')) { if (++page > 100) throw new Error('PAGINATION_LIMIT'); }
        else offset = undefined;
      } while (offset !== undefined);
    }
    state.status = 'ready';
  } catch (error) { state.status = 'error';state.coverage = 'partial';state.error = signal.aborted ? 'DEADLINE_OR_CANCELLED' : String(error).slice(0, 120); }
  finally { if (state.status === 'pending') state.status = 'error';publish(); }
}
