import type { Address, Hex } from 'viem';
import { computeV4PoolId } from '../../../../domains/swap-aggregator/pool-address';
import type { Pool } from '../../../../domains/swap-aggregator/types';

export interface PoolDirectoryConfig {
  chainId: number;
  endpoint: string;
  format?: 'filtered-pools' | 'candidates';
  headers?: Readonly<Record<string, string>>;
  pageSize: number;
  cacheMs: number;
  timeoutMs: number;
}
export interface DirectoryPool {
  poolManager: Address;
  poolId: Hex;
  key: Pool['key'];
  initializedBlock: bigint;
  initializedBlockHash: Hex;
}
export interface DirectorySnapshot { finalizedBlock: bigint; finalizedBlockHash: Hex; datasetRevision: bigint }
export const DIRECTORY_MAX_TOKENS = 32;
export interface DirectoryReadOptions { signal?: AbortSignal; current?: () => boolean }
interface DirectoryRead {
  promise: Promise<readonly DirectoryPool[]>;
  consumers: Set<() => boolean>;
}
export class PoolDirectoryError extends Error {
  constructor(readonly code: string) { super(`POOL_DIRECTORY_${code}`); this.name = 'PoolDirectoryError'; }
}
const invalid = () => new PoolDirectoryError('INVALID_RESPONSE');
const address = (value: unknown): Address => {
  if (typeof value !== 'string' || !/^0x[\da-f]{40}$/i.test(value)) throw invalid();
  return value.toLowerCase() as Address;
};
const hash = (value: unknown): Hex => {
  if (typeof value !== 'string' || !/^0x[\da-f]{64}$/i.test(value)) throw invalid();
  return value.toLowerCase() as Hex;
};
const integer = (value: unknown): bigint => {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) throw invalid();
  return BigInt(value);
};
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
};
const smallInteger = (value: unknown, max: number) => {
  const n = integer(value); if (n > BigInt(max)) throw invalid(); return Number(n);
};
const active = (options: DirectoryReadOptions) => {
  if (options.signal?.aborted || options.current?.() === false) throw new DOMException('Directory request superseded', 'AbortError');
};

// Preserve number tokens before JSON.parse. Never round a block/revision through Number.
// Quoted strings (including escapes and numeric cursors) remain unchanged.
function parseDirectoryJson(text: string): Record<string, unknown> {
  if (text.length > 8 * 1024 * 1024) throw invalid();
  try {
    return record(JSON.parse(text.replace(/"(?:\\.|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
      (token) => token[0] === '"' ? token : `"${token}"`)));
  } catch { throw invalid(); }
}
function pool(value: unknown, tokens: ReadonlySet<Address>, snapshot: DirectorySnapshot): DirectoryPool {
  const r = record(value);
  const key = { currency0: address(r.currency0), currency1: address(r.currency1), fee: smallInteger(r.fee, 0x800000),
    tickSpacing: smallInteger(r.tickSpacing, 32767), hooks: address(r.hooks) };
  if (key.currency0 >= key.currency1 || !tokens.has(key.currency0) && !tokens.has(key.currency1)
    || key.tickSpacing === 0 || key.fee > 1_000_000 && key.fee !== 0x800000) throw invalid();
  const result = { key, poolManager: address(r.poolManager), poolId: hash(r.poolId), initializedBlock: integer(r.initializedBlock),
    initializedBlockHash: hash(r.initializedBlockHash) };
  if (computeV4PoolId(key) !== result.poolId || result.initializedBlock > snapshot.finalizedBlock) throw invalid();
  return result;
}
const poolKey = (p: DirectoryPool) => `${p.poolManager}:${p.poolId}`;
function collect(target: Map<string, DirectoryPool>, values: unknown, tokens: ReadonlySet<Address>, snapshot: DirectorySnapshot, pageSize: number) {
  if (!Array.isArray(values) || values.length > pageSize) throw invalid();
  for (const value of values) {
    const p = pool(value, tokens, snapshot), key = poolKey(p), previous = target.get(key);
    if (previous && (previous.initializedBlock !== p.initializedBlock || previous.initializedBlockHash !== p.initializedBlockHash)) throw invalid();
    target.set(key, p);
  }
}
function sameSnapshot(a: DirectorySnapshot, b: DirectorySnapshot) {
  return a.finalizedBlock === b.finalizedBlock && a.finalizedBlockHash === b.finalizedBlockHash && a.datasetRevision === b.datasetRevision;
}

