// Synthetic credentials only. No real environment files, SSH, server or official API calls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdir, mkdtemp, readFile, readdir, realpath, writeFile, unlink, rename, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { configFromEnv, installRemote, remoteInstaller } from './configure-graph.mjs';
import { createKeyStore, parseKeyConfig } from '../graph/key-config.mjs';
import { createGraphKeyReader } from '../graph/key-pool.mjs';
import { readGraph, GraphError } from '../graph/query.mjs';
import { keyFailureOf, retrySeconds } from '../graph/errors.mjs';

const a = 'a'.repeat(32), b = 'b'.repeat(32), c = 'c'.repeat(32);
const id = 'Gqm2b5J85n1bhCyDMpGbtbVn4935EvvdyHdHrx3dibyj';
const config = (keys = [a, b], revision = 'fixture') => ({ version: 1, revision, keys });
const quota = () => new GraphError('SUBGRAPH_CREDENTIAL_UNAVAILABLE', 503, undefined, 'quota');
const invalid = () => new GraphError('SUBGRAPH_CREDENTIAL_UNAVAILABLE', 503, undefined, 'invalid');
const invoke = (reader, signal = new AbortController().signal, body = '{}') => reader(id, 'forged-client-key', body, signal);
const defer = () => { let resolve;const promise = new Promise((r) => { resolve = r; });return { promise, resolve }; };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
function pool(read, options = {}) {
  const snapshot = config();
  return createGraphKeyReader({ store: { get: async () => snapshot }, read, ...options });
}
async function temporary() {
  await mkdir('.tmp/backend-proxy', { recursive: true });
  return mkdtemp('.tmp/backend-proxy/graph-keys-');
}
async function cleanup(directory) {
  const root = await realpath('.tmp/backend-proxy'), target = await realpath(directory);
  assert.equal(path.dirname(target), root);assert(path.basename(target).startsWith('graph-keys-'));
  await rm(target, { recursive: true, force: true });
}

test('本地配置保留顺序，拒绝空值、重复、异常长度/格式；只导出 GRAPH_API_KEYS', () => {
  const parsed = configFromEnv(`OTHER_SECRET=unrelated\nGRAPH_API_KEYS=" ${a}, ${b} "\n`);
  assert.deepEqual(parsed.keys, [a, b]);assert.deepEqual(Object.keys(parsed), ['version', 'revision', 'keys']);
  assert.equal(configFromEnv(`GRAPH_API_KEYS=${a}`).keys.length, 1);
  for (const value of ['', a + ',', `${a},${a}`, `${a},${a.toUpperCase()}`, 'bad-value', '0'.repeat(33), a + '\r\ninjected', 'g'.repeat(32)]) {
    assert.throws(() => configFromEnv(`GRAPH_API_KEYS="${value}"`), (e) => !e.message.includes(value || 'never-present') && /GRAPH_API_KEYS/.test(e.message));
  }
  assert.throws(() => configFromEnv('SUBGRAPH_TEST_API_KEY=legacy-only'), /GRAPH_API_KEYS/);
  assert.throws(() => configFromEnv(`GRAPH_API_KEYS=${Array.from({ length: 33 }, (_, i) => i.toString(16).padStart(32, '0')).join(',')}`));
  for (const raw of ['malformed-secret', JSON.stringify({ ...config(), unexpected: a }), JSON.stringify(config([])), 'x'.repeat(16385)])
    assert.throws(() => parseKeyConfig(raw), /^Error: GRAPH_KEYS_CONFIG_INVALID$/);
});

