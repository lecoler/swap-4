// Explicit live quote-only audit. No wallets, keys, environment files or chain RPCs.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { encodeAbiParameters, keccak256 } from 'viem';
import { createTransitServer, readTransit } from '../transit/server.mjs';
import { readQuote3 } from '../transit/quote3.mjs';
import { parseRequest } from '../transit/pools.mjs';

if (!process.argv.includes('--live')) throw new Error('使用 --live 运行只读官方 Transit API 采样。');
const root = new URL('../../.tmp/backend-proxy/', import.meta.url);
await mkdir(root, { recursive: true });
const directory = await mkdtemp(`${fileURLToPath(root)}transit-`);
const usdg = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
const samples = [
  { name: 'robinhood-v4', chainId: 4663, tokenIn: usdg, tokenOut: '0x0000000000000000000000000000000000000000', decimalsIn: 6, decimalsOut: 18, amountIn: '1000000' },
  { name: 'robinhood-v2', chainId: 4663, tokenIn: usdg, tokenOut: '0x5d102d1e69e77591d486aa4f663b3645151bbdf6', decimalsIn: 6, decimalsOut: 18, amountIn: '1000000' },
  { name: 'robinhood-v3', chainId: 4663, tokenIn: usdg, tokenOut: '0x0e0d2c89a5a019fe1cf762e5e33187631dacc21b', decimalsIn: 6, decimalsOut: 18, amountIn: '1000000' },
  { name: 'bsc', chainId: 56, tokenIn: '0x55d398326f99059ff775485246999027b3197955', tokenOut: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', decimalsIn: 18, decimalsOut: 18, amountIn: '1000000000000000000' },
];
const quote3 = process.argv.includes('--quote3'), queryIndex = process.argv.indexOf('--query');
if (queryIndex >= 0) samples.splice(0, samples.length, { name: 'custom', ...parseRequest(new URLSearchParams(process.argv[queryIndex + 1])) });
let latest;
const baseIndex = process.argv.indexOf('--base-url');
let baseUrl = baseIndex < 0 ? undefined : process.argv[baseIndex + 1];
if (baseIndex >= 0 && !/^https?:\/\//.test(baseUrl ?? '')) throw new Error('--base-url 需要 HTTP(S) 地址');
const reader = async (...args) => { latest = await (quote3 ? readQuote3 : readTransit)(...args);return latest; };
const server = baseUrl ? undefined : createTransitServer(quote3 ? { quote3: { read: reader } } : { read: reader });
if (server) {
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}
const report = [];
try {
  for (const { name, ...request } of samples) {
    latest = undefined;
    const start = performance.now();
    const url = new URL(`/pools/${quote3 ? 'quote3' : 'quote'}?${new URLSearchParams(request)}`, baseUrl);
    const response = await fetch(url, {
      headers: { 'User-Agent': 'MuskSwap-Validation/1', Origin: 'https://app.muskswap.club' }, signal: AbortSignal.timeout(20_000) });
    const text = await response.text(), result = JSON.parse(text);
    const pools = result.pools ?? [];
    const v4Checks = pools.filter((pool) => pool.key).map((pool) => {
      const k = pool.key;
      return keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
        [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks])) === pool.id;
    });
    const row = { name, status: response.status, ms: Math.round(performance.now() - start), upstreamBytes: latest?.bytes,
      outputBytes: Buffer.byteLength(text), responseFields: Object.keys(result), allowOrigin: response.headers.get('access-control-allow-origin'),
      hasSourceField: 'source' in result, pools: pools.length, protocols: [...new Set(pools.map((pool) => pool.protocol))],
      v4PoolIdsVerified: v4Checks.length, v4PoolIdsMatch: v4Checks.every(Boolean), skipped: result.skipped, error: result.error };
    if (quote3) {
      row.routes = result.dexs?.length ?? 0;row.exchanges = result.dexs?.flatMap((route) => route.exchange) ?? [];
      assert(!('simulate' in result));assert(!('data' in result));
      // The API intentionally does not cache empty routes.
      if (response.status === 200 && row.routes > 0) {
        const startWarm = performance.now();
        const warm = await fetch(url, { headers: { 'User-Agent': 'MuskSwap-Validation/1', Origin: 'https://www.muskswap.club' }, signal: AbortSignal.timeout(20_000) });
        const warmText = await warm.text();row.cacheHitMs = Math.round(performance.now() - startWarm);row.cacheStatus = warm.status;
        row.cacheResponseIdentical = warm.status === 200 && warmText === text;
        // Preserve failed live responses and finish other samples before reporting a cache mismatch.
        if (!row.cacheResponseIdentical) await writeFile(`${directory}/${name}-warm.json`, warmText);
      }
    }
    report.push(row);
    if (latest) await writeFile(`${directory}/${name}-raw.json`, JSON.stringify(latest.body));
    await writeFile(`${directory}/${name}-pools.json`, text);
    console.log(JSON.stringify(row));
    assert(row.v4PoolIdsMatch, 'V4 PoolKey 与 PoolId 不匹配');
    assert(!row.hasSourceField, '公共接口不应返回来源字段');
  }
} finally {
  if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
  await writeFile(`${directory}/report.json`, JSON.stringify(report, null, 2));
  console.log(`报告：${directory}/report.json`);
}
assert(report.every((row) => row.status === 200 && (quote3 ? row.routes > 0 : row.pools > 0)), '部分采样失败，检查报告；不代表所有币对可用');
if (quote3) assert(report.every((row) => row.routes === 0 || row.cacheResponseIdentical), '相同参数未复用完整缓存结果，查看首次/缓存响应');
