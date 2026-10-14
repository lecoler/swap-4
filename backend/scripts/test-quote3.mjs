import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { createTransitServer, readTransit } from '../transit/server.mjs';
import { extractDexs, readQuote3 } from '../transit/quote3.mjs';
import { TransitError } from '../transit/pools.mjs';
import { addr, query, request, dexQuote } from './transit-fixtures.mjs';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function serve(options, testBody) {
  const server = createTransitServer({ quote3: options });server.listen(0, '127.0.0.1');await once(server, 'listening');
  const get = (params = {}, options = {}) => fetch(`http://127.0.0.1:${server.address().port}/pools/quote3?${query(params)}`, options);
  try { await testBody(get); } finally { server.closeAllConnections();await new Promise((r) => server.close(r)); }
}

test('quote3 直接提取 dexs，绝不访问 simulate；保留所有路线、分配比例和整数字符串', () => {
  const body = dexQuote();
  Object.defineProperty(body.data, 'simulate', { get() { throw Error('simulate must not be accessed'); } });
  body.data.dexs = [25, 75].map((ratio) => ({ ...body.data.dexs[0], ratio, amountOut: ((1n << 256n) - 1n).toString() }));
  const result = extractDexs(body, request, 123);
  assert.deepEqual(result, { chainId: request.chainId, updatedAt: 123, dexs: body.data.dexs });
  assert(!JSON.stringify(result).includes('DO_NOT_EXPOSE'));assert(!('pools' in result));
  delete body.data.dexs[0].partPrice;assert(!('partPrice' in extractDexs(body, request).dexs[0]));
});

test('缺失 dexs、业务失败、币对不符和非法路线明确报错，不伪装成空数组', () => {
  const mutations = [
    (b) => { b.result = -1; }, (b) => { delete b.data.dexs; },
    (b) => { b.data.srcToken = addr(99); }, (b) => { b.data.dexs[0].amountOut = 123; },
    (b) => { b.data.dexs[0].bestPath = ['https://evil.invalid']; }, (b) => { b.data.dexs[0].ratio = 101; },
  ];
  for (const mutate of mutations) { const body = dexQuote();mutate(body);assert.throws(() => extractDexs(body, request), TransitError); }
  const empty = dexQuote();empty.data.dexs = [];assert.deepEqual(extractDexs(empty, request, 1).dexs, []);
});

test('quote3 六参数同输入跨用户五秒缓存和并发合并，不续期；金额、链、方向隔离', async () => {
  let calls = 0, time = 0;
  await serve({ now: () => time, read: async (input) => { calls++;await delay(20);return { body: dexQuote(input) }; } }, async (get) => {
    const rows = await Promise.all(Array.from({ length: 12 }, async (_, i) => (await get({}, { headers: { origin: i % 2 ? 'https://www.muskswap.club' : 'https://app.muskswap.club' } })).json()));
    assert.equal(calls, 1);assert(rows.every((r) => JSON.stringify(r) === JSON.stringify(rows[0])));
    time = 4999;assert.deepEqual(await (await get()).json(), rows[0]);assert.equal(calls, 1);
    time = 5000;await get();assert.equal(calls, 2);
    await get({ amountIn: '2' });await get({ chainId: 56 });await get({ tokenIn: request.tokenOut, tokenOut: request.tokenIn });assert.equal(calls, 5);
    assert.equal((await get({ url: 'http://localhost' })).status, 400);
    assert.equal((await get({ issuer: addr(1) })).status, 400);
    assert.equal((await get({}, { method: 'POST' })).status, 405);assert.equal(calls, 5);
  });
});

