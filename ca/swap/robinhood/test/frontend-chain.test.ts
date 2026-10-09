import fs from 'node:fs/promises';
import { beforeAll, expect, test } from 'vitest';
import { decodeFunctionData, decodeFunctionResult, encodeAbiParameters, formatUnits, parseAbi, parseAbiParameters, toHex, type Address, type Hex } from 'viem';
import { chainFixture, json } from '../scripts/validate-chain.mjs';
import { compile } from '../scripts/compile.mjs';
import { benchmarkAmountRouting } from './amount-routing-benchmark';
import { benchmarkProtocolHot, benchmarkV2V3Single } from './protocol-hot-benchmark';
import { USER, ZERO } from './vm.mjs';
import { rpc } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { AggregatorClient, type AggregatorRpc } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { selectAmountAwareCandidates } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { createAmountRouteSelector } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { ROBINHOOD_V2_FEE_PIPS, ROBINHOOD_AGGREGATOR_SOURCES, ROBINHOOD_POOL_INIT_CODE_HASHES } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';
import { POOL_SNAPSHOTS_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PoolSnapshots';
import { AggregatorQuoteSource } from '../../../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import { measureAggregatorTax } from '../../../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
import { aggregatorSwapTx } from '../../../../src/ecosystems/evm/domains/swap-aggregator/final-quote';
import type { AggregatorDeployment, RawAggregatorQuote } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { QuoteRequestContext } from '../../../../src/ecosystems/evm/domains/quotes/quote-source';
import { createRobinhoodDiscoveryRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { CANDIDATES_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import { PATH_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { MULTICALL3_READ_ABI } from '../../../../src/ecosystems/evm/domains/rpc/read-multicall';
import { candidatePoolKey, computeV4PoolId, orderedTokens } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import templateSeed from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/v4-templates.json';
import { robinhoodHookData } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/hooks';
import { ROBINHOOD_GENERIC_V4_TEMPLATES, robinhoodV4TemplatesForPair } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/v4-template-policy';
import { createDirectoryDiscovery } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/directory-discovery';
import { marketBoundary, marketDiscoveryTokens } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-mapper';
import { V4PoolDirectory } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-directory';
import { ROBINHOOD_DIRECTORY_POLICY, ROBINHOOD_POOL_DIRECTORY as FILTERED_DIRECTORY } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/robinhood';
import { loadEvmChainFeatureProfiles } from '../../../../src/ecosystems/evm/config/chain-feature-profiles';
import { getHotTokens } from '../../../../src/ecosystems/evm/domains/tokens/hot-tokens';
import { MarketClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-client';
import { getMarketConfig } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-config';
import { pricePath, pricePoolScope } from '../../../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { buildRiskCacheKey, clearRiskCache, setCachedRisk } from '../../../../src/ecosystems/evm/domains/risk/risk-cache';

// Explicit opt-in integration command only. No environment secrets, signatures or broadcasts.
// This matrix retains the old discovery baseline. Product Worker validation uses audit-pool-sources --worker.
const ROBINHOOD_POOL_DIRECTORY = { ...FILTERED_DIRECTORY, endpoint: FILTERED_DIRECTORY.endpoint.replace('/v2/chains/', '/v1/chains/') };
const deployed = process.env.SWAP_VALIDATE_DEPLOYED === '1';
const live = process.env.SWAP_VALIDATE_LIVE === '1';
const matrixPath = process.env.SWAP_VALIDATE_MATRIX_INPUT;
const matrix: { mode?: string; repeats?: number; directory?: boolean; directoryPageSize?: number; compareLegacy?: boolean; compareTemplates?: boolean; quote?: boolean; estimateGas?: boolean; amountRefresh?: boolean; intermediates?: Address[]; compareIntermediates?: Address[]; maxHops?: number; probeScope?: string; routeGas?: string;
  auditHookData?: Record<Address, Hex>; auditEachPool?: boolean; addressBatchSize?: number; auditSingleReadGas?: boolean; inspectPrices?: boolean; marketSelection?: boolean; compareQuoteReport?: string; progress?: boolean; cachedRiskReport?: string;
  tokens: { group: string; token: Address }[]; inputs: { token: Address; symbol: string; amount: string }[] } | null = matrixPath
  ? JSON.parse(await fs.readFile(matrixPath, 'utf8')) : null;
const outputPath = process.env.SWAP_VALIDATE_MATRIX_OUTPUT ?? `.tmp/swap-aggregator-frontend-${deployed ? 'deployed' : 'candidate'}.json`;
const results: unknown[] = [];
// Optional saved public GoPlus responses; discovery itself must never fetch risk data.
const cachedRiskSamples: { token: Address; dex?: unknown }[] = matrix?.cachedRiskReport
  ? JSON.parse(await fs.readFile(matrix.cachedRiskReport, 'utf8')).samples : [];
const poolIdentityAbi = parseAbi(['function token0() view returns(address)', 'function token1() view returns(address)',
  'function factory() view returns(address)', 'function fee() view returns(uint24)']);
let fixture: Awaited<ReturnType<typeof chainFixture>>;
let deployment: AggregatorDeployment;
beforeAll(async () => {
  if (matrix?.compareIntermediates && live) throw new Error('compareIntermediates requires snapshot mode');
  if (matrix?.compareQuoteReport && live) throw new Error('compareQuoteReport requires snapshot mode');
  if (matrix?.mode === 'protocol-hot' && (!deployed || live || !matrix.directory)) throw new Error('protocol-hot requires deployed contracts, snapshot mode and directory');
  if (matrix?.mode === 'v2-v3-single' && (!deployed || live || matrix.directory)) throw new Error('v2-v3-single requires deployed contracts, snapshot mode and no directory');
  if (matrix?.directory || matrix?.mode === 'template-audit' || matrix?.mode === 'v2-v3-single') await loadEvmChainFeatureProfiles(4663, ['tokens']);
  const compiled = matrix?.mode === 'amount-ranking' && !deployed ? await compile() : undefined;
  fixture = await chainFixture({ deployed, live, ...(compiled ? { artifacts: compiled.artifacts } : {}), ...(matrix?.mode === 'candidate-batches' ? { gasLimit: 50_000_000n } : {}) });
  deployment = { chainId: 4663, revision: fixture.artifacts.SwapExecutor.sourceHash, poolSnapshots: fixture.poolSnapshots,
    contracts: Object.fromEntries(Object.entries(fixture.contracts).map(([n, c]) => [n, (c as { address: Address }).address])) as AggregatorDeployment['contracts'] };
});

const samples = matrix ? matrix.tokens.flatMap(({ group, token }) => matrix.inputs.map((input) => ({ name: `${group}-${token}-${input.symbol}`, token, sell: false, input }))) : [
  ['v2-tax', '0x862cdccb67c8a22fdb247d09a08b1dad09447777'],
  ['v3', '0x0e0d2c89a5a019fe1cf762e5e33187631dacc21b'],
  ['v4-hook', '0x2e8c31162b855a2ffa90f6f8634643ad6f111e18'],
] .flatMap(([name, token]) => [false, true].map((sell) => ({ name, token: token as Address, sell, input: { token: ZERO as Address, symbol: 'ETH', amount: '10000000000000' } })));
for (const { name, token, sell, input } of samples) {
  test(`${name} ${sell ? 'sell' : 'buy'}: frontend discovery, cache, EI and true EO dynamic tax, final payload`, async () => {
    // Keep one snapshot per scenario; the public RPC prunes old state during long matrices.
    await fixture.refreshSnapshot();
    const tokenIn = (sell ? token : input.token) as Address, tokenOut = (sell ? input.token : token) as Address;
    let stage = 'funding';
    const evidence: Record<string, unknown> = { name, sell, block: fixture.block, stateMode: live ? 'latest' : 'snapshot', sourceHash: fixture.artifacts.SwapExecutor.sourceHash, deployed, tokenIn, tokenOut };
    clearRiskCache();
    for (const sample of cachedRiskSamples) setCachedRisk(buildRiskCacheKey(4663, sample.token), { token_symbol: 'audit', ...{ dex: sample.dex } });
    try {
      if (matrix?.mode === 'v2-v3-single') {
        stage = 'v2-v3-single benchmark';
        const request = createRobinhoodDiscoveryRequest(tokenIn, tokenOut, { maxHops: BigInt(matrix.maxHops ?? 4) });
        evidence.benchmark = await benchmarkV2V3Single(fixture, deployment, request, BigInt(input.amount),
          getHotTokens(4663).map((t) => t.address), ROBINHOOD_DIRECTORY_POLICY.commonTokens(), matrix.probeScope, BigInt(matrix.routeGas ?? 4_000_000));
        evidence.success = true;return;
      }
      if (matrix?.mode === 'protocol-hot') {
        stage = 'protocol-hot benchmark';
        const request = createRobinhoodDiscoveryRequest(tokenIn, tokenOut, { maxHops: BigInt(matrix.maxHops ?? 4) });
        const discovery = createDirectoryDiscovery({ ...ROBINHOOD_DIRECTORY_POLICY, directory: new V4PoolDirectory(ROBINHOOD_POOL_DIRECTORY) });
        evidence.benchmark = await benchmarkProtocolHot(fixture, deployment, request, BigInt(input.amount),
          getHotTokens(4663).map((t) => t.address), discovery, matrix.addressBatchSize, matrix.auditSingleReadGas);
        evidence.success = true;return;
      }
      if (matrix?.mode === 'amount-ranking') {
        stage = 'amount-ranking benchmark';
        const base = createRobinhoodDiscoveryRequest(tokenIn, tokenOut);
        const request = { ...base, ...(matrix.intermediates ? { intermediates: matrix.intermediates } : {}), maxHops: BigInt(matrix.maxHops ?? 4) };
        const discovery = matrix.directory ? createDirectoryDiscovery({ ...ROBINHOOD_DIRECTORY_POLICY, directory: new V4PoolDirectory(ROBINHOOD_POOL_DIRECTORY) }) : undefined;
        evidence.benchmark = await benchmarkAmountRouting(fixture, deployment, request, BigInt(input.amount), discovery, matrix.repeats ?? 3);
        evidence.success = true; return;
      }
      if (matrix?.mode === 'template-audit') {
        stage = 'template-audit';
        const request = createRobinhoodDiscoveryRequest(tokenIn, tokenOut);
        const currencies = [...new Set([...ROBINHOOD_DIRECTORY_POLICY.commonTokens(), ...getHotTokens(4663).map((token) => token.address),
          ZERO, request.wrappedNative].map((a) => a.toLowerCase() as Address))].sort();
        const templates = templateSeed.filter((t) => robinhoodHookData(t.hooks as Address) !== undefined);
        const source = request.v4Sources[0];
        const rows = currencies.flatMap((a, i) => currencies.slice(i + 1).flatMap((b) => templates.map((t) => {
          const [currency0, currency1] = orderedTokens(a, b);
          const key = { currency0, currency1, ...t, hooks: t.hooks as Address };
          return { key, poolId: computeV4PoolId(key) };
        })));
        const matched: { key: typeof rows[number]['key']; poolId: Hex; depth: bigint; state: number }[] = [];
        const batches: { count: number; ms: number }[] = [];
        let next = 0;
        const worker = async () => {
          while (next < rows.length) {
            const batch = rows.slice(next, next += 1024), start = Date.now();
            const result = await fixture.call(fixture.contracts.CandidatePools, 'readV4Depths', [source.manager, batch.map((r) => r.poolId)]);
            expect(result[0]).toHaveLength(batch.length); expect(result[1]).toHaveLength(batch.length);
            result[1].forEach((s: number, i: number) => {
              expect(s).not.toBe(3);
              if (s === 1 || s === 2) matched.push({ ...batch[i], depth: result[0][i], state: s });
            });
            batches.push({ count: batch.length, ms: Date.now() - start });
          }
        };
        await Promise.all(Array.from({ length: 4 }, worker));
        matched.sort((a, b) => a.poolId.localeCompare(b.poolId));
        const templateKey = (k: typeof rows[number]['key'] | typeof ROBINHOOD_GENERIC_V4_TEMPLATES[number]) => [k.fee, k.tickSpacing, k.hooks].join(':');
        const directoryOnlyPools = matched.filter((p) =>
          !robinhoodV4TemplatesForPair(source, p.key.currency0, p.key.currency1).map(templateKey).includes(templateKey(p.key)));
        Object.assign(evidence, { currencies, templates, probes: rows.length, matched, batches, directoryOnlyPools, success: true });
        return;
      }
      const directoryCalls: { status: number; ms: number; tokens: Address[] }[] = [];
      const poolDirectory = matrix?.directory ? new V4PoolDirectory({ ...ROBINHOOD_POOL_DIRECTORY, pageSize: matrix.directoryPageSize ?? ROBINHOOD_POOL_DIRECTORY.pageSize }, async (...args) => {
          const start = Date.now(); const response = await fetch(...args);
          directoryCalls.push({ ...JSON.parse(String(args[1]?.body)), status: response.status, ms: Date.now() - start });
          if (matrix?.progress) process.stdout.write(`${JSON.stringify({ stage: 'directory', ...directoryCalls.at(-1) })}\n`);
          return response;
        }) : undefined;
      const directory = poolDirectory ? createDirectoryDiscovery({ ...ROBINHOOD_DIRECTORY_POLICY, directory: poolDirectory }) : undefined;
      if (directory) evidence.directoryCalls = directoryCalls;
      if (matrix?.mode === 'directory-audit') {
        stage = 'directory-audit';
        const pools = await poolDirectory!.loadTokens([token]);
        const currencies = [...new Set(pools.flatMap((p) => [p.key.currency0, p.key.currency1]))];
        const states = [], depthCalls = [];
        for (const manager of [...new Set(pools.map((p) => p.poolManager))]) {
          const group = pools.filter((p) => p.poolManager === manager);
          for (let i = 0; i < group.length; i += 1024) {
            const batch = group.slice(i, i + 1024);
            const started = Date.now();
            const snapshots = await fixture.call(fixture.contracts.CandidatePools, 'readV4Snapshots', [manager, batch.map((p) => p.poolId)]);
            depthCalls.push({ manager, count: batch.length, ms: Date.now() - started });
            states.push(...batch.map((pool, index) => ({ ...pool, snapshot: snapshots[index] })));
          }
        }
        Object.assign(evidence, { pools: states, poolCount: pools.length, currencies, depthCalls });
        if (matrix.quote) {
          // Explicit read-only diagnostics: overrides never change product discovery or bindings.
          const hookData = (hook: Address) => matrix.auditHookData?.[hook] ?? robinhoodHookData(hook);
          const direct = states.filter((p) => p.snapshot.state === 1 && hookData(p.key.hooks) !== undefined
            && [p.key.currency0, p.key.currency1].includes(tokenIn) && [p.key.currency0, p.key.currency1].includes(tokenOut))
            .sort((a, b) => a.snapshot.depth > b.snapshot.depth ? -1 : a.snapshot.depth < b.snapshot.depth ? 1 : 0).slice(0, matrix.auditEachPool ? 32 : 3);
          const routes = direct.map((p) => [{ tokenIn, tokenOut, adapter: deployment.contracts.UniswapV4Adapter, protocol: 2,
            context: '0x', data: encodeAbiParameters(parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'),
              [{ key: p.key, hookData: hookData(p.key.hooks)! }]) }]);
          const context = { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
          const request = { tokenIn, tokenOut, maxHops: 1n, routes, amount: BigInt(input.amount), context };
          if (matrix.auditEachPool) {
            const quotes: Record<string, unknown>[] = [];
            evidence.poolQuotes = quotes;
            for (let i = 0; i < direct.length; i++) {
              const pool = direct[i];
              const row: Record<string, unknown> = { poolId: pool.poolId, key: pool.key,
                configuredHookData: robinhoodHookData(pool.key.hooks) ?? null, testedHookData: hookData(pool.key.hooks) };
              quotes.push(row);
              const single = { ...request, routes: [routes[i]] };
              const ei = await fixture.call(fixture.contracts.PathQuoter, 'quoteRoutesExactInput', [single, toHex(0n, { size: 32 }), 4_000_000n]);
              row.ei = ei;
              if (ei.result.status === 0) row.eo = await fixture.call(fixture.contracts.PathQuoter, 'quoteRoutesExactOutput',
                [{ ...single, amount: ei.result.quote.amountOut / 2n }, toHex(0n, { size: 32 }), 4_000_000n]);
            }
            evidence.success = true;
            return;
          }
          const ei = await fixture.call(fixture.contracts.PathQuoter, 'quoteRoutesExactInput', [request, toHex(0n, { size: 32 }), 4_000_000n]);
          Object.assign(evidence, { directPools: direct.map((p) => p.poolId), directEI: ei });
          expect(ei.result.status).toBe(0);
          const eo = await fixture.call(fixture.contracts.PathQuoter, 'quoteRoutesExactOutput',
            [{ ...request, amount: ei.result.quote.amountOut / 2n }, toHex(0n, { size: 32 }), 4_000_000n]);
          evidence.directEO = eo;
          expect(eo.result.status).toBe(0);
        }
        evidence.success = true;
        return;
      }
      if (matrix?.mode === 'candidate-batches') {
        stage='candidate-batches';
        const batches: { functionName: string; target:Address; count: number; protocolCounts: Record<string, number>; ms: number; data: Hex; gas: bigint }[]=[];
        const routeBatches: {functionName:string;count:number;ms:number;evaluated:bigint;gasUsed:bigint;retryRequired:boolean}[]=[];
        const transport={ call:async(args:{to:Address;data:Hex;gas:bigint})=>{
          if(args.to.toLowerCase()===deployment.contracts.PathQuoter.toLowerCase()){
            const decoded=decodeFunctionData({abi:PATH_QUOTER_ABI,data:args.data});
            if(decoded.functionName!=='quoteRoutesExactInput'&&decoded.functionName!=='quoteRoutesExactOutput')throw Error('Expected frontend-enumerated batch');
            const start=Date.now();
            const data=await rpc('eth_call',[{from:USER,to:args.to,data:args.data,gas:toHex(args.gas)},live?'latest':fixture.block,fixture.overrides]);
            const result=decodeFunctionResult({abi:PATH_QUOTER_ABI,functionName:decoded.functionName,data});
            routeBatches.push({functionName:decoded.functionName,count:decoded.args[0].routes.length,ms:Date.now()-start,evaluated:result.evaluated,gasUsed:result.gasUsed,retryRequired:result.retryRequired});
            return {data};
          }
          if (args.to.toLowerCase() === deployment.contracts.FixedRouteQuoter.toLowerCase()) {
            return { data: await rpc('eth_call', [{ from: USER, to: args.to, data: args.data, gas: toHex(args.gas) }, fixture.block, fixture.overrides]) };
          }
          const combined=args.to.toLowerCase()!==deployment.contracts.CandidatePools.toLowerCase();
          const payloads=combined?decodeFunctionData({abi:MULTICALL3_READ_ABI,data:args.data}).args[0].map(c=>c.callData):[args.data];
          let count=0,method='aggregate3';
          const protocolCounts: Record<string, number> = {};
          for(const payload of payloads){
            const decoded = decodeFunctionData({ abi: [...CANDIDATES_ABI, ...POOL_SNAPSHOTS_ABI, ...poolIdentityAbi], data: payload });
            if (['token0', 'token1', 'factory', 'fee'].includes(decoded.functionName)) {
              count++;protocolCounts.identity = (protocolCounts.identity ?? 0) + 1;continue;
            }
            if(decoded.functionName.startsWith('findCandidates')){
              const requested=decoded.args[0] as ReturnType<typeof createRobinhoodDiscoveryRequest>;
              count+=requested.intermediates.length;
              evidence.discoveryRequest=requested;
            }else{
              const items=decoded.args?.[decoded.functionName.startsWith('readV4')?1:0] as readonly unknown[];
              count+=items.length;
              const protocol = decoded.functionName.slice(4, 6);
              protocolCounts[protocol] = (protocolCounts[protocol] ?? 0) + items.length;
            }
            if(!combined)method=decoded.functionName;
          }
          const start=Date.now();
          const data=await rpc('eth_call',[{from:USER,to:args.to,data:args.data,gas:toHex(args.gas)},live ? 'latest' : fixture.block,fixture.overrides]);
          batches.push({functionName:method,target:args.to,count,protocolCounts,ms:Date.now()-start,data:args.data,gas:args.gas});
          if (matrix?.progress && (batches.length === 1 || batches.length % 25 === 0)) process.stdout.write(`${JSON.stringify({ stage: 'depth', completedBatches: batches.length, method, count })}\n`);
          return {data};
        }} as unknown as AggregatorRpc;
        const client=new AggregatorClient(deployment,transport,createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS));
        if (matrix.progress) {
          const discover = client.discover.bind(client);
          client.discover = (request, options) => {
            process.stdout.write(`${JSON.stringify({ stage: 'probe-scope', currencies: new Set([request.tokenIn, request.tokenOut, ...request.intermediates]).size })}\n`);
            return discover(request, options);
          };
        }
        const request=createRobinhoodDiscoveryRequest(tokenIn,tokenOut,{intermediates:matrix.intermediates,maxHops:BigInt(matrix.maxHops??4)});
        const marketConfig = getMarketConfig(4663)!;
        const market = matrix.inspectPrices || matrix.marketSelection ? new MarketClient(marketConfig, { call: async (args: { to: Address; data: Hex; gas: bigint }) => ({
          data: await rpc('eth_call', [{ from: USER, to: args.to, data: args.data, gas: toHex(args.gas) }, live ? 'latest' : fixture.block]),
        }) } as unknown as AggregatorRpc) : undefined;
        const classifications = matrix.marketSelection ? await market!.classify([tokenIn, tokenOut]) : undefined;
        const sources = { v3Sources: ROBINHOOD_AGGREGATOR_SOURCES.v3Sources, initCodeHashes: ROBINHOOD_POOL_INIT_CODE_HASHES };
        const discoveryOptions = classifications ? { discoveryTokens: marketDiscoveryTokens(classifications), boundaries: {
          first: marketBoundary(classifications[0], true, marketConfig.deployment, sources),
          last: marketBoundary(classifications[1], false, marketConfig.deployment, sources),
        } } : undefined;
        if (matrix.progress) process.stdout.write(`${JSON.stringify({ stage: 'market', discoveryTokens: discoveryOptions?.discoveryTokens })}\n`);
        const started=Date.now(),candidates=await (directory?directory(request,client,discoveryOptions):client.discover(request, matrix.compareLegacy ? { v4TemplatesForPair: undefined } : {}));
        evidence.marketDiscovery = discoveryOptions;
        Object.assign(evidence,{candidateMs:Date.now()-started,candidates,batches:batches.map(({data,...b})=>({...b,calldataBytes:(data.length-2)/2})),batchCount:batches.length});
        if (matrix.progress) process.stdout.write(`${JSON.stringify({ stage: 'candidates-complete', ms: Date.now()-started, currencies: candidates.currencies.length, pools: candidates.pools.length, batches: batches.length })}\n`);
        if (matrix.inspectPrices) {
          const paths = new Map([tokenIn, tokenOut].map((token) => [token,
            pricePath(pricePoolScope(deployment), token, marketConfig.priceBases, marketConfig.priceSources.wrappedNative) ?? []]));
          evidence.priceInspection = { paths: Object.fromEntries(paths), prices: await market!.prices([tokenIn, tokenOut], paths),
            classifications: classifications ?? await market!.classify([tokenIn, tokenOut]) };
        }
        if(!directory)expect(candidates.discoveryComplete).toBe(true);expect(candidates.hasRoute).toBe(true);
        if(matrix.compareLegacy){
          const legacy=await fixture.call(fixture.contracts.CandidatePools,'findCandidates',[request]);
          const identities=(c:typeof candidates)=>c.pools.map((p,i)=>`${candidatePoolKey(p)}:${c.depths[i]}:${c.depthStates[i]}`).sort();
          expect(identities(candidates)).toEqual(identities(legacy));evidence.sameLegacyCandidates=true;
        }
        if (matrix.compareTemplates) {
          const before = batches.length, start = Date.now();
          const baseline = await client.discover({ ...request, v4Sources: request.v4Sources.map((s) => ({ ...s,
            templates: templateSeed.filter((t) => robinhoodHookData(t.hooks as Address) !== undefined).map((t) => ({ ...t, hooks: t.hooks as Address })),
          })) }, { v4TemplatesForPair: undefined });
          const identities = (c: typeof candidates) => c.pools.map((p, i) => `${candidatePoolKey(p)}:${c.depthStates[i]}`).sort();
          const currentIds = new Set(identities(candidates)), baselineIds = new Set(identities(baseline));
          const baselineBatches = batches.splice(before);
          Object.assign(evidence, { sameTemplateCandidates: currentIds.size === baselineIds.size && [...currentIds].every((id) => baselineIds.has(id)),
            templateOnlyPools: [...baselineIds].filter((id) => !currentIds.has(id)), baselineCandidateMs: Date.now() - start,
            baselineBatches: baselineBatches.map(({ data, ...b }) => ({ ...b, calldataBytes: (data.length - 2) / 2 })) });
          if (matrix.estimateGas) evidence.baselineGas = await Promise.all(baselineBatches.map(async (b) =>
            rpc('eth_estimateGas', [{ from: USER, to: b.target, data: b.data, gas: toHex(b.gas) }, fixture.block, fixture.overrides])));
        }
        if(matrix.estimateGas){
          const largest=new Map<string,typeof batches[number]>();
          for(const batch of batches)if((largest.get(batch.functionName)?.count??0)<batch.count)largest.set(batch.functionName,batch);
          const estimates=[];
          for(const batch of largest.values())estimates.push({method:batch.functionName,count:batch.count,gas:await rpc('eth_estimateGas',[{from:USER,to:batch.target,data:batch.data,gas:toHex(batch.gas)},live ? 'latest' : fixture.block,fixture.overrides])});
          evidence.largestBatchEstimates=estimates;
        }
        if(matrix.quote){
          const selected=selectAmountAwareCandidates(candidates,1),quotes=[]; let outputAmount=1_000_000_000_000_000_000n;
          for(const exactOutput of [false,true]){
            try{
              const q=await client.search(selected,exactOutput?outputAmount:BigInt(input.amount),exactOutput,
                {account:USER,context:{recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}});
              if(!exactOutput&&q.status===0)outputAmount=q.quote.amountOut/2n||1n;
              quotes.push({exactOutput,result:q});
            }catch(error){quotes.push({exactOutput,error:(error as Error).message});}
          }
          evidence.quotes=quotes;
          if (matrix.compareQuoteReport) {
            const saved = JSON.parse(await fs.readFile(matrix.compareQuoteReport, 'utf8'));
            const previous = saved.results.find((r: { tokenIn: string; tokenOut: string }) => r.tokenIn.toLowerCase() === tokenIn.toLowerCase() && r.tokenOut.toLowerCase() === tokenOut.toLowerCase());
            const oldQuote = previous?.quotes.find((q: { exactOutput: boolean }) => !q.exactOutput)?.result?.quote;
            if (!oldQuote) throw new Error('BASELINE_QUOTE_NOT_FOUND');
            evidence.previousRouteAtCurrentBlock = await client.requote(oldQuote.plan, BigInt(input.amount), false,
              { account: USER, context: { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
          }
          evidence.routeBatches=routeBatches.slice();
          expect(quotes.every((q)=>'result' in q&&q.result?.status===0&&(directory||q.result.evaluationComplete))).toBe(true);
          if (matrix.compareIntermediates) {
            // Diagnostic-only counterfactual at this scenario's same block, using the
            // deployed contracts and identical fees. Does not change product routing.
            const probeRequest = { ...request, intermediates: [...new Set([...request.intermediates, ...matrix.compareIntermediates])] };
            const before = batches.length, quoteBefore = routeBatches.length, start = Date.now();
            const probeCandidates = await (directory ? directory(probeRequest, client) : client.discover(probeRequest));
            const probe = await client.search(selectAmountAwareCandidates(probeCandidates, 1), BigInt(input.amount), false,
              { account: USER, context: { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } });
            evidence.intermediateComparison = { intermediates: probeRequest.intermediates, candidates: probeCandidates, result: probe,
              ms: Date.now() - start, candidateBatches: batches.slice(before).map(({ data, ...b }) => ({ ...b, calldataBytes: (data.length - 2) / 2 })),
              routeBatches: routeBatches.slice(quoteBefore) };
          }
        }
        evidence.success=true;
        return;
      }
      const tokenDecimals = Number(await fixture.call({ address: token, abi: parseAbi(['function decimals() view returns(uint8)']) }, 'decimals', []));
      const extra = await fixture.funding(tokenIn);
      const overrides = { ...fixture.overrides, ...extra };
      const calls: string[] = [];
      const transport = {
        request: async ({ method }: { method: string }) => method === 'eth_blockNumber' ? fixture.block : rpc(method),
        call: async (args: { to: Address; data: Address; account?: Address; value: bigint; gas: bigint }) => {
          calls.push(args.data.slice(0, 10));
          return { data: await rpc('eth_call', [{ from: args.account ?? USER, to: args.to, data: args.data, value: toHex(args.value ?? 0n), gas: toHex(args.gas) }, live ? 'latest' : fixture.block, overrides]) };
        },
      } as unknown as AggregatorRpc;
      const client = new AggregatorClient(deployment, transport, createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS));
      const source = new AggregatorQuoteSource({ selectCandidates: selectAmountAwareCandidates, deployment: () => deployment, client: () => client,
        ...(directory ? { discover: directory, expandCandidates: directory.expand,
          discoveryRevision: 'directory-chain-validation-schema4-endpoints-first' } : {}) });
      const inputDecimals = input.symbol === 'USDG' ? 6 : 18;
      const context: QuoteRequestContext = { chainId: 4663, account: USER, inputToken: { chainId: 4663, address: tokenIn, decimals: sell ? tokenDecimals : inputDecimals, symbol: sell ? name : input.symbol },
        outputToken: { chainId: 4663, address: tokenOut, decimals: sell ? inputDecimals : tokenDecimals, symbol: sell ? input.symbol : name }, payAmount: sell ? '1' : formatUnits(BigInt(input.amount), inputDecimals), receiveAmount: '',
        quoteSide: 'exactIn', slippageBps: 1500, feeMode: 'FROM_INPUT' };
      stage = 'EI search'; const ei = await source.quote(context, { requestKey: `${name}-${sell}-ei` });
      evidence.firstQuoteRpc=calls.slice();
      if(!matrix)expect(calls).toHaveLength(2);
      const limitStart=calls.length;
      const limitOnly=await source.quote({...context,slippageBps:context.slippageBps+1},{requestKey:`${name}-${sell}-ei-limit`});
      evidence.limitOnlyRpc=calls.slice(limitStart);
      expect(limitOnly.inputAmount).toBe(ei.inputAmount);expect(limitOnly.outputAmount).toBe(ei.outputAmount);
      expect(calls).toHaveLength(limitStart);
      const eiRaw = ei.raw as RawAggregatorQuote;
      evidence.eiRaw = eiRaw; stage = 'EI simulation';
      const taxStart=calls.length;
      const eiTax = await measureAggregatorTax({ raw: eiRaw, account: USER, recipient: USER, diagnosticLimit: 1n, client });
      evidence.eiTaxRpc=calls.slice(taxStart);
      expect(calls.length-taxStart).toBe(1);
      expect(eiTax.actualOutput).toBeGreaterThan(0n);
      evidence.eiTax = eiTax; stage = 'EO search';
      const eoContext = { ...context, quoteSide: 'exactOut' as const, receiveAmount: formatUnits(eiTax.actualOutput / 2n, context.outputToken.decimals) };
      const eo = await source.quote(eoContext, { requestKey: `${name}-${sell}-eo` });
      let raw = eo.raw as RawAggregatorQuote;
      evidence.eoRaw = raw; stage = 'EO simulation';
      const eoTaxStart=calls.length;
      const measured = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: raw.request.limit, client });
      evidence.eoTaxRpc=calls.slice(eoTaxStart);
      expect(measured.actualOutput).toBeGreaterThanOrEqual(raw.request.amount);
      expect(measured.inputDebited).toBeLessThanOrEqual(raw.request.limit);
      evidence.measured = measured; stage = 'cached EO requote';
      // The normal cached-route refresh consumes observations without keeping measured rates in IndexedDB.
      const fixedStart=calls.length;
      const refreshed = await source.quote(eoContext, { requestKey: `${name}-${sell}-eo-refreshed` });
      evidence.fixedRefreshRpc=calls.slice(fixedStart);
      expect(calls.length-fixedStart).toBe(1);
      raw = refreshed.raw as RawAggregatorQuote;
      const finalTaxStart=calls.length;
      const finalTax = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: raw.request.limit, client });
      evidence.finalTaxRpc=calls.slice(finalTaxStart);
      expect(calls.length-finalTaxStart).toBe(1);
      const payload = aggregatorSwapTx(raw);
      stage = 'final EO estimateGas';
      const gas = await rpc('eth_estimateGas', [{ from: USER, to: payload.to, data: payload.data, value: toHex(BigInt(payload.value ?? 0)) }, live ? 'latest' : fixture.block, overrides]);
      expect(BigInt(gas)).toBeGreaterThan(0n);
      expect(finalTax.actualOutput).toBeGreaterThanOrEqual(raw.request.amount);
      if (matrix?.amountRefresh) {
        stage = 'amount-change background path refresh';
        const refreshedAmounts: unknown[] = [];
        for (const exactOutput of [false, true]) {
          const start = calls.length, progress: { rpcCount: number; inputAmount?: string; outputAmount?: string }[] = [];
          const changed = exactOutput ? { ...eoContext, receiveAmount: formatUnits(eiTax.actualOutput, context.outputToken.decimals) }
            : { ...context, payAmount: formatUnits(BigInt(ei.inputAmount!) * 2n, context.inputToken.decimals) };
          const repriced = await source.quote(changed, { requestKey: `${name}-amount-change-${exactOutput}`,
            onProgress: (q) => progress.push({ rpcCount: calls.length - start, inputAmount: q.inputAmount, outputAmount: q.outputAmount }) });
          expect(progress[0]?.rpcCount).toBe(1);
          expect(calls.length - start).toBeGreaterThan(1);
          expect(BigInt(repriced.outputAmount!)).toBeGreaterThan(0n);
          const currentAmount = BigInt(exactOutput ? repriced.outputAmount! : repriced.inputAmount!);
          expect(currentAmount).toBe(exactOutput ? eiTax.actualOutput : BigInt(ei.inputAmount!) * 2n);
          refreshedAmounts.push({ exactOutput, progress, calls: calls.slice(start), inputAmount: repriced.inputAmount, outputAmount: repriced.outputAmount });
        }
        evidence.amountRefresh = refreshedAmounts;
      }
      Object.assign(evidence, { success: true, finalTax, raw, finalGas: gas, calls: calls.length });
    } catch (error) {
      const failure = error as { message?: string; data?: unknown; details?: string };
      Object.assign(evidence, { success: false, stage, error: { message: failure.message, data: failure.data, details: failure.details } });
      throw error;
    } finally {
      results.push(evidence);
      await fs.mkdir('.tmp', { recursive: true });
      await fs.writeFile(outputPath, json({ conditionalFunding: !['candidate-batches', 'template-audit', 'amount-ranking', 'directory-audit', 'protocol-hot', 'v2-v3-single'].includes(matrix?.mode ?? ''), results }));
    }
  });
}
