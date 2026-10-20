import fs from 'node:fs/promises';
import { createAddressFromString, bytesToHex, hexToBytes } from '@ethereumjs/util';
import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import { decodeAbiParameters, decodeFunctionData, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, erc20Abi, formatUnits, keccak256, parseAbi, parseAbiParameters, parseUnits, toHex, type Address, type Hex } from 'viem';
import { CANDIDATES_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import { PATH_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { MULTICALL3_READ_ABI } from '../../../../src/ecosystems/evm/domains/rpc/read-multicall';
import { BSC_UNIFIED_V7_PROFILE } from '../../../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { createPoolSourceService } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service';
import { selectSourceGraph } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/selection';
import { mergePools } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import { selectAmountAwareCandidates } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { createAmountRouteSelector } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { pricePath, pricePoolScope } from '../../../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { quotedPriceLegs, quotePricePath } from '../../../../src/ecosystems/evm/domains/swap-aggregator/quote-price-path';
import { EMPTY_BOUNDARY } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { PoolSourceEvent } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { marketSourceOptions } from '../../../../src/shared/http/market-source-options';
import { bscDeployment, CHAIN, RPC, DEPLOYMENT } from '../scripts/deployment.mjs';
import { geniusFixture, GENIUS_SAMPLES } from '../scripts/genius.mjs';
import { AGGREGATOR_ABI_REVISION_PREFIX } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/version';
import { createWorkerComparisonQuoteSource as createAggregatorModeQuoteSource } from '../../shared/worker-comparison-source';
import { bscLegacyFastRoutes } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/bsc-fast-routes';
import { BSC_DISCOVERY_POLICY, bscSourceProfile } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/bsc';
import { getMarketClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-client';
import { getMarketConfig } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-config';
import { marketBoundary, mapMarketDetails } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-mapper';
import { buildAggregatorFinalQuote, aggregatorSwapTx } from '../../../../src/ecosystems/evm/domains/swap-aggregator/final-quote';
import { measureAggregatorTax } from '../../../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
import { probeAggregatorPathTax } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/tax-simulation';
import { getTokenPrices } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import type { AggregatorDeployment, RawAggregatorQuote } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { MarketDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-types';
import type { TaxSimulatorDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config';
import { AggregatorClient, betterRouteQuote, type AggregatorRpc } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { createDiscoveryRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { createSourceDiscovery, makeSourceRequest } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-discovery';
import { managerPoolId } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { BSC_INFINITY_DYNAMIC_HOOKS } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/bsc-infinity';
import { createInfinityIdentityReader, infinityCandidate } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/infinity-pool-identity';
import type { SourcePool } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { BSC_AGGREGATOR_PROFILE } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/bsc';
import { EXECUTOR_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { aliasRouterFixture, aliasFundingOverrides } from '../scripts/alias-router.mjs';
import type { PoolSourceService } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { QuoteRequestContext } from '../../../../src/ecosystems/evm/domains/quotes/quote-source';
import { localVM } from '../../robinhood/test/vm.mjs';
import { compileLayeredQuoter } from '../../../../scripts/generate-layered-quoter.mjs';
import { LAYERED_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/LayeredPathQuoter';
import { parseCandidates } from '../../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { BSC_CANDIDATE_SERVICE } from '../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc-candidates';

const state = vi.hoisted(() => ({ deployment: undefined as AggregatorDeployment | undefined, market: undefined as MarketDeployment | undefined,
  genius: undefined as typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc-genius').BSC_GENIUS_DEPLOYMENT,
  tax: undefined as TaxSimulatorDeployment | undefined, rpc: undefined as AggregatorRpc | undefined }));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc', () => ({
  get BSC_AGGREGATOR_DEPLOYMENT() { return state.deployment; }, get BSC_MARKET_DEPLOYMENT() { return state.market; }, get BSC_TAX_SIMULATOR_DEPLOYMENT() { return state.tax; } }));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc-genius', () => ({ get BSC_GENIUS_DEPLOYMENT() { return state.genius; } }));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support', () => ({ isAggregatorChain: (id:number) => [56, 1, 8453, 4663].includes(id) }));
vi.mock('../../../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({ createPublicReadClient: (chainId:number) => { expect(chainId).toBe(56);return state.rpc; } }));
const USER = '0x1111111111111111111111111111111111111111' as Address, ZERO = '0x0000000000000000000000000000000000000000' as Address;
const samples = [['FourMeme', '0xc51e7ffeea54a40c46fdff5cb50d08b499d5ffff'], ['OpenFour', '0xdab2eed4f4fd5eba93de7823d00b1369011352dc'],
  ['Flap Tax', '0xe3e95e6b59648624009471a5395c7c8fad107777'], ['Cheese', '0xd012eb2c6bae391df55cce8fdd3d642311d66666']] as const;
const report:unknown[] = [], calls:unknown[] = [];
const auditStarted = Date.now();
const deployed = process.env.AGGREGATOR_TEST_DEPLOYED === '1';
const backendService = process.env.BSC_TEST_CANDIDATE_SERVICE === '1' ? process.env.BSC_TEST_LAYERED_DEPLOYED === '1' ? {
  ...BSC_CANDIDATE_SERVICE, endpoint: process.env.BSC_TEST_CANDIDATE_ENDPOINT ?? BSC_CANDIDATE_SERVICE.endpoint,
} : {
  endpoint: 'https://api.muskswap.ai/v2/candidates', quoter: '0x0000000000000000000000000000000000b3e002' as Address, revision: 'backend-local-validation',
} : undefined;
let block:Hex, overrides:unknown;
async function rpc(method:string, params:unknown[]) {
  const response = await fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(60000) });
  const body = await response.json();if (body.error) throw Object.assign(new Error(body.error.message), { data: body.error.data });return body.result;
}
beforeAll(async () => {
  expect(await rpc('eth_chainId', [])).toBe('0x38');
  if (process.env.BSC_TEST_BLOCK) expect(process.env.BSC_TEST_BLOCK).toMatch(/^(latest|0x[0-9a-f]+)$/i);
  block = process.env.BSC_TEST_BLOCK as Hex || toHex(BigInt(await rpc('eth_blockNumber', [])) - 5n);
  const fixture = deployed ? undefined : await bscDeployment();
  if (deployed) {
    const maps = await vi.importActual<typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc')>('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc');
    state.deployment = maps.BSC_AGGREGATOR_DEPLOYMENT;state.market = maps.BSC_MARKET_DEPLOYMENT;state.tax = maps.BSC_TAX_SIMULATOR_DEPLOYMENT;
    state.genius = (await vi.importActual<typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc-genius')>('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc-genius')).BSC_GENIUS_DEPLOYMENT;
    const active = await vi.importActual<typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support')>('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support');
    expect(active.isAggregatorChain(56)).toBe(true);
    expect(state.deployment!.contracts.SwapExecutor).toBe('0x650942A36cB611a50a8d518af301bb5220fFFAbc');
  } else {
  const contracts = Object.fromEntries(Object.entries(fixture!.contracts).map(([name, c]) => [name, (c as { address: Address }).address]));
  state.deployment = { chainId: 56, revision: 'bsc-local', abiRevision: AGGREGATOR_ABI_REVISION_PREFIX, contracts: contracts as AggregatorDeployment['contracts'], poolSnapshots: true, snapshotPages: true, identitySnapshots: true };
  state.market = { chainId: 56, revision: 'bsc-local-markets', executor: contracts.SwapExecutor, contracts: contracts as MarketDeployment['contracts'], poolParameters: true };
  DEPLOYMENT.frontend({ core: state.deployment, market: state.market, contracts });
  state.tax = { chainId: 56, revision: 'bsc-local-tax', address: contracts.TaxSimulator, executor: contracts.SwapExecutor, quoter: contracts.FixedRouteQuoter, nativeSampleAmount: '1000000000000000' };
  }
  // Live mode retains deployed code and storage; only the sample payer is funded for eth_call.
  overrides = { ...fixture?.overrides, [USER]: { balance: toHex(10n ** 22n) } };
  if (backendService) {
    expect(deployed).toBe(true);
    if (process.env.BSC_TEST_LAYERED_DEPLOYED !== '1') {
      const artifact = await compileLayeredQuoter();
      overrides = { ...(overrides as object), [backendService.quoter]: { code: artifact.runtime } };
    }
  }
  if (process.env.BSC_TEST_CANDIDATE_SERVICE === '1') expect(backendService).toBeDefined();
  if (process.env.BSC_TEST_FLAP_READER_ARTIFACT) {
    const artifact = JSON.parse(await fs.readFile(process.env.BSC_TEST_FLAP_READER_ARTIFACT, 'utf8'));
    expect(artifact.name).toBe('FlapReader');
    overrides = { ...(overrides as object), [state.market!.contracts.FlapReader!]: { code: artifact.runtime } };
    report.push({ name: 'FlapReader runtime override', sourceHash: artifact.sourceHash, runtimeHash: keccak256(artifact.runtime) });
  }
  if (process.env.BSC_TEST_V2_ARTIFACT) {
    const artifact = JSON.parse(await fs.readFile(process.env.BSC_TEST_V2_ARTIFACT, 'utf8'));
    expect(artifact.name).toBe('PancakeV2Adapter');
    const vm = await localVM({ PancakeV2Adapter: artifact }, { chainId: 56 });
    await vm.vm.stateManager.putCode(createAddressFromString(CHAIN.pancakeFactory2), hexToBytes('0x00'));
    const adapter = await vm.deploy('PancakeV2Adapter', [state.deployment!.contracts.SwapExecutor, CHAIN.pancakeFactory2]);
    const runtime = bytesToHex(await vm.vm.stateManager.getCode(createAddressFromString(adapter.address)));
    overrides = { ...(overrides as object), [state.deployment!.contracts.PancakeV2Adapter!]: { code: runtime } };
    report.push({ name: 'PancakeV2 runtime override', sourceHash: artifact.sourceHash, runtimeHash: keccak256(runtime),
      executor: state.deployment!.contracts.SwapExecutor, factory: CHAIN.pancakeFactory2 });
  }
  if (process.env.BSC_TEST_ALIAS_CONFIG) {
    const alias = await aliasRouterFixture(state.deployment!.contracts.SwapExecutor, process.env.BSC_TEST_ALIAS_CONFIG,
      process.env.BSC_TEST_ALIAS_ARTIFACT ? { artifactPath: process.env.BSC_TEST_ALIAS_ARTIFACT } : {});
    expect(await rpc('eth_getCode', [alias.address, block])).toBe('0x');
    overrides = { ...(overrides as object), ...alias.overrides };
    state.deployment = { ...state.deployment!, revision: `${state.deployment!.revision}:alias-router-test`, routerMarkets: [alias.source] };
    const marketInfo = decodeFunctionResult({ abi: alias.artifact.abi, functionName: 'marketInfo', data: await rpc('eth_call', [
      { to: alias.address, data: encodeFunctionData({ abi: alias.artifact.abi, functionName: 'marketInfo' }) }, block, overrides]) });
    const hop = encodeAbiParameters(parseAbiParameters('address,address,address'), [alias.config.router, marketInfo.pool, marketInfo.representation]);
    const directAliasQuote = decodeFunctionResult({ abi: alias.artifact.abi, functionName: 'quoteExactInput',
      data: await rpc('eth_call', [{ to: alias.address, data: encodeFunctionData({ abi: alias.artifact.abi, functionName: 'quoteExactInput', args: [
        { tokens: [marketInfo.asset, marketInfo.token], hopData: [hop], recipient: USER, context: '0x' }, 10n ** 18n] }) }, block, overrides]) });
    expect(directAliasQuote.amountOutReceived).toBeGreaterThan(0n);
  }
  if (process.env.BSC_TEST_GENIUS === '1') {
    if (deployed) expect(state.genius).toBeDefined();
    else {
    const genius = await geniusFixture(state.deployment!.contracts.SwapExecutor);
    state.genius = { executor: state.deployment!.contracts.SwapExecutor, revision: 'genius-validation', contracts: {
      GeniusReader: genius.contracts.GeniusReader.address, GeniusCurveAdapter: genius.contracts.GeniusCurveAdapter.address } };
    overrides = { ...(overrides as object), ...genius.overrides };
    }
  }
  const call = async (tx:Record<string, unknown>, at:Hex | 'latest' = block) => {
 const start = Date.now();let bytes = 0;const detail: Record<string, unknown> = {};
    if (process.env.BSC_TEST_RPC_INPUTS === '1' && (tx.to === state.deployment!.contracts.CandidatePools || String(tx.data).startsWith('0x82ad56cb'))) detail.tx = tx;
    try {
    const result = await rpc('eth_call', [tx, at, overrides]);bytes = (result.length - 2) / 2;
    if (process.env.BSC_TEST_PERFORMANCE === '1') try {
      if (tx.to === state.deployment!.contracts.CandidatePools) {
        const decoded = decodeFunctionData({ abi: CANDIDATES_ABI, data: tx.data as Hex });detail.method = decoded.functionName;
        if (decoded.functionName === 'readSnapshotPage' || decoded.functionName === 'readPoolPage') {
          detail.jobs = decoded.args[0].map((job) => ({ protocol: job.protocol, items: job.ids.length }));
        }
      } else if (String(tx.data).startsWith('0x82ad56cb')) {
        const decoded = decodeFunctionData({ abi: MULTICALL3_READ_ABI, data: tx.data as Hex });
        detail.method = 'aggregate3';detail.subcalls = decoded.args[0].map((call) => ({ to: call.target, selector: call.callData.slice(0, 10) }));
      } else if (backendService && tx.to === backendService.quoter) {
        const decoded = decodeFunctionData({ abi: LAYERED_QUOTER_ABI, data: tx.data as Hex });
        const quoted = decodeFunctionResult({ abi: LAYERED_QUOTER_ABI, functionName: 'quote', data: result });
        detail.method = decoded.functionName; detail.groups = decoded.args[0].groups.length;
        detail.batch = { status: quoted.status, complete: quoted.evaluationComplete, nextGroup: quoted.nextGroup, probes: quoted.probes };
      } else if (tx.to === state.deployment!.contracts.PathQuoter) {
        const decoded = decodeFunctionData({ abi: PATH_QUOTER_ABI, data: tx.data as Hex });detail.method = decoded.functionName;
        if (decoded.functionName === 'quoteRoutesExactInput' || decoded.functionName === 'quoteRoutesExactOutput') {
          const batch = decodeFunctionResult({ abi: PATH_QUOTER_ABI, functionName: decoded.functionName, data: result });
          detail.routes = decoded.args[0].routes.length;detail.routeGas = decoded.args[2];
          detail.batch = { evaluated: batch.evaluated, done: batch.done, retry: batch.retryRequired, gasUsed: batch.gasUsed,
            status: batch.result.status, output: batch.result.quote.amountOut, failures: batch.result.failures };
          if (batch.retryRequired) detail.pendingRoute = decoded.args[0].routes[Number(batch.evaluated)];
        }
      }
    } catch { /* Diagnostics cannot change an otherwise successful RPC. */ }
    return result;
  } finally {
 calls.push({ to: tx.to, selector: String(tx.data).slice(0, 10), startedMs: start - auditStarted,
    requestBytes: (String(tx.data).length - 2) / 2, responseBytes: bytes, ms: Date.now() - start, ...detail });
}
};
  state.rpc = { call: async (input) => ({ data: await call({ to: input.to, data: input.data, from: input.account ?? USER, value: toHex(input.value ?? 0n), gas: toHex(input.gas ?? 45000000n) },
    backendService ? input.blockNumber === undefined ? 'latest' : toHex(input.blockNumber) : block) }),
    readContract: async (input:{ address: Address;functionName: 'allowance';args: readonly[Address, Address] }) => decodeFunctionResult({ abi: erc20Abi, functionName: input.functionName, data: await call({ to: input.address, data: encodeFunctionData({ ...input, abi: erc20Abi }) }) }) } as AggregatorRpc;
});
afterAll(async () => { await fs.mkdir('.tmp/bsc-swap', { recursive: true });await fs.writeFile(`.tmp/bsc-swap/${process.env.BSC_TEST_REPORT ?? 'frontend'}${deployed ? '-deployed' : ''}.json`, JSON.stringify({ block, deployed, report, calls }, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2)); });
// Fixed native/curve routes need no third-party pools. Exercise the same staged contract with an empty, settled source result.
const service:PoolSourceService = { subscribe(request, listener) {
 let active = true;queueMicrotask(() => {
 if (active)listener({ type: request.type, chainId: 56, requestKey: 'local-fixed', collectionId: 1,
  status: 'empty', dispatchReason: 'settled', pools: [], unresolved: [], candidateVersion: 'empty', settled: true, coverage: 'complete', sources: [] });
});return () => { active = false; };
} };

// Optional real-source diagnostics. Select by test name so normal acceptance samples stay independent.
test.runIf(!!process.env.BSC_TEST_SAMPLES)('sample quote and price audit', async () => {
  // Exercise the configured public proxy from Node with the development origin it permits.
  // This option is diagnostic only; it does not change product transport or RPC traffic.
  const originalFetch = globalThis.fetch;
  const sourceHttp: { path: string; started: number; headersMs: number; status?: number; error?: string;
    candidateRequest?: Pick<import('../../../../src/ecosystems/evm/domains/swap-aggregator/layered-types').CandidateStreamRequest, 'chainId' | 'tokenIn' | 'tokenOut' | 'first' | 'last' | 'knownPools'> }[] = [];
  const serviceEvents: unknown[][] = [];
  const measuredFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (process.env.BSC_TEST_SOURCE_TIMELINE !== '1' || url.href === new URL(RPC).href) return originalFetch(input, init);
    const entry = { path: url.origin + url.pathname, started: Date.now(), headersMs: 0 } as typeof sourceHttp[number];
    sourceHttp.push(entry);
    if (backendService && url.href === backendService.endpoint) {
      const { chainId, tokenIn, tokenOut, first, last, knownPools } = parseCandidates(String(init?.body)) as import('../../../../src/ecosystems/evm/domains/swap-aggregator/layered-types').CandidateStreamRequest;
      entry.candidateRequest = { chainId, tokenIn, tokenOut, first, last, knownPools };
    }
    try {
      const requestInit = backendService && url.href === backendService.endpoint ? { ...init, headers: {
        ...Object.fromEntries(new Headers(init?.headers)), Origin: 'http://localhost:3000', 'User-Agent': 'MuskSwap-ReadOnly-Audit',
      } } : init;
      const response = await originalFetch(input, requestInit);entry.status = response.status;
      if (backendService && url.href === backendService.endpoint && response.ok) {
        const events: unknown[] = [];serviceEvents.push(events);
        void (async () => {
          const reader = response.clone().body!.getReader(), decoder = new TextDecoder();let pending = '';
          for (;;) {
            const { value, done } = await reader.read();pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
            const lines = pending.split('\n');pending = lines.pop()!;
            for (const line of lines) if (line.trim()) events.push({ ...parseCandidates(line) as object, auditReceivedMs: Date.now() - auditStarted });
            if (done) { if (pending.trim()) events.push({ ...parseCandidates(pending) as object, auditReceivedMs: Date.now() - auditStarted });break; }
          }
        })().catch(() => events.push({ type: 'test-stream-read-failed' }));
      }
      return response;
    } catch (error) { entry.error = error instanceof Error ? error.name : 'FETCH_ERROR';throw error; } finally { entry.headersMs = Date.now() - entry.started; }
  };
  if (process.env.BSC_TEST_PROXY === '1') vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (process.env.BSC_TEST_DIRECT_DEX === '1' && new URL(url).hostname === 'api.dexscreener.com') return measuredFetch(input, init);
    const target = marketSourceOptions(url).proxyUrl ?? url;
    if (new URL(target).hostname !== 'api.muskswap.club') return measuredFetch(input, init);
    const headers = new Headers(init?.headers);
    headers.set('Origin', 'http://localhost:3000');headers.set('User-Agent', 'MuskSwap-ReadOnly-Audit');
    return measuredFetch(target, { ...init, headers });
  });
  else if (process.env.BSC_TEST_SOURCE_TIMELINE === '1') vi.stubGlobal('fetch', measuredFetch);
  try {
  const specs = JSON.parse(await fs.readFile(process.env.BSC_TEST_SAMPLES!, 'utf8')) as { token: Address; amount: string; direction?: 'buy' | 'sell'; baseToken?: Address; quoteSide?: 'exactIn' | 'exactOut'; v2Routing?: import('../../../../src/ecosystems/evm/domains/trading/types').Token['v2Routing'] }[];
  expect(specs.length).toBeLessThanOrEqual(16);
  const profile = bscSourceProfile();
  const sourceReport = process.env.BSC_TEST_SOURCE_REPORT
    ? JSON.parse(await fs.readFile(process.env.BSC_TEST_SOURCE_REPORT, 'utf8')) as { report: { sample: { token: string }; events: PoolSourceEvent[];
      sourceTiming?: { ms: number }[]; sourceTimeline?: { ms: number; event: PoolSourceEvent }[]; totalQuoteMs?: number }[] } : undefined;
  const replayStarts = new Map<string, number>();
  const replayPool = (p: SourcePool): SourcePool => ({ ...p, observations: p.observations.map((o) => {
    const elapsed = Date.now() - o.fetchedAt;
    return { ...o, fetchedAt: o.fetchedAt + elapsed, ...(o.updatedAt === undefined ? {} : { updatedAt: o.updatedAt + elapsed }) };
  }) });
  const baseService:PoolSourceService = sourceReport ? { subscribe(request, listener) {
    const row = sourceReport.report.find((row) => [request.tokenIn.toLowerCase(), request.tokenOut.toLowerCase()].includes(row.sample.token.toLowerCase()));
    if (row && process.env.BSC_TEST_REPLAY_TIMING === '1') {
      const started = replayStarts.get(row.sample.token) ?? Date.now();replayStarts.set(row.sample.token, started);
      let timeline = (row.sourceTimeline?.length ? row.sourceTimeline : row.events.map((event, i) => ({ event, ms: row.sourceTiming?.[i].ms ?? 0 })))
        .filter((r) => r.ms <= (row.totalQuoteMs ?? Infinity));
      const batchMs = Number(process.env.BSC_TEST_SOURCE_BATCH_MS ?? 0);
      if (batchMs > 0) {
        const fullAt = timeline.find((r) => r.event.type === 'full')!.ms;
        // Replay-only coalescing: retain the latest cumulative snapshot in each
        // window. Full is never delayed or reduced to an earlier partial graph.
        const windows = new Map<number, typeof timeline[number]>();
        for (const item of timeline) if (item.event.type === 'light') {
          const ms = Math.ceil(item.ms / batchMs) * batchMs;
          if (ms < fullAt) windows.set(ms, { ...item, ms });
        }
        timeline = [...windows.values(), ...timeline.filter((r) => r.event.type === 'full')];
      }
      const after = request.afterVersion === undefined ? -1 : timeline.findIndex((r) => r.event.candidateVersion === request.afterVersion);
      const candidates = timeline.filter((r, i) => i > after && (request.type === 'full' ? r.event.type === 'full'
        : r.event.type === 'light' && r.event.candidateVersion !== request.afterVersion));
      const now = Date.now() - started;
      const next = candidates.filter((r) => r.ms <= now).at(-1) ?? candidates[0] ?? timeline.find((r) => r.event.type === 'full');
      if (!next) throw new Error('AUDIT_SOURCE_TIMELINE_MISSING');
      const timer = setTimeout(() => listener({ ...next.event, type: request.type,
        pools: next.event.pools.map(replayPool), unresolved: next.event.unresolved.map(replayPool) }), Math.max(0, next.ms - now));
      return () => clearTimeout(timer);
    }
    const event = row?.events.findLast((event) => event.type === request.type) ?? row?.events.at(-1);
    if (!event) throw new Error('AUDIT_SOURCE_SAMPLE_MISSING');
    // A replay supplies the same metadata as a newly delivered fixture. The
    // report labels its provenance; all prices/quotes still read the test block.
    let active = true;queueMicrotask(() => {
 if (active) listener({ ...event, type: request.type,
      pools: event.pools.map(replayPool), unresolved: event.unresolved.map(replayPool) });
});
    return () => { active = false; };
  } } : createPoolSourceService(() => profile);
  const market = getMarketClient(56)!;
  const performanceOnly = process.env.BSC_TEST_PERFORMANCE === '1';
  const compareBudgets = process.env.BSC_TEST_COMPARE_BUDGETS === '1';
  let searchDetails: unknown[] | undefined;
  let discoveryDetails: unknown[] | undefined;
  const realDiscover = AggregatorClient.prototype.discover;
  const discoverySpy = process.env.BSC_TEST_CANDIDATES === '1' ? vi.spyOn(AggregatorClient.prototype, 'discover').mockImplementation(async function(this: AggregatorClient, ...args) {
    const [request, constraints] = args;
    const detail: Record<string, unknown> = { request, knownAddressPools: constraints?.knownAddressPools, knownV4Pools: constraints?.knownV4Pools,
      pairs: constraints?.pairCurrencies ? request.intermediates.map((token) => ({ token, neighbours: constraints.pairCurrencies!(token) })) : undefined };
    discoveryDetails?.push(detail);
    try {
      const result = await realDiscover.apply(this, args);detail.result = result;return result;
    } catch (error) { detail.error = String(error);throw error; } finally {
      // Keep the read graph even when no complete route exists: the product
      // correctly returns no candidate pools after its connectivity check.
      detail.reads = [...constraints?.poolReads?.values() ?? []];
    }
  }) : undefined;
  const realSearch = AggregatorClient.prototype.search;
  let latestSearch: { client: AggregatorClient; args: Parameters<AggregatorClient['search']> } | undefined;
  const searchSpy = compareBudgets || process.env.BSC_TEST_CANDIDATES === '1' ? vi.spyOn(AggregatorClient.prototype, 'search').mockImplementation(async function(this: AggregatorClient, ...args) {
    if (!('kind' in args[0])) latestSearch = { client: this, args };
    const startedMs = Date.now() - auditStarted;
    const selection = args[0];
    const detail = { startedMs, selection, result: undefined as unknown, ms: 0 };searchDetails?.push(detail);
    try { const result = await realSearch.apply(this, args);detail.result = result;return result; } finally { detail.ms = Date.now() - auditStarted - startedMs; }
  }) : undefined;
  for (const sample of specs) {
    if (backendService) block = await rpc('eth_blockNumber', []); // Test snapshot only; not a frontend request.
    expect(sample.token).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(sample.amount).toMatch(/^\d+(\.\d+)?$/);
    // Optional EO samples describe a receive amount and are quote diagnostics;
    // the historical tax/transaction matrix below remains an EI-only audit.
    if (sample.quoteSide === 'exactOut') { expect(performanceOnly).toBe(true);expect(process.env.BSC_TEST_EXECUTE_QUOTES).not.toBe('1'); }
    const decimals = Number(decodeFunctionResult({ abi: erc20Abi, functionName: 'decimals', data: await rpc('eth_call', [
      { to: sample.token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'decimals' }) }, block]) }));
    const baseAddress = sample.baseToken?.toLowerCase() as Address ?? CHAIN.usdg as Address;
    expect(baseAddress).toMatch(/^0x[0-9a-fA-F]{40}$/);
    const baseDecimals = baseAddress === CHAIN.usdg || baseAddress === ZERO ? 18 : Number(decodeFunctionResult({ abi: erc20Abi, functionName: 'decimals',
      data: await rpc('eth_call', [{ to: baseAddress, data: encodeFunctionData({ abi: erc20Abi, functionName: 'decimals' }) }, block]) }));
    const stableToken = { chainId: 56, address: baseAddress, decimals: baseDecimals, symbol: baseAddress === CHAIN.usdg ? 'USDT' : 'BASE' };
    const sampleToken = { chainId: 56, address: sample.token.toLowerCase() as Address, decimals, symbol: 'SAMPLE', v2Routing: sample.v2Routing };
    const [inputToken, outputToken] = sample.direction === 'sell' ? [sampleToken, stableToken] : [stableToken, sampleToken];
    const events: PoolSourceEvent[] = [], stages: unknown[] = [], sourceTiming: unknown[] = [], sourceGraphs: unknown[] = [];
    const sourceTimeline: { ms: number; event: PoolSourceEvent }[] = [];
    const timelineStops: (() => void)[] = [];let observing = false;
    const started = Date.now(), callsBefore = calls.length;
    const httpBefore = sourceHttp.length;
    const serviceBefore = serviceEvents.length;
    if (sourceReport) replayStarts.set(sample.token, started);
    const actualService: PoolSourceService = { subscribe(request, listener) {
      if (process.env.BSC_TEST_SOURCE_TIMELINE === '1' && !observing) {
        observing = true;
        // Observe the same collection without new HTTP requests, including updates
        // the current BSC consumer defers until full. This is diagnostic only.
        const observe = (event: PoolSourceEvent) => {
          sourceTimeline.push({ ms: Date.now() - started, event });
          if (!event.settled) timelineStops.push(baseService.subscribe({ ...request, type: 'light', afterVersion: event.candidateVersion }, observe));
        };
        timelineStops.push(baseService.subscribe({ ...request, type: 'light' }, observe));
      }
 return baseService.subscribe(request, (event) => {
      if (process.env.BSC_TEST_SOURCE_TIMELINE === '1' && event.type === 'full') {
        sourceTimeline.push({ ms: Date.now() - started, event });timelineStops.forEach((stop) => stop());
      }
      sourceTiming.push({ type: event.type, ms: Date.now() - started, pools: event.pools.length, reason: event.dispatchReason });
      if (process.env.BSC_TEST_CANDIDATES === '1') sourceGraphs.push({ type: event.type,
        ...selectSourceGraph(request, profile, mergePools([event.pools, event.unresolved]), undefined, event.pairs) });
      events.push(event);listener(event);
    });
} };
    const source = createAggregatorModeQuoteSource([{ chainId: 56, policy: BSC_DISCOVERY_POLICY, sourceProfile: bscSourceProfile, candidateService: backendService,
      fastRoutes: process.env.BSC_TEST_LEGACY_FAST_ROUTES === '1' ? bscLegacyFastRoutes : undefined }], actualService);
    const record: Record<string, unknown> = { sample, decimals, sourceReport: process.env.BSC_TEST_SOURCE_REPORT, events, stages, sourceTiming, sourceGraphs, sourceTimeline,
      replayTiming: process.env.BSC_TEST_REPLAY_TIMING === '1',
      startedMs: started - auditStarted };report.push(record);
    searchDetails = process.env.BSC_TEST_CANDIDATES === '1' ? [] : undefined;
    if (searchDetails) record.searches = searchDetails;
    discoveryDetails = process.env.BSC_TEST_CANDIDATES === '1' ? [] : undefined;
    if (discoveryDetails) record.discoveries = discoveryDetails;
    try {
      const context: QuoteRequestContext = { chainId: 56, inputToken, outputToken, payAmount: sample.quoteSide === 'exactOut' ? '' : sample.amount,
        receiveAmount: sample.quoteSide === 'exactOut' ? sample.amount : '', quoteSide: sample.quoteSide ?? 'exactIn',
        slippageBps: 100, feeMode: 'FROM_INPUT', ...(process.env.BSC_TEST_EXECUTE_QUOTES === '1' ? { account: USER } : {}) };
      const quote = await source.quote(context, { requestKey: `audit-${outputToken.address}`, onProgress: (q) => {
        record.firstQuoteMs ??= Date.now() - started;
        const raw = q.raw as RawAggregatorQuote;stages.push({ ms: Date.now() - started, output: raw.quote.amountOut, plan: raw.quote.plan, route: q.preview?.route });
      } });
      record.totalQuoteMs = Date.now() - started;record.firstQuoteMs ??= record.totalQuoteMs;
      record.sourceHttp = sourceHttp.slice(httpBefore).map(({ started: requestStarted, ...request }) => ({ ...request, startedMs: requestStarted - started }));
      record.quoteRpc = calls.slice(callsBefore);
      const raw = quote.raw as RawAggregatorQuote;
      record.quote = { input: raw.quote.amountIn, output: raw.quote.amountOut, plan: raw.quote.plan, route: quote.preview?.route,
        evaluationComplete: raw.evaluationComplete, prunedByK: raw.prunedByK, liquidityFiltered: raw.liquidityFiltered, depthFiltered: raw.depthFiltered };
      if (backendService) {
        record.serviceEvents = serviceEvents.slice(serviceBefore);
        // Source failures are reported separately; every accepted group must finish comparison.
        const batches = (record.quoteRpc as { method?: string; batch?: { complete: boolean } }[]).filter((c) => c.method === 'quote');
        expect(batches.length).toBeGreaterThan(0);expect(batches.at(-1)?.batch?.complete).toBe(true);
        for (const search of searchDetails ?? []) {
          const item = search as { selection: { kind?: string }; result?: { evaluationComplete: boolean } };
          if (item.selection.kind === 'layered')expect(item.result?.evaluationComplete).toBe(true);
        }
        expect(events).toHaveLength(0);
        expect((record.sourceHttp as { path: string }[]).filter((r) => r.path.endsWith('/v2/candidates'))).toHaveLength(1);
      }
      if (process.env.BSC_TEST_EXECUTE_QUOTES === '1') {
        const funded = await aliasFundingOverrides(rpc, block, USER, state.deployment!.contracts.SwapExecutor, inputToken.address, raw.quote.amountIn * 2n);
        const data = await rpc('eth_call', [{ from: USER, to: state.deployment!.contracts.SwapExecutor, gas: toHex(45_000_000n),
          data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: 'swapExactInput', args: [{ tokenIn: inputToken.address,
            tokenOut: outputToken.address, recipient: USER, amount: raw.quote.amountIn, limit: raw.quote.amountOut, plan: raw.quote.plan }] }) }, block,
          { ...(overrides as object), ...funded }]);
        record.execution = decodeFunctionResult({ abi: EXECUTOR_ABI, functionName: 'swapExactInput', data });
        expect((record.execution as { amountOutReceived: bigint }).amountOutReceived).toBe(raw.quote.amountOut);
        const target = raw.quote.amountOut / 2n;
        const client = new AggregatorClient(state.deployment!, state.rpc!);
        const eoQuote = await client.requote(raw.quote.plan, target, true, { account: USER,
          context: { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
        const maximum = eoQuote.amountIn * 110n / 100n;
        const eoData = await rpc('eth_call', [{ from: USER, to: state.deployment!.contracts.SwapExecutor, gas: toHex(45_000_000n),
          data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: 'swapExactOutput', args: [{ tokenIn: inputToken.address,
            tokenOut: outputToken.address, recipient: USER, amount: target, limit: maximum, plan: eoQuote.plan }] }) }, block,
          { ...(overrides as object), ...await aliasFundingOverrides(rpc, block, USER, state.deployment!.contracts.SwapExecutor, inputToken.address, maximum * 2n) }]);
        const eoExecution = decodeFunctionResult({ abi: EXECUTOR_ABI, functionName: 'swapExactOutput', data: eoData });
        expect(eoExecution.amountOutReceived).toBeGreaterThanOrEqual(target);expect(eoExecution.amountInSpent).toBeLessThanOrEqual(maximum);
        record.exactOutput = { target, quote: eoQuote, execution: eoExecution };
      }
      if (compareBudgets && latestSearch) {
        const { client, args: [selection, amount, eo, preparation] } = latestSearch;
        const budgets: unknown[] = [];record.budgets = budgets;
        for (const policy of ['maximum', 'legacy', 'scheduled'] as const) {
          const start = Date.now(), before = calls.length;
          if (policy === 'scheduled') {
            const result = await realSearch.call(client, selection, amount, eo, preparation);
            budgets.push({ policy, ms: Date.now() - start, result, rpc: calls.slice(before) });continue;
          }
          let cursor: Hex = '0x', gas = policy === 'maximum' ? 32_000_000n : 4_000_000n;
          let winner: RawAggregatorQuote['quote'] | undefined;
          for (let page = 0; page < 32; page++) {
            const batch = await client.searchBatch(selection, amount, eo, preparation, cursor, (1n << 256n) - 1n, gas);
            if (batch.result.status === 0 && (!winner || betterRouteQuote(batch.result.quote, winner, eo))) winner = batch.result.quote;
            cursor = batch.cursor;
            const stalled = batch.retryRequired || (!batch.done && batch.evaluated === 0n);
            if (batch.done || stalled && gas === 32_000_000n) {
              budgets.push({ policy, ms: Date.now() - start, complete: batch.done, output: winner?.amountOut, rpc: calls.slice(before) });break;
            }
            if (stalled) gas *= 2n;
          }
        }
      }
      if (performanceOnly) {
        const warm: unknown[] = [];record.warm = warm;
        for (const delta of process.env.BSC_TEST_COLD_ONLY === '1' ? [] : [0n, 1n, 2n]) {
          const editedToken = context.quoteSide === 'exactOut' ? outputToken : inputToken;
          const amount = parseUnits(sample.amount, editedToken.decimals) * (100n + delta) / 100n;
          const start = Date.now(), before = calls.length, httpBefore = sourceHttp.length;let firstMs: number | undefined;
          const edited = context.quoteSide === 'exactOut' ? { receiveAmount: formatUnits(amount, editedToken.decimals) } : { payAmount: formatUnits(amount, editedToken.decimals) };
          const result = await source.quote({ ...context, ...edited }, { requestKey: `warm-${outputToken.address}-${delta}`,
            onProgress: () => { firstMs ??= Date.now() - start; } });
          warm.push({ deltaPercent: delta, ms: Date.now() - start, firstMs: firstMs ?? Date.now() - start,
            output: result.outputAmount, rpc: calls.slice(before), sourceRequests: sourceHttp.length - httpBefore });
        }
        // Contract-only baseline from the retained Unified profile. This does
        // not claim to measure the production website's UI or selected RPC.
        if (process.env.BSC_TEST_COMPARE_LEGACY === '1' && context.quoteSide === 'exactIn') {
          const legacy: unknown[] = [];record.legacy = legacy;
          for (let run = 0; run < 3; run++) {
            const start = Date.now();
            try {
              const data = encodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, functionName: 'quoteBestExactInputV7',
                args: [{ tokenIn: inputToken.address, tokenOut: outputToken.address, amountIn: parseUnits(sample.amount, inputToken.decimals), slippageBps: 100 }] });
              const result = await rpc('eth_call', [{ to: BSC_UNIFIED_V7_PROFILE.quoteFacade, data, gas: toHex(BSC_UNIFIED_V7_PROFILE.quoteCallGas) }, block]);
              const [ok, plan, reason] = decodeFunctionResult({ abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, functionName: 'quoteBestExactInputV7', data: result }) as readonly [boolean, { expectedUserAmountOut: bigint }, Hex];
              legacy.push({ run, ms: Date.now() - start, ok, output: plan.expectedUserAmountOut, reason });
            } catch (error) { legacy.push({ run, ms: Date.now() - start, error: String(error) }); }
          }
        }
        continue;
      }
      record.prices = await getTokenPrices(56, [inputToken, outputToken], { quoteResult: quote });
      record.classification = market.peek(outputToken.address);
      const pricePaths = [inputToken, outputToken].map((t) => ({ token: t.address,
        path: quotePricePath(quotedPriceLegs(raw), t.address, market.config.priceBases, market.config.priceSources.wrappedNative,
          (from) => pricePath(pricePoolScope(state.deployment!), from, market.config.priceBases, market.config.priceSources.wrappedNative)) }));
      record.pricePaths = pricePaths;
      const oracles = await market.prices(market.config.priceSources.anchors.map((anchor) => anchor.token));record.oracle = oracles;
      if (process.env.BSC_TEST_PRICES_ONLY === '1') {
        expect((record.prices as Record<string, number>)[outputToken.address]).toBeGreaterThan(0);
        const manual:Record<string, number> = {};record.reservePrices = manual;
        const reserveAbi = parseAbi(['function getReserves() view returns (uint112,uint112,uint32)']);
        for (const { token, path } of pricePaths) if (path?.length && path.every((pool) => pool.protocol === 1)) {
          let here = token.toLowerCase(), value = 1;
          for (const pool of path) {
            const [reserves, decimals0, decimals1] = await Promise.all([
              rpc('eth_call', [{ to: pool.pool, data: encodeFunctionData({ abi: reserveAbi, functionName: 'getReserves' }) }, block])
                .then((data) => decodeFunctionResult({ abi: reserveAbi, functionName: 'getReserves', data })),
              ...[pool.key.currency0, pool.key.currency1].map((to) => rpc('eth_call', [{ to, data: encodeFunctionData({ abi: erc20Abi, functionName: 'decimals' }) }, block])
                .then((data) => Number(decodeFunctionResult({ abi: erc20Abi, functionName: 'decimals', data })))),
            ]);
            const zero = here === pool.key.currency0.toLowerCase();
            value *= zero ? Number(reserves[1]) / Number(reserves[0]) * 10 ** (decimals0 - decimals1)
              : Number(reserves[0]) / Number(reserves[1]) * 10 ** (decimals1 - decimals0);
            here = (zero ? pool.key.currency1 : pool.key.currency0).toLowerCase();
          }
          const anchor = oracles.find((p) => p.token.toLowerCase() === here && p.usdValid)!;
          manual[token] = value * Number(anchor.usdPrice.mantissa) * 10 ** anchor.usdPrice.exponent10;
          expect(Math.abs(manual[token] / (record.prices as Record<string, number>)[token] - 1)).toBeLessThan(1e-10);
        }
        console.log(JSON.stringify({ token: outputToken.address, prices: record.prices, paths: record.pricePaths }));continue;
      }
      const selectedRoutes: unknown[] = [], selector = createAmountRouteSelector(BSC_AGGREGATOR_PROFILE.v2FeePips);
      record.selectedRoutes = selectedRoutes;
      const client = new AggregatorClient(state.deployment!, state.rpc!, (...args) => {
        const selection = selector(...args);selectedRoutes.push(selection);return selection;
      });
      const request = createDiscoveryRequest(56, inputToken.address, outputToken.address), options = { current: () => true };
      const candidates = await createSourceDiscovery(BSC_DISCOVERY_POLICY)(request, client, options, profile, makeSourceRequest(request, 56, options), events.at(-1));
      record.candidates = candidates;
      record.fullComparison = await client.search(selectAmountAwareCandidates(candidates), parseUnits(sample.amount, inputToken.decimals), false,
        { context: { recipient: state.deployment!.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
      const comparisons: unknown[] = [];record.comparisons = comparisons;
      for (const pool of candidates.pools.filter((p) => [p.key.currency0.toLowerCase(), p.key.currency1.toLowerCase()].includes(outputToken.address))) {
        const other = pool.key.currency0.toLowerCase() === outputToken.address ? pool.key.currency1 : pool.key.currency0;
        try {
          const selected = selectAmountAwareCandidates({ ...candidates, currencyPaths: undefined,
            last: { ...EMPTY_BOUNDARY, enabled: true, tokenIn: other, tokenOut: outputToken.address, pool } }, 1);
          const fixed = await client.search(selected, parseUnits(sample.amount, inputToken.decimals), false,
            { context: { recipient: state.deployment!.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
          comparisons.push({ pool, result: fixed });
        } catch (error) { comparisons.push({ pool, error: String(error) }); }
      }
      console.log(JSON.stringify({ token: outputToken.address, output: raw.quote.amountOut.toString(), prices: record.prices,
        candidates: candidates.pools.length, comparisons: comparisons.length }));
    } catch (error) {
      record.error = String(error);
      record.cause = error instanceof Error && error.cause instanceof Error ? { message: error.cause.message, stack: error.cause.stack } : undefined;
      record.classification = market.peek(sampleToken.address);
      record.quoteRpc = calls.slice(callsBefore);
      console.log(JSON.stringify({ token: outputToken.address, error: record.error }));
    } finally {
      record.totalQuoteMs ??= Date.now() - started;
      record.sourceHttp ??= sourceHttp.slice(httpBefore).map(({ started: requestStarted, ...request }) => ({ ...request, startedMs: requestStarted - started }));
      record.serviceEvents ??= serviceEvents.slice(serviceBefore);
      timelineStops.forEach((stop) => stop());
    }
  }
  searchSpy?.mockRestore();
  discoverySpy?.mockRestore();
  if (process.env.BSC_TEST_PRICES_ONLY === '1' || process.env.BSC_TEST_REQUIRE_QUOTES === '1') expect(report.every((row) => !(row as { error?: unknown }).error)).toBe(true);
  } finally { vi.restoreAllMocks();vi.unstubAllGlobals(); }
}, 600000);
test.runIf(process.env.BSC_TEST_GENIUS === '1')('Genius selection and mode quote reuse curve boundaries and graduated Infinity pools', async () => {
  const market = getMarketClient(56)!;
  const source = createAggregatorModeQuoteSource([{ chainId: 56, policy: BSC_DISCOVERY_POLICY, sourceProfile: bscSourceProfile }], service);
  for (const address of GENIUS_SAMPLES as Address[]) {
    block = toHex(BigInt(await rpc('eth_blockNumber', [])) - 5n);
    const [cls] = await market.classify([address]);
    expect(cls.readStatus).toBe(1);expect([1, 3]).toContain(cls.launchStage);
    const token = { chainId: 56, address, symbol: 'Genius sample', decimals: 18 };
    const funding = { chainId: 56, address: cls.quoteToken, symbol: 'Funding', decimals: 18 };
    const info = await market.inspect([cls], USER);
    const details = mapMarketDetails(info, [token, funding], market.revision, new Map([[address, 18], [funding.address, 18]]));
    expect(details.details).toHaveLength(cls.launchStage === 1 ? 1 : 0);
    const prices = await market.prices([address]);expect(prices[0].quoteValid).toBe(true);
    for (const quoteSide of ['exactIn', 'exactOut'] as const) {
      const q = await source.quote({ chainId: 56, account: USER, inputToken: funding, outputToken: token,
        quoteSide, payAmount: quoteSide === 'exactIn' ? '0.01' : '', receiveAmount: quoteSide === 'exactOut' ? '1' : '', slippageBps: 100, feeMode: 'FROM_INPUT' }, { requestKey: `genius-${address}-${quoteSide}` });
      const raw = q.raw as RawAggregatorQuote;
      expect(q.presentation?.market).toBe(cls.launchStage === 1 ? 'internal' : 'ordinary');
      expect(q.preview?.route?.legs.at(-1)?.protocolLabel).toContain('Genius.fun');
      expect(q.preview?.route?.legs.at(-1)?.protocolIconSrc).toBe('/assets/pools/geniusfun.webp');
      expect(raw.quote.amountOut).toBeGreaterThan(0n);
      expect(aggregatorSwapTx(raw).to).toBe(state.deployment!.contracts.SwapExecutor);
      report.push({ name: 'Genius', address, stage: cls.launchStage, quoteSide, output: raw.quote.amountOut, price: prices[0] });
    }
    if (cls.launchStage === 1) {
      const q = await source.quote({ chainId: 56, account: USER, inputToken: { chainId: 56, address: ZERO, symbol: 'BNB', decimals: 18 }, outputToken: token,
        quoteSide: 'exactIn', payAmount: '0.00001', receiveAmount: '', slippageBps: 100, feeMode: 'FROM_INPUT' }, { requestKey: `genius-bridge-${address}` });
      const raw = q.raw as RawAggregatorQuote;
      expect(q.routeTokens?.map((t) => t.toLowerCase())).toContain(funding.address.toLowerCase());
      expect(q.preview?.route?.legs.at(-1)?.protocolLabel).toBe('Genius.fun');
      const measured = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: raw.request.limit });
      expect(measured.actualOutput).toBeGreaterThan(0n);
      report.push({ name: 'Genius-BNB-bridge', address, amount: raw.quote.amountOut, tax: measured });
    }
  }
}, 600000);

