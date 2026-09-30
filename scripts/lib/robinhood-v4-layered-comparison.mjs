// Experimental search comparison. Quoting functions are injected; this module never signs or broadcasts.
import { parallelMap, errorInfo, poolId } from './robinhood-v4-validation.mjs';

export const routeIdentity = (route) => route.pools.map((p) => p.id ?? poolId(p.key)).join('/');
const valid = (q) => !!q && !q.error && q.amount > 0n;
export function rankQuotes(quotes, mode) {
  return quotes.filter(valid).slice().sort((a, b) => a.amount === b.amount
    ? routeIdentity(a.route).localeCompare(routeIdentity(b.route))
    : (a.amount < b.amount) === (mode === 'EO') ? -1 : 1);
}
export function quoteStats(quotes) {
  return {
    calls: quotes.length,
    successful: quotes.filter(valid).length,
    failures: quotes.filter((q) => q.error).length,
    zeroAmounts: quotes.filter((q) => !q.error && q.amount === 0n).length,
    // The official Quoter only returns this metric on successful calls. It is NOT total RPC/aggregator gas.
    successfulQuoterGasSum: quotes.filter((q) => !q.error).reduce((sum, q) => sum + q.gas, 0n),
  };
}
export async function collectQuotes(routes, mode, amount, quote, width = 4) {
  return parallelMap(routes, async (route) => {
    try { return { route, ...await quote(route, mode, amount) }; } catch (error) { return { route, error: errorInfo(error) }; }
  }, width);
}

// All routes must belong to one mode/amount/block/caller/hookData context. Scope here is at most two hops.
// This deliberately tests an aggressive amount-only heuristic even on hooks; evidence does not certify safe pruning.
export async function compareLayeredQuotes(routes, mode, amount, baseline, quoteSingle, keepCounts = [1, 2, 3]) {
  if (!['EI', 'EO'].includes(mode) || !keepCounts.length || keepCounts.some((k) => !Number.isSafeInteger(k) || k < 1)) throw Error('Invalid layered search options');
  if (routes.some((r) => ![1, 2].includes(r.pools.length) || r.currencies.length !== r.pools.length + 1)) throw Error('Comparison requires one/two-hop routes');
  const cache = new Map();
  const query = (route, index, exact) => {
    const id = `${route.pools[index].id ?? poolId(route.pools[index].key)}/${route.currencies[index]}/${route.currencies[index + 1]}/${mode}/${exact}`;
    if (!cache.has(id)) cache.set(id, (async () => {
      try { return { id, route, index, exactAmount: exact, ...await quoteSingle(route, index, mode, exact) }; } catch (error) { return { id, route, index, exactAmount: exact, error: errorInfo(error) }; }
    })());
    return cache.get(id);
  };
  const twoHop = routes.filter((r) => r.pools.length === 2);
  const direct = baseline.filter((q) => q.route.pools.length === 1);
  const seedIndex = mode === 'EO' ? 1 : 0;
  const continuationIndex = 1 - seedIndex;
  const seedQueries = await parallelMap(twoHop, (r) => query(r, seedIndex, amount), 4);
  const seeds = [...new Map(seedQueries.map((q) => [q.id, q])).values()];
  const groups = new Map();
  for (const q of seeds.filter(valid)) {
    const currency = q.route.currencies[1];
    if (!groups.has(currency)) groups.set(currency, []);
    groups.get(currency).push(q);
  }
  for (const [currency, quotes] of groups) groups.set(currency, rankQuotes(quotes, mode));
  const baselineByRoute = new Map(baseline.map((q) => [routeIdentity(q.route), q]));
  const fullBest = rankQuotes(baseline, mode)[0] ?? null;
  const variants = [];
  for (const keep of [...new Set(keepCounts)].sort((a, b) => a - b)) {
    const retainedSeeds = new Set([...groups.values()].flatMap((q) => q.slice(0, keep)).map((q) => q.id));
    const kept = twoHop.filter((_, i) => retainedSeeds.has(seedQueries[i].id));
    const combinations = await parallelMap(kept, async (route) => {
      const seed = await query(route, seedIndex, amount);
      const next = await query(route, continuationIndex, seed.amount);
      const full = baselineByRoute.get(routeIdentity(route));
      return {
        route, seedId: seed.id, nextId: next.id,
        ...(next.error ? { error: next.error } : { amount: next.amount, gas: seed.gas + next.gas }),
        fullRouteAmount: valid(full) ? full.amount : null,
        fullRouteError: full?.error ?? null,
        amountMatchesFullRoute: valid(next) && valid(full) ? next.amount === full.amount : null,
      };
    }, 4);
    const ranked = rankQuotes([...direct, ...combinations], mode);
    // Validate the algorithm's actual winner, rather than letting baseline results secretly pick a better retained route.
    const predictedBest = ranked[0] ?? null;
    const actualWinnerQuote = predictedBest ? baselineByRoute.get(routeIdentity(predictedBest.route)) : null;
    const validatedAmount = actualWinnerQuote && valid(actualWinnerQuote) ? actualWinnerQuote.amount : null;
    const bestRetainedFullQuote = rankQuotes([...direct, ...kept.map((r) => baselineByRoute.get(routeIdentity(r)))], mode)[0] ?? null;
    const saved = fullBest && validatedAmount !== null ? (mode === 'EO' ? validatedAmount - fullBest.amount : fullBest.amount - validatedAmount) : null;
    const lossBps = saved !== null ? Number(saved * 1000000n / fullBest.amount) / 100 : null;
    const neededQueryIds = new Set([...seeds.map((s) => s.id), ...combinations.map((c) => c.nextId)]);
    const singleQuotes = await Promise.all([...neededQueryIds].map((id) => cache.get(id)));
    const failedSeedSuccessfulFullRoutes = twoHop.filter((r, i) => !valid(seedQueries[i]) && valid(baselineByRoute.get(routeIdentity(r)))).map(routeIdentity);
    variants.push({
      keep,
      retainedRouteCount: direct.length + kept.length,
      prunedRouteCount: routes.length - direct.length - kept.length,
      estimatedWork: quoteStats([...direct, ...singleQuotes]),
      seedCount: seeds.length,
      continuationCount: new Set(combinations.map((c) => c.nextId)).size,
      predictedBest,
      winnerFullQuote: actualWinnerQuote ?? null,
      bestRetainedFullQuote,
      matchesBaselineAmount: fullBest && validatedAmount !== null ? validatedAmount === fullBest.amount : null,
      lossBps,
      winnerCompositionMatches: predictedBest && validatedAmount !== null ? predictedBest.amount === validatedAmount : null,
      compositionMismatches: combinations.filter((c) => c.amountMatchesFullRoute === false).length,
      failedSeedSuccessfulFullRoutes,
      combinations,
    });
  }
  return { mode, exactAmount: amount, baselineStats: quoteStats(baseline), baselineBest: fullBest, seeds, variants };
}
