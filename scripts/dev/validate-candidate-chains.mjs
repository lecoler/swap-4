// Read-only chain validation; run with the candidate-service tsx loader.
// --live --ordinary --reverse --chains <ids> --report .tmp/<file>.json --key-stdin --compute-threads <0|2> --load <0..100>
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import solc from "solc";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { encodeFunctionData, decodeFunctionResult, decodeFunctionData, toHex, keccak256 } from "viem";
import { compileLayeredQuoter } from "../../scripts/generate-layered-quoter.mjs";
import { candidateChain } from "../../backend/candidate-service/chains";
import { PoolState, candidateRpc } from "../../backend/candidate-service/pool-state";
import { parseUniswap } from "../../backend/candidate-service/uniswap";
import { CandidateService } from "../../backend/candidate-service/service";
import { upstreamGroups } from "../../backend/candidate-service/upstream-routes";
import { candidateSources } from "../../backend/candidate-service/sources";
import { MemoryPoolStore } from "../../backend/candidate-service/storage";
import { SharedWork } from "../../backend/candidate-service/work";
import { ComputePool } from "../../backend/candidate-service/compute-pool";
import { AggregatorClient, betterRouteQuote } from "../../src/ecosystems/evm/domains/swap-aggregator/client";
import { backendCandidates } from "../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-candidates";
import { EMPTY_BOUNDARY } from "../../src/ecosystems/evm/domains/swap-aggregator/candidate-request";
import { stringifyCandidates } from "../../src/ecosystems/evm/domains/swap-aggregator/layered-types";
import { ROUTER_CHAINS } from "../../ca/swap/shared/production-router.mjs";
import { CANDIDATE_SERVICES } from "../../src/ecosystems/evm/domains/swap-aggregator/deployments/candidate-services";
const arg = (s, d) => process.argv.includes(s) ? process.argv[process.argv.indexOf(s) + 1] : d;
const endpoint = arg("--endpoint", ""), deployed = process.argv.includes("--deployed");
assert.ok(!endpoint || (deployed && endpoint === "https://api.muskswap.ai/v2/candidates"), "DEPLOYED_ENDPOINT_REQUIRED");
const chainIds = arg("--chains", "1,8453,42161,196,4663").split(",").map(Number), live = process.argv.includes("--live") || !!endpoint, reverse = process.argv.includes("--reverse");
if (process.argv.includes("--key-stdin")) {
  let key = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) key += chunk;
  key = key.trim();
  assert.ok(/^[A-Za-z0-9_-]{16,256}$/.test(key), "INVALID_AUTH_INPUT");
  process.env.CANDIDATE_UNISWAP_API_KEY = key;
}
const output = arg("--report", ".tmp/backend-source-compatibility/candidate-chains.json");
assert.ok(/^\.tmp\/[\w/-]+\.json$/.test(output));
assert.ok(chainIds.every((id) => [1, 56, 8453, 42161, 196, 4663].includes(id)));
Reflect.set(globalThis, "__DEV_EVENT_LOG__", false);
const localLayered = "0x0000000000000000000000000000000000b3e002", meter = "0x0000000000000000000000000000000000b3e001";
const deployer = "0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1";
const context = { recipient: deployer, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
const artifact = await compileLayeredQuoter();
const compiled = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "Meter.sol": { content: 'pragma solidity 0.8.34; contract Meter { function measure(address target, bytes calldata data) external returns(bytes memory result,uint256 gasUsed) { uint256 start=gasleft();bool ok;(ok,result)=target.call(data);if(!ok)assembly("memory-safe"){revert(add(result,32),mload(result))}gasUsed=start-gasleft(); } }' } }, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.deployedBytecode.object"] } } } })));
const meterArtifact = compiled.contracts["Meter.sol"].Meter;
const report = { at: (/* @__PURE__ */ new Date()).toISOString(), sourceHash: artifact.sourceHash, runtimeBytes: artifact.runtimeBytes, reverse, deployed, endpoint, mode: live ? "live-stream" : "same-block-corpus", chains: [] };
const originalFetch = globalThis.fetch;
let sourceHttp = {};
globalThis.fetch = async (url, init) => {
  const host = new URL(url instanceof Request ? url.url : String(url)).hostname;
  if (/uniswap\.org|mytokenpocket|gopluslabs|dexscreener|geckoterminal|pancakeswap|rhpools/.test(host)) sourceHttp[host] = (sourceHttp[host] ?? 0) + 1;
  return originalFetch(url, init);
};
const save = async () => {
  await fs.mkdir(output.slice(0, output.lastIndexOf("/")), { recursive: true });
  await fs.writeFile(output, JSON.stringify(report, (_k, v) => typeof v === "bigint" ? v.toString() : v, 2));
};
const corpusFile = arg('--corpus', '.tmp/backend-source-compatibility/uniswap-matrix.json');
assert.ok(/^\.tmp\/[\w/-]+\.json$/.test(corpusFile), 'INVALID_CORPUS_PATH');
const corpus = JSON.parse(await fs.readFile(corpusFile, "utf8")).rows;
const threadCount=Number(arg('--compute-threads','0'));
assert.ok(threadCount===0||threadCount===2,'INVALID_COMPUTE_THREADS');
const loadCount=Number(arg('--load','0'));
assert.ok(Number.isInteger(loadCount)&&loadCount>=0&&loadCount<=100,'INVALID_LOAD_COUNT');
const computer=threadCount?new ComputePool(threadCount,new URL('../../backend/candidate-service/dist/compute-worker.mjs',import.meta.url)):undefined;
report.computeThreads=threadCount;
try{
for (const chainId of chainIds) {
  const chain = candidateChain(chainId), urls = process.env[`CANDIDATE_RPC_${chainId}`] ?? ROUTER_CHAINS.find((c) => c.id === chainId).urls.join(","), rpc = candidateRpc(chainId, urls, new SharedWork());
  const layered = deployed ? CANDIDATE_SERVICES[chainId]?.quoter : localLayered;
  assert.ok(layered, "DEPLOYED_QUOTER_MISSING");
  const out = { chainId, rows: [] };
  report.chains.push(out);
  let calls = [];
  try {
    assert.equal(Number(await rpc.request({ method: "eth_chainId" })), chainId);
    const block = await rpc.request({ method: "eth_blockNumber" });
    out.block = block;
    const code = await rpc.request({ method: "eth_getCode", params: [layered, block] });
    if (deployed) assert.equal(keccak256(code), keccak256(artifact.runtime), "DEPLOYED_RUNTIME_MISMATCH");
    else assert.equal(code, "0x");
    assert.equal(await rpc.request({ method: "eth_getCode", params: [meter, block] }), "0x");
    const overrides = { ...(!deployed ? { [layered]: { code: artifact.runtime } } : {}), [meter]: { code: `0x${meterArtifact.evm.deployedBytecode.object}` } };
    const transport = { call: async (tx) => {
      const begin = performance.now(), category = tx.to.toLowerCase() === layered.toLowerCase() ? "layered" : tx.to.toLowerCase() === chain.deployment.contracts.CandidatePools.toLowerCase() ? "depth" : "baseline";
      const row = { category };
      if (category === "layered") row.startGroup = decodeFunctionData({ abi: artifact.abi, data: tx.data }).args[5];
      calls.push(row);
      try {
        const raw = await rpc.request({ method: "eth_call", params: [{ from: deployer, to: meter, data: encodeFunctionData({ abi: meterArtifact.abi, functionName: "measure", args: [tx.to, tx.data] }), gas: toHex(50000000n) }, block, overrides] });
        const [data, gas] = decodeFunctionResult({ abi: meterArtifact.abi, functionName: "measure", data: raw });
        row.gas = gas;
        return { data };
      } finally {
        row.ms = Math.round(performance.now() - begin);
      }
    } };
    const deployment = { ...chain.deployment, contracts: { ...chain.deployment.contracts, LayeredPathQuoter: layered } }, client = new AggregatorClient(deployment, transport);
    const cases = live ? [corpus.find((r) => r.chainId === chainId && r.status === 200 && r.protocol === (process.argv.includes("--ordinary") ? "ALL" : "V3") && r.type === "EI")] : ["V2", "V3", "V4"].map((protocol) => corpus.find((r) => r.chainId === chainId && r.status === 200 && r.protocol === protocol && r.type === "EI" && r.validation?.currentRuleGroups > 0)).filter(Boolean);
    assert.ok(cases.length&&cases.every(Boolean),'CORPUS_SAMPLE_MISSING');
    for (const sample of cases) {
      assert.ok(sample, 'CORPUS_SAMPLE_MISSING');
      const base = {
        version: 1,
        requestId: "validation",
        chainId,
        tokenIn: reverse ? sample.tokenOut : sample.tokenIn,
        tokenOut: reverse ? sample.tokenIn : sample.tokenOut,
        amount: reverse ? sample.quote.output.amount : sample.amount,
        exactOutput: false,
        maxHops: 4,
        context,
        first: EMPTY_BOUNDARY,
        last: EMPTY_BOUNDARY,
        knownPools: [],
        children: [],
        tokenDecimals: { ...chain.source.tokenDecimals, ...Object.fromEntries(sample.quote.route.flatMap((b) => b.flatMap((p) => [p.tokenIn, p.tokenOut])).filter((t) => t.decimals !== void 0).map((t) => [t.address.toLowerCase(), Number(t.decimals)])) },
      };
      const captured = parseUniswap({ routing: sample.routing, quote: sample.quote }, chain, 0);
      if (reverse) captured.routes = captured.routes.map((r) => ({
        ...r,
        pools: [...r.pools].reverse(),
        factories: [...r.factories].reverse(),
        tokens: [...r.tokens].reverse(),
        directions: r.directions?.slice().reverse().map((d) => ({ tokenIn: d.tokenOut, tokenOut: d.tokenIn })),
      }));
      let eiAmount;
      const sharedStore = new MemoryPoolStore();
      for (const exactOutput of [false, true]) {
        if (exactOutput && !eiAmount) continue;
        const input = { ...base, exactOutput, amount: exactOutput ? eiAmount : base.amount }, row = { protocol: sample.protocol, mode: exactOutput ? "EO" : "EI", tokenIn: input.tokenIn, tokenOut: input.tokenOut, amount: input.amount };
        out.rows.push(row);
        calls = [];
        sourceHttp = {};
        try {
          const state = new PoolState(chain, transport), store = process.argv.includes('--reuse-identities') ? sharedStore : new MemoryPoolStore(), work = new SharedWork();
          row.identityCache = endpoint ? 'server-managed-not-cleared' : exactOutput && process.argv.includes('--reuse-identities') ? 'previous-EI' : 'empty';
          const diagnostics = [], sourceResults = [];
          const sourceFactory = live ? (request) => candidateSources(request, chain).map((source) => ({ ...source, run: async (signal,sourceContext) => {
            const at = performance.now();
            try {
              const result = await source.run(signal,sourceContext);
              sourceResults.push({ id: source.id, ms: Math.round(performance.now() - at), pools: result.pools.length, routes: result.routes.length, complete: result.complete !== false });
              return result;
            } catch (e) {
              sourceResults.push({ id: source.id, ms: Math.round(performance.now() - at), error: /^[A-Z_0-9]+$/.test(e.message) ? e.message : e.name });
              throw e;
            }
          } })) : () => [{ id: "corpus", quota: "corpus", key: "corpus", timeoutMs: 5e3, run: async () => captured }];
          const service = new CandidateService(chain, state, store, work, sourceFactory, (code) => diagnostics.push(code),undefined,computer);
          Object.assign(row, { diagnostics, sourceResults });
          let streamCalls = 0, sourceEvents = 0, groups = 0, firstMs, sourcesComplete = false;
          const start = performance.now();
          const fakeFetch = async (_url, init) => {
            streamCalls++;
            const encoder = new TextEncoder(), request = JSON.parse(init.body, (_k, v) => v && typeof v === "object" && v.$uint !== void 0 ? BigInt(v.$uint) : v);
            if (endpoint) {
              const response = await originalFetch(endpoint, { ...init, headers: { ...init.headers, origin: "https://muskswap.club", "user-agent": "MuskSwapDeploymentCheck" } });
              if (!response.ok || !response.body) return response;
              const reader = response.body.getReader(), decoder = new TextDecoder();
              let buffer = "";
              return new Response(new ReadableStream({ async pull(controller) {
                const { value, done } = await reader.read();
                if (done) { controller.close(); return; }
                buffer += decoder.decode(value, { stream: true });
                let at;
                while ((at = buffer.indexOf("\n")) >= 0) {
                  const event = JSON.parse(buffer.slice(0, at)); buffer = buffer.slice(at + 1);
                  if (event.type === "candidates") { sourceEvents++; groups += event.groups.length; }
                  else if (event.type === "end") sourcesComplete = event.complete;
                }
                controller.enqueue(value);
              }, cancel: () => reader.cancel() }), { status: response.status, headers: response.headers });
            }
            return new Response(new ReadableStream({ start(controller) {
              void service.stream(request, (event) => {
                if (event.type === "candidates") {
                  sourceEvents++;
                  groups += event.groups.length;
                } else sourcesComplete = event.complete;
                controller.enqueue(encoder.encode(stringifyCandidates(event) + "\n"));
              }, new AbortController().signal).then(() => controller.close(), (e) => controller.error(e));
            } }));
          };
          const selections = [];
          let best;
          for await (const selection of backendCandidates(
            { ...chain.profile.sources, tokenIn: input.tokenIn, tokenOut: input.tokenOut, wrappedNative: chain.profile.wrappedNative, maxHops: 4n, intermediates: [] },
            client,
            { current: () => true, amount: BigInt(input.amount), exactOutput, tokens: [], tokenDecimals: input.tokenDecimals, context },
            { endpoint: "http://validation/v2/candidates", quoter: layered, revision: "local" },
            void 0,
            fakeFetch,
          )) {
            assert.ok("kind" in selection);
            selections.push(selection);
            const result = await client.search(selection, BigInt(input.amount), exactOutput, { context });
            assert.equal(result.evaluationComplete, true, "INCOMPLETE_LAYERED");
            if (result.status === 0 && (!best || betterRouteQuote(result.quote, best, exactOutput))) {
              best = result.quote;
              firstMs ??= Math.round(performance.now() - start);
            }
          }
          const totalMs = Math.round(performance.now() - start), mainCalls = [...calls], sources = { ...sourceHttp };
          Object.assign(row, { firstMs, totalMs, groups, sourceEvents, sourcesComplete, selections: selections.length, calls: mainCalls, sourceResults: [...sourceResults], diagnostics: [...diagnostics] });
          if (!best) {
            // Diagnose with the previously API-verified identities only; these
            // extra calls are baseline evidence, never part of the live source flow.
            const prepared = upstreamGroups(input, captured.routes, state);
            if (prepared.groups.length) {
              const selection = { kind: 'layered', tokenIn: input.tokenIn, tokenOut: input.tokenOut, wrappedNative: chain.profile.wrappedNative, maxHops: 4n, first: input.first, last: input.last, pools: prepared.pools, groups: prepared.groups };
              const probe = await client.search(selection, BigInt(input.amount), exactOutput, { context });
              const original = await client.search({ ...selection, kind: 'known-pools' }, BigInt(input.amount), exactOutput, { context });
              row.failureBaseline = { layeredStatus: probe.status, originalStatus: original.status, calls: calls.slice(mainCalls.length) };
            }
          }
          assert.ok(best, "NO_QUOTE");
          if (!exactOutput) eiAmount = best.amountOut.toString();
          const poolMap = new Map(selections.flatMap((s) => s.pools).map((p) => [JSON.stringify(p, (_k, v) => typeof v === "bigint" ? v.toString() : v), p]));
          const baseline = await client.search({ ...selections[0], kind: "known-pools", pools: [...poolMap.values()] }, BigInt(input.amount), exactOutput, { context });
          assert.equal(baseline.status, 0, "BASELINE_FAILED");
          assert.ok(!betterRouteQuote(baseline.quote, best, exactOutput), "WINNER_LOST");
          Object.assign(row, {
            status: "pass",
            firstMs,
            totalMs,
            streamCalls,
            sourceEvents,
            groups,
            pools: poolMap.size,
            sources,
            sourcesComplete,
            depthCalls: mainCalls.filter((c) => c.category === "depth").length,
            pathCalls: mainCalls.filter((c) => c.category === "layered").length,
            calls: mainCalls,
            baselineCalls: calls.slice(mainCalls.length),
            amountIn: best.amountIn,
            amountOut: best.amountOut,
            baselineIn: baseline.quote.amountIn,
            baselineOut: baseline.quote.amountOut,
            plan: best.plan,
          });
          if (!endpoint) {
          const warmStart = performance.now(), before = calls.length;
          let warmGroups = 0,warmFirstMs;
          await service.stream({ ...input, requestId: "warm", amount: (BigInt(input.amount) + 1n).toString() }, (event) => {
            if (event.type === "candidates"){warmGroups += event.groups.length;if(event.groups.length)warmFirstMs??=Math.round(performance.now()-warmStart);}
          }, new AbortController().signal);
          row.warm = { firstCandidateMs:warmFirstMs,ms: Math.round(performance.now() - warmStart), depthCalls: calls.slice(before).filter((c) => c.category === "depth").length, groups: warmGroups };
          if(loadCount){
            const histogram=monitorEventLoopDelay({resolution:10});
            histogram.enable();await new Promise(resolve=>setTimeout(resolve,20));histogram.reset();
            const started=performance.now(),cpu=process.cpuUsage(),rss=process.memoryUsage().rss,depthStart=calls.length;
            const first=[],total=[];let bytes=0,completed=0;const loadDiagnostics=[];
            await Promise.all(Array.from({length:loadCount},async(_,i)=>{
              const begin=performance.now();let ready=false,ended=false;
              await service.stream({...input,requestId:`load-${i}`},event=>{
                bytes+=Buffer.byteLength(stringifyCandidates(event));
                if(event.type==='candidates'&&event.groups.length&&!ready){ready=true;first.push(performance.now()-begin);}
                if(event.type==='end'){ended=true;if(event.complete)completed++;}
              },new AbortController().signal);
              total.push(performance.now()-begin);if(!ready||!ended)loadDiagnostics.push(i);
            }));
            const elapsed=performance.now()-started,used=process.cpuUsage(cpu),rssDelta=process.memoryUsage().rss-rss,sorted=first.sort((a,b)=>a-b);
            // Allow the delayed event-loop timer to sample even when every
            // cached request completed within one uninterrupted microtask run.
            await new Promise(resolve=>setTimeout(resolve,10));histogram.disable();
            row.load={requests:loadCount,firstCandidates:sorted.length,completed,ms:Math.round(elapsed),
              firstP50Ms:Math.round(sorted[Math.floor(sorted.length*.5)]??0),firstP95Ms:Math.round(sorted[Math.min(sorted.length-1,Math.floor(sorted.length*.95))]??0),
              maxTotalMs:Math.round(Math.max(...total)),bytes,cpuMs:(used.user+used.system)/1000,rssDelta,
              eventLoopMaxMs:histogram.count?histogram.max/1e6:null,depthCalls:calls.slice(depthStart).filter(c=>c.category==='depth').length};
            assert.equal(loadDiagnostics.length,0,'LOAD_MISSING_CANDIDATES_OR_END');
          }
          await service.flush();
          }
          console.log(JSON.stringify({ chainId, protocol: sample.protocol, mode: row.mode, status: row.status, firstMs, totalMs, groups, depth: row.depthCalls, quotes: row.pathCalls }));
        } catch (e) {
          row.status = "failed";
          row.error = e instanceof assert.AssertionError ? e.message : e.name;
          row.calls ??= calls;
          console.log(JSON.stringify({ chainId, protocol: sample.protocol, mode: row.mode, status: "failed", error: row.error }));
        }
        await save();
      }
    }
  } catch (e) {
    out.error = e instanceof assert.AssertionError ? e.message : e.name;
    console.log(JSON.stringify({ chainId, error: out.error }));
  }
  await save();
}
}finally{await computer?.close();}
if (report.chains.some((c) => c.error || c.rows.some((r) => r.status !== "pass"))) process.exitCode = 1;
console.log(`Report: ${output}`);
