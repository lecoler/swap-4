// Read-only: public HTTP, eth_call and state overrides; no keys, signing or broadcast.
import fs from 'node:fs/promises';
import { createServer } from 'vite';

export async function validateSources({ chainId, slug, samples, directory }) {
  await fs.mkdir(directory, { recursive: true });
  const vite = await createServer({ configFile: false, envFile: false, logLevel: 'silent', server: { middlewareMode: true, watch: null }, appType: 'custom' });
  const report = { measuredAt: new Date().toISOString(), chainId, scenarios: [] };
  const direct = process.argv.includes('--direct');
  const subgraphIds = direct ? new Map([...String(await fs.readFile(new URL('../../../backend/proxy/subgraphs.conf', import.meta.url), 'utf8'))
    .matchAll(/(\/graph\/[^/]+\/[a-z0-9-]+)\s+([a-zA-Z0-9]+);/g)].map((match) => [match[1], match[2]])) : new Map();
  if (direct && !process.env.SUBGRAPH_TEST_API_KEY) { await vite.close();throw Error('SUBGRAPH_TEST_API_KEY not configured'); }
  try {
    const sourceModule = await vite.ssrLoadModule('/src/ecosystems/evm/features/swap/modes/swap-aggregator/config/' + slug + '.ts');
    const { PoolSourceEngine } = await vite.ssrLoadModule('/src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine.ts');
    const { SourceHttp } = await vite.ssrLoadModule('/src/shared/http/source-http.ts');
    const profile = sourceModule[slug + 'SourceProfile']();
    if (process.argv.includes('--compare-v3')) {
      const { profileV3Queries } = await import('../ethereum/scripts/profile-v3.mjs');
      if (!await profileV3Queries(vite, profile, samples, new URL('v3-query-applied.json', directory))) process.exitCode = 1;
    } else for (const [label, tokenIn, tokenOut] of samples) {
      const requests = [], engine = new PoolSourceEngine(new SourceHttp(async (url, init) => {
        const start = performance.now(), entry = { protocol: new URL(url).pathname };
        requests.push(entry);
        const graphId = subgraphIds.get(entry.protocol), headers = new Headers(init?.headers);
        const target = graphId ? `https://gateway.thegraph.com/api/subgraphs/id/${graphId}` : url;
        if (graphId) headers.set('Authorization', `Bearer ${process.env.SUBGRAPH_TEST_API_KEY}`);
        else if (new URL(url).hostname === 'api.muskswap.club') {
          headers.set('Origin', 'https://app.muskswap.club');headers.set('User-Agent', 'MuskSwap-Source-Audit');
        }
        const options = { ...init, headers };
        const response = await fetch(target, options).catch((error) => { Object.assign(entry, { error: error.name, ms: Math.round(performance.now() - start) });throw error; });
        const body = await response.clone().json().catch(() => ({}));
        Object.assign(entry, { http: response.status, ms: Math.round(performance.now() - start),
          meta: body.data?._meta, errorCount: body.errors?.length });
        return response;
      }));
      const start = performance.now();
      const subscribe = (type) => new Promise((resolve) => engine.subscribe({ chainId, tokenIn, tokenOut, type }, profile,
        (event) => resolve({ ms: Math.round(performance.now() - start), event })));
      try {
        const [light, full] = await Promise.all([subscribe('light'), subscribe('full')]);
        const before = requests.length;
        await subscribe('full');
        const item = { label, lightMs: light.ms, fullMs: full.ms, requests, cachedExtraRequests: requests.length - before,
          lightPools: light.event.pools.length, fullPools: full.event.pools.length,
          protocols: (profile.subgraphs ?? []).map(({ protocol }) => ({ protocol, count: full.event.pools.filter((p) => p.protocol === protocol).length })),
          sources: full.event.sources, pools: full.event.pools };
        report.scenarios.push(item);
        console.log(JSON.stringify({ ...item, pools: undefined }));
      } finally { engine.dispose(); }
    }
  } finally {
    await vite.close();
    if (report.scenarios.length) await fs.writeFile(new URL(process.argv.includes('--direct') ? 'sources-direct.json' : 'sources.json', directory), JSON.stringify(report, null, 2));
  }
  if (report.scenarios.some((s) => (s.protocols.length > 0 && s.sources.find((x) => x.source === 'subgraph')?.status !== 'ready') || s.protocols.some((p) => !p.count) || !s.fullPools)) process.exitCode = 1;

}
