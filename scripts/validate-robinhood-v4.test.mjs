import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak256, decodeFunctionData, encodeFunctionResult, toHex } from 'viem';
import { ZERO, USDG, WETH, CALLER, PERMIT2, tokenAbi, permitAbi, tokenOverrides, rpc, execution, initializeLogs } from './lib/robinhood-v4-validation.mjs';
import { routesFor } from './validate-robinhood-v4.mjs';
import { compareLayeredQuotes } from './lib/robinhood-v4-layered-comparison.mjs';

const TOKEN = '0xba527c23903eff094a987197ccd643f2da76e4ff';
const OTHER = '0x4cc59390a120cda01c70ccba02867bb20991b2e6';
test('Initialize scans obey RPC range limits, cover every block and stop on an exact PoolId match', async () => {
  const ranges = [];
  const fake = async (method, [filter]) => {
    assert.equal(method, 'eth_getLogs');
    ranges.push([BigInt(filter.fromBlock), BigInt(filter.toBlock)]);
    assert.ok(BigInt(filter.toBlock) - BigInt(filter.fromBlock) < 10_000_000n);
    return ranges.length === 2 ? [{ data: 'found' }] : [];
  };
  assert.equal((await initializeLogs(['topic', 'id'], toHex(25_000_000n), true, fake)).length, 1);
  assert.deepEqual(ranges, [[15_000_001n, 25_000_000n], [5_000_001n, 15_000_000n]]);
  ranges.length = 0;
  await initializeLogs(['topic'], toHex(25_000_000n), false, fake);
  assert.deepEqual(ranges.at(-1), [0n, 5_000_000n]);
});
const pool = (a, b, fee = 100, tickSpacing = 1, hooks = ZERO) => {
  const [currency0, currency1] = [a, b].sort();
  return { key: { currency0, currency1, fee, tickSpacing, hooks } };
};

test('Solady funding fixture validates packed balance storage and preserves built-in unlimited Permit2 allowance', async () => {
  const original = globalThis.fetch;
  const expectedSlot = keccak256(CALLER + '000000000000000087a211a2');
  let tokenAllowanceCalls = 0;
  globalThis.fetch = async (_url, options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equal(method, 'eth_call');
    const [tx, , overrides] = params;
    let result;
    if (tx.to === TOKEN) {
      const decoded = decodeFunctionData({ abi: tokenAbi, data: tx.data });
      if (decoded.functionName === 'balanceOf') {
        result = encodeFunctionResult({ abi: tokenAbi, functionName: 'balanceOf', result: BigInt(overrides?.[TOKEN]?.stateDiff?.[expectedSlot] ?? 0) });
      } else {
        tokenAllowanceCalls++;
        assert.equal(overrides, undefined);
        result = encodeFunctionResult({ abi: tokenAbi, functionName: 'allowance', result: (1n << 256n) - 1n });
      }
    } else {
      assert.equal(tx.to, PERMIT2);
      assert.equal(Object.values(overrides[PERMIT2].stateDiff)[0], toHex((1n << 208n) - 1n, { size: 32 }));
      result = encodeFunctionResult({ abi: permitAbi, functionName: 'allowance', result: [(1n << 160n) - 1n, (1n << 48n) - 1n, 0] });
    }
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
  try {
    const overrides = await tokenOverrides(TOKEN, '0x1234');
    assert.deepEqual(Object.keys(overrides[TOKEN].stateDiff), [expectedSlot]);
    assert.equal(tokenAllowanceCalls, 1);
  } finally { globalThis.fetch = original; }
});

test('public validation rejects a broadcast method before making any request', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error('Unexpected request'); };
  try {
    await assert.rejects(rpc('eth_sendRawTransaction', []), /Read-only method guard/);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = original; }
});

test('ETH/USDG scope excludes WETH and other sample tokens, including attractive zero-fee routes', () => {
  const pools = [pool(ZERO, TOKEN), pool(ZERO, USDG), pool(USDG, TOKEN), pool(ZERO, WETH, 0), pool(WETH, TOKEN, 0), pool(ZERO, OTHER, 0), pool(OTHER, TOKEN, 0)];
  assert.deepEqual(routesFor(pools, TOKEN).map((r) => r.currencies), [[ZERO, TOKEN], [ZERO, USDG, TOKEN]]);
});

test('explicit extra intermediate creates its routes without duplication or silently adding other currencies', () => {
  const pools = [pool(ZERO, TOKEN), pool(ZERO, USDG), pool(USDG, TOKEN), pool(ZERO, OTHER), pool(OTHER, TOKEN), pool(ZERO, WETH), pool(WETH, TOKEN)];
  assert.deepEqual(routesFor(pools, TOKEN, [USDG, OTHER, OTHER, ZERO, TOKEN]).map((r) => r.currencies), [[ZERO, TOKEN], [ZERO, USDG, TOKEN], [ZERO, OTHER, TOKEN]]);
  assert.deepEqual(routesFor(pools, TOKEN, []).map((r) => r.currencies), [[ZERO, TOKEN]]);
});

