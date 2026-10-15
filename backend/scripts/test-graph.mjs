import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import http from 'node:http';
import { createGraphPools, readGraph, GraphError } from '../graph/query.mjs';
import { createTransitServer } from '../transit/server.mjs';

const id = 'Gqm2b5J85n1bhCyDMpGbtbVn4935EvvdyHdHrx3dibyj', meta = '_meta { hasIndexingErrors block { timestamp } }';
const field = (name, token = 'a') => `${name}:pools(first:8,where:{token0:"${token}"}){id}`;
const body = (common = [field('common0')], scoped = [field('pair0')]) => JSON.stringify({
  query: `{${meta} ${[...common, ...scoped].join(' ')}}`, extensions: { commonPools: common.join(' ').length },
});
const signal = () => new AbortController().signal;
const result = (raw, timestamp = 100) => ({ data: Object.fromEntries([
  ['_meta', { hasIndexingErrors: false, block: { timestamp } }],
  ...[...JSON.parse(raw).query.matchAll(/(common\d+|known|pair\d+|endpoint\d+[ab]?):(?:pairs|pools|liquidityPools|lbpairs)\(/g)].map((match) => [match[1], [{ id: match[1] }]]),
]) });

test('冷查询一次回源，换币复用常用连接；常用币互换命中零回源且过期不续期', async () => {
  let time = 0;const calls = [];
  const run = createGraphPools({ now: () => time, read: async (_id, _auth, raw) => { calls.push(raw);return result(raw, time + 100); } });
  const invoke = (raw = body()) => run(id, 'test-only', raw, signal(), true);
  const cold = await invoke();assert.equal(calls.length, 1);assert.match(calls[0], /common0/);
  time = 1000;
  assert.deepEqual(await invoke(), cold);assert.equal(calls.length, 1, '相同完整查询不回源');
  const warm = await invoke(body(undefined, [field('endpoint0a', 'b')]));
  assert.equal(calls.length, 2);assert(!calls[1].includes('common0'));
  assert.deepEqual(warm.data.common0, cold.data.common0);assert.equal(warm.data._meta.block.timestamp, 100);
  time = 4999;await invoke(body(undefined, []));assert.equal(calls.length, 2);
  time = 5000;await invoke(body(undefined, [field('endpoint0a', 'b')]));assert.equal(calls.length, 3);
  assert(calls[2].includes('common0'), '合并结果不得延长旧片段有效期');
});

test('子图、常用币集合、查询字段和排序均隔离；旧查询原样透传', async () => {
  const calls = [];const run = createGraphPools({ read: async (_id, _auth, raw) => { calls.push(raw);return result(raw); } });
  await run(id, 'test-only', body(), signal(), true);
  await run('HNCFA9TyBqpo5qpe6QreQABAA1kV8g46mhkCcicu6v2R', 'test-only', body(), signal(), true);
  await run(id, 'test-only', body([field('common0', 'other')]), signal(), true);
  const raw = '{"query":"{_meta{block{number}}}","variables":{"n":123456789012345678901}}';
  await run(id, 'test-only', raw, signal(), false);assert.equal(calls.at(-1), raw);
  assert(calls.slice(0, 3).every((c) => c.includes('common0')));
});

test('V2、V3、Messari 与 Infinity 共用片段规则，冷一次回源、换币仅查端点、旧后端仍收到完整正文', async () => {
  for (const entity of ['pairs', 'pools', 'liquidityPools', 'lbpairs']) {
    let time = 0;const calls = [];
    const run = createGraphPools({ now: () => time, read: async (_id, _auth, raw) => { calls.push(raw);return result(raw, time + 100); } });
    const common = `common0:${entity}(first:1000,where:{id_in:["a","b"]}){id}`;
    const request = (token) => body([common], token ? [`known:${entity}(first:1000,where:{id_in:["${token}"]}){id}`, `endpoint0:${entity}(first:32,where:{inputTokens_contains:["${token}"]}){id}`] : []);
    const cold = await run(id, undefined, request('a'), signal(), true);
    assert.equal(calls.length, 1);assert(calls[0].includes('common0'));assert(calls[0].includes('known'));
    time = 1000;
    const warm = await run(id, undefined, request('b'), signal(), true);
    assert.equal(calls.length, 2);assert(!calls[1].includes('common0'));assert(calls[1].includes('endpoint0'));
    assert.deepEqual(warm.data.common0, cold.data.common0);assert.equal(warm.data._meta.block.timestamp, 100);
    await run(id, undefined, request(), signal(), true);assert.equal(calls.length, 2);
    // The deployed pre-upgrade backend ignores extensions outside V4 and forwards
    // the complete document; the client never sends an endpoint-only request.
    const oldCalls = [];
    const legacy = createGraphPools({ read: async (_id, _auth, raw) => { oldCalls.push(raw);return result(raw); } });
    const raw = request('a');await legacy(id, undefined, raw, signal(), false);
    assert.deepEqual(oldCalls, [raw]);assert(JSON.parse(oldCalls[0]).query.includes('common0'));
    time = 5000;await run(id, undefined, request('b'), signal(), true);
    assert.equal(calls.length, 3);assert(calls[2].includes('common0'));
  }
});

test('非 V4 HTTP 入口识别完整常用片段；重复别名及未支持的根不能污染缓存', async () => {
  const calls = [];
  const server = createTransitServer({ graph: { read: async (_id, _auth, raw) => { calls.push(raw);return result(raw); } } });
  server.listen(0, '127.0.0.1');await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/graph/base/v3`;
    for (const token of ['a', 'b']) {
      const raw = body(undefined, [field('endpoint0a', token)]);
      const res = await fetch(url, { method: 'POST', headers: { 'x-graph-id': id }, body: raw });
      assert.equal(res.status, 200);assert((await res.json()).data.common0);
    }
    assert.equal(calls.length, 2);assert(!calls[1].includes('common0'));
    const run = createGraphPools({ read: async () => { throw Error('must not call'); } });
    for (const raw of [body(undefined, [field('common0')]), body(['common0:secrets(first:8){id}']), body(undefined, ['unknown:pools(first:8){id}'])])
      await assert.rejects(run(id, undefined, raw, signal(), true), /INVALID_COMMON_QUERY/);
  } finally { server.closeAllConnections();await new Promise((r) => server.close(r)); }
});

test('失败、缺失字段、索引错误、取消不填充缓存，未知字段不能污染共享片段', async () => {
  for (const invalid of [null, { errors: [{ message: 'bad' }], data: {} }, { data: {} },
    { data: { ...result(body()).data, extra: [] } },
    { data: { ...result(body()).data, _meta: { hasIndexingErrors: true, block: { timestamp: 100 } } } }]) {
    let calls = 0;const run = createGraphPools({ read: async () => { calls++;return invalid; } });
    for (let n = 0; n < 2; n++) await assert.rejects(run(id, 'test-only', body(), signal(), true), /SUBGRAPH_QUERY_FAILED/);
    assert.equal(calls, 2);
  }
  const calls = [];const controller = new AbortController();
  const run = createGraphPools({ read: async (_id, _auth, raw) => { calls.push(raw);controller.abort();return result(raw); } });
  await assert.rejects(run(id, 'test-only', body(), controller.signal, true), { name: 'AbortError' });
  await run(id, 'test-only', body(), signal(), true);assert(calls[1].includes('common0'));
});

test('共享片段必须与完整查询一致，非法地址和身份不能指定其他上游', async () => {
  let calls = 0;const run = createGraphPools({ read: async () => { calls++; } });
  const mismatch = JSON.parse(body());mismatch.query = '{other{secret}}';
  for (const raw of [JSON.stringify(mismatch), body([field('pair0')]), body(undefined, [field('common0')])])
    await assert.rejects(run(id, 'test-only', raw, signal(), true), /INVALID_COMMON_QUERY/);
  await assert.rejects(run('https://evil.invalid', 'test-only', body(), signal(), true), /SUBGRAPH_UNAVAILABLE/);
  assert.equal(calls, 0);
});

test('成功写入后缓存五秒；有效空池数组可缓存，命中不续期', async () => {
  let time = 0;const calls = [];
  const run = createGraphPools({ now: () => time, read: async (_id, _auth, raw) => {
    calls.push(raw);time += 4000;const response = result(raw);response.data.common0 = [];return response;
  } });
  await run(id, 'test-only', body(), signal(), true);await run(id, 'test-only', body(), signal(), true);
  assert.equal(calls.length, 1);time += 4999;
  await run(id, 'test-only', body(), signal(), true);assert.equal(calls.length, 1);
  time++;await run(id, 'test-only', body(), signal(), true);assert.equal(calls.length, 2);
  assert(calls.every((c) => c.includes('common0')));
});

test('大型查询并行两组，所有筛选/字段/池完整保留；同参合并且缓存五秒', async () => {
  let time = 0;const calls = [], pending = [];
  const common = Array.from({ length: 18 }, (_, n) => field(`common${n}`, `token-${n}`));
  const scoped = [field('pair0').replace('{id}', '{id token0{id decimals} fee liquidity}')];
  const raw = body(common, scoped);
  const run = createGraphPools({ now: () => time, read: async (_id, _auth, request) => {
    calls.push(request);await new Promise((r) => pending.push(r));return result(request, calls.length + 100);
  } });
  const first = run(id, undefined, raw, signal(), true), second = run(id, undefined, raw, signal(), true);
  await new Promise((r) => setImmediate(r));assert.equal(pending.length, 2, '两组同时开始且两个消费者不重复回源');
  for (const text of [...common, ...scoped]) assert.equal(calls.filter((r) => JSON.parse(r).query.includes(text)).length, 1);
  pending.splice(0).forEach((r) => r());
  assert.deepEqual(await first, result(raw, 102));assert.deepEqual(await second, await first);
  time = 4999;assert.deepEqual(await run(id, undefined, raw, signal(), true), await first);assert.equal(calls.length, 2);
  time = 5000;const expired = run(id, undefined, raw, signal(), true);
  await new Promise((r) => setImmediate(r));assert.equal(calls.length, 4);
  pending.splice(0).forEach((r) => r());await expired;
});

test('拆分不误识别字符串括号；未知根语法保留原查询回源', async () => {
  const calls = [];const run = createGraphPools({ read: async (_id, _auth, request) => { calls.push(request);return result(request); } });
  const common = Array.from({ length: 17 }, (_, n) => field(`common${n}`, 'brace }(\\" text'));
  await run(id, undefined, body(common, []), signal(), true);assert.equal(calls.length, 2);
  calls.length = 0;
  const directive = common.map((f) => f.replace('){id}', ') @skip(if:false){id}'));
  await run(id, undefined, body(directive, []), signal(), true);
  assert.equal(calls.length, 1);assert.equal(JSON.parse(calls[0]).query, JSON.parse(body(directive, [])).query);
});

test('一组失败或缺字段会取消另一组，不返回或缓存部分池；保留 429', async () => {
  const raw = body(Array.from({ length: 18 }, (_, n) => field(`common${n}`)), []);
  for (const invalid of [false, true]) {
    let calls = 0, aborted = 0;
    const run = createGraphPools({ read: async (_id, _auth, request, s) => {
      calls++;
      if (JSON.parse(request).query.includes('common0:')) {
        if (invalid) return { data: { _meta: result(request).data._meta } };
        throw new GraphError('SUBGRAPH_HTTP_ERROR', 429, '3');
      }
      await new Promise((r) => s.addEventListener('abort', () => { aborted++;r(); }, { once: true }));
      throw new GraphError('SUBGRAPH_CANCELLED', 499);
    } });
    for (let n = 0; n < 2; n++) await assert.rejects(run(id, undefined, raw, signal(), true), invalid
      ? /SUBGRAPH_QUERY_FAILED/ : { status: 429, retryAfter: '3' });
    assert.equal(calls, 4);assert.equal(aborted, 2);
  }
});

test('两组共用总期限且全部消费者取消时终止两组', async () => {
  const raw = body(Array.from({ length: 18 }, (_, n) => field(`common${n}`)), []);
  for (const cancelled of [false, true]) {
    let aborted = 0;
    const run = createGraphPools({ timeoutMs: 30, read: async (_id, _auth, _request, s) => {
      await new Promise((r) => s.addEventListener('abort', () => { aborted++;r(); }, { once: true }));
      throw new GraphError('SUBGRAPH_CANCELLED', 499);
    } });
    const controller = new AbortController(), pending = run(id, undefined, raw, controller.signal, true);
    await new Promise((r) => setImmediate(r));if (cancelled) controller.abort();
    await assert.rejects(pending, cancelled ? { name: 'AbortError' } : { status: 504 });
    assert.equal(aborted, 2);
  }
});

test('完整只读 Graph 查询合并并发，隔离 variables 原文、协议和子图；写操作不缓存', async () => {
  let count = 0;const raws = [];
  const run = createGraphPools({ read: async (_id, _auth, raw) => {
    count++;raws.push(raw);await new Promise((r) => setTimeout(r, 10));return { data: { pools: [] } };
  } });
  const raw = '{"query":"query Pools($n:Int!){pools(first:$n){id}}","variables":{"n":123456789012345678901}}';
  await Promise.all(Array.from({ length: 10 }, () => run(id, undefined, raw, signal(), false)));
  assert.equal(count, 1);assert.equal(raws[0], raw);
  await run(id, undefined, raw.replace('901', '902'), signal(), false);assert.equal(count, 2);
  await run(id, undefined, raw, signal(), true);assert.equal(count, 3);
  for (let n = 0; n < 2; n++) await run(id, undefined, '{"query":"mutation{update{id}}"}', signal(), false);
  assert.equal(count, 5);
});

test('HTTP 入口取消会终止上游，错误脱敏且不透传认证，429 保留重试时间', async () => {
  let upstreamSignal;
  const server = createTransitServer({ graph: { read: async (_id, _auth, raw, s) => {
    upstreamSignal = s;
    if (JSON.parse(raw).limited) throw new GraphError('SUBGRAPH_HTTP_ERROR', 429, '3');
    await new Promise((resolve) => s.addEventListener('abort', resolve, { once: true }));throw Error('secret-not-for-client');
  } } });
  server.listen(0, '127.0.0.1');await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/graph/base/v4`, headers = { 'x-graph-id': id, authorization: 'test-only' };
  try {
    const r = await fetch(url, { method: 'POST', headers, body: '{"limited":true}' });
    assert.equal(r.status, 429);assert.equal(r.headers.get('retry-after'), '3');assert(!(await r.text()).includes('test-only'));
    const req = http.request(url, { method: 'POST', headers });req.on('error', () => {});req.end('{"query":"hold"}');
    for (let n = 0; n < 100 && upstreamSignal?.aborted !== false; n++) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 20));req.destroy();
    await new Promise((r) => setTimeout(r, 30));assert.equal(upstreamSignal.aborted, true);
  } finally { server.closeAllConnections();await new Promise((r) => server.close(r)); }
});

test('Graph HTTP transport pins official host and rejects invalid JSON without exposing response', async () => {
  // Use an ordinary local HTTP mock through the explicit test transport.
  let received;
  const mock = http.createServer((req, res) => { received = req.headers;req.resume();res.end('secret-invalid-json'); });
  mock.listen(0, '127.0.0.1');await once(mock, 'listening');
  try {
    const transport = (url, options, callback) => {
      assert.equal(url.hostname, 'gateway.thegraph.com');assert.equal(options.family, 4);
      return http.request(`http://127.0.0.1:${mock.address().port}`, { ...options, agent: undefined }, callback);
    };
    await assert.rejects(readGraph(id, 'test-only', '{}', signal(), { transport }), /^Error: SUBGRAPH_QUERY_FAILED$/);
    assert.equal(received.authorization, 'test-only');
  } finally { mock.closeAllConnections();await new Promise((r) => mock.close(r)); }
});