test('同步凭据仅经 SSH stdin 发送，参数不含 Key；默认 CLI 只做离线校验', async () => {
  let args, stdin, spawnOptions;
  const fake = (_command, actualArgs, options) => {
    args = actualArgs;spawnOptions = options;
    const child = new EventEmitter();child.stdout = new PassThrough();child.stdin = new PassThrough();child.kill = () => {};
    let raw = '';
    child.stdin.on('data', (chunk) => { raw += chunk; });
    child.stdin.on('finish', () => { stdin = JSON.parse(raw);child.stdout.write('GRAPH_KEYS_INSTALLED\n');child.emit('close', 0); });
    return child;
  };
  await installRemote(config(), fake);
  assert.deepEqual(stdin, config());assert(!args.join(' ').includes(a));assert(!args.join(' ').includes(b));
  assert.deepEqual(spawnOptions.stdio, ['pipe', 'pipe', 'ignore']);assert.equal(spawnOptions.windowsHide, true);
  assert(args.includes('StrictHostKeyChecking=yes'));assert(remoteInstaller.includes('os.replace'));
  const dir = await temporary();
  try {
    const filename = `${dir}/input.fixture`;
    await writeFile(filename, `GRAPH_API_KEYS=${a},${b}\n`);
    const result = spawnSync(process.execPath, ['backend/scripts/configure-graph.mjs', '--env-file', filename], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0);assert(result.stdout.includes('未联网、未部署'));
    assert(!(result.stdout + result.stderr).includes(a));assert(!(result.stdout + result.stderr).includes(b));
    await writeFile(filename, `GRAPH_API_KEYS=invalid-secret-example\n`);
    const bad = spawnSync(process.execPath, ['backend/scripts/configure-graph.mjs', '--env-file', filename], { encoding: 'utf8', windowsHide: true });
    assert.equal(bad.status, 1);assert(!bad.stderr.includes('invalid-secret-example'));
  } finally { await cleanup(dir); }
});

test('同步失败不输出远端原文或 Key', async () => {
  const fake = () => {
    const child = new EventEmitter();child.stdout = new PassThrough();child.stdin = new PassThrough();child.kill = () => {};
    child.stdin.resume();
    child.stdin.on('finish', () => { child.stdout.write(a);child.emit('close', 1); });
    return child;
  };
  await assert.rejects(installRemote(config(), fake), (e) => !e.message.includes(a) && /同步失败/.test(e.message));
});

test('远端安装程序在隔离目录验证原子替换，非法配置和写入失败保留旧文件', async (t) => {
  if (spawnSync('python', ['--version'], { windowsHide: true }).status !== 0) { t.skip('需要 Python 3 验证远端安装程序');return; }
  const dir = await temporary();
  // Run the exact installer with only its destination and POSIX ownership calls mocked.
  // It cannot address /etc or read any user's actual configuration on this test host.
  const program = remoteInstaller.replace("directory = '/etc/muskswap-proxy'", 'directory = sys.argv[1]');
  const wrapper = `import sys, os, types, base64\n`
    + `sys.modules['grp'] = types.SimpleNamespace(getgrnam=lambda name: types.SimpleNamespace(gr_gid=0))\n`
    + `os.chown = lambda *args: None\nos.fchown = lambda *args: None\nos.fchmod = lambda *args: None\n`
    + `if sys.argv[2] == 'fail':\n def fail(*args): raise OSError('synthetic write failure')\n os.replace = fail\n`
    + `exec(base64.b64decode('${Buffer.from(program).toString('base64')}'))\n`;
  const run = (input, fail = false) => spawnSync('python', ['-c', wrapper, path.resolve(dir), fail ? 'fail' : 'ok'],
    { input, encoding: 'utf8', windowsHide: true });
  try {
    const first = run(JSON.stringify(config()));assert.equal(first.status, 0);assert.equal(first.stdout.trim(), 'GRAPH_KEYS_INSTALLED');
    const filename = `${dir}/graph-keys.json`, original = await readFile(filename, 'utf8');
    for (const input of ['malformed-sensitive-content', JSON.stringify(config([])), JSON.stringify(config([a, a])), 'x'.repeat(16385)]) {
      const rejected = run(input);assert.equal(rejected.status, 1);assert.equal(rejected.stdout.trim(), 'GRAPH_KEYS_INSTALL_FAILED');
      assert.equal(rejected.stderr, '');assert.equal(await readFile(filename, 'utf8'), original);
    }
    const failed = run(JSON.stringify(config([b], 'new')), true);assert.equal(failed.status, 1);
    assert.equal(await readFile(filename, 'utf8'), original);assert.deepEqual(await readdir(dir), ['graph-keys.json']);
    assert.equal(run(JSON.stringify(config([b], 'new'))).status, 0);
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')).keys, [b]);
  } finally { await cleanup(dir); }
});