/** Schema 5 shares the lossless identity parser, but has pair-scoped coverage. */
export function parseFilteredDirectoryPage(text: string, chainId: number, tokens: readonly Address[], counterparts: readonly Address[],
  pageSize: number, previous?: DirectorySnapshot) {
  const body = parseDirectoryJson(text);
  if (smallInteger(body.schemaVersion, 5) !== 5 || body.status !== 'READY' || body.coverageStatus !== 'COMPLETE'
    || smallInteger(body.chainId, Number.MAX_SAFE_INTEGER) !== chainId) throw invalid();
  const matches = (value: unknown, expected: readonly Address[]) => Array.isArray(value)
    && JSON.stringify(value.map(address)) === JSON.stringify(expected);
  if (!matches(body.tokens, tokens) || !matches(body.counterpartTokens, counterparts)) throw invalid();
  const snapshot = { finalizedBlock: integer(body.finalizedBlock), finalizedBlockHash: hash(body.finalizedBlockHash), datasetRevision: integer(body.datasetRevision) };
  if (previous && !sameSnapshot(previous, snapshot)) throw new PoolDirectoryError('SNAPSHOT_CHANGED');
  const pools = new Map<string, DirectoryPool>();collect(pools, body.pools, new Set(tokens), snapshot, pageSize);
  if (!Array.isArray(body.pools) || pools.size !== body.pools.length) throw invalid();
  const wanted = new Set(tokens), other = new Set(counterparts);
  for (const p of pools.values()) if (!(wanted.has(p.key.currency0) && other.has(p.key.currency1)
    || wanted.has(p.key.currency1) && other.has(p.key.currency0))) throw invalid();
  if (body.nextCursor !== null && (typeof body.nextCursor !== 'string' || !body.nextCursor)) throw invalid();
  return { pools: [...pools.values()], snapshot, cursor: body.nextCursor as string | null };
}

