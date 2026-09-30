// Read-only comparison, invoked by the existing frontend-chain matrix runner. No signing or deployment.
import assert from 'node:assert/strict';
import { decodeFunctionData, decodeFunctionResult, toHex, type Address, type Hex } from 'viem';
import { rpc } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { USER } from './vm.mjs';
import { AggregatorClient, type AggregatorRpc } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { PATH_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { selectAggregatorCandidates, selectAmountAwareCandidates } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { createAmountRouteSelector } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { ROBINHOOD_V2_FEE_PIPS } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';
import type { AggregatorDeployment, Candidates, DiscoveryRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { chainFixture } from '../scripts/validate-chain.mjs';

export async function benchmarkAmountRouting(f: Awaited<ReturnType<typeof chainFixture>>, deployment: AggregatorDeployment,
  request: DiscoveryRequest, amount: bigint, discover?: (r: DiscoveryRequest, client: AggregatorClient) => Promise<Candidates>, repeats = 3) {
  type Tx = { from: Address; to: Address; data: Hex; value: Hex; gas: Hex };
  const calls: { ms: number; bytes: number; gasUsed?: bigint; evaluated?: bigint; tx: Tx }[] = [];
  const transport = { request: async () => { throw Error('Unexpected extra RPC'); },
    call: async (args: { to: Address; data: Hex; account?: Address; value?: bigint; gas: bigint }) => {
      const tx: Tx = { from: args.account ?? USER, to: args.to, data: args.data, value: toHex(args.value ?? 0n), gas: toHex(args.gas) };
      const start = performance.now();
      const data = await rpc('eth_call', [tx, f.block, f.overrides]) as Hex;
      const row: typeof calls[number] = { ms: performance.now() - start, bytes: (data.length - 2) / 2, tx };
      if (args.to.toLowerCase() === deployment.contracts.PathQuoter.toLowerCase()) {
        const fn = decodeFunctionData({ abi: PATH_QUOTER_ABI, data: args.data }).functionName;
        if (fn === 'quoteRoutesExactInput' || fn === 'quoteRoutesExactOutput') {
          const result = decodeFunctionResult({ abi: PATH_QUOTER_ABI, functionName: fn, data });
          row.gasUsed = result.gasUsed; row.evaluated = result.evaluated;
        }
      }
      calls.push(row); return { data };
    } } as unknown as AggregatorRpc;
  const baseline = new AggregatorClient({ ...deployment, poolSnapshots: false }, transport);
  const updated = new AggregatorClient({ ...deployment, poolSnapshots: true }, transport, createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS));
  const clients = { baseline, updated };
  const prepare = { account: USER as Address, context: { recipient: USER as Address, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
  const rows: Record<string, unknown>[] = [];
  let target: bigint | undefined;
  for (let repeat = 0; repeat < repeats; repeat++) {
    const order = repeat % 2 ? ['updated', 'baseline'] as const : ['baseline', 'updated'] as const;
    const candidates = new Map<string, Candidates>();
    for (const label of order) {
      const client = clients[label], before = calls.length, start = performance.now();
      const c = await (discover ? discover(request, client) : client.discover(request));
      candidates.set(label, c);
      const used = calls.slice(before);
      const ms = performance.now() - start;
      const gas = repeat === 0 ? await Promise.all(used.map((r) => rpc('eth_estimateGas', [r.tx, f.block, f.overrides]))) : [];
      rows.push({ stage: 'candidates', label, repeat, ms, rpcCount: used.length, bytes: used.reduce((n, r) => n + r.bytes, 0), gas, poolCount: c.pools.length });
    }
    assert.deepEqual(candidates.get('baseline')!.pools, candidates.get('updated')!.pools);
    assert.deepEqual(candidates.get('baseline')!.depths, candidates.get('updated')!.depths);
    for (const eo of [false, true]) for (const label of order) {
      if (eo && !target) continue;
      const client = clients[label], c = candidates.get(label)!;
      const before = calls.length, start = performance.now(), n = eo ? target! : amount;
      const selection = label === 'baseline' ? selectAggregatorCandidates(c, 1) : selectAmountAwareCandidates(c);
      try {
        const result = await client.search(selection, n, eo, prepare);
        const ms = performance.now() - start, used = calls.slice(before);
        rows.push({ stage: 'quote', label, repeat, eo, amount: n, ms, rpcCount: used.length, status: result.status,
          amountIn: result.quote.amountIn, amountOut: result.quote.amountOut, plan: result.quote.plan, pruned: result.prunedByK,
          evaluated: used.reduce((sum, r) => sum + (r.evaluated ?? 0n), 0n), gas: used.reduce((sum, r) => sum + (r.gasUsed ?? 0n), 0n) });
        if (result.status === 0) {
          if (!eo && target === undefined) target = result.quote.amountOut / 2n || 1n;
          const fixedStart = performance.now(), fixedBefore = calls.length;
          const fixed = await client.requote(result.quote.plan, n, eo, prepare);
          assert.equal(fixed.amountIn, result.quote.amountIn); assert.equal(fixed.amountOut, result.quote.amountOut);
          assert.equal(calls.length - fixedBefore, 1);
          rows.push({ stage: 'fixed', label, repeat, eo, ms: performance.now() - fixedStart, rpcCount: 1 });
        }
      } catch (error) { rows.push({ stage: 'quote', label, repeat, eo, ms: performance.now() - start, rpcCount: calls.length - before, error: (error as Error).message }); }
    }
  }
  assert.ok(rows.some((r) => r.stage === 'quote' && r.label === 'updated' && r.status === 0), 'No successful updated quote');
  return { repeats, block: f.block, rows };
}