test('私密配置原子热更新；缺失初始配置关闭 Graph，错误更新保留上一有效配置', async () => {
  const dir = await temporary();let time = 0;
  const filename = `${dir}/keys.fixture`, store = createKeyStore(filename, { now: () => time });
  try {
    await assert.rejects(store.get(), (e) => e.status === 503);
    await writeFile(filename, JSON.stringify(config()));time = 1000;
    const initial = await store.get();assert.deepEqual(initial.keys, [a, b]);
    await writeFile(`${filename}.next`, JSON.stringify(config([c], 'updated')));await rename(`${filename}.next`, filename);
    assert.equal(await store.get(), initial);
    time = 2000;
    const [updated, same] = await Promise.all([store.get(), store.get()]);
    assert.equal(updated, same);assert.deepEqual(updated.keys, [c]);
    await writeFile(filename, 'malformed-with-sensitive-text');time = 3000;
    assert.equal(await store.get(), updated);
    await unlink(filename);time = 4000;assert.equal(await store.get(), updated);
    await writeFile(filename, JSON.stringify(config([b], 'valid-again')));time = 5000;
    assert.deepEqual((await store.get()).keys, [b]);
  } finally { await cleanup(dir); }
});

test('Gateway 明确认证错误才改变 Key 状态，429/5xx/权限/查询/部分数据错误不误判', () => {
  const error = (message, data) => ({ errors: [{ message }], ...(data ? { data } : {}) });
  for (const status of [200, 400, 401, 402, 403]) {
    assert.equal(keyFailureOf(status, error('auth error: spend limit exceeded for this API key')), 'quota');
    assert.equal(keyFailureOf(status, error('auth error: payment required for subsequent requests for this API key')), 'quota');
    assert.equal(keyFailureOf(status, error('auth error: API key not found')), 'invalid');
  }
  for (const status of [429, 500, 502]) assert.equal(keyFailureOf(status, error('auth error: API key not found')), undefined);
  for (const message of ['domain not authorized by user', 'subgraph not authorized by user', 'quota exceeded',
    'bad query: spend limit exceeded for this API key', 'auth error: missing API key'])
    assert.equal(keyFailureOf(200, error(message)), undefined);
  assert.equal(keyFailureOf(200, error('auth error: API key not found', { pools: [] })), undefined);
  assert.equal(retrySeconds('0'), 0);assert.equal(retrySeconds('-1'), undefined);assert.equal(retrySeconds('1.5'), undefined);
  assert.equal(retrySeconds('Thu, 01 Jan 1970 00:01:00 GMT', 1000), 59);
});

test('实际 HTTP 200 GraphQL 额度错误可切换；只返回固定错误码且不透传上游原文', async () => {
  const calls = [];let status = 200, payload, retry;
  const mock = http.createServer((req, res) => {
    calls.push(req.headers.authorization);req.resume();res.statusCode = status;
    if (retry !== undefined) res.setHeader('Retry-After', retry);
    res.end(payload ?? (req.headers.authorization === `Bearer ${a}`
      ? '{"errors":[{"message":"auth error: spend limit exceeded for this API key"}]}' : '{"data":{"ok":true}}'));
  });
  mock.listen(0, '127.0.0.1');await once(mock, 'listening');
  const transport = (_url, options, callback) => http.request(`http://127.0.0.1:${mock.address().port}`, { ...options, agent: undefined }, callback);
  const read = (id, auth, body, signal, options) => readGraph(id, auth, body, signal, { ...options, transport });
  try {
    assert.deepEqual(await invoke(pool(read)), { data: { ok: true } });assert.deepEqual(calls, [`Bearer ${a}`, `Bearer ${b}`]);
    status = 401;payload = '{"errors":[{"message":"auth error: API key not found"}]}';
    await assert.rejects(invoke(pool(read)), (e) => e.status === 503 && e.message === 'SUBGRAPH_KEYS_UNAVAILABLE');
    for (const code of [200, 403, 500]) {
      status = code;payload = JSON.stringify({ errors: [{ message: `query error containing ${a}` }] });
      const before = calls.length;
      await assert.rejects(invoke(pool(read)), (e) => e.status === 502 && !e.message.includes(a));
      assert.equal(calls.length, before + 1);
    }
    status = 429;retry = '0';payload = 'do not inspect a rate-limit response as quota exhaustion';
    await assert.rejects(invoke(pool(read)), (e) => e.status === 429 && e.retryAfter === '0');
  } finally { mock.closeAllConnections();await new Promise((r) => mock.close(r)); }
});

