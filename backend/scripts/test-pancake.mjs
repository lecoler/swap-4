import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createTransitServer } from '../transit/server.mjs';
import { extractPancakePools, parsePancakeRequest, pancakeUrl, readPancake, PancakeError } from '../pancake/candidates.mjs';
import { addr, pancakeFixture, pancakeInput, pancakeQuery } from './pancake-fixtures.mjs';

test('候选请求仅接受三个参数与已实测链；只固定四协议 full 一次请求', () => {
  const input = parsePancakeRequest(pancakeQuery());assert.deepEqual(input, pancakeInput);
  const url = pancakeUrl(input);assert.equal(url.origin, 'https://pancakeswap.finance');
  assert.equal(url.pathname, '/api/pools/candidates');
  assert.equal(url.searchParams.get('type'), 'full');assert.equal(url.searchParams.get('protocol'), 'v2,v3,infinityCl,infinityBin');
  assert.equal(url.searchParams.size, 5);
  for (const chainId of [56, 8453, 4663]) assert.equal(parsePancakeRequest(pancakeQuery({ chainId })).chainId, chainId);
  for (const q of [pancakeQuery({ chainId: 1 }), pancakeQuery({ chainId: 42161 }), pancakeQuery({ chainId: '056' }),
    pancakeQuery({ addressA: 'https://localhost' }), pancakeQuery({ addressB: addr(0) }),
    pancakeQuery({ protocol: 'v3' }), pancakeQuery({ amountIn: '1' }), new URLSearchParams(`${pancakeQuery()}&chainId=56`)])
    assert.throws(() => parsePancakeRequest(q), /INVALID_PARAMS/);
});

test('四种协议保留完整池集合和大整数；删除 ticks，动态费和费率分开且不补造 Hook', () => {
  const raw = pancakeFixture(), result = extractPancakePools(raw, pancakeInput);
  assert.equal(result.updatedAt, raw.lastUpdated);assert.deepEqual(Object.keys(result), ['chainId', 'updatedAt', 'pools']);
  assert.deepEqual(result.pools.map((p) => p.protocol), ['v2', 'v3', 'infinityCl', 'infinityBin']);
  assert.equal(result.pools[0].reserve0, raw.data[0].reserve0.value);
  assert.equal(result.pools[1].fee, 1234);assert.equal(result.pools[1].liquidity, '0');
  assert.equal(result.pools[2].fee, 0);assert.equal(result.pools[2].dynamic, true);
  assert.equal(result.pools[2].hooksRegistrationBitmap, '0x00c2');
  assert.deepEqual(result.pools[3].reserveOfBin, raw.data[3].reserveOfBin);
  for (const field of ['hooks', 'hooksRegistrationBitmap', 'reserve0', 'reserve1']) assert(!(field in result.pools[3]));
  for (const field of ['ticks', 'source', 'symbol', 'amountOut']) assert(!JSON.stringify(result).includes(`"${field}"`));
});

test('不按储备、费率、池数量删池；只去重和剔除格式错误，缺失可选储备不补零', () => {
  const raw = pancakeFixture(), v3 = raw.data[1];delete v3.reserve1;
  for (let n = 100; n < 250; n++) raw.data.push({ ...v3, address: addr(n), fee: n });
  raw.data.push(structuredClone(raw.data[0]), { ...v3, address: 'bad' }, { ...v3, liquidity: 1e25 });
  const result = extractPancakePools(raw, pancakeInput);
  assert.equal(result.pools.length, 154);assert(!('reserve1' in result.pools[1]));
  assert.equal(result.pools[0].reserve1, '0');
  assert.throws(() => extractPancakePools({ ...raw, data: [{ ...v3, address: 'bad' }] }, pancakeInput), /INVALID_RESPONSE/);
  assert.equal(extractPancakePools({ ...raw, data: [] }, pancakeInput).pools.length, 0);
  for (const data of [{ data: [], lastUpdated: 0 }, { ...raw, error: 'unavailable' }, { data: {}, lastUpdated: 1 },
    { data: [{ type: 2 }], lastUpdated: 1 }, { data: [null], lastUpdated: 1 }])
    assert.throws(() => extractPancakePools(data, pancakeInput));
});

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function serve(options, run) {
  const server = createTransitServer({ pancake: options });server.listen(0, '127.0.0.1');await once(server, 'listening');
  const get = (extra = {}, options = {}) => fetch(`http://127.0.0.1:${server.address().port}/pools/quote2?${pancakeQuery(extra)}`, options);
  try { await run(get); } finally { server.closeAllConnections();await new Promise((r) => server.close(r)); }
}

test('并发共享一次上游；成功非空缓存五秒且命中不续期，链/方向隔离', async () => {
  let count = 0, time = 1000;
  await serve({ now: () => time, read: async (input) => { count++;await delay(20);return { body: pancakeFixture(input.chainId) }; } }, async (get) => {
    const rows = await Promise.all(Array.from({ length: 12 }, async () => (await get()).json()));
    assert.equal(count, 1);assert(rows.every((r) => JSON.stringify(r) === JSON.stringify(rows[0])));
    time += 4999;await get();assert.equal(count, 1);
    time++;await get();assert.equal(count, 2);
    await get({ chainId: 8453 });await get({ addressA: addr(2), addressB: addr(0) });assert.equal(count, 4);
    time = 0;await get();assert.equal(count, 5);
  });
});