test('quote3 空数组与错误不缓存，429/500 保留状态且隐藏上游原文', async () => {
  let calls = 0;
  await serve({ read: async (input) => {
    calls++;
    if (input.amountIn === '2') throw new TransitError('TRANSIT_HTTP_ERROR', 429, '3');
    if (input.amountIn === '3') throw new TransitError('TRANSIT_HTTP_ERROR', 500);
    if (input.amountIn === '4') throw Error('DO_NOT_EXPOSE');
    const body = dexQuote(input);body.data.dexs = [];return { body };
  } }, async (get) => {
    for (let n = 0; n < 2; n++) {
      assert.deepEqual((await (await get()).json()).dexs, []);
      const limited = await get({ amountIn: '2' });assert.equal(limited.status, 429);assert.equal(limited.headers.get('retry-after'), '3');
      assert.equal((await get({ amountIn: '3' })).status, 500);
      const failed = await get({ amountIn: '4' });assert.equal(failed.status, 502);assert.deepEqual(await failed.json(), { error: 'TRANSIT_UNAVAILABLE' });
    }
    assert.equal(calls, 8);
  });
});

test('quote3 消费者独立取消，全部取消才终止上游', async () => {
  const jobs = [];
  await serve({ read: (input, signal) => new Promise((resolve, reject) => {
    jobs.push({ input, signal, resolve });signal.addEventListener('abort', () => reject(Error('cancelled')), { once: true });
  }) }, async (get) => {
    const controller = new AbortController();
    const a = get({}, { signal: controller.signal }).catch(() => undefined), b = get();
    while (!jobs.length) await delay(2);await delay(30);controller.abort();await a;await delay(10);
    assert.equal(jobs.length, 1);assert.equal(jobs[0].signal.aborted, false);
    jobs[0].resolve({ body: dexQuote(jobs[0].input) });assert.equal((await b).status, 200);
    const second = new AbortController(), c = get({ amountIn: '2' }, { signal: second.signal }).catch(() => undefined);
    while (jobs.length < 2) await delay(2);second.abort();await c;await delay(20);assert(jobs[1].signal.aborted);
  });
});

test('quote3 固定 TokenPocket 上游，旧 quote 保留 Transit；真实 HTTP 错误、超时和大小限制不重试', async () => {
  let calls = 0, mode = 'ok', expectedHost = 'aggserver.mytokenpocket.vip';
  const server = http.createServer((_req, res) => {
    calls++;
    if (mode === 'slow') { res.writeHead(200);res.write('{');return; }
    if (/^\d+$/.test(mode)) { res.writeHead(Number(mode), { 'retry-after': '4' });res.end('DO_NOT_EXPOSE');return; }
    res.end(mode === 'large' ? 'x'.repeat(9000) : mode === 'json' ? 'invalid' : JSON.stringify(dexQuote()));
  });
  server.listen(0, '127.0.0.1');await once(server, 'listening');
  const options = { timeoutMs: 70, maxBytes: 8000, transport: (url, opts, cb) => {
    assert.equal(url.hostname, expectedHost);assert.equal(url.pathname, '/v3/transit/swap');assert.equal(opts.family, 4);
    if (expectedHost.includes('mytokenpocket')) assert.equal(url.searchParams.get('liquiditySources'), '');
    assert.equal(url.searchParams.get('issuer'), addr(0x456));assert.equal(opts.headers.authorization, undefined);assert.equal(opts.headers.cookie, undefined);
    return http.request({ ...opts, agent: false, hostname: '127.0.0.1', port: server.address().port, path: url.pathname + url.search }, cb);
  } };
  const read = () => readQuote3(request, new AbortController().signal, options);
  try {
    assert.equal((await read()).body.data.dexs.length, 1);
    for (const [value, code, status] of [['429', 'TRANSIT_RATE_LIMITED', 429], ['500', 'TRANSIT_HTTP_ERROR', 500],
      ['404', 'TRANSIT_HTTP_ERROR', 404], ['302', 'TRANSIT_HTTP_ERROR', 502],
      ['large', 'TRANSIT_RESPONSE_TOO_LARGE', 502], ['json', 'TRANSIT_INVALID_JSON', 502], ['slow', 'TRANSIT_TIMEOUT', 504]]) {
      mode = value;const before = calls;
      await assert.rejects(read, (e) => e.message === code && e.status === status && (value !== '429' || e.retryAfter === '4'));
      assert.equal(calls, before + 1);
    }
    mode = '500';expectedHost = 'aggserver.transit.finance';
    await assert.rejects(readTransit(request, new AbortController().signal, options), (e) => e.status === 502);
  } finally { server.closeAllConnections();await new Promise((r) => server.close(r)); }
});
