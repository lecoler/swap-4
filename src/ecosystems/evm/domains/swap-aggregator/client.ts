import { decodeFunctionResult, decodeAbiParameters, encodeFunctionData, encodeAbiParameters, parseAbiParameters, parseAbi, keccak256, toHex, type Abi, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { getSwapRefreshIntervalMs } from '../../config/quote-lifetime';
import { createPublicReadClient } from '../rpc/public-read-client';
import { readMulticall } from '../rpc/read-multicall';
import { CANDIDATES_ABI } from './abi/CandidatePools';
import { EXECUTOR_ABI } from './abi/SwapExecutor';
import { FIXED_QUOTER_ABI } from './abi/FixedRouteQuoter';
import { PATH_QUOTER_ABI } from './abi/PathQuoter';
import { COMPACT_DEPTH_POLICY, discoverCandidatePools, type DepthReadJob, type DepthBatch, type DiscoveryOptions } from './candidate-discovery';
import { getAggregatorProfile } from './config/profiles';
import { applyTransferObservations } from './transfer-observations';
import { enumerateCompleteRoutes } from './route-enumeration';
import { pricePoolScope, rememberPricePools } from './price-pools';
import type { AggregatorDeployment, Boundary, Candidates, DiscoveryRequest, ExecutionPlan, CandidateSelection, Pool, PoolSnapshot, RouteSelector, RouteQuote, SearchRequest, SearchResult, BatchSearchResult, RoutesRequest, RoutesResult, QuoteLeg, SwapRequest, SwapResult, RawAggregatorQuote } from './types';
import type { TradePresentation } from '../trading/trade-adapter';
import type { KnownPoolRoutes, RouteSearchRequest } from './types';
import type { aggregatorRoutePresentation } from './route-details';
import { isInfinity, isManagerPool } from './pool-address';
import { discoverFactoryV2 } from './factory-v2-discovery';
import { loadPoolCatalog } from './pool-catalog';
import type { InfinityKey } from './types';
export { poolIdentity } from './pool-address';

export type AggregatorRpc = Pick<ReturnType<typeof createPublicReadClient>, 'call' | 'request'>;
export type QuoteContext = SearchRequest['context'];
interface SnapshotWords { depth: bigint; state: number; data: bigint }
const INFINITY_CANDIDATES_ABI = parseAbi([
  'struct Key { address currency0; address currency1; address hooks; address poolManager; uint24 fee; bytes32 parameters; }',
  'struct Snapshot { uint256 depth; uint8 state; uint256 data; }',
  'struct Query { uint8 protocol; address manager; bytes32 id; }',
  'struct Identity { bool valid; Key key; Snapshot snapshot; }',
  'function readInfinityPage(Query[] queries,uint256 cursor) view returns ((Identity[] values,uint256 next) page)',
]);
export interface InfinityIdentity { valid: boolean; key: InfinityKey; snapshot: PoolSnapshot; readAt: number }
export interface InfinityIdentityQuery { protocol: 4 | 5; manager: Address; id: Hex }
export interface PoolIdentityQuery { protocol: 0 | 1 | 2; source: Address; reader: Address; id: Hex }
export interface IdentitySnapshot { valid: boolean; source: Address; key: Pool['key']; snapshot: PoolSnapshot; readAt: number }
export interface QuotePreparation {
  /** Private, same-block continuation owned by one server quote request. */
  layeredSession?: { memo: Hex; blockNumber?: bigint; observedAt: number };
  /** Owned by one request; callers replace the pool snapshot when identities change. */
  layeredGraph?: import('./layered-preparation').LayeredGraphCache;
  onLayeredPage?: (page:import('./layered-client').LayeredPageProgress)=>void;
  allowLeg?: (leg: QuoteLeg) => boolean;
  /** Binds route cursors to the current temporary execution exclusions. */
  excludedLegRevision?: string;
  filterCandidates?: (stage: import('./types').CandidateStage) => import('./types').CandidateStage;
  account?: Address;
  context: QuoteContext;
  /** Transfer evidence belongs to a directed pool/payment boundary, not a token-wide guess. */
  transferContext?: (pool: Pool, reverse: boolean) => Hex;
  revision?: string;
  boundaries?: { first?: Boundary;last?: Boundary };
  /** Verified market quote currencies to retain and discover before searching routes. */
  discoveryTokens?: readonly Address[];
  /** Classifier-confirmed pools compete normally; they are not fixed boundaries. */
  discoveryPools?: readonly Pool[];
  presentation?: Pick<TradePresentation, 'market' | 'recipientPolicy' | 'probeTransferTax' | 'approvalSpender'> & { revision?: string };
  pathTaxProbe?: (raw: RawAggregatorQuote) => TradePresentation['pathTaxProbe'];
  legContext?: (leg:QuoteLeg) => Hex;
  decorateRoute?: (route:ReturnType<typeof aggregatorRoutePresentation>) => ReturnType<typeof aggregatorRoutePresentation>;
  taxScopes?: (route:ReturnType<typeof aggregatorRoutePresentation>) => Readonly<Record<string, string>>;
}
function snapshotJobs(jobs: readonly DepthReadJob[]) {
  const owners: number[] = [];
  const input = jobs.flatMap((job, owner) => {
    const perItem = isInfinity(job.protocol) ? 160_000n : [60_000n, 105_000n, 15_000n][job.protocol];
    const capacity = Math.max(1, Number(COMPACT_DEPTH_POLICY.gas / (4n * perItem)));
    const groups: DepthReadJob[] = [];
    for (let offset = 0; offset < job.ids.length; offset += capacity) {
      owners.push(owner);
      groups.push({ ...job, ids: job.ids.slice(offset, offset + capacity).map((id) => `0x${id.slice(2).padStart(64, '0')}` as Hex) });
    }
    return groups;
  });
  return { input, owners };
}

export const stableHash = (value: unknown) => keccak256(toHex(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item)));

