import { toHex, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { COMPACT_DEPTH_POLICY, type PoolRead, type V4TemplatesForPair } from '../../../../domains/swap-aggregator/candidate-discovery';
import { candidatePoolKey } from '../../../../domains/swap-aggregator/pool-address';
import type { Boundary, Candidates, DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';
import { DIRECTORY_MAX_TOKENS, V4PoolDirectory, type DirectoryPool, type DirectoryReadOptions } from './pool-directory';
import { readDirectoryDepths } from './directory-depths';

export interface DirectoryDiscoveryConfig {
  directory: V4PoolDirectory;
  commonTokens: () => readonly Address[];
  hotTokens: () => readonly Address[];
  templateRevision: string;
  v4TemplatesForPair: V4TemplatesForPair;
  hookData: (hook: Address) => Hex | undefined;
  boundaries?: (tokenIn: Address, tokenOut: Address) => { first?: Boundary; last?: Boundary };
}
const lower = (value: Address) => value.toLowerCase() as Address;
const unique = (values: readonly Address[]) => [...new Set(values.map(lower))];
const key = (p: DirectoryPool) => `${p.poolManager}:${p.poolId}`;

/** All currencies use one bounded depth pipeline; the directory only supplements exact V4 identities. */
export function createDirectoryDiscovery(config: DirectoryDiscoveryConfig) {
  const continuations = new WeakMap<Candidates, () => Promise<Candidates>>();
  const excludedTokens = (request: DiscoveryRequest) => new Set(unique([
    ...config.commonTokens(), ...config.hotTokens(),
    ...(request.wrappedNative !== ZERO_ADDRESS ? [ZERO_ADDRESS, request.wrappedNative] as const : []),
  ]));
  const run = async (request: DiscoveryRequest, client: AggregatorClient, options: DirectoryReadOptions,
    expandRelatedTokens: boolean): Promise<Candidates> => {
    const active = () => { if (options.signal?.aborted || options.current?.() === false) throw new DOMException('Discovery superseded', 'AbortError'); };
    active();
    if (client.deployment.chainId !== config.directory.config.chainId) throw new Error('AGGREGATOR_DIRECTORY_CHAIN_MISMATCH');
    const boundaries = config.boundaries?.(request.tokenIn, request.tokenOut) ?? {};
    const input = lower(request.tokenIn), output = lower(request.tokenOut);
    const wraps: Address[] = request.wrappedNative !== ZERO_ADDRESS ? [ZERO_ADDRESS, request.wrappedNative] : [];
    const common = new Set(unique([...config.commonTokens(), ...wraps]));
    const excluded = excludedTokens(request);
    if (excluded.has(input) && excluded.has(output)) {
      const result = await client.discover({ ...request, intermediates: unique([...request.intermediates, ...common]) },
        { ...boundaries, v4TemplatesForPair: config.v4TemplatesForPair, current: () => { active(); return true; } });
      active(); return result;
    }
    const queryTokens = async (values: readonly Address[]) => {
      const tokens = unique(values).filter((token) => !excluded.has(token));
      if (tokens.length === 0) return [];
      const result = await config.directory.loadTokens(tokens, options);
      active();
      return result;
    };
    const baseCurrencies = unique([input, output, ...common, ...request.intermediates,
      ...[boundaries.first, boundaries.last].flatMap((b) => b?.enabled ? [b.tokenIn, b.tokenOut] : [])]);
    const fixedIds = new Set([boundaries.first, boundaries.last].filter((b) => b?.enabled && !b.internalMarket).map((b) => candidatePoolKey(b!.pool)));
    const known = new Map<string, Pool>(), reads = new Map<string, PoolRead>();
    const failures = new Map<string, Candidates['failures'][number]>();
    const merge = async (values: readonly DirectoryPool[], allowed?: ReadonlySet<Address>) => {
      const pools: Pool[] = [];
      for (const p of values) {
        if (allowed && (!allowed.has(p.key.currency0) || !allowed.has(p.key.currency1))) continue;
        const index = request.v4Sources.findIndex((s) => lower(s.manager) === p.poolManager);
        const reason = index < 0 ? 'Pool manager is not configured' : config.hookData(p.key.hooks) === undefined ? 'Hook data is not configured' : undefined;
        if (reason) {
          failures.set(key(p), { source: p.poolManager, token0: p.key.currency0, token1: p.key.currency1, parameters: p.poolId, reason: toHex(reason) });
        }
        if (index < 0) continue;
        const pool: Pool = { protocol: 2, source: p.poolManager, reader: request.v4Sources[index].stateView,
          pool: ZERO_ADDRESS, key: p.key, sourceIndex: BigInt(index) };
        pools.push(pool);
        if (!reason) known.set(key(p), pool);
      }
      await readDirectoryDepths(pools, client, reads, active);
    };
    for (const b of [boundaries.first, boundaries.last]) if (b?.enabled && !b.internalMarket && b.pool.protocol === 2
      && config.hookData(b.pool.key.hooks) === undefined) throw new Error('AGGREGATOR_HOOK_DATA_REQUIRED');
    await merge(await queryTokens([input, output]));
    const usable = () => [...known.values()].filter((pool) => {
      if (fixedIds.has(candidatePoolKey(pool))) return true;
      const state = reads.get(candidatePoolKey(pool))!.state;
      return state !== 0 && (state !== 2 || lower(pool.key.hooks) !== ZERO_ADDRESS);
    });
    const currencies = unique([...baseCurrencies, ...usable().flatMap((p) => [p.key.currency0, p.key.currency1])]);
    const allowed = new Set(currencies);
    const resolved = new Set([input, output]);
    const resolveV4Pools = async (frontier: readonly Address[], pairs: readonly (readonly [Address, Address])[]) => {
      // If an excluded currency is the anchor, read the ordinary other side's
      // directory before marking that pair probed; otherwise its edge can be lost.
      const wanted = unique([...frontier, ...pairs.flatMap(([a, b]) => excluded.has(a) ? [b] : excluded.has(b) ? [a] : [])]);
      const missing: Address[] = [];
      for (const token of wanted) {
        if (excluded.has(token) || resolved.has(token)) continue;
        const cached = config.directory.cached(token);
        if (cached) { await merge(cached, allowed); resolved.add(token); } else missing.push(token);
      }
      const requests: Address[][] = [];
      for (let i = 0; i < missing.length; i += DIRECTORY_MAX_TOKENS) requests.push(missing.slice(i, i + DIRECTORY_MAX_TOKENS));
      let next = 0; let failed = false;
      const worker = async () => {
        while (!failed && next < requests.length) {
          active(); const tokens = requests[next++];
          try {
            const result = await queryTokens(tokens);
            await merge(result, allowed); for (const token of tokens) resolved.add(token);
          } catch (error) { failed = true; throw error; }
        }
      };
      await Promise.all(Array.from({ length: Math.min(2, requests.length) }, worker));
      return [...known.values()];
    };
    const phase = async (expand: boolean): Promise<Candidates> => {
      active();
      // Keep the first graph compact; the existing no-quote fallback can expand it.
      const selected = !expand && currencies.length > COMPACT_DEPTH_POLICY.currencies ? baseCurrencies : currencies;
      const scope = new Set(selected);
      const candidates = await client.discover({ ...request, intermediates: selected.filter((c) => c !== input && c !== output) }, { ...boundaries,
        knownV4Pools: [...known.values()].filter((p) => scope.has(p.key.currency0) && scope.has(p.key.currency1)), poolReads: reads,
        ...(expand ? { resolveV4Pools } : {}), v4TemplatesForPair: config.v4TemplatesForPair,
        current: () => { active(); return true; } });
      active();
      const relevantFailures = [...failures.values()].filter((f) => scope.has(f.token0) && scope.has(f.token1));
      const result = { ...candidates, discoveryComplete: candidates.discoveryComplete && relevantFailures.length === 0,
        failures: [...candidates.failures, ...relevantFailures] };
      if (!expand && (selected.length < currencies.length || currencies.some((c) => !excluded.has(c) && c !== input && c !== output))) {
        continuations.set(result, () => phase(true));
      }
      return result;
    };
    return phase(expandRelatedTokens);
  };
  const discover = (request: DiscoveryRequest, client: AggregatorClient, options: DirectoryReadOptions = {}) =>
    run(request, client, options, false);
  return Object.assign(discover, {
    // Invoked by quote orchestration only after a completed search has no quote.
    async expand(request: DiscoveryRequest, client: AggregatorClient, candidates: Candidates, options: DirectoryReadOptions = {}) {
      if (options.signal?.aborted || options.current?.() === false) throw new DOMException('Discovery superseded', 'AbortError');
      const resume = continuations.get(candidates);
      if (resume) { continuations.delete(candidates); return resume(); }
      const excluded = excludedTokens(request);
      const endpoints = new Set([lower(request.tokenIn), lower(request.tokenOut)]);
      if ([...endpoints].every((token) => excluded.has(token))
        || !candidates.currencies.some((token) => !excluded.has(lower(token)) && !endpoints.has(lower(token)))) return undefined;
      return run(request, client, options, true);
    },
  });
}