test('按配置顺序使用，额度耗尽切换后持续使用新 Key，不主动探测旧 Key', async () => {
  const calls = [];let exhausted = false;
  const reader = pool(async (_id, auth) => { calls.push(auth);if (exhausted && auth === `Bearer ${a}`) throw quota();return 'ok'; });
  await invoke(reader);await invoke(reader);exhausted = true;
  await invoke(reader);await invoke(reader);
  assert.deepEqual(calls, [`Bearer ${a}`, `Bearer ${a}`, `Bearer ${a}`, `Bearer ${b}`, `Bearer ${b}`]);
});

test('Graph 真实传输总超时、过大响应与取消均终止上游，不产生备用请求', async () => {
  let behavior = 'timeout', calls = 0;
  const mock = http.createServer((req, res) => {
    calls++;req.resume();res.writeHead(200, { 'content-type': 'application/json' });
    if (behavior === 'large') res.end('x'.repeat(2 * 1024 * 1024 + 1));
    else res.write('{"data":');
  });
  mock.listen(0, '127.0.0.1');await once(mock, 'listening');
  const transport = (_url, options, callback) => http.request(`http://127.0.0.1:${mock.address().port}`, { ...options, agent: undefined }, callback);
  const read = (id, auth, body, signal, options) => readGraph(id, auth, body, signal, { ...options, transport });
  try {
    await assert.rejects(invoke(pool(read, { timeoutMs: 35 })), (e) => e.status === 504);assert.equal(calls, 1);
    behavior = 'large';await assert.rejects(invoke(pool(read)), (e) => e.message === 'SUBGRAPH_RESPONSE_TOO_LARGE');assert.equal(calls, 2);
    behavior = 'cancel';const controller = new AbortController();
    const pending = invoke(pool(read), controller.signal);
    await pause(15);controller.abort();await assert.rejects(pending, (e) => e.status === 499);assert.equal(calls, 3);
  } finally { mock.closeAllConnections();await new Promise((r) => mock.close(r)); }
});

test('并发首次使用失效 Key 只探测一次，备用 Key 成功后各请求保持独立查询', async () => {
  const calls = [], gate = defer();
  const reader = pool(async (_id, auth, body) => {
    calls.push(auth);if (auth === `Bearer ${a}`) { await gate.promise;throw quota(); } return body;
  });
  const flights = Array.from({ length: 16 }, (_, n) => invoke(reader, undefined, String(n)));
  await pause(10);assert.equal(calls.length, 1);gate.resolve();
  assert.deepEqual(await Promise.all(flights), Array.from({ length: 16 }, (_, n) => String(n)));
  assert.equal(calls.filter((auth) => auth === `Bearer ${a}`).length, 1);
  assert.equal(calls.filter((auth) => auth === `Bearer ${b}`).length, 16);
});

test('普通 429 只冷却不立即重试，其他错误不消耗备用 Key', async () => {
  for (const error of [new GraphError('SUBGRAPH_HTTP_ERROR', 429, '3'), new GraphError('SUBGRAPH_QUERY_FAILED'), Error('private-key-in-error')]) {
    const calls = [];
    const reader = pool(async (_id, auth) => { calls.push(auth);throw error; });
    await assert.rejects(invoke(reader), (e) => !e.message.includes('private-key-in-error'));
    assert.equal(calls.length, 1);
  }
  const snapshot = config([a]), calls = [];let time = 0;
  const reader = pool(async (_id, auth) => { calls.push(auth);throw new GraphError('SUBGRAPH_HTTP_ERROR', 429, '3'); },
    { now: () => time, store: { get: async () => snapshot } });
  await assert.rejects(invoke(reader), (e) => e.status === 429);
  time = 2000;await assert.rejects(invoke(reader), (e) => e.status === 503 && e.retryAfter === '1');assert.equal(calls.length, 1);
  time = 3000;await assert.rejects(invoke(reader), (e) => e.status === 429);assert.equal(calls.length, 2);
});

