import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { PoolState, candidateRpc } from '../pool-state';
import { SharedWork } from '../work';
import { candidateChain } from '../chains';
import { candidateTiming } from '../../../src/ecosystems/evm/config/timing';
import { CANDIDATES_ABI } from '../../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import { computeV2PoolAddress, computeV3PoolAddress, orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { AggregatorRpc } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { Pool } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { SourcePool } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { parsePancakePools } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/pancake';
import { connectionScope } from '../connection-scope';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';

test('GoPlus endpoint address identity and known depth share one RPC, with factory provenance checked', async () => {
  Reflect.set(globalThis, '__DEV_EVENT_LOG__', false);
  const chain = candidateChain(1), source = chain.profile.sources.v2Sources[0].factory, zero = '0x0000000000000000000000000000000000000000';
  const [currency0, currency1] = orderedTokens(chain.source.common[1], chain.source.common[2]);
  const pool:Pool = { protocol: 0, source, reader: zero, sourceIndex: 0n, pool: computeV2PoolAddress(source, currency0, currency1, chain.profile.initCodeHashes[source.toLowerCase()]),
    key: { currency0, currency1, fee: 0, tickSpacing: 0, hooks: zero } };
  const hint:SourcePool = { id: pool.pool, protocol: 0, observations: [], sources: ['goplus'], queriedTokens: [currency1] };
  const [k0,k1]=orderedTokens(currency0,chain.source.common[3]);
  const known:Pool={...pool,pool:computeV2PoolAddress(source,k0,k1,chain.profile.initCodeHashes[source.toLowerCase()]),key:{...pool.key,currency0:k0,currency1:k1}};
  let calls = 0, wrongFactory = false;
  const rpc = { call: async ({ data }:{data:`0x${string}`}) => {
    calls++;const decoded = decodeFunctionData({ abi: CANDIDATES_ABI, data });assert.ok(decoded.functionName==='readPoolPage');
    const {args}=decoded;assert.equal(args[1].length, 1);assert.equal(args[0].length, 1);
    return { data: encodeFunctionResult({ abi: CANDIDATES_ABI, functionName: 'readPoolPage', result: { identities: [{ valid: true, source: wrongFactory ? zero : source, key: pool.key,
      snapshot: { depth: 100n, state: 1, data: 100n + (100n << 112n) } }], nextIdentity: 1n, snapshots: { values: [{depth:100n,state:1,data:100n+(100n<<112n)}], nextJob: 1n, nextIndex: 0n, done: true } } }) };
  } } as unknown as AggregatorRpc;
  const request = { version: 1 as const, requestId: 'goplus', chainId: 1, tokenIn: currency0, tokenOut: currency1, amount: '1', exactOutput: false, maxHops: 4,
    first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, knownPools: [], children: [], tokenDecimals: {}, context: { recipient: currency0, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
  assert.equal(connectionScope(request, [hint], [], chain).hints.length, 1);
  const state = new PoolState(chain, rpc), rows = await state.read([hint], [known]);assert.equal(rows.length, 2);assert.equal(calls, 1);
  assert.equal((await state.read([hint], [known])).length, 2);assert.equal(calls, 1);
  wrongFactory = true;const rejected=await new PoolState(chain, rpc).read([hint], [known]);assert.equal(rejected.length,1);assert.equal(rejected[0].pool.pool,known.pool);assert.equal(calls, 2);
  assert.equal(connectionScope(request, [{ ...hint, queriedTokens: [source] }], [], chain).hints.length, 0);
});

test('balanced RPCs use one node per call without probes; a 429 cools only that node', async (t) => {
  const calls:string[] = [];let limited = false;
  t.mock.method(globalThis, 'fetch', async (input:RequestInfo | URL) => {
    const host = new URL(input instanceof Request ? input.url : String(input)).hostname;calls.push(host);
    if (limited && host === 'first.example.test') return new Response('', { status: 429, headers: { 'retry-after': '60' } });
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x38' }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const rpc = candidateRpc(56, 'https://first.example.test, https://second.example.test', new SharedWork());
  assert.equal(await rpc.request({ method: 'eth_chainId' }), '0x38');
  assert.equal(await rpc.request({ method: 'eth_chainId' }), '0x38');
  assert.deepEqual(calls, ['first.example.test','second.example.test']);
  calls.length = 0;limited = true;
  assert.equal(await rpc.request({ method: 'eth_chainId' }), '0x38');
  assert.equal(await rpc.request({ method: 'eth_chainId' }), '0x38');
  assert.deepEqual(calls, ['first.example.test', 'second.example.test', 'second.example.test']);
});

test('known identities read depth only; concurrent requests share one RPC and expired state refreshes once', async (t) => {
  Reflect.set(globalThis, '__DEV_EVENT_LOG__', false);
  let now = 100000, calls = 0;t.mock.method(Date, 'now', () => now);
  const chain = candidateChain(56), source = chain.profile.sources.v2Sources[0].factory;
  const [currency0, currency1] = orderedTokens(chain.source.common[1], chain.source.common[2]);
  const pool:Pool = { protocol: 0, source, reader: '0x0000000000000000000000000000000000000000', sourceIndex: 0n,
    pool: computeV2PoolAddress(source, currency0, currency1, chain.profile.initCodeHashes[source]), key: { currency0, currency1, fee: 0, tickSpacing: 0, hooks: '0x0000000000000000000000000000000000000000' } };
  const rpc = { call: async ({ data }:any) => {
    calls++;const request = decodeFunctionData({ abi: CANDIDATES_ABI, data });assert.equal(request.functionName, 'readPoolPage');
    const [jobs, identities] = request.args as any;assert.equal(identities.length, 0);assert.equal(jobs.length, 1);
    assert.equal(BigInt(jobs[0].ids[0]), BigInt(pool.pool));
    const depth = encodeFunctionResult({ abi: CANDIDATES_ABI, functionName: 'readPoolPage', result: { identities: [], nextIdentity: 0n,
      snapshots: { values: [{ depth: 1000000n, state: 1, data: 1000000n + (1000000n << 112n) }], nextJob: 1n, nextIndex: 0n, done: true } } });
    return { data: depth };
  } } as unknown as AggregatorRpc;
  const state = new PoolState(chain, rpc);
  assert.equal(candidateTiming(56).depthMs,5000);
  const [first, second] = await Promise.all([state.read([], [pool]), state.read([], [pool])]);
  assert.equal(calls, 1);assert.deepEqual(first, second);assert.equal(first[0].observedAt, 100000);
  await state.read([], [pool]);assert.equal(calls, 1);
  now += candidateTiming(56).depthMs;
  const refreshed = await state.read([], [pool]);assert.equal(calls, 2);assert.equal(refreshed[0].observedAt, now);
  state.seed(first);assert.equal((await state.read([], [pool]))[0].observedAt, now);assert.equal(calls, 2);
});

test('identity memo observes changed caller fields and does not authenticate a modified cached pool',()=>{
 const chain=candidateChain(56),source=chain.profile.sources.v2Sources[0].factory;
 const [currency0,currency1]=orderedTokens(chain.source.common[1],chain.source.common[2]);
 const pool:Pool={protocol:0,source,reader:'0x0000000000000000000000000000000000000000',sourceIndex:0n,
   pool:computeV2PoolAddress(source,currency0,currency1,chain.profile.initCodeHashes[source.toLowerCase()]),
   key:{currency0,currency1,hooks:'0x0000000000000000000000000000000000000000',fee:0,tickSpacing:0}};
 const state=new PoolState(chain,{call:async()=>{throw Error('UNEXPECTED_RPC');}} as any);
 assert.equal(state.valid(pool),true);assert.equal(state.valid(structuredClone(pool)),true);
 const changed=structuredClone(pool);changed.key.currency1='0x1111111111111111111111111111111111111111';
 assert.equal(state.valid(changed),false);assert.equal(state.valid(pool),true);
 changed.key={...pool.key};changed.source='0x1111111111111111111111111111111111111111';
 assert.equal(state.valid(changed),false);
});

test('fresh coherent reserves reuse source state; missing identity causes no follow-up RPC', async (t) => {
  t.mock.method(Date, 'now', () => 100000);let calls = 0;
  const chain = candidateChain(56), source = chain.profile.sources.v2Sources[0].factory;
  const [token0, token1] = orderedTokens(chain.source.common[1], chain.source.common[2]);
  const id = computeV2PoolAddress(source, token0, token1, chain.profile.initCodeHashes[source]);
  const hint:SourcePool = { id, protocol: 0, token0, token1, queriedTokens: [], sources: ['pancake'], observations: [
    { source: 'pancake', metric: 'reserve0', value: '10000', fetchedAt: 99999, updatedAt: 99999 },
    { source: 'pancake', metric: 'reserve1', value: '40000', fetchedAt: 99999, updatedAt: 99999 },
  ] };
  const state = new PoolState(chain, { call: async () => { calls++;throw Error('UNEXPECTED_RPC'); } } as unknown as AggregatorRpc);
  const rows = await state.read([hint], []);assert.equal(calls, 0);assert.equal(rows.length, 1);assert.equal(rows[0].snapshot?.depth, 20000n);
  const missing = new PoolState(chain, { call: async () => { calls++;throw Error('UNEXPECTED_RPC'); } } as unknown as AggregatorRpc);
  assert.deepEqual(await missing.read([{ ...hint, token0: undefined }], []), []);assert.equal(calls, 0);
});

test('complete V3 source state avoids depth RPC; incomplete or expired observations use the planned batch', async (t) => {
  Reflect.set(globalThis, '__DEV_EVENT_LOG__', false);
  t.mock.method(Date, 'now', () => 100000);
  const chain = candidateChain(56), source = chain.profile.sources.v3Sources[0], fee = source.feeTiers[0];
  const [token0, token1] = orderedTokens(chain.source.common[1], chain.source.common[2]);
  const id = computeV3PoolAddress(source.factory, token0, token1, fee, chain.profile.initCodeHashes[source.factory.toLowerCase()], source.poolDeployer, source.poolType);
  const observations:SourcePool['observations'] = (['liquidity', 'sqrtPriceX96', 'tick', 'lpFee'] as const).map((metric, i) => ({
    metric, value: ['1000000', (1n << 96n).toString(), '0', String(fee)][i], source: 'pancake', fetchedAt: 99999, updatedAt: 99999 }));
  const hint:SourcePool = { id, protocol: 1, token0, token1, fee, queriedTokens: [], sources: ['pancake'], observations };
  let calls = 0;
  const rpc = { call: async () => { calls++;throw Error('PLANNED_DEPTH_READ'); } } as unknown as AggregatorRpc;
  const rows = await new PoolState(chain, rpc).read([hint], []);
  assert.equal(calls, 0);assert.equal(rows[0].snapshot?.sqrtPriceX96, 1n << 96n);assert.equal(rows[0].snapshot?.lpFee, fee);
  for (const incomplete of [observations.filter((o) => o.metric !== 'sqrtPriceX96'), observations.map((o) => ({ ...o, updatedAt: 1 }))]) {
    await assert.rejects(new PoolState(chain, rpc).read([{ ...hint, observations: incomplete }], []), /PLANNED_DEPTH_READ/);
  }
  assert.equal(calls, 2);
});

test('Pancake CL identity resolves locally and joins one depth-only batch', async () => {
  Reflect.set(globalThis, '__DEV_EVENT_LOG__', false);
  const chain = candidateChain(56), token = '0x87033d521f1a5db206860f2688ca161719f85187', zero = '0x0000000000000000000000000000000000000000';
  const row = { protocol: 'infinityCl', id: '0x1da0ad2e54147b95fa88e01a8d66576c820227b99d5ca15ab890745cd1198d00',
    token0: { address: zero }, token1: { address: token }, poolManager: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b',
    hooks: '0x9a9b5331ce8d74b2b721291d57de696e878353fd', hooksRegistrationBitmap: '0x0055', tickSpacing: 10, fee: 67, dynamic: false };
  const hints = parsePancakePools(JSON.stringify({ chainId: 56, updatedAt: 1, pools: [row] }), { chainId: 56, tokenIn: zero, tokenOut: token }, chain.source, Date.now());
  let calls = 0;
  const rpc = { call: async ({ data }:any) => {
    calls++;const decoded = decodeFunctionData({ abi: CANDIDATES_ABI, data });assert.equal(decoded.functionName, 'readPoolPage');
    const [jobs, identities] = decoded.args as any;assert.equal(identities.length, 0);assert.equal(jobs.length, 1);
    assert.equal(jobs[0].protocol, 4);assert.equal(jobs[0].ids[0], row.id);
    return { data: encodeFunctionResult({ abi: CANDIDATES_ABI, functionName: 'readPoolPage', result: { identities: [], nextIdentity: 0n,
      snapshots: { values: [{ depth: 1000000n, state: 1, data: 1n << 96n }], nextJob: 1n, nextIndex: 0n, done: true } } }) };
  } } as unknown as AggregatorRpc;
  const records = await new PoolState(chain, rpc).read(hints, []);
  assert.equal(calls, 1);assert.equal(records.length, 1);assert.equal(records[0].pool.infinityKey?.fee, 67);
});
