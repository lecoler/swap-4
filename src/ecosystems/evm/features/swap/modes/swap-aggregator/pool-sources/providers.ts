import type { Address, Hex } from 'viem';
import { computeV4PoolId } from '../../../../../domains/swap-aggregator/pool-address';
import { parseFilteredDirectoryPage, type DirectorySnapshot } from '../pool-directory';
import { addr, id, keyOf, mergePools, pair, unique } from './identity';
import { directoryQueries, sourceScope } from './scope';
import type { PoolSourceRequest, SourceId, SourcePool, SourceProfile, SourceState } from './types';
import { checkAborted } from './compat';
import { SourceHttp } from '../../../../../../../shared/http/source-http';
import type { GoPlusReader } from '../../../../../domains/token-security/goplus-source';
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

export interface ProviderContext {
  request: PoolSourceRequest; profile: SourceProfile; signal: AbortSignal; http: SourceHttp;
  goPlus: GoPlusReader;
  allPools: () => readonly SourcePool[];
  waitForEvidence?: (hasEvidence: () => boolean) => Promise<void>;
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
        if (phase) await ctx.waitForEvidence?.(() => directoryQueries(r, p, ctx.allPools())
          .some((q) => q.tokens.some((token) => q.counterparts.some((other) => !attempted.has(pair(token, other))))));
        checkAborted(signal);
        const pendingQueries = new Map<string, { tokens: Address[]; counterparts: Address[] }>();
        for (const q of directoryQueries(r, p, ctx.allPools())) for (const token of q.tokens) {
          const counterparts = q.counterparts.filter((other) => !attempted.has(pair(token, other)));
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
