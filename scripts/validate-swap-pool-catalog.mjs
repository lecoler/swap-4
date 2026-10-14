import fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { createServer } from 'vite';
import { toHex } from 'viem';

// Read-only, no environment files, wallet or third-party pool API required.
const chains = { pgp: 860621, xlayer: 196, arbitrum: 42161, ethereum: 1, base: 8453, bsc: 56, robinhood: 4663 };
const arg = (name) => { const i = process.argv.indexOf(name);return i < 0 ? undefined : process.argv[i + 1]; };
const slug = arg('--chain');
if (!(slug in chains)) throw Error('Use --chain pgp|xlayer|arbitrum|ethereum|base|bsc|robinhood [--write] [--compare|--compare-only] [--quotes]');
const server = await createServer({ configFile: false, envFile: false, logLevel: 'silent', server: { middlewareMode: true, watch: null }, appType: 'custom' });
const root = '/src/ecosystems/evm/';
const load = (path) => server.ssrLoadModule(root + path);
const zero = '0x0000000000000000000000000000000000000000';
const serialize = (data) => JSON.stringify(data, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
try {
  const { getAggregatorProfile } = await load('domains/swap-aggregator/config/profiles.ts');
  const profile = getAggregatorProfile(chains[slug]);
  const { getAggregatorCoreDeployment } = await load('domains/swap-aggregator/deployments/index.ts');
  const deployment = getAggregatorCoreDeployment(profile.chainId);
  const tokenModule = await load(`config/profiles/${slug}/tokens.ts`);
  const tokenProfile = Object.values(tokenModule).find((v) => v?.commonTokens);
  const hot = tokenProfile.hotTokens ?? (slug === 'bsc' ? (await load('domains/unified/chains/bsc/hot-tokens.ts')).BSC_UNIFIED_HOT_TOKENS : []);
  const tokens = [...new Set([...tokenProfile.commonTokens, ...hot].map((t) => t.address.toLowerCase()).concat(profile.wrappedNative.toLowerCase()))].sort();
  const { configuredAddressPools, configuredInfinityPools } = await load('domains/swap-aggregator/candidate-discovery.ts');
  const { candidatePoolKey, managerPoolId, isManagerPool } = await load('domains/swap-aggregator/pool-address.ts');
  const { poolCatalogScope, indexPoolCatalog } = await load('domains/swap-aggregator/pool-catalog.ts');
  const { AggregatorClient } = await load('domains/swap-aggregator/client.ts');
  const { FACTORY_V2_ABI } = await load('domains/swap-aggregator/factory-v2-discovery.ts');
  const { createDiscoveryRequest } = await load('domains/swap-aggregator/candidate-request.ts');
  const { localPairScope, mergedPairConnections } = await load('domains/swap-aggregator/local-pair-scope.ts');
  const url = arg('--rpc') ?? (slug === 'robinhood' ? 'https://rpc.mainnet.chain.robinhood.com'
    : (await import(`../ca/swap/${slug}/scripts/deployment.mjs`)).RPC);
  let counter = 0, lastCall = 0;
  const interval = Number(arg('--interval') ?? 300);
  const calls = [];
  async function rpc(method, params) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, interval - (Date.now() - lastCall))));
    lastCall = Date.now();const started = performance.now();
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++counter, method, params }), signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
      await fs.mkdir('.tmp/swap-pool-catalog', { recursive: true });
      await fs.writeFile(`.tmp/swap-pool-catalog/${slug}-failed-call.json`, serialize({ method, params }));
      throw Error(`${slug}: RPC HTTP ${response.status}; public call saved for diagnosis`);
    }
    const body = await response.json();
    if (body.error) throw Error(`${slug}: RPC ${body.error.code}: ${String(body.error.message).slice(0, 220)}`);
    calls.push({ method, ms: Math.round(performance.now() - started), selector: params[0]?.data?.slice(0, 10) });
    return body.result;
  }
  if (Number(BigInt(await rpc('eth_chainId', []))) !== profile.chainId) throw Error('Wrong chain');
  const block = await rpc('eth_blockNumber', []);
  const transport = { call: async (tx) => ({ data: await rpc('eth_call', [{ to: tx.to, data: tx.data,
    ...tx.account ? { from: tx.account } : {}, gas: toHex(tx.gas ?? 30_000_000n), ...tx.value ? { value: toHex(tx.value) } : {} }, block]) }),
    request: ({ method, params }) => rpc(method, params) };
  const { createAmountRouteSelector } = await load('features/swap/modes/swap-aggregator/amount-route-selection.ts');
  const { selectAmountAwareCandidates } = await load('features/swap/modes/swap-aggregator/candidate-selection.ts');
  const client = new AggregatorClient(deployment, transport, createAmountRouteSelector(profile.v2FeePips));
  const request = createDiscoveryRequest(profile.chainId, tokens[0], tokens[1], { intermediates: tokens });
  const pairs = tokens.flatMap((a, i) => tokens.slice(i + 1).map((b) => [a, b]));
  const probes = new Map(), found = new Map();
  const batchSize = Number(arg('--batch-size') ?? 128);
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 128) throw Error('Invalid verification batch size');
  const started = performance.now();
  const existing = process.argv.includes('--compare-only') ? JSON.parse(await fs.readFile(`src/ecosystems/evm/domains/swap-aggregator/pool-catalogs/${slug}.json`, 'utf8')) : undefined;
  if (existing) {
    if (!indexPoolCatalog(existing, profile)) throw Error('Stale catalog configuration: regenerate before comparison');
    existing.pools.forEach((p) => found.set(candidatePoolKey(p), p));
  } else if (profile.v2Discovery === 'factory') {
    const queries = pairs.filter(([a]) => a !== zero).map(([token0, token1]) => ({ token0, token1 }));
    const source = request.v2Sources[0];let cursor = 0;
    while (cursor < queries.length) {
      const [rows, next] = await client.call(deployment.contracts.CandidatePools, FACTORY_V2_ABI, 'readV2Pairs', [source.factory, queries, BigInt(cursor)], undefined, 0n, 12_000_000n);
      if (next !== BigInt(cursor + rows.length) || !rows.length) throw Error('Invalid factory cursor');
      rows.forEach((row, i) => {
        if (row.snapshot.state === 3) throw Error('Factory read failed');
        const { token0: currency0, token1: currency1 } = queries[cursor + i];
        if (row.snapshot.state === 1 || row.snapshot.state === 2) {
          const pool = { protocol: 0, source: source.factory, reader: zero, pool: row.pool.toLowerCase(), sourceIndex: 0n,
            key: { currency0, currency1, fee: 0, tickSpacing: 0, hooks: zero } };
          found.set(candidatePoolKey(pool), pool);
        }
      });cursor = Number(next);
    }
  } else {
    for (const [a, b] of pairs) {
      const list = [...configuredAddressPools(request, a, b, profile.initCodeHashes), ...configuredInfinityPools(request, a, b, profile.infinityTemplatesForPair)];
      request.v4Sources.forEach((s, sourceIndex) => profile.v4TemplatesForPair(s, a, b).forEach((t) => list.push({ protocol: 2,
        source: s.manager, reader: s.stateView, pool: zero, sourceIndex: BigInt(sourceIndex), key: { currency0: a, currency1: b, ...t } })));
      for (const pool of list) probes.set(candidatePoolKey(pool), pool);
    }
    const groups = new Map();
    for (const pool of probes.values()) { const key = `${pool.protocol}:${pool.source}`;const list = groups.get(key) ?? [];list.push(pool);groups.set(key, list); }
    for (const group of groups.values()) for (let start = 0; start < group.length; start += batchSize) {
      const pools = group.slice(start, start + batchSize);
      const [, states] = await client.readDepthBatch(pools[0].protocol, pools[0].source, pools.map((p) => isManagerPool(p.protocol) ? managerPoolId(p) : p.pool));
      pools.forEach((pool, i) => {
        if (states[i] === 3) throw Error(`Pool read failed: protocol ${pool.protocol}, ${candidatePoolKey(pool)}`);
        if (states[i] === 1 || states[i] === 2) found.set(candidatePoolKey(pool), pool);
      });
      if (start === 0 || start + batchSize >= group.length) console.log(`${slug}: protocol ${pools[0].protocol}, checked ${Math.min(start + batchSize, group.length)}/${group.length}, found ${found.size}`);
    }
    // Validate token identities/factory against the deployed identity reader for existing address pools.
    const addresses = [...found.values()].filter((p) => !isManagerPool(p.protocol));
    for (let i = 0; i < addresses.length; i += 64) {
      const list = addresses.slice(i, i + 64);
      const { identities } = await client.readPoolsWithIdentity(list.map((p) => ({ protocol: p.protocol, source: p.source, reader: zero, id: p.pool })));
      identities.forEach((row, j) => {
        const p = list[j];
        if (!row.valid || row.source.toLowerCase() !== p.source.toLowerCase() || row.key.currency0.toLowerCase() !== p.key.currency0.toLowerCase()
          || row.key.currency1.toLowerCase() !== p.key.currency1.toLowerCase()) throw Error(`Pool identity mismatch: ${p.pool}`);
      });
    }
  }
  const catalog = existing ?? { chainId: profile.chainId, verifiedAt: new Date().toISOString(), blockNumber: BigInt(block).toString(),
    scope: poolCatalogScope(profile), tokens, pools: [...found.values()].map((pool) => ({ protocol: pool.protocol, source: pool.source,
      reader: pool.reader, pool: pool.pool, key: pool.key, ...pool.infinityKey ? { infinityKey: pool.infinityKey } : {} })) };
  await fs.mkdir('.tmp/swap-pool-catalog', { recursive: true });
  await fs.writeFile(`.tmp/swap-pool-catalog/${slug}-catalog.json`, serialize(catalog));
  const report = { chain: slug, chainId: profile.chainId, mode: existing ? 'compare-existing' : 'verify', block, tokens: tokens.length, pairs: pairs.length,
    probes: existing ? undefined : probes.size || pairs.filter(([a]) => a !== zero).length,
    pools: found.size, protocols: Object.fromEntries([0, 1, 2, 4, 5].map((p) => [p, catalog.pools.filter((pool) => pool.protocol === p).length])),
    verificationMs: existing ? undefined : Math.round(performance.now() - started), verificationCalls: existing ? undefined : calls.length, comparisons: [] };
  if (process.argv.includes('--compare') || existing) {
    const common = tokenProfile.commonTokens.map((t) => t.address.toLowerCase());
    const output = common.find((t) => t !== zero && t !== profile.wrappedNative.toLowerCase());
    for (const [input, dest] of [[profile.wrappedNative, output], ...hot.length ? [[output, hot[0].address]] : []]) {
      const scope = localPairScope(input, dest, common, slug === 'robinhood' ? hot.map((t) => t.address) : [], profile.wrappedNative);
      const connections = mergedPairConnections(scope.currencies, new Set(), profile.wrappedNative, scope);
      const query = createDiscoveryRequest(profile.chainId, input, dest, { intermediates: scope.currencies });
      const options = { pairAllowed: connections.allowed, pairCurrencies: connections.targets };
      const versions = [];
      for (const poolCatalog of [false, indexPoolCatalog(catalog, profile)]) {
        await new Promise((resolve) => setTimeout(resolve, 310));
        const count = calls.length, t = performance.now();
        const result = await client.discover(query, { ...options, poolCatalog });
        const version = { ms: Math.round(performance.now() - t), rpc: calls.length - count, networkMs: calls.slice(count).reduce((sum, c) => sum + c.ms, 0),
          pools: result.pools.map(candidatePoolKey).sort(), depths: result.pools.map((pool, i) => [candidatePoolKey(pool), result.depths[i].toString()]).sort() };
        versions.push(version);
        if (process.argv.includes('--quotes')) {
          version.quotes = [];
          for (const eo of [false, true]) {
            const token = [...tokenProfile.commonTokens, ...hot].find((t) => t.address.toLowerCase() === (eo ? dest : input).toLowerCase());
            const amount = 10n ** BigInt(token?.decimals ?? 18) / 1000n;
            const quote = await client.search(selectAmountAwareCandidates(result), amount, eo, { context: {
              recipient: deployment.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
            if (quote.status !== 0) throw Error(`${slug}: ${eo ? 'EO' : 'EI'} quote status ${quote.status}`);
            version.quotes.push({ eo, quote: quote.quote });
          }
        }
      }
      if (JSON.stringify(versions[0].pools) !== JSON.stringify(versions[1].pools) || JSON.stringify(versions[0].depths) !== JSON.stringify(versions[1].depths)) throw Error(`${slug}: catalog candidate comparison failed`);
      if (serialize(versions[0].quotes) !== serialize(versions[1].quotes)) throw Error(`${slug}: EI/EO quote comparison failed`);
      report.comparisons.push({ input, output: dest, quotesEqual: process.argv.includes('--quotes') ? true : undefined, before: versions[0], after: versions[1] });
    }
  }
  await fs.mkdir('.tmp/swap-pool-catalog', { recursive: true });
  await fs.writeFile(`.tmp/swap-pool-catalog/${slug}${existing ? '-compare' : ''}.json`, serialize({ ...report, calls }));
  if (process.argv.includes('--write')) await fs.writeFile(`src/ecosystems/evm/domains/swap-aggregator/pool-catalogs/${slug}.json`, serialize(catalog));
  else await fs.writeFile(`.tmp/swap-pool-catalog/${slug}-catalog.json`, serialize(catalog));
  console.log(serialize({ ...report, comparisons: report.comparisons.map((c) => ({ input: c.input, output: c.output, quotesEqual: c.quotesEqual,
    before: { ms: c.before.ms, rpc: c.before.rpc, pools: c.before.pools.length }, after: { ms: c.after.ms, rpc: c.after.rpc, pools: c.after.pools.length } })) }));
} finally { await server.close(); }
