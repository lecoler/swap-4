import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { extractPools, parseRequest, transitUrl, TransitError } from '../transit/pools.mjs';
import { createTransitServer } from '../transit/server.mjs';
import { readTransit } from '../transit/transport.mjs';
import { addr, request, query, quote } from './transit-fixtures.mjs';

test('传输可独立指定连接池，保留真实 HTTP 状态且不改变旧接口错误映射',async()=>{
  let status=500,retryAfter='7',calls=0;
  const server=http.createServer((req,res)=>{
    calls++;res.writeHead(status,{'retry-after':retryAfter});res.end('PRIVATE_UPSTREAM_BODY');
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const transport=(url,options,callback)=>{
    assert.equal(options.agent,false);
    return http.request({...options,hostname:'127.0.0.1',port:server.address().port,path:url.pathname+url.search},callback);
  };
  const read=()=>readTransit(request,new AbortController().signal,{transport,connectionAgent:false});
  try{
    await assert.rejects(read,e=>e.status===502&&e.upstreamStatus===500&&!e.message.includes('PRIVATE'));
    status=429;retryAfter=new Date(Date.now()+60000).toUTCString();
    await assert.rejects(read,e=>e.status===429&&e.upstreamStatus===429&&e.upstreamRetryAfter===retryAfter&&Number(e.retryAfter)>0);
    assert.equal(calls,2);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('输入金额保持整数文本；固定官方上游和采样账户，不接收任意 URL', () => {
  const input = parseRequest(query({ amountIn: ((1n << 256n) - 1n).toString() }));
  assert.equal(input.amountIn, ((1n << 256n) - 1n).toString());
  const url = transitUrl(input);
  assert.equal(url.origin, 'https://aggserver.transit.finance');
  assert.equal(url.searchParams.get('amountIn'), input.amountIn);
  assert.equal(url.searchParams.get('issuer'), addr(0x456));
  for (const params of [query({ amountIn: '1e6' }), query({ amountIn: '0' }), query({ amountIn: (1n << 256n).toString() }),
    query({ url: 'http://127.0.0.1' }), query({ tokenOut: addr(1) }), query({ chainId: '-1' }), query({ decimalsIn: '256' }),
    new URLSearchParams(`${query()}&chainId=1`)]) assert.throws(() => parseRequest(params), /INVALID_PARAMS/);
});

for (const [type, protocol] of [['V2', 0], ['V3', 1], ['V4', 2]]) {
  test(`${type} 提取与跨路由去重，只保留池身份字段`, () => {
    const result = extractPools(quote(request, type), request);
    assert.equal(result.pools.length, 1);
    assert.equal(result.pools[0].protocol, protocol);
    assert.equal(result.coverage, 'partial');
    assert(!JSON.stringify(result).includes('DO_NOT_EXPOSE'));
    assert(!('approveContract' in result));
    assert(!('source' in result));
    assert.equal(result.pools[0].fee, type === 'V3' ? 500 : undefined);
    if (type === 'V4') assert.equal(result.pools[0].key.fee, 0x800000, '必须保留动态费率标记，不能拿路线当前费率覆盖');
  });
}
test('无完整 V4 Key 时只给身份线索，不虚构 Hook、费率或深度', () => {
  const body = quote(), data = body.data.simulate.data.data;
  data.v4_pool_info_map = {}; data.routes[0].v4_pool_info_map = {};
  const pool = extractPools(body, request).pools[0];
  assert.equal(pool.key, undefined);
  assert.equal(pool.fee, undefined);
  assert.equal(pool.liquidity, undefined);
});
test('V2/V3 只有路线内的地址索引时仍能提取', () => {
  for (const type of ['V2', 'V3']) {
    const body = quote(request, type), data = body.data.simulate.data.data;
    delete data.pool_info_map; delete data.v3_pool_info_map;
    const result = extractPools(body, request);
    assert.equal(result.pools.length, 1); assert.equal(result.skipped, 0);
    if (type === 'V3') assert.equal(result.pools[0].fee, 500);
  }
});
test('跨链身份、未知协议和异构 V4 Key 不作为有效池；冲突身份剔除', () => {
  for (const kind of ['chain', 'protocol', 'parameters', 'conflict']) {
    const body = quote(), data = body.data.simulate.data.data;
    const key = Object.keys(data.pool_info_map)[0];
    if (kind === 'chain') { data.routes = []; data.pool_info_map[`1:${key.split(':')[1]}`] = data.pool_info_map[key]; delete data.pool_info_map[key]; }
    if (kind === 'protocol') data.pool_info_map[key].pair_type = '__proto__';
    if (kind === 'parameters') Object.values(data.v4_pool_info_map)[0].parameters = '0x1234';
    if (kind === 'conflict') {
      const routeKey = Object.keys(data.routes[0].pool_info_map)[0];
      data.routes[0].pool_info_map[routeKey] = { ...data.pool_info_map[key], token1: addr(3) };
    }
    assert.equal(extractPools(body, request).pools.length, 0, kind);
  }
});
test('未知响应结构和上游业务失败明确报错，不伪装为空列表', () => {
  assert.throws(() => extractPools({ result: -1 }, request), /TRANSIT_QUOTE_FAILED/);
  const body = quote(); body.data.srcToken = addr(3);
  assert.throws(() => extractPools(body, request), /PAIR_MISMATCH/);
  body.data.srcToken = request.tokenIn; delete body.data.simulate.data.data.routes;
  assert.throws(() => extractPools(body, request), /METADATA_UNAVAILABLE/);
});
test('空路线正常返回空列表，原生币地址与链 ID 不写死', () => {
  const input = { ...request, chainId: 8453, tokenIn: addr(0) };
  assert.equal(extractPools(quote(input), input).pools[0].token0, addr(0));
  const body = quote(input); body.data.simulate.data.data = { routes: [] };
  assert.equal(extractPools(body, input).status, 'empty');
});

test('HTTP 接口只返回归一化数据，取消请求会取消上游，错误不泄漏原文', async () => {
  let calls = 0, cancelled;
  const abortSeen = new Promise((resolve) => { cancelled = resolve; });
  const server = createTransitServer({ read: async (input, signal) => {
    calls++;
    if (input.amountIn === '2') throw new TransitError('TRANSIT_RATE_LIMITED', 429, '3');
    if (input.amountIn === '3') throw new Error('upstream confidential payload');
    if (input.amountIn === '4') return new Promise((_, reject) => signal.addEventListener('abort', () => { cancelled(); reject(new Error('abort')); }));
    return { body: quote(input) };
  } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/pools/quote?${query({ url: 'http://localhost' })}`)).status, 400);
    assert.equal((await fetch(`${base}/transit/quote`)).status, 404);
    assert.equal((await fetch(`${base}/transit/pools?${query()}`)).status, 404);
    assert.equal(calls, 0);
    const response = await fetch(`${base}/pools/quote?${query()}`);
    assert.equal(response.status, 200); assert.equal((await response.json()).pools.length, 1);
    const limited = await fetch(`${base}/pools/quote?${query({ amountIn: '2' })}`);
    assert.equal(limited.status, 429); assert.equal(limited.headers.get('retry-after'), '3');
    const failed = await fetch(`${base}/pools/quote?${query({ amountIn: '3' })}`);
    assert.deepEqual(await failed.json(), { error: 'TRANSIT_UNAVAILABLE' });
    const controller = new AbortController();
    const pending = fetch(`${base}/pools/quote?${query({ amountIn: '4' })}`, { signal: controller.signal }).catch(() => undefined);
    while (calls < 4) await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort(); await pending;
    await Promise.race([abortSeen, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('abort not forwarded')), 1000); timer.unref(); })]);
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
});

test('不同用户共享五秒池身份缓存，隔离链、方向和采样金额，命中不续期，空结果和失败不缓存', async () => {
  let calls = 0, time = 10_000;
  const server = createTransitServer({ now: () => time, read: async (input) => {
    calls++;
    if (input.amountIn === '3') throw new TransitError('TRANSIT_QUOTE_FAILED');
    const body = quote(input);
    if (input.amountIn === '2') body.data.simulate.data.data = { routes: [] };
    return { body };
  } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const get = async (params = {}, origin = 'https://app.muskswap.club') => (await fetch(`http://127.0.0.1:${server.address().port}/pools/quote?${query(params)}`, { headers: { origin } })).json();
  try {
    const first = await get();assert.equal(calls, 1);
    time += 4999;assert.deepEqual(await get({}, 'https://www.muskswap.club'), first);assert.equal(calls, 1);
    time += 1;await get();assert.equal(calls, 2);
    await get({ chainId: '56' });await get({ tokenIn: request.tokenOut, tokenOut: request.tokenIn });
    assert.equal(calls, 4);
    for (const amountIn of ['2', '3']) { await get({ amountIn });await get({ amountIn }); }
    assert.equal(calls, 8);
    assert(!('source' in first));assert(!('amountOut' in first));
  } finally { server.closeAllConnections();await new Promise((resolve) => server.close(resolve)); }
});

test('Transit 同参数并发只回源一次，成功写入后开始五秒有效期', async () => {
  let calls = 0, time = 0;
  const server = createTransitServer({ now: () => time, read: async (input) => {
    calls++;await new Promise((r) => setTimeout(r, 30));time += 4000;return { body: quote(input) };
  } });
  server.listen(0, '127.0.0.1');await once(server, 'listening');
  const get = async () => (await fetch(`http://127.0.0.1:${server.address().port}/pools/quote?${query()}`)).json();
  try {
    const rows = await Promise.all(Array.from({ length: 10 }, get));
    assert.equal(calls, 1);assert(rows.every((row) => JSON.stringify(row) === JSON.stringify(rows[0])));
    time += 4999;await get();assert.equal(calls, 1);
    time++;await get();assert.equal(calls, 2);
  } finally { server.closeAllConnections();await new Promise((r) => server.close(r)); }
});
