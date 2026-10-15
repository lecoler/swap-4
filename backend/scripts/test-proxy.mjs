// 默认使用本地 Nginx + HTTPS 模拟上游；--live 显式验证公开域名，不加载用户凭据。
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTransitServer, readTransit } from '../transit/server.mjs';
import { readGraph, GraphError } from '../graph/query.mjs';
import { createGraphKeyReader } from '../graph/key-pool.mjs';
import { query, quote, dexQuote } from './transit-fixtures.mjs';
import { readQuote3 } from '../transit/quote3.mjs';
import { readPancake } from '../pancake/candidates.mjs';
import { pancakeFixture, pancakeQuery } from './pancake-fixtures.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(scripts, '../proxy');
const root = path.resolve(scripts, '../..');
const lanOrigin = 'http://192.168.31.200:3000';
if (process.argv.includes('--live')) { await verifyLive(); process.exit(0); }
const nginx = process.argv[2];
const openssl = process.argv[3] || 'openssl';
if (!nginx) throw new Error('用法：node backend/scripts/test-proxy.mjs <nginx 可执行文件> [openssl 可执行文件]');
const temporary = path.join(root, '.tmp/backend-proxy');
await mkdir(temporary, { recursive: true });
const run = await mkdtemp(path.join(temporary, 'test-'));
const filename = (name) => path.join(run, name).replaceAll('\\', '/');
const prefix = `${run.replaceAll('\\', '/')}/`;
for (const dir of ['logs', 'temp/client', 'temp/proxy', 'temp/market']) await mkdir(filename(dir), { recursive: true });