export function planStructure(plan: ExecutionPlan): ExecutionPlan {
  const steps = (items: ExecutionPlan['segments']): ExecutionPlan['segments'] => items.map((step) => ({
    ...step, fundingAmount: 0n, amountInMax: 0n, amountOut: 0n,
  }));
  return { segments: steps(plan.segments), feeNode: plan.feeNode };
}

const ROUTE_CURSOR = parseAbiParameters('bytes32,uint256,bytes32');
const ZERO_HASH = `0x${'0'.repeat(64)}` as Hex;
export const ROUTE_BATCH_POLICY = { initialRouteGas: 4_000_000n, maximumRouteGas: 32_000_000n } as const;
export type TimedSearchResult = SearchResult & { quotedAt?: number; blockNumber?: bigint };
const ALL_ROUTES = (1n << 256n) - 1n;
const PLAN_PARAM = FIXED_QUOTER_ABI.find((entry) => entry.type === 'function' && entry.name === 'requoteFixedExactInput')!.inputs[0];
const planHash = (plan: ExecutionPlan) => keccak256(encodeAbiParameters([PLAN_PARAM], [plan]));
export const betterRouteQuote = (a: RouteQuote, b: RouteQuote, eo: boolean) => {
  const x = eo ? a.amountIn : a.amountOut, y = eo ? b.amountIn : b.amountOut;
  return x !== y ? eo ? x < y : x > y : planHash(a.plan) < planHash(b.plan);
};

export function bindCandidatePools(pools: readonly Pool[], deployment: AggregatorDeployment, prepare: QuotePreparation, check: () => void = () => {}): SearchRequest['bindings'] {
  const profile = getAggregatorProfile(deployment.chainId), SOURCES = profile.sources;
  return pools.map((pool) => {
    check();
    const metric = pool.protocol === 3 && deployment.metric?.factory.toLowerCase() === pool.source.toLowerCase();
    const configuredSource = metric || (pool.protocol === 0 ? SOURCES.v2Sources.some((s) => s.factory.toLowerCase() === pool.source.toLowerCase())
      : pool.protocol === 1 ? SOURCES.v3Sources.some((s) => s.factory.toLowerCase() === pool.source.toLowerCase())
        : isInfinity(pool.protocol) ? SOURCES.infinitySources?.some((s) => s.protocol === pool.protocol && s.manager.toLowerCase() === pool.source.toLowerCase())
          : pool.protocol === 2 && SOURCES.v4Sources.some((s) => s.manager.toLowerCase() === pool.source.toLowerCase() && s.stateView.toLowerCase() === pool.reader.toLowerCase()));
    if (!configuredSource) throw new Error('AGGREGATOR_SOURCE_UNSUPPORTED');
    const adapter = metric ? deployment.metric!.adapter : deployment.sourceAdapters
      ? deployment.sourceAdapters[pool.source.toLowerCase()]
      : [deployment.contracts.UniswapV2Adapter, deployment.contracts.UniswapV3Adapter, deployment.contracts.UniswapV4Adapter][pool.protocol];
    if (!adapter) throw new Error('AGGREGATOR_ADAPTER_UNAVAILABLE');
    const hookData = isManagerPool(pool.protocol) ? (profile.hookData[pool.key.hooks.toLowerCase()] ?? '0x') : '0x';
    return {
      adapter,
      forwardHookData: hookData, reverseHookData: hookData,
      forwardContext: prepare.transferContext?.(pool, false) ?? '0x', reverseContext: prepare.transferContext?.(pool, true) ?? '0x',
    };
  });
}