/** One configured chain/API per instance. Cache only complete token directories, never depth or quotes. */
export class V4PoolDirectory {
  private readonly tokens = new Map<Address, { pools: readonly DirectoryPool[]; expiresAt: number }>();
  private readonly pending = new Map<Address, DirectoryRead>();
  private retryAt = 0;
  constructor(readonly config: PoolDirectoryConfig, private readonly request: typeof fetch = (...args) => fetch(...args)) {
    if (!Number.isSafeInteger(config.chainId) || config.chainId <= 0 || !Number.isInteger(config.pageSize)
      || config.pageSize < 1 || config.pageSize > 1000 || config.cacheMs < 0 || config.timeoutMs <= 0) throw new PoolDirectoryError('INVALID_CONFIG');
    const url = new URL(config.endpoint); if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new PoolDirectoryError('INVALID_CONFIG');
  }
  cached(token: Address): readonly DirectoryPool[] | undefined {
    const key = address(token), value = this.tokens.get(key);
    if (value && value.expiresAt > Date.now()) return value.pools;
    this.tokens.delete(key); return undefined;
  }
  async loadTokens(requested: readonly Address[], options: DirectoryReadOptions = {}): Promise<readonly DirectoryPool[]> {
    active(options);
    let tokens: Address[];
    try { tokens = [...new Set(requested.map(address))]; } catch { throw new PoolDirectoryError('INVALID_TOKENS'); }
    if (tokens.length === 0 || tokens.length > DIRECTORY_MAX_TOKENS) throw new PoolDirectoryError('INVALID_TOKENS');
    const entries = new Map(tokens.map((token) => [token, this.cached(token)]));
    const missing = tokens.filter((token) => entries.get(token) === undefined);
    const combined = () => [...new Map(tokens.flatMap((token) => entries.get(token) ?? []).map((p) => [poolKey(p), p])).values()];
    if (missing.length === 0) return combined();
    const reads = new Set<DirectoryRead>();
    const fresh: Address[] = [];
    for (const token of missing) {
      const read = this.pending.get(token);
      if (read) reads.add(read); else fresh.push(token);
    }
    if (fresh.length) {
      if (this.retryAt > Date.now()) throw new PoolDirectoryError('RATE_LIMITED');
      reads.add(this.startRead(fresh));
    }
    const subscriptions = [...reads].map((read) => this.subscribe(read, options));
    try {
      const results = (await Promise.all(subscriptions.map((s) => s.promise))).flat();
      active(options);
      for (const token of missing) entries.set(token, results.filter((p) => p.key.currency0 === token || p.key.currency1 === token));
      return combined();
    } finally { for (const subscription of subscriptions) subscription.cancel(); }
  }
  private startRead(tokens: readonly Address[]): DirectoryRead {
    const consumers = new Set<() => boolean>();
    // Let synchronous subscribers attach before checking whether the read is needed.
    const read: DirectoryRead = { consumers, promise: Promise.resolve().then(() =>
      this.readComplete(tokens, { current: () => [...consumers].some((current) => current()) }))
      .finally(() => { for (const token of tokens) if (this.pending.get(token) === read) this.pending.delete(token); }) };
    for (const token of tokens) this.pending.set(token, read);
    return read;
  }
  private subscribe(read: DirectoryRead, options: DirectoryReadOptions) {
    const current = () => !options.signal?.aborted && options.current?.() !== false;
    read.consumers.add(current);
    let cancel!: () => void;
    const promise = new Promise<readonly DirectoryPool[]>((resolve, reject) => {
      const cleanup = () => { read.consumers.delete(current); options.signal?.removeEventListener('abort', cancel); };
      cancel = () => { cleanup(); reject(new DOMException('Directory request superseded', 'AbortError')); };
      options.signal?.addEventListener('abort', cancel, { once: true });
      read.promise.then((result) => {
        cleanup();
        try { active(options); resolve(result); } catch (error) { reject(error); }
      }, (error: unknown) => {
        cleanup();
        try { active(options); reject(error); } catch (cancelled) { reject(cancelled); }
      });
      if (!current()) cancel();
    });
    return { promise, cancel };
  }
  private async readComplete(tokens: readonly Address[], options: DirectoryReadOptions) {
    for (let restart = 0; ; restart++) {
      try {
        const result = await this.readPages(tokens, options);
        const expiresAt = Date.now() + this.config.cacheMs;
        // Only queried tokens have complete directories. Counterpart tokens do not.
        for (const token of tokens) {
          const pools = result.filter((p) => p.key.currency0 === token || p.key.currency1 === token);
          this.tokens.set(token, { pools, expiresAt });
        }
        while (this.tokens.size > 256) this.tokens.delete(this.tokens.keys().next().value!);
        return result;
      } catch (error) {
        active(options);
        if (restart < 1 && error instanceof PoolDirectoryError && ['SNAPSHOT_CHANGED', 'INVALID_CURSOR'].includes(error.code)) continue;
        throw error;
      }
    }
  }
  private async readPages(tokens: readonly Address[], options: DirectoryReadOptions): Promise<readonly DirectoryPool[]> {
    const pools = new Map<string, DirectoryPool>(), seen = new Set<string>(), requested = new Set(tokens);
    let snapshot: DirectorySnapshot | undefined, cursor: string | null = null;
    for (;;) {
      active(options);
      const url = new URL(this.config.endpoint); url.searchParams.set('pageSize', String(this.config.pageSize));
      if (cursor !== null) url.searchParams.set('cursor', cursor);
      // Finish the dispatched page independently of amount-quote cancellation.
      // A complete directory can be cached; further pages still require a live consumer.
      const body = await this.page(url, tokens, options.signal);
      if (smallInteger(body.schemaVersion, 4) !== 4 || body.status !== 'READY' || body.coverageStatus !== 'COMPLETE') throw invalid();
      if (smallInteger(body.chainId, Number.MAX_SAFE_INTEGER) !== this.config.chainId || !Array.isArray(body.tokens)
        || body.tokens.length !== tokens.length || body.tokens.some((token, i) => address(token) !== tokens[i])) throw invalid();
      const next = { finalizedBlock: integer(body.finalizedBlock), finalizedBlockHash: hash(body.finalizedBlockHash), datasetRevision: integer(body.datasetRevision) };
      if (snapshot && !sameSnapshot(snapshot, next)) throw new PoolDirectoryError('SNAPSHOT_CHANGED');
      snapshot = next;
      collect(pools, body.pools, requested, snapshot, this.config.pageSize);
      if (body.nextCursor === null) return [...pools.values()];
      if (typeof body.nextCursor !== 'string' || !body.nextCursor || seen.has(body.nextCursor) || seen.size >= 2048) throw invalid();
      cursor = body.nextCursor; seen.add(cursor);
    }
  }
  private async page(url: URL, tokens: readonly Address[], signal?: AbortSignal) {
    const controller = new AbortController();
    const cancel = () => controller.abort(); signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, this.config.timeoutMs);
    try {
      if (signal?.aborted) throw new DOMException('Directory request superseded', 'AbortError');
      const response = await this.request(url.toString(), { method: 'POST', headers: { ...this.config.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokens }), signal: controller.signal, credentials: 'omit' });
      if (response.status === 429) {
        const retry = response.headers.get('retry-after');
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : undefined;
        const date = retry ? Date.parse(retry) : NaN;
        this.retryAt = seconds !== undefined ? Date.now() + seconds * 1000 : Number.isFinite(date) ? date : Date.now() + 15_000;
        throw new PoolDirectoryError('RATE_LIMITED');
      }
      const r = parseDirectoryJson(await response.text());
      const code = r.code ?? (r.error && typeof r.error === 'object' ? record(r.error).code : undefined);
      if (response.status === 409 && code === 'V4_DIRECTORY_SNAPSHOT_CHANGED') throw new PoolDirectoryError('SNAPSHOT_CHANGED');
      if (response.status === 400 && code === 'INVALID_CURSOR') throw new PoolDirectoryError('INVALID_CURSOR');
      if (response.status !== 200) throw new PoolDirectoryError('UNAVAILABLE');
      if (r.status === 'WARMING' || r.status === 'UNAVAILABLE' || r.status === 'DATABASE_UNAVAILABLE') throw new PoolDirectoryError(r.status);
      return r;
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Directory request superseded', 'AbortError');
      if (error instanceof PoolDirectoryError) throw error;
      throw new PoolDirectoryError(controller.signal.aborted ? 'TIMEOUT' : 'NETWORK');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
  }
}