test('空列表和错误不缓存，错误不伪装为空；容量上限不裁剪响应', async () => {
  let count = 0;
  await serve({ maxCacheBytes: 1, read: async (input) => {
    count++;if (input.addressB === addr(3)) return { body: { data: [], lastUpdated: 1 } };
    if (input.addressB === addr(4)) throw new PancakeError('PANCAKE_HTTP_ERROR', 429, '7');
    if (input.addressB === addr(5)) throw Error('DO_NOT_EXPOSE');
    return { body: pancakeFixture() };
  } }, async (get) => {
    for (let n = 0; n < 2; n++) {
      assert.equal((await (await get()).json()).pools.length, 4);
      assert.deepEqual(await (await get({ addressB: addr(3) })).json(), { chainId: 56, updatedAt: 1, pools: [] });
      const r = await get({ addressB: addr(4) });assert.equal(r.status, 429);assert.equal(r.headers.get('retry-after'), '7');
      assert.deepEqual(await r.json(), { error: 'PANCAKE_HTTP_ERROR' });
      assert.deepEqual(await (await get({ addressB: addr(5) })).json(), { error: 'PANCAKE_UNAVAILABLE' });
    }
    assert.equal(count, 8);
  });
});

test('取消一个共享消费者不取消其他请求；全部取消才终止上游，后续请求可恢复', async () => {
  const jobs = [];
  await serve({ read: (input, signal) => new Promise((resolve, reject) => {
    jobs.push({ signal, resolve });signal.addEventListener('abort', () => reject(new PancakeError('PANCAKE_CANCELLED', 499)), { once: true });
  }) }, async (get) => {
    const first = new AbortController(), second = new AbortController();
    const a = get({}, { signal: first.signal }).catch(() => undefined), b = get({}, { signal: second.signal });
    while (!jobs.length) await delay(2);await delay(20);first.abort();await a;await delay(15);
    assert.equal(jobs[0].signal.aborted, false);jobs[0].resolve({ body: pancakeFixture() });assert.equal((await b).status, 200);
    const third = new AbortController(), c = get({ addressB: addr(3) }, { signal: third.signal }).catch(() => undefined);
    while (jobs.length < 2) await delay(2);third.abort();await c;await delay(15);assert(jobs[1].signal.aborted);
    const d = get({ addressB: addr(3) });while (jobs.length < 3) await delay(2);
    jobs[2].resolve({ body: pancakeFixture() });assert.equal((await d).status, 200);
  });
});

test('实际 HTTP 传输总超时不重试；状态/Retry-After 保留，超大与非 JSON 响应拒绝', async () => {
  let calls = 0, mode = 'ok';
  const server = http.createServer((req, res) => {
    calls++;assert.equal(new URL(req.url, 'http://localhost').searchParams.get('type'), 'full');
    if (mode === 'timeout') return;
    if (mode === 'slow-body') { res.writeHead(200);res.write('{');return; }
    if (mode === '429' || mode === '500') { res.writeHead(Number(mode), { 'retry-after': '4' });res.end('DO_NOT_EXPOSE');return; }
    res.end(mode === 'large' ? 'x'.repeat(10000) : mode === 'json' ? 'not json' : JSON.stringify(pancakeFixture()));
  });
  server.listen(0, '127.0.0.1');await once(server, 'listening');
  const connectionAgent = false;
  const transport = (url, options, callback) => {
    assert.equal(url.origin, 'https://pancakeswap.finance');assert.equal(options.family, 4);
    assert.equal(options.agent, connectionAgent);
    assert.equal(options.headers.authorization, undefined);assert.equal(options.headers.cookie, undefined);
    return http.request({ ...options, agent: false, hostname: '127.0.0.1', port: server.address().port, path: url.pathname + url.search }, callback);
  };
  const read = () => readPancake(pancakeInput, new AbortController().signal, { transport, connectionAgent, maxBytes: 9000, timeoutMs: 60 });
  try {
    assert.equal((await read()).body.data.length, 4);
    for (const [next, code, status] of [['429', 'PANCAKE_HTTP_ERROR', 429], ['500', 'PANCAKE_HTTP_ERROR', 500],
      ['large', 'PANCAKE_RESPONSE_TOO_LARGE', 502], ['json', 'PANCAKE_INVALID_RESPONSE', 502], ['timeout', 'PANCAKE_TIMEOUT', 504],
      ['slow-body', 'PANCAKE_TIMEOUT', 504]]) {
      mode = next;const before = calls;
      await assert.rejects(read, (e) => e.message === code && e.status === status && (next !== '429' || e.retryAfter === '4'));
      assert.equal(calls, before + 1);
    }
  } finally { server.closeAllConnections();await new Promise((r) => server.close(r)); }
});
