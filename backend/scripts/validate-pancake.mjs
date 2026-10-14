// Explicit read-only audit. --ssh runs the same public module from stdin on the backend;
// no remote files, environment loading, credentials in data, or service changes.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createPancakeHandler, readPancake } from '../pancake/candidates.mjs';

async function measure(baseUrl, sampleName) {
  const zero = `0x${'0'.repeat(40)}`;
  const samples = [
    { name: 'bsc-native', chainId: 56, addressA: zero, addressB: '0x55d398326f99059ff775485246999027b3197955' },
    { name: 'bsc-stables', chainId: 56, addressA: '0x55d398326f99059ff775485246999027b3197955', addressB: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d' },
    { name: 'base-bin', chainId: 8453, addressA: zero, addressB: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' },
    { name: 'robinhood', chainId: 4663, addressA: zero, addressB: '0x5fc5360d0400a0fd4f2af552add042d716f1d168' },
  ];
  const selected = sampleName ? samples.filter((sample) => sample.name === sampleName) : samples;
  if (!selected.length) throw Error('未知 --sample；可选 bsc-native、bsc-stables、base-bin、robinhood。');
  const names = { 0: 'v2', 1: 'v3', 3: 'infinityCl', 4: 'infinityBin' };
  const counts = (rows, field) => Object.fromEntries(Object.values(names).map((p) => [p, rows.filter((r) => (field === 'type' ? names[r.type] : r.protocol) === p).length]));
  let latest, calls = 0;
  const handler = createPancakeHandler({ read: async (...args) => { calls++;latest = await readPancake(...args);return latest; } });
  const server = baseUrl ? undefined : createServer((req, res) => {
    handler(req, res, (status, body, retryAfter) => {
      if (res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json', ...(retryAfter ? { 'retry-after': retryAfter } : {}) });
      res.end(JSON.stringify(body));
    });
  });
  if (server) { server.listen(0, '127.0.0.1');await once(server, 'listening');baseUrl = `http://127.0.0.1:${server.address().port}`; }
  const report = { measuredAt: new Date().toISOString(), mode: server ? 'upstream-and-local-handler' : 'deployed-domain', samples: [] };
  try {
    for (const { name, ...input } of selected) {
      latest = undefined;const before = calls, row = { name, input };
      const url = new URL(`/pools/quote2?${new URLSearchParams(input)}`, baseUrl);
      const request = () => fetch(url, { signal: AbortSignal.timeout(10000), headers: { Origin: 'http://192.168.31.200:3000', 'User-Agent': 'MuskSwap-Validation/1' } });
      try {
        const start = performance.now(), response = await request(), text = await response.text();
        row.totalMs = Math.round(performance.now() - start);row.status = response.status;row.responseBytes = Buffer.byteLength(text);
        assert.equal(response.status, 200);row.response = JSON.parse(text);assert.equal(row.response.chainId, input.chainId);
        assert(row.response.pools.length > 0);row.countsAfter = counts(row.response.pools, 'protocol');
        assert(!/"(?:ticks|source)":/.test(text));
        const startWarm = performance.now(), warm = await request(), warmText = await warm.text();
        row.cacheHitMs = Math.round(performance.now() - startWarm);assert.equal(warm.status, 200);assert.equal(warmText, text);
        row.cacheResponseIdentical = true;
        if (latest) {
          row.upstreamMs = Math.round(latest.ms);row.upstreamBytes = latest.bytes;row.upstreamCalls = calls - before;
          assert.equal(row.upstreamCalls, 1);row.countsBefore = counts(latest.body.data, 'type');
          const rawIdentity = (p) => `${names[p.type]}:${(p.poolManager ?? '').toLowerCase()}:${(p.id ?? p.address).toLowerCase()}`;
          const outIdentity = (p) => `${p.protocol}:${p.poolManager ?? ''}:${p.id ?? p.address}`;
          const rawIds = latest.body.data.map(rawIdentity), unique = [...new Set(rawIds)].sort();
          assert.deepEqual(row.response.pools.map(outIdentity).sort(), unique);
          row.duplicates = rawIds.length - unique.length;row.invalidRemoved = 0;row.allUniquePoolsPreserved = true;
          assert.equal(row.response.updatedAt, latest.body.lastUpdated);
        }
        row.binVerified = row.response.pools.some((p) => p.protocol === 'infinityBin' && typeof p.activeId === 'number'
          && typeof p.binStep === 'number' && p.reserveOfBin && Object.keys(p.reserveOfBin).length > 0);
        row.passed = true;
      } catch (error) { row.passed = false;row.error = error instanceof Error ? error.message : 'VALIDATION_FAILED'; }
      report.samples.push(row);
    }
  } finally { if (server) { server.closeAllConnections();await new Promise((resolve) => server.close(resolve)); } }
  report.passed = report.samples.every((r) => r.passed);
  report.binVerified = report.samples.some((r) => r.passed && r.binVerified);
  return report;
}

if (!process.argv.includes('--live')) throw Error('使用 --live 执行只读采样；--ssh 从后端出口验证；--base-url 指定已部署接口。');
const baseIndex = process.argv.indexOf('--base-url'), baseUrl = baseIndex < 0 ? undefined : process.argv[baseIndex + 1];
if (baseIndex >= 0 && (!baseUrl || !/^https?:\/\//.test(baseUrl))) throw Error('无效 --base-url');
const sampleIndex = process.argv.indexOf('--sample'), sampleName = sampleIndex < 0 ? undefined : process.argv[sampleIndex + 1];
if (sampleIndex >= 0 && !['bsc-native', 'bsc-stables', 'base-bin', 'robinhood'].includes(sampleName)) throw Error('无效 --sample');
const ssh = process.argv.includes('--ssh');
if (ssh && baseUrl) throw Error('--ssh 与 --base-url 分别运行，以区分上游和公网耗时。');
let report;
if (ssh) {
  const module = await readFile(new URL('../pancake/candidates.mjs', import.meta.url), 'utf8');
  const code = `import assert from 'node:assert/strict';import {createServer} from 'node:http';import {once} from 'node:events';
import {createPancakeHandler,readPancake} from 'data:text/javascript;base64,${Buffer.from(module).toString('base64')}';
${measure.toString()}
console.log(JSON.stringify(await measure(undefined, ${JSON.stringify(sampleName)})));`;
  report = await new Promise((resolve, reject) => {
    const child = spawn('ssh', ['-F', 'NUL', '-i', 'C:/Users/WINDOWS/Downloads/mi/BTAWS (2).pem',
      '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
      '-o', `UserKnownHostsFile=${fileURLToPath(new URL('../proxy/known_hosts', import.meta.url))}`, '-o', 'ConnectTimeout=10',
      'ubuntu@43.199.41.100', '/opt/muskswap-runtime/node/bin/node --input-type=module'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';const timer = setTimeout(() => child.kill(), 60000);
    child.stdout.on('data', (part) => { output += part;if (output.length > 8 * 1024 * 1024) child.kill(); });
    child.stdin.on('error', () => {});
    child.on('error', () => { clearTimeout(timer);reject(Error('SSH_VALIDATION_FAILED')); });
    child.on('close', (status) => { clearTimeout(timer);try { if (status !== 0) throw Error();resolve(JSON.parse(output)); } catch { reject(Error('SSH_VALIDATION_FAILED')); } });
    child.stdin.end(code);
  });
} else report = await measure(baseUrl, sampleName);
const directory = new URL('../../.tmp/backend-proxy/pancake/', import.meta.url);await mkdir(directory, { recursive: true });
const filename = new URL(`validation-${ssh ? 'server' : baseUrl ? 'domain' : 'local'}${sampleName ? `-${sampleName}` : ''}.json`, directory);
await writeFile(filename, JSON.stringify(report, null, 2));
for (const sample of report.samples) { const row = { ...sample };delete row.response;console.log(JSON.stringify(row)); }
console.log(`报告及完整响应示例：${fileURLToPath(filename)}`);
if (!report.passed) process.exitCode = 1;