test('all BSC internal markets use the existing selection, detail, price, EI/EO and submit contracts', async () => {
  const market = getMarketClient(56)!;
  const source = createAggregatorModeQuoteSource([{ chainId: 56, policy: BSC_DISCOVERY_POLICY, sourceProfile: bscSourceProfile }], service);
  for (const [name, address] of samples) {
    const [native, cls] = await market.classify([ZERO, address]);
    report.push({ native, cls });expect(native.readStatus).toBe(0);expect(cls.launchStage).toBe(1);expect(cls.canBuy && cls.canSell).toBe(true);
    const details = await market.inspect([cls], USER), token = { chainId: 56, address, symbol: name, decimals: 18 };
    const projection = mapMarketDetails(details, [token], market.revision, new Map([[ZERO, 18], [address, 18]]));
    expect(projection.details).toHaveLength(1);
    const prices = await market.prices([address]);expect(prices[0].usdValid).toBe(true);expect(prices[0].usdPrice.mantissa).toBeGreaterThan(0n);
    const boundary = marketBoundary(cls, true, state.market!)!;expect(boundary.internalMarket).toBe(true);
    for (const quoteSide of ['exactIn', 'exactOut'] as const) {
      const context:QuoteRequestContext = { chainId: 56, account: USER, inputToken: { chainId: 56, address: ZERO, symbol: 'BNB', decimals: 18 }, outputToken: token,
        quoteSide, payAmount: quoteSide === 'exactIn' ? '0.0001' : '', receiveAmount: quoteSide === 'exactOut' ? '1' : '', slippageBps: 100, feeMode: 'FROM_INPUT' };
      const before = calls.length, quote = await source.quote(context, { requestKey: `${name}-${quoteSide}` }), raw = quote.raw as RawAggregatorQuote;
      expect(quote.presentation?.market).toBe('internal');expect(quote.preview?.route?.legs.at(-1)?.protocolLabel).toBe(name);
      expect(quote.presentation?.recipientPolicy).toBe(cls.supportsRecipient ? 'custom' : 'payer');
      expect(raw.quote.amountOut).toBeGreaterThan(0n);
      const tax = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: raw.request.limit });expect(tax.actualOutput).toBeGreaterThan(0n);
      const final = await buildAggregatorFinalQuote({ chainId: 56, inputToken: context.inputToken, outputToken: token, account: USER, quote, approvalMode: 'exact', publicClient: state.rpc } as Parameters<typeof buildAggregatorFinalQuote>[0]);
      expect(final.needApprove).toBe(false);expect(aggregatorSwapTx(raw).to).toBe(state.deployment!.contracts.SwapExecutor);
      const cached = await source.quote({ ...context, payAmount: quoteSide === 'exactIn' ? '0.0002' : '', receiveAmount: quoteSide === 'exactOut' ? '2' : '' }, { requestKey: `${name}-cached`, firstOnly: true });
      expect(BigInt(cached.outputAmount!)).toBeGreaterThan(0n);
      const pathTax = quoteSide === 'exactIn' ? await probeAggregatorPathTax(raw, new AbortController().signal) : undefined;
      expect(quoteSide === 'exactOut' || pathTax !== undefined).toBe(true);
      report.push({ name, quoteSide, price: prices[0], input: quote.inputAmount, output: quote.outputAmount, requests: calls.length - before, tax, pathTax });
    }
    const sell = await source.quote({ chainId: 56, account: USER, inputToken: token, outputToken: { chainId: 56, address: ZERO, symbol: 'BNB', decimals: 18 },
      quoteSide: 'exactIn', payAmount: '1', receiveAmount: '', slippageBps: 100, feeMode: 'FROM_INPUT' }, { requestKey: `${name}-sell` });
    expect(sell.presentation?.approvalSpender.toLowerCase()).toBe((name === 'FourMeme' ? cls.marketRef.market : state.deployment!.contracts.SwapExecutor).toLowerCase());
  }
});
test('child/parent V2 routes use shared dynamic tax for EI and EO', async () => {
  const source = createAggregatorModeQuoteSource([{ chainId: 56, policy: BSC_DISCOVERY_POLICY, sourceProfile: bscSourceProfile }], service);
  const token = { chainId: 56, address: '0xabe8f9d58a1a84a11b7e8b2c61f08458586b3a72' as Address, symbol: 'Child', decimals: 18,
    v2Routing: { routerAddress: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4' as Address, additionalBaseAddresses: ['0x671ecbcb89ee3f85e2199294e723d309d98c4444' as Address] } };
  for (const quoteSide of ['exactIn', 'exactOut'] as const) {
    const quote = await source.quote({ chainId: 56, account: USER, inputToken: { chainId: 56, address: ZERO, symbol: 'BNB', decimals: 18 }, outputToken: token,
      quoteSide, payAmount: quoteSide === 'exactIn' ? '0.0001' : '', receiveAmount: quoteSide === 'exactOut' ? '100' : '', slippageBps: 100, feeMode: 'FROM_INPUT' }, { requestKey: `child-${quoteSide}` });
    const raw = quote.raw as RawAggregatorQuote;
    expect(quote.routeTokens?.map((t) => t.toLowerCase())).toContain(token.v2Routing.additionalBaseAddresses[0]);
    // Diagnostic simulations use a broad ceiling; the signed request retains its user ceiling.
    const tax = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: quoteSide === 'exactIn' ? 1n : raw.quote.amountIn * 2n });
    expect(tax.actualOutput).toBeGreaterThan(0n);
    if (quoteSide === 'exactIn')expect(tax.outputDeductionBps).toBeGreaterThan(0);
    else expect(tax.actualOutput).toBeGreaterThanOrEqual(raw.request.amount);
    report.push({ name: 'child-parent', quoteSide, input: quote.inputAmount, output: quote.outputAmount, tax });
  }
});
test.runIf(process.env.BSC_TEST_CHILD_INVARIANT === '1')('child transfer invariant audit quotes, prices and executes the direct parent edge', async () => {
  const source = createAggregatorModeQuoteSource([{ chainId: 56, policy: BSC_DISCOVERY_POLICY, sourceProfile: bscSourceProfile }], service);
  const parent = { chainId: 56, address: '0x671ecbcb89ee3f85e2199294e723d309d98c4444' as Address, symbol: 'Parent', decimals: 18 };
  const child = { chainId: 56, address: '0xabe8f9d58a1a84a11b7e8b2c61f08458586b3a72' as Address, symbol: 'Child', decimals: 18,
    v2Routing: { routerAddress: '0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4' as Address, additionalBaseAddresses: [parent.address] } };
  const quote = await source.quote({ chainId: 56, account: USER, inputToken: child, outputToken: parent,
    quoteSide: 'exactIn', payAmount: '10', receiveAmount: '', slippageBps: 100, feeMode: 'FROM_INPUT' }, { requestKey: 'child-ten-parent' });
  const raw = quote.raw as RawAggregatorQuote;
  const record: Record<string, unknown> = { name: 'child-ten-parent', quote: raw.quote, route: quote.preview?.route };
  report.push(record);
  const priceCalls = calls.length;
  const prices = await getTokenPrices(56, [child, parent], { quoteResult: quote });record.prices = prices;record.priceRpc = calls.slice(priceCalls);
  expect(prices[child.address]).toBeGreaterThan(0);expect(prices[parent.address]).toBeGreaterThan(0);
  const priceConfig = getMarketConfig(56)!;
  record.pricePaths = [child, parent].map((token) => ({ token: token.address, path: pricePath(pricePoolScope(state.deployment!),
    token.address, priceConfig.priceBases, priceConfig.priceSources.wrappedNative) ?? [] }));
  expect(raw.quote.plan.segments).toHaveLength(1);
  const segment = raw.quote.plan.segments[0].segment.params;
  expect(segment.tokens.map((token) => token.toLowerCase())).toEqual([child.address, parent.address]);
  const [pair] = decodeAbiParameters(parseAbiParameters('address'), segment.hopData[0]);
  const pairAbi = parseAbi(['function token0() view returns(address)', 'function getReserves() view returns(uint112,uint112,uint32)']);
  const token0 = decodeFunctionResult({ abi: pairAbi, functionName: 'token0', data: await rpc('eth_call', [
    { to: pair, data: encodeFunctionData({ abi: pairAbi, functionName: 'token0' }) }, block]) });
  const [r0, r1] = decodeFunctionResult({ abi: pairAbi, functionName: 'getReserves', data: await rpc('eth_call', [
    { to: pair, data: encodeFunctionData({ abi: pairAbi, functionName: 'getReserves' }) }, block]) });
  const expectedRatio = token0.toLowerCase() === child.address ? Number(r1) / Number(r0) : Number(r0) / Number(r1);
  const actualRatio = prices[child.address] / prices[parent.address];record.priceRatio = { pair, r0, r1, expectedRatio, actualRatio };
  expect(Math.abs(actualRatio / expectedRatio - 1)).toBeLessThan(1e-9);
  const funded = await aliasFundingOverrides(rpc, block, USER, state.deployment!.contracts.SwapExecutor, child.address, 20n * 10n ** 18n);
  const simulate = (limit: bigint) => rpc('eth_call', [{ from: USER, to: state.deployment!.contracts.SwapExecutor, gas: toHex(45_000_000n),
    data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: 'swapExactInput', args: [{ ...raw.request, limit }] }) }, block,
    { ...(overrides as object), ...funded }]);
  try {
    // Separate actual accounting from the signed user's unchanged minimum.
    const data = await simulate(1n);
    const result = decodeFunctionResult({ abi: EXECUTOR_ABI, functionName: 'swapExactInput', data });record.execution = result;
    expect(result.amountInSpent).toBe(10n * 10n ** 18n);expect(result.amountOutReceived).toBeGreaterThan(0n);
    expect(result.amountOutReceived).toBeLessThan(raw.quote.amountOut);
    await expect(simulate(raw.quote.amountOut)).rejects.toThrow();
    record.signedMinimumPreserved = true;
  } catch (error) { record.error = String(error);throw error; }
});
test('ERC20 fundraising uses an ordinary bridge and the fixed Flap boundary', async () => {
  const source = createAggregatorModeQuoteSource([{ chainId: 56, policy: BSC_DISCOVERY_POLICY, sourceProfile: bscSourceProfile }], service);
  const token = { chainId: 56, address: '0x8b2da39dfdfbdb1ed4a380a960ee28b5944e7777' as Address, symbol: 'Flap USDT', decimals: 18 };
  const [cls] = await getMarketClient(56)!.classify([token.address]);
  expect(cls.quoteToken.toLowerCase()).toBe(CHAIN.usdg);expect(cls.launchStage).toBe(1);
  for (const quoteSide of ['exactIn', 'exactOut'] as const) {
    const quote = await source.quote({ chainId: 56, account: USER, inputToken: { chainId: 56, address: ZERO, symbol: 'BNB', decimals: 18 }, outputToken: token,
      quoteSide, payAmount: quoteSide === 'exactIn' ? '0.0001' : '', receiveAmount: quoteSide === 'exactOut' ? '100' : '', slippageBps: 100, feeMode: 'FROM_INPUT' }, { requestKey: `flap-erc20-${quoteSide}` });
    const raw = quote.raw as RawAggregatorQuote;
    expect(raw.quote.plan.segments.at(-1)?.segment.adapter).toBe(state.deployment!.contracts.FlapCurveAdapter);
    const tax = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: quoteSide === 'exactIn' ? 1n : raw.quote.amountIn * 2n });
    expect(tax.actualOutput).toBeGreaterThan(0n);
    const prices = await getTokenPrices(56, [token]);expect(prices[token.address]).toBeGreaterThan(0);
    report.push({ name: 'Flap-USDT', quoteSide, input: quote.inputAmount, output: quote.outputAmount, tax, prices });
  }
});