/** Uses the shared chain client; quote stages read latest without extra chain/config RPC calls. */
export class AggregatorClient {
  private enumerated?: { identity: Hex; routes: QuoteLeg[][]; pruned?: boolean };
  private lastSearch?: { identity: Hex; at: number; result: TimedSearchResult };
  constructor(readonly deployment: AggregatorDeployment, readonly rpc: AggregatorRpc = createPublicReadClient(deployment.chainId), private readonly selectRoutes?: RouteSelector) {
    getAggregatorProfile(deployment.chainId);
  }
  async call<T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[], account?: Address, value = 0n, gas = 50_000_000n, blockNumber?: bigint): Promise<T> {
    const result = await this.rpc.call({ to: address, data: encodeFunctionData({ abi, functionName, args }), ...(blockNumber === undefined ? { blockTag: 'latest' as const } : { blockNumber }), account, value, gas, batch: false });
    if (!result.data || result.data === '0x') throw new Error('AGGREGATOR_EMPTY_RESULT');
    return decodeFunctionResult({ abi, functionName, data: result.data }) as T;
  }
  private snapshotBatch(values: readonly SnapshotWords[], protocol: Pool['protocol']): DepthBatch {
    const mask112 = (1n << 112n) - 1n, mask160 = (1n << 160n) - 1n, mask24 = (1n << 24n) - 1n;
    const snapshots: PoolSnapshot[] = values.map(({ depth, state, data }) => ({ depth, state,
      reserve0: protocol === 0 ? data & mask112 : 0n, reserve1: protocol === 0 ? data >> 112n & mask112 : 0n,
      sqrtPriceX96: protocol === 0 || protocol === 5 ? 0n : data & mask160,
      tick: protocol === 5 ? Number(data & mask24) : protocol === 0 ? 0 : Number(BigInt.asIntN(24, data >> 160n)),
      lpFee: protocol === 5 ? Number(data >> 48n & mask24) : protocol === 1 || isManagerPool(protocol) ? Number(data >> 208n & mask24) : 0,
      protocolFee: protocol === 5 ? Number(data >> 24n & mask24) : isManagerPool(protocol) ? Number(data >> 184n & mask24) : 0,
    }));
    return [values.map((s) => s.depth), values.map((s) => s.state), snapshots];
  }
  async readInfinityIdentities(queries: readonly InfinityIdentityQuery[], current: () => boolean): Promise<InfinityIdentity[]> {
    if (!this.deployment.infinitySnapshots) throw new Error('AGGREGATOR_INFINITY_UNAVAILABLE');
    return (await this.readPoolsWithIdentity([], [], current, queries)).infinity;
  }
  async readDepthBatch(protocol: Pool['protocol'], source: Address, ids: readonly Hex[]): Promise<DepthBatch> {
    if (this.deployment.snapshotPages) return (await this.readSnapshotPages([{ protocol, source, ids }]))[0];
    if (this.deployment.poolSnapshots) return this.snapshotBatch(await this.call<readonly SnapshotWords[]>(
      this.deployment.contracts.CandidatePools, CANDIDATES_ABI, ['readV2Snapshots', 'readV3Snapshots', 'readV4Snapshots'][protocol],
      protocol === 2 ? [source, ids] : [ids], undefined, 0n, 12_000_000n), protocol);
    return this.call(this.deployment.contracts.CandidatePools, CANDIDATES_ABI,
      protocol === 0 ? 'readV2Depths' : protocol === 1 ? 'readV3Depths' : 'readV4Depths',
      protocol === 2 ? [source, ids] : [ids], undefined, 0n, 12_000_000n);
  }
  async readDepthsTogether(jobs: readonly DepthReadJob[]): Promise<readonly DepthBatch[]> {
    if (this.deployment.snapshotPages) return this.readSnapshotPages(jobs);
    const snapshots = this.deployment.poolSnapshots;
    const methods = jobs.map((job) => snapshots ? ['readV2Snapshots', 'readV3Snapshots', 'readV4Snapshots'][job.protocol]
      : ['readV2Depths', 'readV3Depths', 'readV4Depths'][job.protocol]);
    const result = await readMulticall({ chainId: this.deployment.chainId,
      calls: jobs.map((job, index) => ({ target: this.deployment.contracts.CandidatePools, allowFailure: false,
        callData: encodeFunctionData({ abi: CANDIDATES_ABI as Abi, functionName: methods[index], args: job.protocol === 2 ? [job.source, job.ids] : [job.ids] }) })),
      client: { call: (args) => this.rpc.call({ ...args, blockTag: 'latest', gas: COMPACT_DEPTH_POLICY.gas, batch: false }) },
    });
    if (result.length !== jobs.length) throw new Error('AGGREGATOR_INVALID_DEPTH_RESULT');
    return result.map((item, i) => {
      if (!item.success) throw Object.assign(new Error('AGGREGATOR_DEPTH_CALL_FAILED'), { data: item.returnData });
      const result = decodeFunctionResult({ abi: CANDIDATES_ABI as Abi, functionName: methods[i], data: item.returnData });
      return snapshots ? this.snapshotBatch(result as readonly SnapshotWords[], jobs[i].protocol) : result as DepthBatch;
    });
  }
  private async readSnapshotPages(jobs: readonly DepthReadJob[], current: () => boolean = () => true): Promise<DepthBatch[]> {
    // Keep individual self-call payloads well below the outer budget. A giant
    // protocol group can consume the reader's encoding reserve before its
    // conservative per-item budget is forwarded, stopping before any V3 read.
    // These are calldata groups within ONE RPC, not network batches. The
    // contract's remaining-gas cursor still controls actual continuation.
    const { input, owners } = snapshotJobs(jobs);
    const values: SnapshotWords[][] = jobs.map(() => []);
    let job = 0, index = 0;
    const normalize = () => { while (job < input.length && index === input[job].ids.length) { ++job;index = 0; } };
    normalize();
    while (job < input.length) {
      if (!current()) throw new DOMException('Discovery superseded', 'AbortError');
      const page = await this.call<{ values: SnapshotWords[]; nextJob: bigint; nextIndex: bigint; done: boolean }>(
        this.deployment.contracts.CandidatePools, CANDIDATES_ABI, 'readSnapshotPage', [input, BigInt(job), BigInt(index)], undefined, 0n, COMPACT_DEPTH_POLICY.gas);
      if (!current()) throw new DOMException('Discovery superseded', 'AbortError');
      if (!page.values.length && !page.done) throw new Error('AGGREGATOR_DEPTH_BUDGET_EXHAUSTED');
      for (const value of page.values) {
        if (job >= input.length || value.state < 0 || value.state > 3) throw new Error('AGGREGATOR_INVALID_DEPTH_RESULT');
        values[owners[job]].push(value);index++;normalize();
      }
      if (page.nextJob !== BigInt(job) || page.nextIndex !== BigInt(index) || page.done !== (job === input.length)) throw new Error('AGGREGATOR_INVALID_DEPTH_CURSOR');
    }
    return values.map((rows, i) => this.snapshotBatch(rows, jobs[i].protocol));
  }
  async readPoolsWithIdentity(queries: readonly PoolIdentityQuery[], jobs: readonly DepthReadJob[] = [], current: () => boolean = () => true,
    infinityQueries: readonly InfinityIdentityQuery[] = []): Promise<{ identities: IdentitySnapshot[]; depths: DepthBatch[]; infinity: InfinityIdentity[] }> {
    const identities: IdentitySnapshot[] = [], values: SnapshotWords[][] = jobs.map(() => []);
    const infinity: InfinityIdentity[] = [];
    const { input, owners } = snapshotJobs(jobs);
    const requests = queries.map((query) => ({ ...query, id: `0x${query.id.slice(2).padStart(64, '0')}` as Hex }));
    let identity = 0, job = 0, index = 0;
    const normalize = () => { while (job < input.length && index === input[job].ids.length) { job++;index = 0; } };
    normalize();
    while (identity < queries.length || job < input.length || infinity.length < infinityQueries.length) {
      if (!current()) throw new DOMException('Superseded pool read', 'AbortError');
      const readAt = Date.now();
      const hasInfinity = infinity.length < infinityQueries.length;
      const hasRegular = identity < queries.length || job < input.length;
      const calls: { abi: Abi; functionName: string; args: readonly unknown[] }[] = [];
      if (hasInfinity) calls.push({ abi: INFINITY_CANDIDATES_ABI, functionName: 'readInfinityPage', args: [infinityQueries, BigInt(infinity.length)] });
      if (hasRegular) calls.push({ abi: CANDIDATES_ABI, functionName: 'readPoolPage', args: [input, requests, BigInt(identity), BigInt(job), BigInt(index)] });
      // Both existing cursor methods share one RPC and its gas budget. Infinity
      // runs first; its queried pools are excluded from the ordinary snapshot jobs.
      const pages = calls.length === 1 ? [await this.call<unknown>(this.deployment.contracts.CandidatePools,
        calls[0].abi, calls[0].functionName, calls[0].args, undefined, 0n, COMPACT_DEPTH_POLICY.gas)]
        : (await readMulticall({ chainId: this.deployment.chainId, calls: calls.map((call) => ({
          target: this.deployment.contracts.CandidatePools, allowFailure: false, callData: encodeFunctionData(call),
        })), client: { call: (args) => this.rpc.call({ ...args, blockTag: 'latest', gas: COMPACT_DEPTH_POLICY.gas, batch: false }) },
        })).map((row, i) => decodeFunctionResult({ ...calls[i], data: row.returnData }));
      if (!current()) throw new DOMException('Superseded pool read', 'AbortError');
      const infinityStart = infinity.length;
      if (hasInfinity) {
        const page = pages[0] as { values: { valid: boolean; key: InfinityKey; snapshot: SnapshotWords }[]; next: bigint };
        if (!page.values.length || page.next !== BigInt(infinityStart + page.values.length) || page.next > BigInt(infinityQueries.length)) throw new Error('AGGREGATOR_INVALID_DEPTH_CURSOR');
        for (const [i, row] of page.values.entries()) infinity.push({ ...row, readAt,
          snapshot: this.snapshotBatch([row.snapshot], infinityQueries[infinityStart + i].protocol)[2]![0] });
      }
      if (!hasRegular) continue;
      const page = pages[hasInfinity ? 1 : 0] as { identities: { valid: boolean; source: Address; key: Pool['key']; snapshot: SnapshotWords }[];
        nextIdentity: bigint; snapshots: { values: SnapshotWords[]; nextJob: bigint; nextIndex: bigint; done: boolean } };
      if (page.nextIdentity !== BigInt(identity + page.identities.length) || page.nextIdentity > BigInt(queries.length)) throw new Error('AGGREGATOR_INVALID_DEPTH_CURSOR');
      for (const row of page.identities) {
        if (row.snapshot.state < 0 || row.snapshot.state > 3) throw new Error('AGGREGATOR_INVALID_DEPTH_RESULT');
        identities.push({ ...row, snapshot: this.snapshotBatch([row.snapshot], queries[identity++].protocol)[2]![0], readAt });
      }
      for (const value of page.snapshots.values) {
        if (identity !== queries.length || job >= input.length || value.state < 0 || value.state > 3) throw new Error('AGGREGATOR_INVALID_DEPTH_RESULT');
        values[owners[job]].push(value);index++;normalize();
      }
      const done = identity === queries.length && job === input.length;
      if (page.snapshots.nextJob !== BigInt(job) || page.snapshots.nextIndex !== BigInt(index) || page.snapshots.done !== done) throw new Error('AGGREGATOR_INVALID_DEPTH_CURSOR');
      if (!done && !page.identities.length && !page.snapshots.values.length && infinity.length === infinityStart) throw new Error('AGGREGATOR_DEPTH_BUDGET_EXHAUSTED');
    }
    return { identities, depths: values.map((rows, i) => this.snapshotBatch(rows, jobs[i].protocol)), infinity };
  }
  async discover(request: DiscoveryRequest, constraints: DiscoveryOptions = {}): Promise<Candidates> {
    const profile = getAggregatorProfile(this.deployment.chainId);
    constraints = { ...constraints, poolCatalog: constraints.poolCatalog ?? await loadPoolCatalog(profile, request) };
    const current = constraints.current ?? (() => true);
    const discovery = profile.v2Discovery === 'factory' ? discoverFactoryV2(request, this, profile.intermediates, constraints)
      : discoverCandidatePools(request, (protocol, source, ids) => this.deployment.snapshotPages
      ? this.readSnapshotPages([{ protocol, source, ids }], current).then((rows) => rows[0]) : this.readDepthBatch(protocol, source, ids),
      { dynamicPages: this.deployment.snapshotPages,
        readTogether: (jobs) => this.deployment.snapshotPages ? this.readSnapshotPages(jobs, current) : this.readDepthsTogether(jobs), initCodeHashes: profile.initCodeHashes, v4TemplatesForPair: profile.v4TemplatesForPair,
        infinityTemplatesForPair: profile.infinityTemplatesForPair,
        ...profile.boundaries(request.tokenIn, request.tokenOut), ...constraints });
    return discovery.then((candidates) => { rememberPricePools(pricePoolScope(this.deployment), candidates);return candidates; });
  }
  private searchRequest(selection: CandidateSelection | KnownPoolRoutes, amount: bigint, prepare: QuotePreparation): RouteSearchRequest {
    const commonTokens = getAggregatorProfile(this.deployment.chainId).intermediates;
    if ('kind' in selection) return { candidates: { ...selection, commonTokens }, bindings: bindCandidatePools(selection.pools, this.deployment, prepare),
      amount, largestPoolIds: [], depthFiltered: false, context: prepare.context, allowLeg: prepare.allowLeg };
    const { candidates, largestPoolIds, depthFiltered } = selection;
    return {
      candidates: { ...candidates, commonTokens }, bindings: bindCandidatePools(candidates.pools, this.deployment, prepare), amount,
      largestPoolIds, depthFiltered,
      context: prepare.context,
      allowLeg: prepare.allowLeg,
    };
  }
  async search(selection: CandidateSelection | KnownPoolRoutes | import('./layered-types').LayeredCandidates, amount: bigint, exactOutput: boolean, prepare: QuotePreparation,
    current: () => boolean = () => true, onProgress?: (result: TimedSearchResult) => void | Promise<void>): Promise<TimedSearchResult> {
    if (!current()) throw new DOMException('Quote superseded', 'AbortError');
    if ('kind' in selection && selection.kind === 'layered') return (await import('./layered-client')).searchLayered(this, selection, amount, exactOutput, prepare, current, onProgress);
    const selected = this.routesFor(selection, amount, exactOutput, prepare);
    const identity = stableHash([selected.request.candidates.tokenIn, selected.request.candidates.tokenOut, selected.request.candidates.maxHops,
      selected.routes.map(stableHash).sort(), amount, exactOutput, prepare.context, prepare.account]);
    const previous = this.lastSearch, age = previous ? Date.now() - previous.at : Infinity;
    // Different metadata can select exactly the same execution routes. Reuse
    // that amount quote only within the existing normal refresh interval.
    if (previous?.identity === identity && age >= 0 && age < getSwapRefreshIntervalMs(this.deployment.chainId, 'quote')) {
      const known = 'kind' in selection;
      return { ...previous.result, prunedByK: this.enumerated!.pruned ?? previous.result.prunedByK,
        liquidityFiltered: known ? false : selection.candidates.liquidityFiltered, depthFiltered: known ? false : selection.depthFiltered,
        evaluationComplete: !known && selection.candidates.discoveryComplete };
    }
    let cursor: Hex = '0x';
    let winner: RouteQuote | undefined, quotedAt: number | undefined;
    let last!: SearchResult, complete = true;
    const deferred: Hex[] = [];
    const failures: SearchResult['failures'][number][] = [];
    const collect = async (batch: BatchSearchResult) => {
      last = batch.result;
      failures.push(...last.failures);
      if (last.status === 0 && (!winner || betterRouteQuote(last.quote, winner, exactOutput))) {
        winner = last.quote;quotedAt = Date.now();
        await onProgress?.({ ...last, quote: winner, quotedAt, failures: [...failures], evaluationComplete: false });
      }
    };
    for (;;) {
      const batch = await this.searchBatch(selection, amount, exactOutput, prepare, cursor, ALL_ROUTES, ROUTE_BATCH_POLICY.initialRouteGas, current);
      await collect(batch);
      cursor = batch.cursor;
      if (batch.done) break;
      if (batch.retryRequired || batch.evaluated === 0n) {
        // An empty revert/OOG belongs to one route. Quote the remaining routes
        // first, then give this route one isolated attempt at the maximum cap.
        deferred.push(cursor);
        const [identity, position, fee] = decodeAbiParameters(ROUTE_CURSOR, cursor);
        const next = position + 1n;
        if (next >= BigInt(this.enumerated!.routes.length)) break;
        cursor = encodeAbiParameters(ROUTE_CURSOR, [identity, next, fee]);
      }
    }
    for (const retry of deferred) {
      const batch = await this.searchBatch(selection, amount, exactOutput, prepare, retry, 1n, ROUTE_BATCH_POLICY.maximumRouteGas, current);
      await collect(batch);
      if (batch.evaluated !== 1n || batch.retryRequired) complete = false;
    }
    if (!current()) throw new DOMException('Quote superseded', 'AbortError');
    const result: TimedSearchResult = { ...last, ...(winner ? { status: 0, quote: winner, quotedAt } : {}), failures,
      evaluationComplete: complete && !('kind' in selection) && selection.candidates.discoveryComplete };
    if (complete && winner) this.lastSearch = { identity, at: quotedAt!, result };
    return result;
  }
  private routesFor(selection: CandidateSelection | KnownPoolRoutes, amount: bigint, exactOutput: boolean, prepare: QuotePreparation) {
    const request = this.searchRequest(selection, amount, prepare);
    const identity = stableHash([this.deployment.revision, request, exactOutput, prepare.account, prepare.excludedLegRevision]);
    const known = 'kind' in selection;
    if (this.enumerated?.identity !== identity) {
      if (known) {
        const routes = enumerateCompleteRoutes(request, { maximumRoutes: 9, allInteriorPools: true, shortestFirst: true });
        this.enumerated = { identity, routes: routes.slice(0, 8), pruned: routes.length > 8 };
      } else this.enumerated = { identity,
        ...(this.selectRoutes && selection.candidates.snapshots ? this.selectRoutes(request, selection.candidates, exactOutput)
          : { routes: enumerateCompleteRoutes(request), pruned: selection.candidates.sourcePruned }) };
    }
    const allowed = prepare.allowLeg ? this.enumerated.routes.filter((route) => route.every(prepare.allowLeg!)) : this.enumerated.routes;
    const routes = prepare.legContext ? allowed.map((route) => route.map((leg) => ({ ...leg, context: prepare.legContext!(leg) }))) : allowed;
    return { request, identity, routes };
  }
  async searchBatch(selection: CandidateSelection | KnownPoolRoutes, amount: bigint, exactOutput: boolean, prepare: QuotePreparation,
    cursor: Hex, maxQuotes: bigint, routeGas: bigint, current: () => boolean = () => true): Promise<BatchSearchResult> {
    const active = () => { if (!current()) throw new DOMException('Quote superseded', 'AbortError'); };
    active();
    if (maxQuotes <= 0n || routeGas <= 0n || routeGas > ROUTE_BATCH_POLICY.maximumRouteGas) throw new Error('AGGREGATOR_INVALID_BATCH_BUDGET');
    const { request, identity, routes } = this.routesFor(selection, amount, exactOutput, prepare);
    const known = 'kind' in selection;
    let start = 0n, feeHash = ZERO_HASH;
    if (cursor !== '0x') {
      const [expected, position, fee] = decodeAbiParameters(ROUTE_CURSOR, cursor);
      if (expected !== identity || position > BigInt(routes.length)) throw new Error('AGGREGATOR_ROUTE_CURSOR_CHANGED');
      start = position; feeHash = fee;
    }
    // The contract stops at its gas reserve. maxQuotes remains only an explicit
    // caller limit for legacy callers; normal searches supply every selected route.
    const capacity = maxQuotes < BigInt(routes.length) ? maxQuotes : BigInt(routes.length);
    const supplied = routes.slice(Number(start), Number(start + capacity));
    const payload: RoutesRequest = { tokenIn: request.candidates.tokenIn, tokenOut: request.candidates.tokenOut,
      maxHops: request.candidates.maxHops, routes: supplied, amount, context: prepare.context };
    if (!supplied.length) throw new Error('AGGREGATOR_NO_SOURCE_ROUTE');
    const batch = await this.call<RoutesResult>(this.deployment.contracts.PathQuoter, PATH_QUOTER_ABI,
      exactOutput ? 'quoteRoutesExactOutput' : 'quoteRoutesExactInput', [payload, feeHash, routeGas], prepare.account);
    active();
    if (batch.evaluated > BigInt(supplied.length) || (batch.done && batch.evaluated !== BigInt(supplied.length))) throw new Error('AGGREGATOR_INVALID_BATCH_RESULT');
    const position = start + batch.evaluated, done = position === BigInt(routes.length) && batch.done;
    return { result: { ...batch.result, prunedByK: this.enumerated!.pruned ?? batch.result.prunedByK,
      liquidityFiltered: known ? false : selection.candidates.liquidityFiltered, depthFiltered: known ? false : selection.depthFiltered,
      evaluationComplete: !known && done && batch.result.evaluationComplete && selection.candidates.discoveryComplete },
    cursor: encodeAbiParameters(ROUTE_CURSOR, [identity, position, batch.feeConfigHash]), done,
    retryRequired: batch.retryRequired, evaluated: batch.evaluated, gasUsed: batch.gasUsed };
  }
  requote(plan: ExecutionPlan, amount: bigint, exactOutput: boolean, prepare: QuotePreparation): Promise<RouteQuote> {
    if (exactOutput) plan = applyTransferObservations(plan, { deployment: this.deployment, amount, account: prepare.account, recipient: prepare.context.recipient });
    return this.call(this.deployment.contracts.FixedRouteQuoter, FIXED_QUOTER_ABI, exactOutput ? 'requoteFixedExactOutput' : 'requoteFixedExactInput', [plan, amount, prepare.context], prepare.account);
  }
  /** One specified historical path, one RPC. The contract rebuilds fee/segment boundaries, not pool discovery. */
  async quoteHistory(legs: readonly Omit<QuoteLeg, 'context'>[], amount: bigint, exactOutput: boolean, prepare: QuotePreparation): Promise<RouteQuote> {
    const route = legs.map((l) => { const leg: QuoteLeg = { ...l, context: '0x' }; return { ...leg, context: prepare.legContext?.(leg) ?? '0x' }; });
    const payload: RoutesRequest = { tokenIn: route[0].tokenIn, tokenOut: route[route.length - 1].tokenOut,
      maxHops: BigInt(route.filter((l) => l.adapter !== ZERO_ADDRESS).length || 1), routes: [route], amount, context: prepare.context };
    const result = await this.call<RoutesResult>(this.deployment.contracts.PathQuoter, PATH_QUOTER_ABI,
      exactOutput ? 'quoteRoutesExactOutput' : 'quoteRoutesExactInput', [payload, ZERO_HASH, ROUTE_BATCH_POLICY.maximumRouteGas], prepare.account);
    if (result.result.status !== 0 || result.evaluated !== 1n || !result.done || result.retryRequired) throw Error('HISTORY_QUOTE_UNAVAILABLE');
    return result.result.quote;
  }
  simulate(request: SwapRequest, exactOutput: boolean, account: Address): Promise<SwapResult> {
    const value = request.tokenIn === ZERO_ADDRESS ? exactOutput ? request.limit : request.amount : 0n;
    return this.call(this.deployment.contracts.SwapExecutor, EXECUTOR_ABI, exactOutput ? 'swapExactOutput' : 'swapExactInput', [request], account, value);
  }
}
