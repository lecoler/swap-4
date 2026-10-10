// 本地 Nginx + HTTPS 模拟上游；不访问真实服务器、不加载任何用户凭据。
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTransitServer, readTransit } from '../transit/server.mjs';
import { query, quote } from './transit-fixtures.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(scripts, '../proxy');
const root = path.resolve(scripts, '../..');
const nginx = process.argv[2];
const openssl = process.argv[3] || 'openssl';
if (!nginx) throw new Error('用法：node backend/scripts/test-proxy.mjs <nginx 可执行文件> [openssl 可执行文件]');
const temporary = path.join(root, '.tmp/backend-proxy');
await mkdir(temporary, { recursive: true });
const run = await mkdtemp(path.join(temporary, 'test-'));
const filename = (name) => path.join(run, name).replaceAll('\\', '/');
const prefix = `${run.replaceAll('\\', '/')}/`;
for (const dir of ['logs', 'temp/client', 'temp/proxy']) await mkdir(filename(dir), { recursive: true });

function command(executable, args) {
  const result = spawnSync(executable, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(executable)} 执行失败：${result.stderr}`);
  return result;
}
command(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-keyout', filename('fixture.key'), '-out', filename('fixture.crt'),
  '-subj', '/CN=gateway.thegraph.com', '-addext', 'subjectAltName=DNS:gateway.thegraph.com,DNS:aggserver.transit.finance']);

const received = [];
const mock = https.createServer({ key: await readFile(filename('fixture.key')), cert: await readFile(filename('fixture.crt')) }, async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  received.push({ url: req.url, body, headers: req.headers, servername: req.socket.servername });
  const params = new URL(req.url, 'https://localhost').searchParams;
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
  } else res.end('{"data":{"amount":"123456789012345678901234567890"}}');
});
mock.listen(0, '127.0.0.1');
await once(mock, 'listening');
const mockPort = mock.address().port;
let tlsName;
const ca = await readFile(filename('fixture.crt'));
const transit = createTransitServer({ read: (input, signal) => readTransit(input, signal, {
  transport: (url, options, callback) => {
    const target = new URL(url); target.hostname = '127.0.0.1'; target.port = String(mockPort);
    return https.request(target, { ...options, ca, servername: tlsName ?? url.hostname,
      headers: { ...options.headers, host: url.host } }, callback);
  },
}) });
transit.listen(0, '127.0.0.1'); await once(transit, 'listening');
const poolsUrl = (overrides = {}) => `/pools/quote?${query(overrides)}`;
const reservation = net.createServer();
reservation.listen(0, '127.0.0.1');
await once(reservation, 'listening');
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));

for (const name of ['subgraphs.conf', 'cors.conf']) await writeFile(filename(name), await readFile(path.join(source, name)));
await writeFile(filename('graph-auth.conf'), 'map $host $graph_authorization { default "Bearer local-test-only"; }\n');
await writeFile(filename('trusted-proxies.conf'), 'set_real_ip_from 127.0.0.1; real_ip_header X-Forwarded-For; real_ip_recursive on;\n');
const config = (await readFile(path.join(source, 'nginx.conf'), 'utf8'))
  .replace('worker_processes auto;', 'worker_processes 1;')
  .replace('listen 18064;', `listen 127.0.0.1:${port};`)
  .replaceAll('/etc/muskswap-proxy/', prefix)
  .replace('/etc/ssl/certs/ca-certificates.crt', filename('fixture.crt'))
  .replace('set $graph_host gateway.thegraph.com;', `set $graph_host 127.0.0.1:${mockPort};`)
  .replace('server unix:/run/muskswap-transit/api.sock;', `server 127.0.0.1:${transit.address().port};`);
await writeFile(filename('nginx.conf'), config);
const nginxArgs = ['-p', prefix, '-c', filename('nginx.conf')];
const results = [];
let running;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(route, { ip = '192.0.2.1', method = 'GET', headers = {}, body } = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${route}`, {
    method, headers: { 'X-Forwarded-For': ip, ...headers }, body, signal: AbortSignal.timeout(15000),
  });
  return { status: response.status, headers: response.headers, body: await response.text() };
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
function cors(response) {
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type');
  assert.equal(response.headers.get('cache-control'), 'no-store');
}

try {
  await start();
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
    assert.equal(actual.headers.authorization, 'Bearer local-test-only');
    assert.equal(actual.headers.cookie, undefined);
    assert.equal(actual.headers['x-api-key'], undefined);
    assert.equal(actual.headers.host, 'gateway.thegraph.com');
    assert.equal(actual.servername, 'gateway.thegraph.com');
    assert.equal(JSON.parse(response.body).data.amount, '123456789012345678901234567890');
  });
  await test('Transit 返回去重池子、保留输入精度、复用短缓存且不透传认证', async () => {
    const amountIn = '123456789012345678901';
    const route = poolsUrl({ amountIn });
    const before = received.length;
    for (let n = 0; n < 2; n++) {
      const response = await request(route, { ip: '192.0.2.2', headers: { Authorization: 'Bearer client', Cookie: 'a=b' } });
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
  });
  await test('同 IP 两个上游共享 60r/m 限流，超限 429，不影响其他 IP', async () => {
    const responses = await Promise.all(Array.from({ length: 20 }, () => request(poolsUrl(), { ip: '192.0.2.4' })));
    assert(responses.some((response) => response.status === 200));
    assert(responses.some((response) => response.status === 429));
    const blocked = await request('/graph/bsc/v2', { ip: '192.0.2.4', method: 'POST', body: '{}' });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get('retry-after'), '1');
    cors(blocked);
    assert.equal((await request(poolsUrl(), { ip: '192.0.2.5' })).status, 200);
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
    const response = await request(poolsUrl({ amountIn: '98' }), { ip: '192.0.2.7' });
    assert.equal(response.status, 504);
    cors(response);
    assert.equal(received.length - before, 1);
  });
  await test('错误配置校验失败不会改变正在运行的服务，访问日志无认证/参数', async () => {
    await writeFile(filename('invalid.conf'), `${config}\nunknown_directive;\n`);
    const invalid = spawnSync(nginx, ['-p', prefix, '-c', filename('invalid.conf'), '-t'], { windowsHide: true });
    assert.notEqual(invalid.status, 0);
    assert.equal((await request('/health')).status, 200);
    const log = await readFile(filename('logs/access.log'), 'utf8');
    for (const secret of ['local-test-only', 'client-input', 'amountIn=', 'token0=']) assert(!log.includes(secret));
  });
  await stop();
  await writeFile(filename('trusted-proxies.conf'), '# 无受信任代理\n');
  await writeFile(filename('graph-auth.conf'), 'map $host $graph_authorization { default ""; }\n');
  await start();
  await test('缺失 Graph Key 时不回源；非可信来源伪造 XFF 无法绕过限流', async () => {
    const before = received.length;
    assert.equal((await request('/graph/base/v2', { method: 'POST', body: '{}' })).status, 503);
    assert.equal(received.length, before);
    const responses = await Promise.all(Array.from({ length: 20 }, (_, n) => request(poolsUrl(), { ip: `198.51.100.${n + 1}` })));
    assert(responses.some((response) => response.status === 429));
  });
  await stop();
  tlsName = 'untrusted.invalid';
  await start();
  await test('拒绝上游证书名称不匹配，TLS 校验有效', async () => {
    assert.equal((await request(poolsUrl({ amountIn: '77' }))).status, 502);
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
