import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateChain } from '../chains';
import { parseUniswap, uniswapSource } from '../uniswap';
import { candidateSources, orderedTransitRoutes } from '../sources';
import { upstreamGroups } from '../upstream-routes';
import { PoolState } from '../pool-state';
import { SharedWork } from '../work';
import { computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId, orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Address } from 'viem';
const zero = '0x0000000000000000000000000000000000000000', key = 'test-only-uniswap-key';
function fixture(chainId:number) {
  const chain = candidateChain(chainId), tokenIn = chain.profile.wrappedNative.toLowerCase() as `0x${string}`, tokenOut = chain.source.common.find((t) => t !== zero && t.toLowerCase() !== tokenIn)!;
  const [a, b] = orderedTokens(tokenIn, tokenOut), token = (address:Address) => ({ chainId, address });
  const v2 = chain.profile.sources.v2Sources[0], v3 = chain.profile.sources.v3Sources[0], v4 = chain.profile.sources.v4Sources[0];
  const poolKey = { currency0: a, currency1: b, fee: 500, tickSpacing: 10, hooks: zero } as const;
  const v2row = { type: 'v2-pool', address: computeV2PoolAddress(v2.factory, a, b, chain.profile.initCodeHashes[v2.factory.toLowerCase()]), tokenIn: token(tokenIn), tokenOut: token(tokenOut),
    reserve0: { token: token(a), quotient: '1000000000000000000000000' }, reserve1: { token: token(b), quotient: '1000000000000000000000000' } };
  const v3row = { type: 'v3-pool', address: computeV3PoolAddress(v3.factory, a, b, 500, chain.profile.initCodeHashes[v3.factory.toLowerCase()], v3.poolDeployer, v3.poolType),
    tokenIn: token(tokenIn), tokenOut: token(tokenOut), fee: '500', liquidity: '1000000000000000000000000', sqrtRatioX96: String(1n << 96n), tickCurrent: '0' };
  const v4row = { ...v3row, type: 'v4-pool', address: computeV4PoolId(poolKey), tickSpacing: 10, hooks: zero, poolManager: v4.manager };
  const request:CandidateStreamRequest = { version: 1, requestId: 'uniswap', chainId, tokenIn, tokenOut, amount: '1000000000000000', exactOutput: false, maxHops: 4, context: { recipient: tokenIn, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 },
    first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, knownPools: [], children: [], tokenDecimals: chain.source.tokenDecimals ?? {} };
  return { chain, request, rows: [v2row, v3row, v4row] as const };
}
test('six chain V2/V3/V4 identities and split branches become complete-amount EI/EO candidates', () => {
  for (const chainId of [1, 56, 8453, 42161, 196, 4663]) {
    const { chain, request, rows } = fixture(chainId), result = parseUniswap({ routing: 'CLASSIC', quote: { route: rows.map((r) => [r]), permitData: 'discard' } }, chain, Date.now());
    assert.equal(result.pools.length, 3, String(chainId));assert.equal(result.routes.length, 3);
    const state = new PoolState(chain, { call: async () => { throw Error('NO_RPC'); } } as never);
    for (const exactOutput of [false, true])assert.equal(upstreamGroups({ ...request, exactOutput }, result.routes, state).groups.length, 3);
    assert.ok(!JSON.stringify(result).includes('permitData'));
  }
});
test('native boundaries keep V4 zero currency, normalize V2/V3 and reject wrong chain or PoolId', () => {
  const { chain, request, rows } = fixture(1);
  for (const index of [0, 1]) {
    const row = { ...rows[index], tokenIn: { chainId: 1, address: zero } }, result = parseUniswap({ routing: 'CLASSIC', quote: { route: [[row]] } }, chain, 1);
    assert.equal(result.routes.length, 1);
    const groups = upstreamGroups({ ...request, tokenIn: zero }, result.routes, new PoolState(chain, {} as never)).groups;
    assert.equal(groups.length, 1);assert.equal(groups[0].legs[0].adapter, zero);
  }
  for (const bad of [{ ...rows[2], address: '0x' + '11'.repeat(32) }, { ...rows[0], tokenOut: { chainId: 56, address: request.tokenOut } }, { ...rows[2], poolManager: zero }])
    assert.equal(parseUniswap({ routing: 'CLASSIC', quote: { route: [[bad]] } }, chain, 1).pools.length, 0);
  assert.equal(parseUniswap({ routing: 'DUTCH_V3', quote: { route: [[rows[0]]] } }, chain, 1).pools.length, 0);
});
test('fresh V2/V3 snapshots need no RPC, while V4 dynamic fee remains an identity rather than invented state', async () => {
  const { chain, rows } = fixture(1), dynamic = { ...rows[2], fee: '8388608' };
  dynamic.address = computeV4PoolId({ currency0: rows[0].reserve0.token.address, currency1: rows[0].reserve1.token.address, fee: 0x800000, tickSpacing: 10, hooks: zero });
  const result = parseUniswap({ routing: 'CLASSIC', quote: { route: [[rows[0]], [rows[1]], [dynamic]] } }, chain, Date.now());
  const state = new PoolState(chain, { call: async () => { throw Error('NO_RPC_EXPECTED'); } } as never);
  assert.equal((await state.read(result.pools.slice(0, 2), [])).length, 2);
  assert.equal(result.pools[2].fee, 0x800000);assert.deepEqual(result.pools[2].observations, []);
});
test('Uniswap uses actual EI/EO amounts, skips unknown fixed-boundary scale and isolates 429', async (t) => {
  const { chain, request, rows } = fixture(1), calls:{ body: { type: string;amount: string } }[] = [];
  t.mock.method(globalThis, 'fetch', async (_url:unknown, init:RequestInit) => { calls.push({ body: JSON.parse(String(init.body)) });return new Response(JSON.stringify({ routing: 'CLASSIC', quote: { route: [[rows[0]]] } })); });
  assert.equal(uniswapSource(request, chain, undefined), undefined);
  for (const exactOutput of [false, true]) {
    const source = uniswapSource({ ...request, exactOutput }, chain, key)!;await source.run(new AbortController().signal);
    assert.equal(calls.at(-1)!.body.type, exactOutput ? 'EXACT_OUTPUT' : 'EXACT_INPUT');assert.equal(calls.at(-1)!.body.amount, request.amount);
    assert.equal(uniswapSource({ ...request, exactOutput, [exactOutput ? 'last' : 'first']: { ...EMPTY_BOUNDARY, enabled: true } }, chain, key), undefined);
  }
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429, headers: { 'retry-after': '60' } }));
  const source = uniswapSource(request, chain, key)!, work = new SharedWork();
  await assert.rejects(work.quota(source.quota, Date.now() + 1000, source.run), /UPSTREAM_HTTP_429/);
  await assert.rejects(work.quota(source.quota, Date.now() + 1000, source.run), /SOURCE_COOLDOWN/);
  assert.equal(await work.quota('other', Date.now() + 1000, async () => 1), 1);
});
test('upstream timeout is not a completed no-route; known misses do not cool all pairs', async (t) => {
  const { chain, request } = fixture(1), source = uniswapSource(request, chain, key)!;
  for (const errorCode of ['NoRouteFoundError', 'ResourceNotFound', 'UpstreamTimeoutError']) {
    t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ errorCode }), { status: 404 }));
    if (errorCode === 'UpstreamTimeoutError') await assert.rejects(source.run(new AbortController().signal), /UNISWAP_UPSTREAM_UNAVAILABLE/);
    else assert.deepEqual(await source.run(new AbortController().signal), { pools: [], routes: [] });
  }
});
test('server chain capabilities skip unparseable sources; PGP and subgraphs never join foreground', () => {
  for (const chainId of [1, 56, 8453, 42161, 196, 4663]) {
    const { chain, request } = fixture(chainId), ids = candidateSources(request, chain).map((s) => s.id);
    assert.ok(!ids.includes('subgraph'));
    if (chainId !== 56)assert.ok(!ids.includes('pancake'));
    if ([196, 42161].includes(chainId))assert.ok(!ids.includes('transit') && !ids.includes('tokenpocket'));
    if ([1, 56, 8453, 4663].includes(chainId)) { assert.ok(ids.includes('transit'));assert.ok(ids.includes('tokenpocket')); }
    if (chainId !== 196) { assert.ok(chain.source.networks.dexscreener);assert.ok(chain.source.networks.goplus); }
    assert.ok(chain.source.networks.geckoterminal);
  }
  assert.throws(() => candidateChain(860621), /UNSUPPORTED/);
});
test('Transit native endpoint resolves to the real wrapped V2 currency without another request', () => {
  const { chain, request, rows } = fixture(1), pool = parseUniswap({ routing: 'CLASSIC', quote: { route: [[rows[0]]] } }, chain, 1).pools[0];
  const body = { data: { simulate: { data: { data: { routes: [{ path_array: [zero, request.tokenOut], pool_array: [pool.id], factory_array: [chain.profile.sources.v2Sources[0].factory] }] } } } } };
  const routes = orderedTransitRoutes(body, [pool], chain.profile.wrappedNative);
  assert.equal(routes.length, 1);assert.equal(routes[0].directions?.[0].tokenIn, chain.profile.wrappedNative.toLowerCase());
  assert.equal(upstreamGroups({ ...request, tokenIn: zero }, routes, new PoolState(chain, {} as never)).groups.length, 1);
});