function command(executable, args) {
  const result = spawnSync(executable, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(executable)} 执行失败：${result.stderr}`);
  return result;
}
command(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-keyout', filename('fixture.key'), '-out', filename('fixture.crt'),
  '-subj', '/CN=gateway.thegraph.com', '-addext', 'subjectAltName=DNS:gateway.thegraph.com,DNS:aggserver.transit.finance,DNS:aggserver.mytokenpocket.vip,DNS:api.dexscreener.com,DNS:api.geckoterminal.com,DNS:pancakeswap.finance']);

const received = [];
const held = [];
const mock = https.createServer({ key: await readFile(filename('fixture.key')), cert: await readFile(filename('fixture.crt')) }, async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  received.push({ url: req.url, body, headers: req.headers, servername: req.socket.servername, socket: req.socket.remotePort });
  if (body === '{"rotate":true}' && req.headers.authorization === `Bearer ${'a'.repeat(32)}`) {
    res.setHeader('Content-Type', 'application/json');
    res.end('{"errors":[{"message":"auth error: spend limit exceeded for this API key"}]}');return;
  }
  if (body === '{"hold":true}') await new Promise((resolve) => held.push(resolve));
  const params = new URL(req.url, 'https://localhost').searchParams;
  if (req.headers.host === 'aggserver.mytokenpocket.vip') {
    res.setHeader('Content-Type', 'application/json');res.setHeader('Set-Cookie', 'DO_NOT_EXPOSE');
    if (params.get('amountIn') === '95' || params.get('amountIn') === '99') {
      res.statusCode = params.get('amountIn') === '95' ? 429 : 500;
      res.setHeader('Retry-After', '3');res.end('{"msg":"DO_NOT_EXPOSE"}');return;
    }
    res.end(JSON.stringify(dexQuote({ chainId: Number(params.get('chainId')), tokenIn: params.get('token0'),
      tokenOut: params.get('token1'), amountIn: params.get('amountIn') })));return;
  }
  if (req.url.startsWith('/api/pools/candidates')) {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Set-Cookie', 'DO_NOT_EXPOSE');
    res.end(JSON.stringify(pancakeFixture(Number(params.get('chainId')))));return;
  }
  if (req.url.startsWith('/token-pairs/') || req.url.startsWith('/api/v2/networks/')) {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public,max-age=999');
    res.setHeader('X-Accel-Expires', '999');
    res.setHeader('Set-Cookie', 'upstream-cookie=not-for-browser');
    const marker = req.url.match(/\/0x0{36}(\d{4})(?:\/|$)/)?.[1];
    if (marker === '0888') return;
    if (marker === '0429' || marker === '0500' || marker === '0599' || marker === '0404') {
      res.statusCode = Number(marker);
      if (marker === '0429') res.setHeader('Retry-After', '3');
      res.end('{"msg":"DO_NOT_EXPOSE"}');return;
    }
    if (marker === '0777') await new Promise((resolve) => setTimeout(resolve, 150));
    res.end(JSON.stringify({ request: req.url, host: req.headers.host, visit: received.length }));return;
  }
  if (params.get('amountIn') === '98') return;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', 'https://upstream.invalid');
  res.setHeader('Set-Cookie', 'upstream-cookie=not-for-browser');
  res.setHeader('Cache-Control', 'public,max-age=999');
  res.statusCode = params.get('amountIn') === '99' ? 503 : 200;
  if (req.url.startsWith('/v3/transit/swap')) {
    if (params.get('amountIn') === '97') { res.end('x'.repeat(2 * 1024 * 1024 + 1)); return; }
    if (params.get('amountIn') === '96') { res.end('<html>unavailable</html>'); return; }
    if (params.get('amountIn') === '95') { res.statusCode = 429; res.setHeader('Retry-After', '3'); }
    if (params.get('amountIn') === '94') { res.statusCode = 429; res.setHeader('Retry-After', new Date(Date.now() + 60_000).toUTCString()); }
    res.end(JSON.stringify(quote({ chainId: Number(params.get('chainId')), tokenIn: params.get('token0'), tokenOut: params.get('token1') })));
  } else if (body.includes('common0:pools') || body.includes('pair0:pools')) {
    const data = { _meta: { hasIndexingErrors: false, block: { timestamp: 100 } } };
    for (const match of body.matchAll(/(common0|pair0):pools/g)) data[match[1]] = [{ id: match[1] }];
    res.end(JSON.stringify({ data }));
  } else res.end('{"data":{"amount":"123456789012345678901234567890"}}');
});
mock.listen(0, '127.0.0.1');
await once(mock, 'listening');
const mockPort = mock.address().port;
let tlsName;
const ca = await readFile(filename('fixture.crt'));
let testKeys = { version: 1, revision: 'test', keys: ['a'.repeat(32)] };
const graphRead = createGraphKeyReader({
  store: { get: async () => {
    if (!testKeys) throw new GraphError('SUBGRAPH_KEYS_UNAVAILABLE', 503);
    return testKeys;
  } },
  read: (id, auth, body, signal, options) => readGraph(id, auth, body, signal, { ...options, transport: graphTransport }),
});
const graphTransport = (url, options, callback) => {
  const target = new URL(url);target.hostname = '127.0.0.1';target.port = String(mockPort);
  return https.request(target, { ...options, ca, servername: tlsName ?? url.hostname,
    headers: { ...options.headers, host: url.host } }, callback);
};
const transit = createTransitServer({ read: (input, signal) => readTransit(input, signal, {
  transport: (url, options, callback) => {
    const target = new URL(url); target.hostname = '127.0.0.1'; target.port = String(mockPort);
    return https.request(target, { ...options, ca, servername: tlsName ?? url.hostname,
      headers: { ...options.headers, host: url.host } }, callback);
  },
}), graph: { read: graphRead }, pancake: { read: (input, signal) => readPancake(input, signal, { transport: graphTransport }) },
quote3: { read: (input, signal) => readQuote3(input, signal, { transport: graphTransport }) },
market: { transport: graphTransport } });
transit.listen(0, '127.0.0.1'); await once(transit, 'listening');
const poolsUrl = (overrides = {}) => `/pools/quote?${query(overrides)}`;
const reservation = net.createServer();
reservation.listen(0, '127.0.0.1');
await once(reservation, 'listening');
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));

for (const name of ['subgraphs.conf', 'cors.conf', 'request-filter.conf', 'market-maps.conf', 'market-locations.conf']) {
  let text = await readFile(path.join(source, name), 'utf8');
  await writeFile(filename(name), text);
}
await writeFile(filename('trusted-proxies.conf'), 'set_real_ip_from 127.0.0.1; real_ip_header X-Forwarded-For; real_ip_recursive on;\n');
const config = (await readFile(path.join(source, 'nginx.conf'), 'utf8'))
  .replace('worker_processes auto;', 'worker_processes 1;')
  .replace('listen 18064;', `listen 127.0.0.1:${port};`)
  .replaceAll('/etc/muskswap-proxy/', prefix)
  .replace('/etc/ssl/certs/ca-certificates.crt', filename('fixture.crt'))
  .replace('server unix:/run/muskswap-transit/api.sock;', `server 127.0.0.1:${transit.address().port};`);
await writeFile(filename('nginx.conf'), config);
const nginxArgs = ['-p', prefix, '-c', filename('nginx.conf')];
const results = [];
let running;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(route, { ip = '192.0.2.1', method = 'GET', headers = {}, body } = {}) {
  // Raw HTTP preserves deliberately invalid Fetch Metadata; fetch rewrites Sec-Fetch-Mode.
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: route, method,
      headers: { 'X-Forwarded-For': ip, Origin: 'https://app.muskswap.club',
        'User-Agent': 'MuskSwap-Validation/1', ...headers }, signal: AbortSignal.timeout(15000) }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: new Headers(res.headers),
        body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject); req.end(body);
  });
}
async function start() {
  command(nginx, [...nginxArgs, '-t']);
  running = spawn(nginx, [...nginxArgs, '-g', 'daemon off;'], { windowsHide: true, stdio: 'ignore' });
  for (let n = 0; n < 50; n++) {
    if (running.exitCode !== null) throw new Error('本地 Nginx 启动失败');
    try { if ((await request('/health')).status === 200) return; } catch { /* 等待本地端口就绪 */ }
    await pause(100);
  }
  throw new Error('本地 Nginx 未就绪');
}
async function stop() {
  if (!running || running.exitCode !== null) return;
  command(nginx, [...nginxArgs, '-s', 'quit']);
  for (let n = 0; n < 100 && running.exitCode === null; n++) await pause(100);
  assert.notEqual(running.exitCode, null, '本次测试的 Nginx 未退出');
  running = undefined;
}
async function test(name, action) {
  await action();
  results.push(name);
  console.log(`PASS ${name}`);
}
function cors(response, origin = 'https://app.muskswap.club') {
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('vary'), 'Origin');
  assert.equal(response.headers.get('access-control-allow-credentials'), null);
}

try {
  await start();
  const marketToken = (marker) => `0x${String(marker).padStart(40, '0')}`;
  const dex = (marker, network = 'robinhood') => `/market/dexscreener/token-pairs/v1/${network}/${marketToken(marker)}`;
  const gecko = (marker, page = 1) => `/market/geckoterminal/api/v2/networks/robinhood/tokens/${marketToken(marker)}/pools?page=${page}`;
  await test('市场反代只开放固定路径与参数，沿用来源过滤和预检', async () => {
    const before = received.length;
    for (const [route, status] of [[`${dex(1)}?url=http://127.0.0.1`, 400], [gecko(1, 999), 400],
      ['/market/geckoterminal/api/v2/networks/bad%40network/tokens/a/pools', 404],
      [dex(1, 'bad%40network'), 404], [dex(1, 'bsc') + '/extra', 404],
      ['/market/dexscreener/token-pairs/v1/bsc/token%2Fextra', 404],
      ['/market/geckoterminal/api/v2/networks/new-chain/tokens/a/pools/extra', 404],
      ['/market/geckoterminal/api/v2/networks/robinhood/new_pools', 404]]) {
      const response = await request(route);assert.equal(response.status, status);assert.equal(response.body, '');cors(response);
    }
    const denied = await request(dex(1), { headers: { Origin: 'https://evil.invalid' } });
    assert.equal(denied.status, 403);assert.equal(denied.body, '');cors(denied, null);
    const method = await request(dex(1), { method: 'POST', body: 'ignored' });
    assert.equal(method.status, 405);assert.equal(method.body, '');
    const preflight = await request(dex(1), { method: 'OPTIONS' });assert.equal(preflight.status, 204);cors(preflight);
    assert.equal(received.length, before);
  });
  await test('DEX 与 Gecko 不枚举网络，非 EVM 标识可回源且缓存按网络和接口隔离', async () => {
    const before = received.length;
    const samples = [['robinhood', marketToken('0789')], ['bsc', marketToken('0789')],
      ['xlayer', marketToken('0789')], ['solana', 'So11111111111111111111111111111111111111112'],
      ['sui', `0x${'1'.repeat(64)}`], ['new-chain_2', 'opaque.asset:pool_~123-ABC']];
    for (const [network, address] of samples) {
      for (const [provider, route] of [
        ['dexscreener', `/token-pairs/v1/${network}/${address}`],
        ['geckoterminal', `/api/v2/networks/${network}/tokens/${address}/pools?page=1`],
        ['geckoterminal', `/api/v2/networks/${network}/pools/${address}/ohlcv/hour?token=base&aggregate=4&limit=100&currency=usd`],
      ]) {
        const proxy = `/market/${provider}${route}`;
        const response = await request(proxy);assert.equal(response.status, 200);cors(response);
        assert.equal(received.at(-1).url, route);
        assert.equal(received.at(-1).headers.host, `api.${provider}.com`);
        assert.equal((await request(proxy)).body, response.body);
        assert.equal((await request(proxy, { method: 'OPTIONS' })).status, 204);
      }
    }
    assert.equal(received.length - before, samples.length * 3);
    for (const provider of ['dexscreener', 'geckoterminal']) {
      const route = provider === 'dexscreener' ? dex('0429', 'new-chain_2')
        : `/market/geckoterminal/api/v2/networks/new-chain_2/tokens/${marketToken('0429')}/pools`;
      const response = await request(route);
      assert.equal(response.status, 429);assert.equal(response.body, '');
      assert.equal(response.headers.get('retry-after'), '3');
    }
  });
  await test('市场错误保留 429/500/404/599 和 Retry-After，正文为空且不缓存', async () => {
    for (const marker of ['0429', '0500', '0404', '0599']) {
      const before = received.length;
      for (let n = 0; n < 2; n++) {
        const response = await request(dex(marker));
        assert.equal(response.status, Number(marker));assert.equal(response.body, '');cors(response);
        assert.equal(response.headers.get('retry-after'), marker === '0429' ? '3' : null);
      }
      assert.equal(received.length - before, 2);
    }
  });
  await test('市场不同请求复用 TLS 连接，两个固定上游隔离且错误后仍可复用', async () => {
    await request(dex('0811'));const dexSocket = received.at(-1).socket;
    await request(dex('0812'));assert.equal(received.at(-1).socket, dexSocket);
    await request(gecko('0811'));const geckoSocket = received.at(-1).socket;
    assert.notEqual(geckoSocket, dexSocket);
    await request(gecko('0812'));assert.equal(received.at(-1).socket, geckoSocket);
    await request(dex('0429'));await request(dex('0813'));assert.equal(received.at(-1).socket, dexSocket);
  });
  await test('市场缓存按完整请求隔离、合并同时回源、命中不续期且强制五秒过期', async () => {
    const before = received.length;
    const initial = await request(dex('0777'), { headers: { Cookie: 'client=yes', Authorization: 'Bearer client' } });
    assert.equal(initial.status, 200);cors(initial);
    const actual = received.at(-1);
    assert.equal(actual.servername, 'api.dexscreener.com');assert.equal(actual.headers.host, 'api.dexscreener.com');
    assert.equal(actual.headers.cookie, undefined);assert.equal(actual.headers.authorization, undefined);
    assert.equal(initial.headers.get('set-cookie'), null);
    assert.equal((await request(dex('0777'), { headers: { Origin: 'https://muskswap.club' } })).body, initial.body);
    const burst = await Promise.all(Array.from({ length: 8 }, () => request(gecko('0777'))));
    assert(burst.every((r) => r.status === 200 && r.body === burst[0].body));
    assert.equal(received.length - before, 2);
    await request(gecko('0777', 2));await request(gecko('0778'));assert.equal(received.length - before, 4);
    const candles = `/market/geckoterminal/api/v2/networks/solana/pools/So11111111111111111111111111111111111111112/ohlcv/hour?token=base&aggregate=4&limit=100&currency=usd`;
    const candle = await request(candles);assert.equal(candle.status, 200);
    await pause(3300);assert.equal((await request(dex('0777'))).body, initial.body);
    await pause(2800);assert.notEqual((await request(dex('0777'))).body, initial.body);
  });
  await test('健康检查、固定路由、方法与正文大小限制', async () => {
    assert.equal(JSON.parse((await request('/health')).body).service, 'muskswap-proxy');
    assert.equal(JSON.parse((await request('/v1/health')).body).service, 'muskswap-proxy');
    for (const route of ['/graph/unknown/v2', '/graph/ethereum/v2/extra', '/proxy?url=http://example.com', '/transit/quote', '/transit/pools']) {
      const response = await request(route);
      assert.equal(response.status, 404);
      cors(response);
    }
    assert.equal((await request('/graph/ethereum/v2')).status, 405);
    assert.equal((await request('/pools/quote', { method: 'POST' })).status, 405);
    assert.equal((await request('/graph/ethereum/v2', { method: 'POST', body: 'a'.repeat(65537) })).status, 413);
  });
  await test('三个生产域名、本机回环及已确认局域网来源通过，CORS 精确返回来源', async () => {
    for (const origin of ['https://app.muskswap.club', 'https://muskswap.club', 'https://www.muskswap.club',
      'http://localhost:5173', 'http://127.0.0.1:43210', 'https://localhost:5173', 'http://[::1]:5173', lanOrigin]) {
      const response = await request(poolsUrl(), { headers: { Origin: origin, Referer: `${origin}/swap`,
        'Sec-Fetch-Site': origin.includes('muskswap.club') ? 'same-site' : 'cross-site',
        'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' } });
      assert.equal(response.status, 200, origin); cors(response, origin);
    }
  });
  await test('局域网开发来源支持 Graph、Transit、市场接口与预检，Referer 边界仍生效', async () => {
    const headers = { Origin: lanOrigin, Referer: `${lanOrigin}/swap`, 'Sec-Fetch-Site': 'cross-site' };
    for (const route of ['/graph/ethereum/v2', '/pools/quote', dex(1), gecko(1)]) {
      const response = await request(route, { method: 'OPTIONS', headers });
      assert.equal(response.status, 204); cors(response, lanOrigin);
    }
    for (const [route, method] of [['/graph/ethereum/v2', 'POST'], [poolsUrl(), 'GET'], [dex(1), 'GET'], [gecko(1), 'GET']]) {
      const response = await request(route, { method, headers, ...(method === 'POST' ? { body: '{"query":"{_meta{block{number}}}"}' } : {}) });
      assert.equal(response.status, 200); cors(response, lanOrigin);
    }
    const originOnly = await request(poolsUrl(), { headers: { Origin: lanOrigin, Referer: '' } });
    assert.equal(originOnly.status, 200); cors(originOnly, lanOrigin);
    for (const referer of [lanOrigin, `${lanOrigin}/swap`]) {
      const response = await request(poolsUrl(), { headers: { Origin: '', Referer: referer } });
      assert.equal(response.status, 200); cors(response, null);
    }
    const before = received.length;
    for (const referer of [`${lanOrigin}.evil.invalid/`, `${lanOrigin}@evil.invalid/`,
      'http://192.168.31.200:30000/', 'http://192.168.31.201:3000/', 'http://192x168x31x200:3000/']) {
      const response = await request(poolsUrl(), { headers: { Origin: lanOrigin, Referer: referer } });
      assert.equal(response.status, 403, referer); cors(response, lanOrigin);
    }
    assert.equal(received.length, before);
  });
  await test('域名后缀、用户信息、额外端口及 null Origin 被拒绝且不回源', async () => {
    const before = received.length;
    for (const origin of ['https://evil.invalid', 'https://app.muskswap.club.evil.invalid',
      'https://app.muskswap.club@evil.invalid', 'https://other.muskswap.club', 'http://app.muskswap.club',
      'https://app.muskswap.club:8443', 'null', 'http://localhost.evil.invalid:5173', 'http://192.168.1.1:5173',
      `${lanOrigin}.evil.invalid`, `${lanOrigin}@evil.invalid`, 'http://192.168.31.200:30000',
      'http://192.168.31.201:3000', 'https://192.168.31.200:3000', `${lanOrigin}/`]) {
      for (const [route, method] of [['/graph/ethereum/v2', 'POST'], [poolsUrl(), 'GET'], ['/graph/ethereum/v2', 'OPTIONS']]) {
        const response = await request(route, { method, headers: { Origin: origin } });
        assert.equal(response.status, 403, origin);
        assert.equal(JSON.parse(response.body).error, 'REQUEST_FILTERED'); cors(response, null);
      }
    }
    assert.equal(received.length, before);
  });
  await test('明显工具和异常浏览器上下文被拒绝，不因合法 Origin 绕过', async () => {
    const before = received.length;
    const denied = ['curl/8.0', 'Wget/1.0', 'python-requests/2.0', 'python-urllib/3.0', 'node', 'undici',
      'Go-http-client/1.1', 'PostmanRuntime/7.0', 'axios/1.0'].map((ua) => ({ 'User-Agent': ua }));
    denied.push({ Referer: 'https://evil.invalid/' }, { Referer: 'https://app.muskswap.club.evil.invalid/' },
      { Referer: 'https://app.muskswap.club@evil.invalid/' }, { 'Sec-Fetch-Mode': 'navigate' },
      { 'Sec-Fetch-Mode': 'no-cors' }, { 'Sec-Fetch-Dest': 'document' },
      { Origin: '', 'Sec-Fetch-Site': 'cross-site' });
    for (const headers of denied) {
      const response = await request(poolsUrl(), { headers });
      assert.equal(response.status, 403, JSON.stringify(headers));
      assert.equal(JSON.parse(response.body).error, 'REQUEST_FILTERED');
    }
    assert.equal(received.length, before);
  });
  await test('旧钱包缺少可选头仍可用，无来源拒绝，伪装来源不构成身份认证', async () => {
    for (const ua of ['', 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X)',
      'Mozilla/5.0 (Linux; Android 10; wv) Chrome/80.0.3987.99', 'WalletBrowser/1']) {
      const response = await request(poolsUrl(), { headers: { Referer: '', 'User-Agent': ua } });
      assert.equal(response.status, 200); cors(response);
    }
    assert.equal((await request(poolsUrl(), { headers: { Origin: '', Referer: '' } })).status, 403);
    assert.equal((await request('/graph/ethereum/v2', { method: 'POST', headers: { Origin: '', Referer: '' } })).status, 403);
    const refererOnly = await request(poolsUrl(), { headers: { Origin: '', Referer: 'https://app.muskswap.club/swap' } });
    assert.equal(refererOnly.status, 200); cors(refererOnly, null);
    assert.equal((await request(poolsUrl(), { headers: { 'User-Agent': 'Mozilla/5.0' } })).status, 200);
    assert.equal((await request('/health', { headers: { Origin: 'null', 'User-Agent': 'curl/8.0',
      'Sec-Fetch-Mode': 'navigate' } })).status, 200);
    assert.equal((await request('/v1/health', { headers: { Origin: '', 'User-Agent': 'curl/8.0' } })).status, 200);
  });
  await test('Graph 正文原样转发，服务端认证，客户端认证与 Cookie 隔离', async () => {
    const body = '{"query":"{_meta{block{number}}}","variables":{"amount":123456789012345678901}}';
    const response = await request('/graph/ethereum/v2?discard=1', {
      method: 'POST', body, headers: { Authorization: 'Bearer client-input', Cookie: 'session=client', 'X-Api-Key': 'client-key' },
    });
    assert.equal(response.status, 200);
    cors(response);
    assert.equal(response.headers.get('set-cookie'), null);
    const actual = received.at(-1);
    assert.equal(actual.url, '/api/subgraphs/id/A3Np3RQbaBA6oKJgiwDJeo5T3zrYfGHPWFYayMwtNDum');
    assert.equal(actual.body, body);
    assert.equal(actual.headers.authorization, `Bearer ${'a'.repeat(32)}`);
    assert.equal(actual.headers.cookie, undefined);
    assert.equal(actual.headers['x-api-key'], undefined);
    assert.equal(actual.headers.host, 'gateway.thegraph.com');
    assert.equal(actual.servername, 'gateway.thegraph.com');
    assert.equal(JSON.parse(response.body).data.amount, '123456789012345678901234567890');
  });
  await test('Graph 额度耗尽在后端切换 Key，同一请求成功且后续不再尝试耗尽 Key', async () => {
    testKeys = { version: 1, revision: 'rotate', keys: ['a'.repeat(32), 'b'.repeat(32)] };
    const before = received.length;
    const response = await request('/graph/ethereum/v2', { method: 'POST', body: '{"rotate":true}' });
    assert.equal(response.status, 200);cors(response);
    assert.equal(received.length - before, 2);
    assert.equal(received.at(-1).headers.authorization, `Bearer ${'b'.repeat(32)}`);
    const next = await request('/graph/ethereum/v2', { method: 'POST', body: '{"rotate":true}' });
    assert.equal(next.status, 200);assert.equal(received.length - before, 3);
    testKeys = { version: 1, revision: 'restore', keys: ['a'.repeat(32)] };
  });
  await test('BSC 子图别名固定上游，暂停来源不回源', async () => {
    for (const [route, id] of [
      ['/graph/bsc/pancake-v3', 'G4vqYZxFaL7driMegHynL9RywXgbdWEVwR1Y7gb9YSLD'],
      ['/graph/bsc/infinity-bin', 'DWQjGnKp3fp7iktHFCYmcepwt7Uv7ZEYgbg714QFS8hY'],
      ['/graph/bsc/v4', 'EAq1nJKgjnuKH6Gj4RFjCW7LcL7E2uipbncdwV7TTWkX'],
    ]) {
      const result = await request(route, { method: 'POST', body: '{"query":"{_meta{block{number}}}"}', headers: { 'X-Graph-Id': 'forged' } });
      assert.equal(result.status, 200);cors(result);
      assert.equal(received.at(-1).url, `/api/subgraphs/id/${id}`);
    }
    const before = received.length;
    for (const route of ['/graph/bsc/pancake-v2', '/graph/bsc/infinity-cl'])
      assert.equal((await request(route, { method: 'POST', body: '{}' })).status, 404);
    assert.equal(received.length, before);
  });
  await test('V4 共享缓存保持一次请求、固定子图身份和跨链隔离', async () => {
    const common = ['common0:pools(first:8){id}'], scoped = ['pair0:pools(first:8){id}'];
    const payload = (scoped) => JSON.stringify({ query: `{_meta { hasIndexingErrors block { timestamp } } ${[...common, ...scoped].join(' ')}}`,
      extensions: { commonPools: common.join(' ').length } });
    const before = received.length;
    const cold = await request('/graph/base/v4', { method: 'POST', body: payload(scoped), headers: { 'X-Graph-Id': 'evil-id' } });
    assert.equal(cold.status, 200);assert(received.at(-1).url.endsWith('Gqm2b5J85n1bhCyDMpGbtbVn4935EvvdyHdHrx3dibyj'));
    const warm = await request('/graph/base/v4', { ip: '192.0.2.2', method: 'POST', body: payload(scoped), headers: { Origin: 'https://www.muskswap.club' } });
    assert.equal(warm.body, cold.body);assert.equal(received.length - before, 1);
    cors(warm, 'https://www.muskswap.club');
    await request('/graph/base/v4', { method: 'POST', body: payload(['pair0:pools(first:9){id}']) });
    assert.equal(received.length - before, 2);assert(!received.at(-1).body.includes('common0:pools'));
    const allCommon = await request('/graph/base/v4', { method: 'POST', body: payload([]) });
    assert.equal(allCommon.status, 200);assert.equal(received.length - before, 2);
    await request('/graph/ethereum/v4', { method: 'POST', body: payload(scoped) });
    assert.equal(received.length - before, 3);assert(received.at(-1).body.includes('common0:pools'));
  });
  await test('Transit 返回去重池子、保留输入精度、复用短缓存且不透传认证', async () => {
    const amountIn = '123456789012345678901';
    const route = poolsUrl({ amountIn });
    const before = received.length;
    for (let n = 0; n < 2; n++) {
      const response = await request(route, { ip: `192.0.2.${n + 1}`, headers: { Authorization: 'Bearer client', Cookie: `user=${n}` } });
      assert.equal(response.status, 200);
      cors(response);
      const actual = received.at(-1);
      assert.equal(new URL(actual.url, 'https://localhost').searchParams.get('amountIn'), amountIn);
      assert.equal(JSON.parse(response.body).pools.length, 1);
      assert(!response.body.includes('DO_NOT_EXPOSE'));
      assert.equal(actual.headers.authorization, undefined);
      assert.equal(actual.headers.cookie, undefined);
      assert.equal(actual.servername, 'aggserver.transit.finance');
    }
    assert.equal(received.length - before, 1);
  });
  await test('Pancake 候选只请求一次 full，四协议字段与缓存保留，认证 Cookie 不透传', async () => {
    const before = received.length, route = `/pools/quote2?${pancakeQuery()}`;
    const results = await Promise.all(Array.from({ length: 5 }, () => request(route, { headers: { Authorization: 'Bearer client-input', Cookie: 'private=1' } })));
    assert(results.every((r) => r.status === 200));assert.equal(received.length - before, 1);
    const actual = received.at(-1), args = new URL(actual.url, 'https://localhost').searchParams;
    assert.equal(args.get('protocol'), 'v2,v3,infinityCl,infinityBin');assert.equal(args.get('type'), 'full');assert.equal(args.size, 5);
    assert.equal(actual.servername, 'pancakeswap.finance');assert.equal(actual.headers.authorization, undefined);assert.equal(actual.headers.cookie, undefined);
    const result = results[0];cors(result);assert.equal(result.headers.get('set-cookie'), null);
    assert.equal(JSON.parse(result.body).pools.length, 4);assert(!result.body.includes('ticks'));assert(!result.body.includes('source'));
  });
  await test('Pancake 候选沿用来源与局域网预检；拒绝多余参数和未验证链', async () => {
    const before = received.length;
    for (const origin of ['https://app.muskswap.club', 'https://muskswap.club', 'https://www.muskswap.club', lanOrigin]) {
      const r = await request('/pools/quote2', { method: 'OPTIONS', headers: { Origin: origin } });assert.equal(r.status, 204);cors(r, origin);
    }
    assert.equal((await request('/pools/quote2', { headers: { Origin: 'https://evil.invalid' } })).status, 403);
    assert.equal((await request('/pools/quote2', { method: 'POST' })).status, 405);
    for (const q of [pancakeQuery({ chainId: 1 }), pancakeQuery({ chainId: 42161 }), pancakeQuery({ url: 'http://localhost' })])
      assert.equal((await request(`/pools/quote2?${q}`)).status, 400);
    assert.equal(received.length, before);
  });
  await test('预检不回源、不消耗限流额度', async () => {
    const before = received.length;
    for (let n = 0; n < 15; n++) {
      const response = await request('/graph/base/v3', { ip: '192.0.2.3', method: 'OPTIONS' });
      assert.equal(response.status, 204);
      cors(response);
    }
    assert.equal(received.length, before);
    const preflight = await request('/pools/quote', { ip: '192.0.2.3', method: 'OPTIONS' });
    assert.equal(preflight.status, 204); cors(preflight);
    assert.equal((await request(poolsUrl(), { ip: '192.0.2.3' })).status, 200);
    assert.equal((await request('/pools/quote', { method: 'OPTIONS', headers: { 'User-Agent': 'curl/8.0' } })).status, 204);
    const denied = await request('/pools/quote', { method: 'OPTIONS', headers: { Origin: 'https://evil.invalid' } });
    assert.equal(denied.status, 403); cors(denied, null);
    assert.equal((await request('/pools/quote', { method: 'OPTIONS', headers: { Origin: '' } })).status, 403);
  });
  await test('quote3 独立固定上游与 dexs 契约，空 simulate 正常成功，跨用户共享缓存', async () => {
    const route = `/pools/quote3?${query()}`, before = received.length;
    const responses = await Promise.all(Array.from({ length: 8 }, (_, i) => request(route, {
      ip: `192.0.2.${i + 1}`, headers: { Origin: i % 2 ? 'https://www.muskswap.club' : lanOrigin,
        Authorization: 'Bearer client-input', Cookie: 'client-input' } })));
    assert(responses.every((r) => r.status === 200 && r.body === responses[0].body));assert.equal(received.length - before, 1);
    const actual = received.at(-1);assert.equal(actual.servername, 'aggserver.mytokenpocket.vip');
    assert.equal(new URL(actual.url, 'https://localhost').searchParams.get('liquiditySources'), '');
    assert.equal(actual.headers.authorization, undefined);assert.equal(actual.headers.cookie, undefined);
    const data = JSON.parse(responses[0].body);assert.equal(data.dexs[0].exchange[0], 'LiquidMesh');
    assert.equal(typeof data.dexs[0].amountOut, 'string');assert.equal(data.chainId, 4663);
    assert(!('simulate' in data));assert(!responses[0].body.includes('DO_NOT_EXPOSE'));
    assert.equal(responses[0].headers.get('set-cookie'), null);cors(responses[0], lanOrigin);
  });
  await test('quote3 来源、预检、参数与错误隔离；上游 429/500 不缓存且只返回固定错误码', async () => {
    for (const origin of ['https://app.muskswap.club', 'https://muskswap.club', 'https://www.muskswap.club', 'http://localhost:5173', lanOrigin]) {
      const r = await request('/pools/quote3', { method: 'OPTIONS', headers: { Origin: origin } });assert.equal(r.status, 204);cors(r, origin);
    }
    const before = received.length;
    assert.equal((await request('/pools/quote3', { headers: { Origin: 'https://evil.invalid' } })).status, 403);
    assert.equal((await request('/pools/quote3', { method: 'POST' })).status, 405);
    assert.equal((await request(`/pools/quote3?${query({ url: 'http://localhost' })}`)).status, 400);
    assert.equal(received.length, before);
    for (const [amountIn, status] of [['95', 429], ['99', 500]]) for (let n = 0; n < 2; n++) {
      const r = await request(`/pools/quote3?${query({ amountIn })}`);assert.equal(r.status, status);cors(r);
      assert(!r.body.includes('DO_NOT_EXPOSE'));if (status === 429) assert.equal(r.headers.get('retry-after'), '3');
    }
    assert.equal(received.length - before, 4);
  });
  await test('移除直连 IP 60r/m，同一来源正常突发和连续请求不被旧额度拒绝', async () => {
    const responses = await Promise.all(Array.from({ length: 20 }, () => request(poolsUrl(), { ip: '192.0.2.4' })));
    assert(responses.every((response) => response.status === 200));
    for (let n = 0; n < 65; n++) assert.equal((await request(poolsUrl(), { ip: '192.0.2.4' })).status, 200);
  });
  await test('业务入口共享 32 并发，切换 Host/IP 不绕过，健康与预检仍可用', async () => {
    const flights = Array.from({ length: 40 }, (_, n) => request('/graph/bsc/v2', {
      ip: `192.0.2.${n + 1}`, method: 'POST', body: '{"hold":true}' }));
    let responses;
    try {
      for (let n = 0; n < 100 && held.length < 32; n++) await pause(20);
      assert.equal(held.length, 32);
      const blocked = await request(poolsUrl(), { ip: '198.51.100.1', headers: { Host: 'other.invalid' } });
      assert.equal(blocked.status, 429); assert.equal(JSON.parse(blocked.body).error, 'BUSY');
      assert.equal(blocked.headers.get('retry-after'), '1'); cors(blocked);
      const marketBusy = await request(dex(123));
      assert.equal(marketBusy.status, 429);assert.equal(marketBusy.body, '');
      assert.equal(marketBusy.headers.get('retry-after'), '1');cors(marketBusy);
      const pancakeBusy = await request(`/pools/quote2?${pancakeQuery()}`);
      assert.equal(pancakeBusy.status, 429);assert.equal(pancakeBusy.headers.get('retry-after'), '1');cors(pancakeBusy);
      const quote3Busy = await request(`/pools/quote3?${query()}`);
      assert.equal(quote3Busy.status, 429);assert.equal(quote3Busy.headers.get('retry-after'), '1');cors(quote3Busy);
      assert.equal((await request('/health')).status, 200);
      assert.equal((await request('/v1/health')).status, 200);
      assert.equal((await request('/graph/bsc/v2', { method: 'OPTIONS' })).status, 204);
      assert.equal((await request('/pools/quote', { method: 'OPTIONS' })).status, 204);
      assert.equal((await request('/pools/quote2', { method: 'OPTIONS' })).status, 204);
      assert.equal((await request('/pools/quote3', { method: 'OPTIONS' })).status, 204);
    } finally {
      for (const release of held.splice(0)) release();
      responses = await Promise.all(flights);
    }
    assert.equal(responses.filter((response) => response.status === 200).length, 32);
    assert.equal(responses.filter((response) => response.status === 429).length, 8);
    assert.equal((await request(poolsUrl())).status, 200);
  });
  await test('上游失败、无效 JSON、过大响应及限流有明确错误，不泄漏原文', async () => {
    for (const [amountIn, code] of [['99', 'TRANSIT_HTTP_ERROR'], ['97', 'TRANSIT_RESPONSE_TOO_LARGE'], ['96', 'TRANSIT_INVALID_JSON']]) {
      const response = await request(poolsUrl({ amountIn }), { ip: '192.0.2.6' });
      assert.equal(response.status, 502); assert.equal(JSON.parse(response.body).error, code); cors(response);
    }
    const limited = await request(poolsUrl({ amountIn: '95' }), { ip: '192.0.2.6' });
    assert.equal(limited.status, 429); assert.equal(limited.headers.get('retry-after'), '3'); cors(limited);
    const dated = await request(poolsUrl({ amountIn: '94' }), { ip: '192.0.2.6' });
    assert.equal(dated.status, 429); assert(Number(dated.headers.get('retry-after')) >= 58); cors(dated);
  });
  await test('上游超时 504，不自动重复请求', async () => {
    const before = received.length;
    const [response, market] = await Promise.all([
      request(poolsUrl({ amountIn: '98' }), { ip: '192.0.2.7' }),
      request('/market/dexscreener/token-pairs/v1/bsc/0x0000000000000000000000000000000000000888'),
    ]);
    assert.equal(response.status, 504);
    cors(response);
    assert.equal(market.status, 504);assert.equal(market.body, '');cors(market);
    assert.equal(received.length - before, 2);
  });
  await test('错误配置校验失败不会改变正在运行的服务，访问日志无认证/参数', async () => {
    await writeFile(filename('invalid.conf'), `${config}\nunknown_directive;\n`);
    const invalid = spawnSync(nginx, ['-p', prefix, '-c', filename('invalid.conf'), '-t'], { windowsHide: true });
    assert.notEqual(invalid.status, 0);
    assert.equal((await request('/health')).status, 200);
    const log = await readFile(filename('logs/access.log'), 'utf8');
    for (const secret of ['a'.repeat(32), 'b'.repeat(32), 'client-input', 'amountIn=', 'token0=']) assert(!log.includes(secret));
  });
  await stop();
  await writeFile(filename('trusted-proxies.conf'), '# 无受信任代理\n');
  testKeys = undefined;
  await start();
  await test('缺失 Graph Key 时不回源；伪造 XFF 不会改变来源过滤结果', async () => {
    const before = received.length;
    assert.equal((await request('/graph/base/v2', { method: 'POST', body: '{}' })).status, 503);
    assert.equal(received.length, before);
    const responses = await Promise.all(Array.from({ length: 20 }, (_, n) => request(poolsUrl(), {
      ip: `198.51.100.${n + 1}`, headers: { Origin: 'https://evil.invalid' } })));
    assert(responses.every((response) => response.status === 403));
  });
  await stop();
  tlsName = 'untrusted.invalid';
  await start();
  await test('拒绝上游证书名称不匹配，TLS 校验有效', async () => {
    assert.equal((await request(poolsUrl({ amountIn: '77' }))).status, 502);
    const market = await request('/market/dexscreener/token-pairs/v1/bsc/0x0000000000000000000000000000000000000991');
    assert.equal(market.status, 502);assert.equal(market.body, '');
  });
} finally {
  await stop();
  transit.closeAllConnections();
  await new Promise((resolve) => transit.close(resolve));
  mock.closeAllConnections();
  await new Promise((resolve) => mock.close(resolve));
  await writeFile(filename('report.json'), JSON.stringify({ passed: results, count: results.length, fixtureOnly: true }, null, 2));
}
console.log(`完成 ${results.length} 组本地验证；报告：${filename('report.json')}`);