test('全部 Key 不可用及时失败，额度冷却后按需恢复，无效 Key 等配置更新', async () => {
  let time = 0, recovered = false;const calls = [];
  const reader = pool(async (_id, auth) => {
    calls.push(auth);if (auth === `Bearer ${b}`) throw invalid();if (!recovered) throw quota();return 'ready';
  }, { now: () => time, quotaRetryMs: 1000 });
  await assert.rejects(invoke(reader), (e) => e.status === 503 && e.retryAfter === '1');
  await assert.rejects(invoke(reader), (e) => e.status === 503);assert.equal(calls.length, 2);
  time = 1000;recovered = true;assert.equal(await invoke(reader), 'ready');assert.equal(calls.length, 3);
});

test('迟到成功不会清除并发请求发现的额度耗尽或切回旧 Key', async () => {
  const gate = defer(), calls = [];let mode = 'warm';
  const reader = pool(async (_id, auth, body) => {
    calls.push(auth);
    if (mode === 'race' && auth === `Bearer ${a}`) { if (body === 'slow') await gate.promise;else throw quota(); }
    return 'ready';
  });
  await invoke(reader);mode = 'race';
  const slow = invoke(reader, undefined, 'slow');await pause(1);
  await invoke(reader);gate.resolve();await slow;await invoke(reader);
  assert.deepEqual(calls.slice(-2), [`Bearer ${b}`, `Bearer ${b}`]);
});

test('旧请求结束不会释放另一个请求持有的恢复探测锁', async () => {
  const oldGate = defer(), probeGate = defer(), calls = [];let time = 0;
  const snapshot = config([a]);
  const reader = pool(async (_id, _auth, body) => {
    calls.push(body);
    if (body === 'old') await oldGate.promise;
    if (body === 'limited') throw new GraphError('SUBGRAPH_HTTP_ERROR', 429, '1');
    if (body === 'probe') await probeGate.promise;
    return body;
  }, { now: () => time, store: { get: async () => snapshot } });
  await invoke(reader, undefined, 'warm');
  const old = invoke(reader, undefined, 'old');await pause(1);
  await assert.rejects(invoke(reader, undefined, 'limited'));time = 1000;
  const probe = invoke(reader, undefined, 'probe');await pause(1);
  oldGate.resolve();await old;
  const follower = invoke(reader, undefined, 'follower');await pause(5);
  assert(!calls.includes('follower'));probeGate.resolve();await probe;await follower;
  assert.equal(calls.at(-1), 'follower');
});

test('热更新立即使用新列表，旧请求的迟到错误不能污染新配置', async () => {
  let snapshot = config([a]);const gate = defer(), calls = [];
  const reader = pool(async (_id, auth) => {
    calls.push(auth);if (auth === `Bearer ${a}`) { await gate.promise;throw invalid(); } return 'ready';
  }, { store: { get: async () => snapshot } });
  const old = invoke(reader);await pause(1);snapshot = config([b], 'new');
  assert.equal(await invoke(reader), 'ready');gate.resolve();await assert.rejects(old);
  assert.equal(await invoke(reader), 'ready');assert.equal(calls.at(-1), `Bearer ${b}`);
});

test('等待首请求探测的消费者可独立取消；取消不切 Key、不留下重试', async () => {
  const gate = defer(), calls = [], reader = pool(async (_id, auth) => { calls.push(auth);await gate.promise;return 'ready'; });
  const owner = invoke(reader), controller = new AbortController();
  const cancelled = invoke(reader, controller.signal);controller.abort();
  await assert.rejects(cancelled, (e) => e.status === 499);gate.resolve();assert.equal(await owner, 'ready');assert.equal(calls.length, 1);
  const preCancelled = new AbortController();preCancelled.abort();
  await assert.rejects(invoke(reader, preCancelled.signal), (e) => e.status === 499);assert.equal(calls.length, 1);
});

test('跨 Key 尝试共用总期限，耗尽后不重置为新的完整超时', async () => {
  const budgets = [];
  const reader = pool(async (_id, auth, _body, signal, options) => {
    budgets.push(options.timeoutMs);
    if (auth === `Bearer ${a}`) { await pause(30);throw quota(); }
    await new Promise((resolve) => { if (signal.aborted) resolve();else signal.addEventListener('abort', resolve, { once: true }); });
    throw Error('cancelled');
  }, { timeoutMs: 75 });
  const start = Date.now();await assert.rejects(invoke(reader), (e) => e.status === 504);
  assert.equal(budgets.length, 2);assert(budgets[1] < budgets[0] - 15);assert(Date.now() - start < 250);
});