test.runIf(!!process.env.BSC_TEST_SUBGRAPH_REPORT)('subgraph identities resolve and quote through deployed BSC adapters', async () => {
  const input = JSON.parse(await fs.readFile(process.env.BSC_TEST_SUBGRAPH_REPORT!, 'utf8'));
  const pools: SourcePool[] = input.rows.flatMap((row: { pools: SourcePool[] }) => row.pools ?? []);
  const cake = '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82' as Address;
  const request = createDiscoveryRequest(56, CHAIN.usdg as Address, cake);
  const client = new AggregatorClient(state.deployment!, state.rpc!);
  const hints = pools.filter((p) => p.protocol === 5 && [p.token0, p.token1].includes(cake));
  expect(hints.length).toBeGreaterThan(0);
  const reads = new Map(), before = calls.length;
  const resolved = await createInfinityIdentityReader()(request, client, hints, () => true, true, reads);
  expect(resolved).toHaveLength(hints.length);expect(calls.length - before).toBe(1);
  const bin = resolved.find((p) => p.token0 === cake && p.token1 === CHAIN.usdg);
  expect(bin).toBeDefined();
  const event: PoolSourceEvent = { type: 'full', chainId: 56, requestKey: 'subgraph-audit', collectionId: 1, status: 'ready',
    dispatchReason: 'settled', pools, unresolved: [], candidateVersion: 'subgraph-audit', settled: true, coverage: 'partial', sources: [] };
  const options = { current: () => true };
  const start = calls.length;
  const candidates = await createSourceDiscovery(BSC_DISCOVERY_POLICY)(request, client, options, bscSourceProfile(), makeSourceRequest(request, 56, options), event);
  const discoveryCalls = calls.length - start;
  const v3 = candidates.pools.find((p) => p.protocol === 1 && p.source.toLowerCase() === BSC_AGGREGATOR_PROFILE.sources.v3Sources[1].factory
    && p.key.currency0 === cake && p.key.currency1 === CHAIN.usdg && p.key.fee === 2500);
  expect(v3).toBeDefined();
  const quotes = [];
  // The sampled Bin pool is initialized but has no executable liquidity in this
  // direction. It must not suppress a valid V3 route from the same source set.
  const binPool = infinityCandidate(bin!, request)!;
  for (const includeBin of [false, true]) for (const exactOutput of [false, true]) {
    const result = await client.search({ ...candidates, pools: includeBin ? [v3!, binPool] : [v3!], kind: 'known-pools', maxHops: 1n, currencyPaths: undefined }, 10n ** 16n, exactOutput,
      { account: USER, context: { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
    report.push({ includeBin, exactOutput, result });
    expect(result.status).toBe(0);expect(result.quote.amountOut).toBeGreaterThan(0n);
    expect(result.quote.plan.segments[0].segment.adapter).toBe(state.deployment!.contracts.PancakeV3Adapter);
    if (includeBin) expect(result.failures.some((f) => f.reason === '0x96aa65ad')).toBe(true); // BinPool__OutOfLiquidity()
    quotes.push({ includeBin, exactOutput, amountIn: result.quote.amountIn, amountOut: result.quote.amountOut });
  }
  const result = { name: 'subgraph-identities', hints: hints.length, resolved: resolved.length, discoveryCalls, candidates: candidates.pools.length, quotes };
  report.push(result);console.log(JSON.stringify(result, (_k, v) => typeof v === 'bigint' ? v.toString() : v));
});

test('Infinity templates discover and quote actual pools without third-party metadata', async () => {
  const abi = parseAbi(['function getHooksRegistrationBitmap() view returns(uint16)', 'function feeAmountTickSpacing(uint24) view returns(int24)']);
  for (const hook of BSC_INFINITY_DYNAMIC_HOOKS) {
    const data = await rpc('eth_call', [{ to: hook, data: encodeFunctionData({ abi, functionName: 'getHooksRegistrationBitmap' }) }, block]);
    expect(decodeFunctionResult({ abi, functionName: 'getHooksRegistrationBitmap', data })).toBe(0xc2);
  }
  for (const source of BSC_AGGREGATOR_PROFILE.sources.v3Sources) for (const fee of source.feeTiers) {
    const data = await rpc('eth_call', [{ to: source.factory, data: encodeFunctionData({ abi, functionName: 'feeAmountTickSpacing', args: [fee] }) }, block]);
    expect(decodeFunctionResult({ abi, functionName: 'feeAmountTickSpacing', data })).toBeGreaterThan(0);
  }
  const cake = '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82' as Address;
  const options = { current: () => true };
  for (const tokenIn of [ZERO, CHAIN.usdg as Address]) {
    const request = createDiscoveryRequest(56, tokenIn, cake);
    const samples: Record<string, unknown>[] = [];
    for (const enabled of [false, true]) {
      const currentRequest = enabled ? request : { ...request, infinitySources: request.infinitySources!.map((s) => ({ ...s, templates: [] })) };
      const txs: Record<string, unknown>[] = [];
      const client = new AggregatorClient(state.deployment!, { ...state.rpc!, call: async (input) => {
        txs.push({ to: input.to, data: input.data, from: USER, gas: toHex(input.gas ?? 45000000n) });
        return state.rpc!.call(input);
      } });
      const start = Date.now();
      const candidates = await createSourceDiscovery(BSC_DISCOVERY_POLICY)(currentRequest, client, options, bscSourceProfile(), makeSourceRequest(currentRequest, 56, options));
      const elapsed = Date.now() - start, discoveryCalls = txs.length;
      expect(discoveryCalls).toBe(1);
      const gas = await rpc('eth_estimateGas', [txs[0], block]);
      const infinity = candidates.pools.filter((p) => p.protocol === 4);
      const expected = tokenIn === ZERO ? '0x737a7d974a19bafb34c8d74d898188c9b59689b91f291fa6ade69f71fa0f5afa'
        : '0xaf12088595c0d5615f1e9da6033a435705d60037c2a4230dd5e135aab9dcfeb5';
      const found = infinity.find((p) => managerPoolId(p) === expected);
      samples.push({ enabled, pools: candidates.pools.length, infinity: infinity.map(managerPoolId), discoveryCalls, ms: elapsed, gas: BigInt(gas) });
      if (!enabled) { expect(infinity).toHaveLength(0);continue; }
      expect(found).toBeDefined();
      for (const exactOutput of [false, true]) {
        const amount = exactOutput ? 10n ** 15n : tokenIn === ZERO ? 10n ** 14n : 10n ** 18n;
        const result = await client.search({ ...candidates, kind: 'known-pools', pools: [found!], maxHops: 1n }, amount, exactOutput,
          { account: USER, context: { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
        expect(result.status).toBe(0);expect(result.quote.amountOut).toBeGreaterThan(0n);
        expect(result.quote.plan.segments[0].segment.adapter).toBe(state.deployment!.contracts.InfinityCLAdapter);
        let execution: Hex | undefined;
        if (tokenIn === ZERO) execution = await rpc('eth_call', [{ from: USER, to: state.deployment!.contracts.SwapExecutor,
          data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: exactOutput ? 'swapExactOutput' : 'swapExactInput', args: [{ tokenIn, tokenOut: cake, recipient: USER,
            amount, limit: exactOutput ? result.quote.amountIn * 110n / 100n : result.quote.amountOut * 99n / 100n, plan: result.quote.plan }] }),
          value: toHex(exactOutput ? result.quote.amountIn * 110n / 100n : amount), gas: toHex(10_000_000n) }, block, overrides]);
        samples.push({ exactOutput, amountIn: result.quote.amountIn, amountOut: result.quote.amountOut, execution });
      }
    }
    report.push({ name: 'infinity-templates', tokenIn, tokenOut: cake, samples });
    console.log(JSON.stringify({ tokenIn, samples }, (_k, v) => typeof v === 'bigint' ? v.toString() : v));
  }
});