async function verifyLive() {
  const index = process.argv.indexOf('--base-url');
  const base = new URL(index < 0 ? 'https://api.muskswap.club' : process.argv[index + 1]);
  assert(['http:', 'https:'].includes(base.protocol) && !base.username && !base.password);
  const temporary = path.join(root, '.tmp/backend-proxy');
  await mkdir(temporary, { recursive: true });
  const directory = await mkdtemp(path.join(temporary, 'live-'));
  const checks = [];
  let marketBundle;
  if (process.argv.includes('--market')) {
    const { build } = await import('vite');
    const built = await build({ configFile: false, envFile: false, logLevel: 'error',
      build: { write: false, target: 'es2020', minify: false,
        lib: { entry: path.join(scripts, 'market-browser-fixture.ts'), name: 'MarketProbe', formats: ['iife'] } } });
    marketBundle = (Array.isArray(built) ? built : [built]).flatMap((item) => item.output).find((item) => item.type === 'chunk').code;
    await writeFile(path.join(directory, 'market-probe.js'), marketBundle);
  }
  // Explicit profile for the verified existing CDN: Origin survives, other browser
  // headers do not, and Access-Control-Allow-Origin is overwritten with '*'.
  // Keep this visible in the report; it is not equivalent to all origin checks passing.
  const edgeOriginOnly = process.argv.includes('--edge-origin-only');
  const corsOrigin = (origin) => edgeOriginOnly ? '*' : origin;
  const origins = ['https://app.muskswap.club', 'https://muskswap.club', 'https://www.muskswap.club', 'http://localhost:5173', lanOrigin];
  const probe = (route, method, headers) => new Promise((resolve, reject) => {
    const url = new URL(route, base), transport = url.protocol === 'https:' ? https : http;
    const req = transport.request(url, { method, headers: { 'User-Agent': 'MuskSwap-Validation/1', ...headers },
      signal: AbortSignal.timeout(20_000) }, (res) => {
      const chunks = []; let bytes = 0;
      res.on('data', (chunk) => { bytes += chunk.length; if (bytes > 128 * 1024) res.destroy(new Error('Unexpected large probe response')); else chunks.push(chunk); });
      res.on('error', reject);
      res.on('end', () => {
        let json;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* Report status only. */ }
        resolve({ status: res.statusCode, bytes, origin: res.headers['access-control-allow-origin'] ?? null,
          service: json?.service, error: ['INVALID_PARAMS', 'REQUEST_FILTERED'].includes(json?.error) ? json.error : undefined });
      });
    });
    req.on('error', reject); req.end();
  });
  const check = async (name, route, method, headers, status, origin = null) => {
    const actual = await probe(route, method, headers);
    checks.push({ name, ...actual, expectedStatus: status, passed: actual.status === status && actual.origin === corsOrigin(origin)
      && (!name.startsWith('market-') || actual.bytes === 0) });
    console.log(JSON.stringify(checks.at(-1)));
  };
  try {
    // Run the browser phase independently after transport checks have passed.
    if (!process.argv.includes('--browser-only')) {
    for (const route of ['/health', '/v1/health']) await check(route, route, 'GET', { 'User-Agent': 'curl/8.0' }, 200);
    // OPTIONS proves a network is routed without consuming upstream API requests.
    for (const network of ['bsc', 'xlayer', 'solana', 'new-chain_2']) {
      for (const route of [
        `/market/dexscreener/token-pairs/v1/${network}/opaque.asset:123_ABC`,
        `/market/geckoterminal/api/v2/networks/${network}/tokens/opaque.asset:123_ABC/pools`,
        `/market/geckoterminal/api/v2/networks/${network}/pools/opaque.asset:123_ABC/ohlcv/hour?token=base&aggregate=4&limit=100&currency=usd`,
      ]) await check(`market-network-preflight:${route}`, route, 'OPTIONS', { Origin: lanOrigin,
        'Access-Control-Request-Method': 'GET' }, 204, lanOrigin);
    }
    for (const origin of origins) {
      await check(`allowed:${origin}`, '/pools/quote', 'GET', { Origin: origin, Referer: `${origin}/swap`,
        'Sec-Fetch-Site': origin.includes('muskswap.club') ? 'same-site' : 'cross-site',
        'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' }, 400, origin);
      await check(`preflight:${origin}`, '/graph/ethereum/v2', 'OPTIONS', { Origin: origin,
        'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }, 204, origin);
      await check(`pancake-allowed:${origin}`, '/pools/quote2', 'GET', { Origin: origin }, 400, origin);
      await check(`pancake-preflight:${origin}`, '/pools/quote2', 'OPTIONS', { Origin: origin,
        'Access-Control-Request-Method': 'GET' }, 204, origin);
      await check(`quote3-allowed:${origin}`, '/pools/quote3', 'GET', { Origin: origin }, 400, origin);
      await check(`quote3-preflight:${origin}`, '/pools/quote3', 'OPTIONS', { Origin: origin,
        'Access-Control-Request-Method': 'GET' }, 204, origin);
    }
    await check('foreign-origin', '/pools/quote', 'GET', { Origin: 'https://evil.invalid' }, 403);
    await check('pancake-foreign-origin', '/pools/quote2', 'GET', { Origin: 'https://evil.invalid' }, 403);
    await check('pancake-missing-origin', '/pools/quote2', 'GET', {}, 403);
    await check('quote3-foreign-origin', '/pools/quote3', 'GET', { Origin: 'https://evil.invalid' }, 403);
    await check('quote3-missing-origin', '/pools/quote3', 'GET', {}, 403);
    await check('foreign-preflight', '/graph/ethereum/v2', 'OPTIONS', { Origin: 'https://evil.invalid' }, 403);
    await check('unlisted-lan-origin', '/pools/quote', 'GET', { Origin: 'http://192.168.31.201:3000' }, 403);
    await check('unlisted-lan-port', '/graph/ethereum/v2', 'OPTIONS', { Origin: 'http://192.168.31.200:30000' }, 403);
    await check('foreign-referer', '/pools/quote', 'GET', { Origin: origins[0], Referer: 'https://evil.invalid/' }, edgeOriginOnly ? 400 : 403, origins[0]);
    await check('default-tool-with-spoofed-origin', '/pools/quote', 'GET', { Origin: origins[0], 'User-Agent': 'curl/8.0' }, edgeOriginOnly ? 400 : 403, origins[0]);
    await check('navigation', '/pools/quote', 'GET', { Origin: origins[0], 'Sec-Fetch-Mode': 'navigate' }, edgeOriginOnly ? 400 : 403, origins[0]);
    await check('missing-origin', '/pools/quote', 'GET', {}, 403);
    await check('missing-origin-graph', '/graph/ethereum/v2', 'POST', {}, 403);
    await check('default-tool-without-origin', '/pools/quote', 'GET', { 'User-Agent': 'curl/8.0' }, 403);
    await check('legacy-browser', '/pools/quote', 'GET', { Origin: origins[0], 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X)' }, 400, origins[0]);
    if (marketBundle) {
      for (const [name, route, origin, status] of [
        ['market-invalid-params', '/market/dexscreener/token-pairs/v1/robinhood/0x1111111111111111111111111111111111111111?url=x', origins[0], 400],
        ['market-origin-filter', '/market/geckoterminal/api/v2/networks/robinhood/tokens/0x1111111111111111111111111111111111111111/pools?page=1', 'https://evil.invalid', 403],
      ]) await check(name, route, 'GET', { Origin: origin }, status, status === 403 ? null : origin);
    }
    }
    if (process.argv.includes('--browser')) {
      const { chromium } = await import('@playwright/test');
      const browser = await chromium.launch({ headless: true });
      try {
        if (marketBundle) {
          for (const [origin, blocked, worker, candles] of [
            [origins[0], false, true, false], [origins[1], true, true, false],
            [origins[2], true, false, false], [origins[3], true, false, true],
            [lanOrigin, true, true, false],
          ]) {
            const context = await browser.newContext();
            try {
              const page = await context.newPage();
              const url = `${origin}/__market_proxy_check__`;
              await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Market validation</title>' }));
              if (blocked) await context.route(/^https:\/\/api\.(dexscreener|geckoterminal)\.com\//, (route) => route.abort('failed'));
              await page.goto(url);
              const actual = await page.evaluate(async ({ code, base, worker, candles }) => {
                if (!worker) {
                  globalThis.eval(code);
                  return globalThis.MarketProbe.probe(base, candles);
                }
                const blob = URL.createObjectURL(new Blob([`${code}\nonmessage = async ({ data }) => { try { postMessage(await MarketProbe.probe(data)); } catch { postMessage({ error: 'MARKET_REQUEST_FAILED' }); } };`], { type: 'text/javascript' }));
                const task = new globalThis.Worker(blob);
                try {
                  return await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error('Market Worker timed out')), 30000);
                    task.onmessage = ({ data }) => { clearTimeout(timer);resolve(data); };
                    task.onerror = () => { clearTimeout(timer);reject(new Error('Market Worker failed')); };
                    task.postMessage(base);
                  });
                } finally { task.terminate();URL.revokeObjectURL(blob); }
              }, { code: marketBundle, base: base.origin, worker, candles });
              const proxies = actual.calls?.filter((call) => call.channel === 'proxy').length ?? 0;
              const passed = actual.dexValid && actual.geckoValid && (blocked ? proxies >= 2 : proxies === 0)
                && (!candles || Number.isInteger(actual.candleCount));
              checks.push({ name: `market-${blocked ? 'blocked-fallback' : 'direct'}:${origin}:${worker ? 'worker' : 'main'}`,
                ...actual, passed });console.log(JSON.stringify(checks.at(-1)));
              assert(passed, '市场公共模块浏览器验收失败');
            } finally { await context.close(); }
          }
        }
        for (const origin of origins) {
          const context = await browser.newContext();
          try {
            const page = await context.newPage();
            const pageUrl = `${origin}/__muskswap_proxy_check__`;
            await page.route(pageUrl, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>API validation</title>' }));
            await page.goto(pageUrl);
            const actual = await page.evaluate(async (baseUrl) => {
              const code = `onmessage = async ({data:base}) => {
                try {
                  const pools = await fetch(base + '/pools/quote', {signal: AbortSignal.timeout(20000)});
                  const candidates = await fetch(base + '/pools/quote2', {signal: AbortSignal.timeout(20000)});
                  const dexRoutes = await fetch(base + '/pools/quote3', {signal: AbortSignal.timeout(20000)});
                  const graph = await fetch(base + '/graph/ethereum/v2', {method: 'POST', headers: {'Content-Type':'application/json'},
                    body: JSON.stringify({query:'{_meta{block{number}}}'}), signal: AbortSignal.timeout(20000)});
                  const json = await graph.json();
                  postMessage({pools: pools.status, candidates: candidates.status, dexRoutes: dexRoutes.status, graph: graph.status, meta: Number.isSafeInteger(json?.data?._meta?.block?.number)});
                } catch { postMessage({error:'BROWSER_FETCH_FAILED'}); }
              }`;
              const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
              const worker = new globalThis.Worker(url);
              try {
                return await new Promise((resolve, reject) => {
                  const timer = setTimeout(() => reject(new Error('Worker validation timed out')), 45000);
                  worker.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
                  worker.onerror = () => { clearTimeout(timer); reject(new Error('Worker validation failed')); };
                  worker.postMessage(baseUrl);
                });
              } finally { worker.terminate(); URL.revokeObjectURL(url); }
            }, base.origin);
            checks.push({ name: `browser-worker:${origin}`, ...actual,
              passed: actual.pools === 400 && actual.candidates === 400 && actual.dexRoutes === 400 && actual.graph === 200 && actual.meta === true });
            console.log(JSON.stringify(checks.at(-1)));
            assert(checks.at(-1).passed, `Browser Worker failed: ${origin}`);
          } finally { await context.close(); }
        }
      } finally { await browser.close(); }
    }
    assert(checks.every((item) => item.passed), '部分域名验收失败，请检查报告；不代表源站规则未生效');
  } finally {
    const limitations = edgeOriginOnly ? ['过滤相关的头中，现有 CDN 仅 Origin 实测可用；合法 Origin 下的 UA/Referer/Fetch Metadata 过滤只在直连源站有效。',
      '现有 CDN 将 Access-Control-Allow-Origin 覆盖为 *；真实请求仍由源站 Origin 规则拒绝。', '伪造合法 Origin 可绕过轻量过滤，不是身份认证。'] : [];
    await writeFile(path.join(directory, 'report.json'), JSON.stringify({ base: base.origin, live: true, edgeOriginOnly, limitations, checks }, null, 2));
    for (const limitation of limitations) console.log(`边界：${limitation}`);
    console.log(`报告：${directory}/report.json`);
  }
}
