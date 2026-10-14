// Read-only comparison of the real provider query against its former currency-set query.
import fs from 'node:fs/promises';

export async function profileV3Queries(vite, profile, samples, output) {
  const { subgraphQuery, parseSubgraphPools } = await vite.ssrLoadModule('/src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider.ts');
  const { sourceScope } = await vite.ssrLoadModule('/src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/scope.ts');
  const source = profile.subgraphs.find((s) => s.protocol === 1), lookup = source?.v3PoolLookup;
  if (!lookup) throw Error('V3 address lookup is not configured');
  const zero = '0x0000000000000000000000000000000000000000';
  const report = { measuredAt: new Date().toISOString(), chainId: profile.chainId, budgetMs: profile.timeoutMs, rows: [], comparisons: [] };
  const save = () => fs.writeFile(output, JSON.stringify(report, null, 2));
  async function measure(query, label) {
    const start = performance.now(), result = { label };
    try {
      const response = await fetch(source.endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://app.muskswap.club', 'User-Agent': 'MuskSwap-Subgraph-Audit' },
        body: JSON.stringify({ query }), signal: AbortSignal.timeout(12500),
      });
      result.ttfbMs = Math.round(performance.now() - start);result.http = response.status;
      const text = await response.text();result.ms = Math.round(performance.now() - start);result.bytes = Buffer.byteLength(text);
      const body = JSON.parse(text);result.meta = body.data?._meta;
      if (!response.ok || body.errors?.length || !body.data || body.data._meta?.hasIndexingErrors) throw Error('SUBGRAPH_QUERY_FAILED');
      return { result, text, body };
    } catch (error) {
      result.ms = Math.round(performance.now() - start);result.error = error.name;result.code = error.cause?.code;
      return { result };
    }
  }
  // Maintenance check only; this extra request never enters the quote runtime.
  const feeQuery = `{_meta { hasIndexingErrors block { number timestamp } } pools(first:1,where:{feeTier_not_in:${JSON.stringify(lookup.feeTiers.map(String))}}){id feeTier}}`;
  const feeCheck = await measure(feeQuery, 'unconfigured-fees');
  report.feeCoverage = { ...feeCheck.result, feeTiers: lookup.feeTiers, unexpectedPools: feeCheck.body?.data?.pools };
  await save();
  for (let round = 0; round < 2; round++) for (const [label, tokenIn, tokenOut] of samples) {
    const request = { chainId: profile.chainId, tokenIn, tokenOut }, scope = sourceScope(request, profile);
    const currencies = [...new Set([...scope.endpoints, ...scope.common].map((t) => t === zero ? profile.wrappedNative.toLowerCase() : t))]
      .filter((t) => !scope.blocked.has(t)).sort();
    const after = subgraphQuery(request, profile, source);
    const before = after.replace(/id_in:\[[^\]]*\]/, `token0_in:${JSON.stringify(currencies)},token1_in:${JSON.stringify(currencies)}`);
    if (before === after) throw Error('Expected an ID lookup in the runtime query');
    const cases = { before, after }, group = {};
    for (const variant of round % 2 ? ['after', 'before'] : ['before', 'after']) {
      const { result, text } = await measure(cases[variant], label);
      if (text) {
        result.ids = parseSubgraphPools(text, request, profile, source, Date.now()).map((p) => p.id).sort();
        result.poolCount = result.ids.length;
      }
      group[variant] = result;report.rows.push({ round, variant, ...result });await save();
      console.log(JSON.stringify({ round, variant, ...result, ids: undefined }));
    }
    const a = group.before.ids, b = group.after.ids;
    report.comparisons.push({ round, label, available: !!a && !!b,
      missing: a && b ? a.filter((id) => !b.includes(id)) : undefined,
      added: a && b ? b.filter((id) => !a.includes(id)) : undefined });
  }
  const stats = (variant) => {
    const rows = report.rows.filter((r) => r.variant === variant), ok = rows.filter((r) => !r.error);
    return { count: rows.length, failures: rows.length - ok.length, minMs: Math.min(...ok.map((r) => r.ms)), maxMs: Math.max(...ok.map((r) => r.ms)),
      overBudget: ok.filter((r) => r.ms >= profile.timeoutMs).length };
  };
  report.summary = { before: stats('before'), after: stats('after'),
    samePools: report.comparisons.every((c) => c.available && !c.missing.length && !c.added.length),
    feesCovered: !report.feeCoverage.error && report.feeCoverage.unexpectedPools?.length === 0 };
  await save();console.log(JSON.stringify(report.summary));
  return report.summary.samePools && report.summary.feesCovered && report.summary.after.failures === 0 && report.summary.after.overBudget === 0;
}