test('two-hop EO preserves the payload accepted by the deployed Router at block 73863379', () => {
  // A fixed chain-observed regression vector, including minHopPriceX36 and forward-order EO PathKeys.
  const route = { currencies: [ZERO, USDG, TOKEN], pools: [pool(ZERO, USDG), pool(USDG, TOKEN, 0, 200, '0xe5e702641ea86f4ae6cc3cdaed2b886f976be044')] };
  const built = execution(route, true, 23586885794359861426858n, 999897625997914n, '0x6ab8ee5d');
  assert.equal(keccak256(built.tx.data), '0xf63f091e6c112d3214a2c2238d19c3bcea7db49c28c7d72dafda7253db7a8709');
});

const comparisonRoutes = () => [100, 500, 3000].flatMap((fee) => [100, 500].map((tailFee) => ({
  currencies: [ZERO, USDG, TOKEN], pools: [pool(ZERO, USDG, fee), pool(USDG, TOKEN, tailFee)],
})));

test('layered EI counts the screening cost, shares seeds and preserves a high-fee winner', async () => {
  const routes = comparisonRoutes();
  const inputs = new Map([[100, 10n], [500, 20n], [3000, 30n]]);
  const baseline = routes.map((route) => ({ route, amount: inputs.get(route.pools[0].key.fee) * BigInt(route.pools[1].key.fee === 100 ? 2 : 1), gas: 200n }));
  let actualCalls = 0;
  const result = await compareLayeredQuotes(routes, 'EI', 1n, baseline, async (route, i, mode, amount) => {
    actualCalls++;
    assert.equal(mode, 'EI');
    return { amount: i === 0 ? inputs.get(route.pools[0].key.fee) : amount * BigInt(route.pools[1].key.fee === 100 ? 2 : 1), gas: 100n };
  }, [1, 2]);
  assert.equal(result.variants[0].matchesBaselineAmount, true);
  assert.equal(result.variants[0].predictedBest.route.pools[0].key.fee, 3000);
  assert.equal(result.variants[0].estimatedWork.calls, 5);
  assert.equal(result.variants[1].estimatedWork.calls, 7);
  assert.equal(actualCalls, 7);
});

test('layered EO starts with the last leg and minimizes exact input for the same output target', async () => {
  const routes = comparisonRoutes();
  const tailInput = (route) => route.pools[1].key.fee === 100 ? 7n : 9n;
  const multiplier = (route) => route.pools[0].key.fee === 3000 ? 2n : 3n;
  const baseline = routes.map((route) => ({ route, amount: tailInput(route) * multiplier(route), gas: 200n }));
  const calls = [];
  const result = await compareLayeredQuotes(routes, 'EO', 5n, baseline, async (route, i, mode, amount) => {
    calls.push({ i, amount });
    assert.equal(mode, 'EO');
    return { amount: i === 1 ? tailInput(route) : amount * multiplier(route), gas: 100n };
  }, [1]);
  assert.deepEqual(calls.slice(0, 2), [{ i: 1, amount: 5n }, { i: 1, amount: 5n }]);
  assert.equal(result.variants[0].matchesBaselineAmount, true);
  assert.equal(result.variants[0].predictedBest.amount, 14n);
});

test('nonmonotonic continuation exposes a discarded winner instead of claiming global optimality', async () => {
  const routes = comparisonRoutes().filter((r) => r.pools[1].key.fee === 100);
  const seed = (r) => r.pools[0].key.fee === 100 ? 10n : r.pools[0].key.fee === 500 ? 20n : 30n;
  const tail = (n) => n === 20n ? 100n : n;
  const baseline = routes.map((route) => ({ route, amount: tail(seed(route)), gas: 200n }));
  const result = await compareLayeredQuotes(routes, 'EI', 1n, baseline, async (route, i, mode, amount) => ({ amount: i === 0 ? seed(route) : tail(amount), gas: 100n }), [1, 2]);
  assert.equal(result.variants[0].matchesBaselineAmount, false);
  assert.equal(result.variants[0].lossBps, 7000);
  assert.equal(result.variants[1].matchesBaselineAmount, true);
});

test('context-dependent full-route output is compared against the actual predicted winner', async () => {
  const routes = comparisonRoutes().slice(0, 2);
  const baseline = routes.map((route, i) => ({ route, amount: i === 0 ? 5n : 100n, gas: 200n }));
  const result = await compareLayeredQuotes(routes, 'EI', 1n, baseline, async (route, i) => ({ amount: i === 0 ? 10n : route.pools[1].key.fee === 100 ? 30n : 20n, gas: 100n }), [1]);
  assert.equal(result.variants[0].compositionMismatches, 2);
  assert.equal(result.variants[0].winnerCompositionMatches, false);
  assert.equal(result.variants[0].matchesBaselineAmount, false);
  assert.equal(result.variants[0].bestRetainedFullQuote.amount, 100n);
});
