// Read-only production-query comparison; credentials are optional and never printed.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import { createGraphPools } from '../graph/query.mjs';

const arg = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const chain = arg('--chain', 'base'), direct = process.argv.includes('--direct');
const chainId = { ethereum: 1, bsc: 56, base: 8453, arbitrum: 42161 }[chain];
if (!chainId) throw Error('Unsupported chain');
const output = arg('--output', `.tmp/${chain}-swap/common-query-comparison.json`);
const baselinePath = arg('--baseline');
if (baselinePath && /\.env(?:\.|$)/i.test(baselinePath)) throw Error('Protected configuration is not a query baseline');
if (baselinePath && path.resolve(baselinePath) === path.resolve(output)) throw Error('Baseline and output must differ');
// Inspect public schema and index health before selecting an upstream deployment.
if (process.argv.includes('--inspect')) {
  if (!process.env.SUBGRAPH_TEST_API_KEY) throw Error('SUBGRAPH_TEST_API_KEY not configured');
  const ids = arg('--id', '').split(',').filter(Boolean), rows = [];
  const inspectionQuery = process.argv.includes('--query-file') ? await fs.readFile(arg('--query-file'), 'utf8')
    : '{_meta { hasIndexingErrors deployment block { number timestamp } } __schema { queryType { fields { name } } } pair:__type(name:"Pair"){fields{name}} pool:__type(name:"Pool"){fields{name}}}';
  for (const id of ids) {
    const start = performance.now();
    try {
      const r = await fetch(`https://gateway.thegraph.com/api/subgraphs/id/${id}`, {
        method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${process.env.SUBGRAPH_TEST_API_KEY}` },
        body: JSON.stringify({ query: inspectionQuery }),
        signal: AbortSignal.timeout(10000),
      });
      const response = await r.json();
      rows.push({ id, ms: Math.round(performance.now() - start), http: r.status, ...response });
    } catch (error) { rows.push({ id, ms: Math.round(performance.now() - start), error: error.name }); }
  }
  await fs.mkdir(path.dirname(output), { recursive: true });await fs.writeFile(output, JSON.stringify(rows, null, 2));
  // GraphQL errors contain no authentication URL; do not print transport errors.
  console.log(JSON.stringify(rows.map(({ data, errors, ...row }) => ({ ...row, meta: data?._meta, errors,
    entities: data?.__schema?.queryType?.fields.map((f) => f.name), poolFields: data?.pool?.fields.map((f) => f.name) }))));
} else {
const mapping = await fs.readFile(new URL('../proxy/subgraphs.conf', import.meta.url), 'utf8');
const id = arg('--id', mapping.match(new RegExp(`/graph/${chain}/v4\\s+([a-zA-Z0-9]+);`))?.[1]);
if (direct && !process.env.SUBGRAPH_TEST_API_KEY) throw Error('SUBGRAPH_TEST_API_KEY not configured');
const vite = await createServer({ configFile: false, envFile: false, logLevel: 'silent', server: { middlewareMode: true, watch: null }, appType: 'custom' });
const report = { measuredAt: new Date().toISOString(), chain, direct, localCache: process.argv.includes('--local-cache'), id, rows: [] };
try {
  const { subgraphRequest, parseSubgraphPools } = await vite.ssrLoadModule('/src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider.ts');
  const zero = '0x0000000000000000000000000000000000000000';
  const module = await vite.ssrLoadModule(`/src/ecosystems/evm/features/swap/modes/swap-aggregator/config/${chain}.ts`);
  const profile = module[`${chain}SourceProfile`]();
  const stable = chain === 'bsc' ? '0x55d398326f99059ff775485246999027b3197955' : chain === 'base' ? '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' : chain === 'arbitrum' ? '0xaf88d065e77c8cc2239327c5edb3a432268e5831' : '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  const other = chain === 'bsc' ? '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82' : chain === 'base' ? '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf' : chain === 'arbitrum' ? '0x912ce59144191c1204e64559fe8253a0e49e6548' : '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599';
  if (process.argv.includes('--sources')) {
    const request = { chainId, tokenIn: stable, tokenOut: other };
    const localCache = process.argv.includes('--local-cache');
    const baseline = baselinePath ? JSON.parse(await fs.readFile(baselinePath, 'utf8')) : undefined;
    if (baseline && baseline.chain !== chain) throw Error('Baseline chain mismatch');
    const protocol = arg('--protocol');
    const sources = profile.subgraphs.filter((s) => protocol === undefined || s.protocol === Number(protocol));
    if (!sources.length) throw Error('No matching enabled protocol');
    await Promise.all(sources.map(async (source) => {
      const route = new URL(source.endpoint).pathname;
      const id = mapping.match(new RegExp(`${route}\\s+([a-zA-Z0-9]+);`))?.[1];
      let upstreamCalls = 0;
      const fetchBody = async (body, signal, timing) => {
        upstreamCalls++;const started = performance.now();
        const r = await fetch(direct ? `https://gateway.thegraph.com/api/subgraphs/id/${id}` : source.endpoint, {
          method: 'POST', headers: direct ? { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.SUBGRAPH_TEST_API_KEY}` }
            : { 'Content-Type': 'application/json', Origin: 'https://app.muskswap.club', 'User-Agent': 'MuskSwap-Graph-Audit/1' },
          body, signal,
        });
        timing.http = r.status;timing.headersMs = Math.round(performance.now() - started);
        const bodyStarted = performance.now(), text = await r.text();
        timing.bodyMs = Math.round(performance.now() - bodyStarted);timing.responseBytes = Buffer.byteLength(text);
        const parsed = JSON.parse(text);if (!r.ok) throw Error('SUBGRAPH_HTTP_ERROR');return parsed;
      };
      const cache = createGraphPools({ read: async (_id, _auth, raw, signal) => fetchBody(raw, signal, currentTiming) });
      let currentTiming;
      const prior = baseline?.rows.find((r) => r.protocol === source.protocol && r.requestBody);
      if (baseline && !prior) throw Error('Baseline has no complete request body');
      const samples = [...(prior ? [{ variant: 'baseline', label: 'endpoint', request, body: prior.requestBody }] : []),
        ...(localCache ? [{ variant: 'candidate', label: 'common', request: { chainId, tokenIn: stable, tokenOut: zero } }] : []),
        { variant: 'candidate', label: 'endpoint', request },
        ...(localCache ? [{ variant: 'candidate', label: 'endpoint-repeat', request }] : [])];
      for (const sample of samples) {
        const start = performance.now(), built = sample.body ?? subgraphRequest(sample.request, profile, source), body = JSON.stringify(built);
        const row = { variant: sample.variant, label: sample.label, protocol: source.protocol, endpoint: route, id,
          httpRequests: 1, chainRpcRequests: 0, buildMs: Math.round((performance.now() - start) * 100) / 100,
          requestBytes: Buffer.byteLength(body), requestBody: built };
        currentTiming = row;const before = upstreamCalls;
        try {
          const response = localCache && sample.variant === 'candidate'
            ? await cache(id, undefined, body, AbortSignal.timeout(12500), true)
            : await fetchBody(body, AbortSignal.timeout(12500), row);
          row.meta = response.data?._meta;row.errors = response.errors;
          const parsedAt = performance.now();
          row.pools = parseSubgraphPools(JSON.stringify(response), sample.request, profile, source, Date.now());
          row.parseMs = Math.round((performance.now() - parsedAt) * 100) / 100;
          row.poolCount = row.pools.length;row.indexAgeSeconds = Math.round(Date.now() / 1000 - Number(row.meta?.block?.timestamp));
        } catch (error) { row.error = error.name; }
        row.ms = Math.round(performance.now() - start);row.upstreamCalls = upstreamCalls - before;
        report.rows.push(row);console.log(JSON.stringify({ ...row, requestBody: undefined, pools: undefined }));
      }
    }));
    report.rows.sort((a, b) => a.protocol - b.protocol);
    report.comparisons = baseline ? sources.map((source) => {
      const a = report.rows.find((r) => r.protocol === source.protocol && r.variant === 'baseline');
      const b = report.rows.find((r) => r.protocol === source.protocol && r.variant === 'candidate' && r.label === 'endpoint');
      const ids = (r) => r.pools?.map((p) => p.id).sort();
      return { protocol: source.protocol, samePoolIds: !!a.pools && !!b.pools && JSON.stringify(ids(a)) === JSON.stringify(ids(b)) };
    }) : [];
  } else {
  const source = profile.subgraphs.find((s) => s.protocol === 2);
  const requests = [['common', { chainId, tokenIn: stable, tokenOut: zero }],
    ['common-reuse', { chainId, tokenIn: stable, tokenOut: profile.wrappedNative }],
    ['endpoint', { chainId, tokenIn: stable, tokenOut: other }]];
  let upstreamCalls = 0;
  const run = createGraphPools({ read: async (subgraphId, auth, body, signal) => {
    upstreamCalls++;
    const r = await fetch(`https://gateway.thegraph.com/api/subgraphs/id/${subgraphId}`, { method: 'POST', signal,
      headers: { 'content-type': 'application/json', Authorization: auth }, body });
    if (!r.ok) throw Error('UPSTREAM_HTTP_ERROR');return r.json();
  } });
  for (const variant of ['optimized', 'legacy']) for (const [label, request] of requests) {
    const body = subgraphRequest(request, profile, source), start = performance.now(), before = upstreamCalls;
    const row = { variant, label, httpRequests: 1, chainRpcRequests: 0 };
    try {
      const raw = JSON.stringify(variant === 'legacy' ? { query: body.query } : body);
      let response;
      if (direct) response = await run(id, `Bearer ${process.env.SUBGRAPH_TEST_API_KEY}`, raw, AbortSignal.timeout(12500), variant !== 'legacy');
      else {
        const r = await fetch(source.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json',
          Origin: 'https://app.muskswap.club', 'User-Agent': 'MuskSwap-Graph-Audit/1' }, body: raw, signal: AbortSignal.timeout(12500) });
        row.http = r.status;response = await r.json();
      }
      row.ms = Math.round(performance.now() - start);row.meta = response.data?._meta;
      const pools = parseSubgraphPools(JSON.stringify(response), request, profile, source, Date.now());
      row.poolIds = pools.map((p) => p.id).sort();row.poolCount = pools.length;
    } catch (error) { row.ms = Math.round(performance.now() - start);row.error = error.name; }
    if (direct) row.upstreamCalls = upstreamCalls - before;
    report.rows.push(row);console.log(JSON.stringify({ ...row, poolIds: undefined }));
  }
  report.comparisons = requests.map(([label]) => {
    const a = report.rows.find((r) => r.label === label && r.variant === 'legacy');
    const b = report.rows.find((r) => r.label === label && r.variant === 'optimized');
    return { label, samePoolIds: !!a.poolIds && JSON.stringify(a.poolIds) === JSON.stringify(b.poolIds) };
  });
  }
} finally {
  await vite.close();await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ comparisons: report.comparisons }));
if (report.rows.some((r) => r.error) || report.comparisons.some((r) => !r.samePoolIds)) process.exitCode = 1;
}
