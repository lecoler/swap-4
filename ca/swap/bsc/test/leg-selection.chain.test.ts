import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import solc from 'solc';
import { expect, test } from 'vitest';
import { decodeAbiParameters, decodeFunctionData, decodeFunctionResult, encodeFunctionData, encodeFunctionResult, parseAbi, parseAbiParameters, parseUnits, toHex, type Address, type Hex } from 'viem';
import { AggregatorClient, bindCandidatePools, betterRouteQuote, type AggregatorRpc } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { BSC_AGGREGATOR_DEPLOYMENT as deployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc';
import { BSC_AGGREGATOR_PROFILE as profile } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/bsc';
import { managerPoolId,poolIdentity } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { createRouteEdges,enumerateCompleteRoutes } from '../../../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { createAmountRouteSelector } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { selectAmountAwareCandidates } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import type { Candidates, FeeConfig, QuoteLeg, RouteQuote, RouteSearchRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import { EXECUTOR_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { executionKey, formulaShortlist, layeredGroups, quoteExecutionKey, sequenceKey } from './formula-pool-selection';
import { RPC } from '../scripts/deployment.mjs';
import { buildGroups,allowedSequence } from '../../../../backend/candidate-service/routes';
import { legIdentity,packCandidateGroups,parseCandidates,type CandidateStreamRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { PoolState } from '../../../../backend/candidate-service/pool-state';
import { candidateChain } from '../../../../backend/candidate-service/chains';
import { formulaAmount,referenceAmounts } from '../../../../backend/candidate-service/formula';
import { connectionScope } from '../../../../backend/candidate-service/connection-scope';
import { mergePools } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import type { SourceResult } from '../../../../backend/candidate-service/sources';
import { eligible } from '../../../../backend/candidate-service/service';
import { backendCandidates } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-candidates';
import { stringifyCandidates } from '../../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';

const harness = '0x0000000000000000000000000000000000b3e001' as Address;
const layeredAddress = '0x0000000000000000000000000000000000b3e002' as Address;
const user = '0x1111111111111111111111111111111111111111' as Address;
const zero = '0x0000000000000000000000000000000000000000' as Address;
const context = { recipient: user, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
const json = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === 'bigint' ? x.toString() : x, 2);
const routeKey = (p: QuoteLeg[]) => json(p.map((l) => [l.tokenIn, l.tokenOut, l.adapter, l.data, l.context, l.protocol])).toLowerCase();
const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
type Meter = { method: string; ms: number; gas?: bigint; detail?:any };

// Historical files supply pool identities ONLY. Depths, route ranking and both quote algorithms run again on one fresh block.
test.runIf(!!process.env.BSC_LEG_REPORT)('compare greedy legs with current complete-route quotes', async () => {
  const destination = path.resolve(process.env.BSC_LEG_REPORT!);
  expect(destination.includes(`${path.sep}.tmp${path.sep}`)).toBe(true);
  await expect(fs.access(destination)).rejects.toThrow();
  const fixturePath = process.env.BSC_LEG_FIXTURE ?? '.tmp/bsc-swap/fast-route-58-live-final-deployed.json';
  const scope = process.env.BSC_LEG_SCOPE ?? 'current';
  const groupBatch = Number(process.env.BSC_LEG_GROUP_BATCH ?? '0');
  const layered = process.env.BSC_LEG_LAYERED === '1';
  const layeredOnly = layered && process.env.BSC_LEG_LAYERED_ONLY === '1';
  const servicePolicy=process.env.BSC_LEG_SERVICE==='1';
  const beforeFilter:((...args:any[])=>ReturnType<typeof buildGroups>)|undefined=process.env.BSC_LEG_FILTER_BASELINE?
    (await import(/* @vite-ignore */ path.resolve(process.env.BSC_LEG_FILTER_BASELINE))).buildGroups:undefined;
  const beforeScope:typeof connectionScope|undefined=process.env.BSC_LEG_SCOPE_BASELINE?
    (await import(/* @vite-ignore */ path.resolve(process.env.BSC_LEG_SCOPE_BASELINE))).connectionScope:undefined;
  const layeredGas = BigInt(process.env.BSC_LEG_CALL_GAS ?? '50000000');
  const compareGas = BigInt(process.env.BSC_LEG_COMPARE_GAS ?? String(layeredGas));
  if (layered) expect(groupBatch).toBe(0);
  const formulaKeeps = (process.env.BSC_LEG_FORMULA_KEEP ?? '').split(',').filter(Boolean).map(Number);
  const rpcUrl = process.env.BSC_LEG_RPC ?? RPC;
  expect(formulaKeeps.every((k) => Number.isInteger(k) && k > 0)).toBe(true);
  expect(Number.isInteger(groupBatch) && groupBatch >= 0).toBe(true);
  expect(['current', 'expanded', 'all']).toContain(scope);
  const fixture = JSON.parse(await fs.readFile(fixturePath, 'utf8'));
  const sourceReport=process.env.BSC_LEG_SOURCE_REPORT?parseCandidates<{collectedAt:number;request:CandidateStreamRequest;rows:unknown[];results:{source:string;result:SourceResult}[]}>(await fs.readFile(process.env.BSC_LEG_SOURCE_REPORT,'utf8')):undefined;
  if(sourceReport){expect(servicePolicy&&!!beforeFilter).toBe(true);expect(sourceReport.request.chainId).toBe(56);}
  if(beforeScope)expect(!!sourceReport&&!!beforeFilter).toBe(true);
  const rawLayeredSource=await fs.readFile(process.env.BSC_LEG_SOURCE ?? 'ca/swap/robinhood/LayeredPathQuoter.sol','utf8');
  const layeredSource = rawLayeredSource.replaceAll('"./', '"robinhood/')
    .replace('bool private constant PROFILE = false;', `bool private constant PROFILE = ${process.env.BSC_LEG_PROFILE === '1'};`)
    .replace('Trace(target,data,firstGas','Trace(target,abi.encode(keccak256(data),bytes4(data)),firstGas');
  const root = path.resolve('ca/swap/bsc/test');
  const file = 'LegQuoteComparison.sol';
  const compiled = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: {
    [file]: { content: await fs.readFile(path.join(root, file), 'utf8') },
    ...(layered ? { 'LayeredPathQuoter.sol': { content: layeredSource } } : {}),
    ...(process.env.BSC_LEG_COMPARE_SOURCE ? { 'BeforeLayered.sol': {
      content: (await fs.readFile(process.env.BSC_LEG_COMPARE_SOURCE, 'utf8')).replaceAll('"./','"robinhood/') } } : {}),
    'robinhood/SwapTypes.sol': { content: await fs.readFile('ca/swap/robinhood/SwapTypes.sol', 'utf8') },
    'robinhood/SwapMath.sol': { content: await fs.readFile('ca/swap/robinhood/SwapMath.sol', 'utf8') },
    'robinhood/SwapErrors.sol': { content: await fs.readFile('ca/swap/robinhood/SwapErrors.sol', 'utf8') },
  }, settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: 'cancun',
    outputSelection: { '*': { '*': ['abi', 'evm.deployedBytecode.object'] } } } })));
  expect(compiled.errors?.filter((e: { severity: string }) => e.severity === 'error') ?? [], json(compiled.errors)).toHaveLength(0);
  const artifact = compiled.contracts[file].LegQuoteComparison;
  const layeredArtifact = layered ? compiled.contracts['LayeredPathQuoter.sol'].LayeredPathQuoter : undefined;
  const beforeArtifact = compiled.contracts['BeforeLayered.sol']?.LayeredPathQuoter;
  if (layeredArtifact) expect(layeredArtifact.evm.deployedBytecode.object.length / 2).toBeLessThan(24_577);
  const overrides = { [harness]: { code: `0x${artifact.evm.deployedBytecode.object}` },
    ...(layeredArtifact ? { [layeredAddress]: { code: `0x${layeredArtifact.evm.deployedBytecode.object}` } } : {}) };
  const meters: Meter[] = [];let activeLayered=layeredArtifact;
  async function rpc(method: string, params: unknown[]) {
    const start = performance.now();
    try {
      const response = await fetch(rpcUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw Error(`RPC HTTP ${response.status}: ${(await response.text()).slice(0, 400)}`);
      const body = await response.json();if (body.error) throw Object.assign(Error(body.error.message), { data: body.error.data });return body.result;
    } finally { meters.push({ method, ms: performance.now() - start }); }
  }
  expect(await rpc('eth_chainId', [])).toBe('0x38');
  const confirmations=BigInt(process.env.BSC_LEG_CONFIRMATIONS??'32');
  let block = process.env.BSC_LEG_BLOCK ?? toHex(BigInt(await rpc('eth_blockNumber', [])) - confirmations);
  expect(await rpc('eth_getCode', [harness, block])).toBe('0x');
  if (layered) expect(await rpc('eth_getCode', [layeredAddress, block])).toBe('0x');
  const clientRpc = { call: async (input: { to: Address; data: Hex; gas?: bigint }) => {
    const isLayered=input.to.toLowerCase()===layeredAddress.toLowerCase();
    let inputData=input.data,method='quote';
    if(isLayered&&!activeLayered.abi.some((x:any)=>x.name==='quote')){
      const decoded=decodeFunctionData({abi:layeredArtifact.abi,data:input.data});const a=decoded.args as any[];
      method=a[4]?'quoteExactOutputFrom':'quoteExactInputFrom';
      inputData=encodeFunctionData({abi:activeLayered.abi,functionName:method,args:[...a.slice(0,4),a[5]]});
    }
    const metered = !!beforeFilter||isLayered||input.to.toLowerCase() === deployment.contracts.PathQuoter.toLowerCase();
    const data = metered ? encodeFunctionData({ abi: artifact.abi, functionName: 'measure', args: [input.to, inputData] }) : inputData;
    const raw = await rpc('eth_call', [{ from: user, to: metered ? harness : input.to, data, gas: toHex(input.gas ?? 50_000_000n) }, block,
      isLayered?{...overrides,[layeredAddress]:{code:`0x${activeLayered.evm.deployedBytecode.object}`}}:overrides]);
    if (!metered) return { data: raw };
    const [result, gas] = decodeFunctionResult({ abi: artifact.abi, functionName: 'measure', data: raw }) as [Hex, bigint];
    meters.at(-1)!.gas = gas;
    if(isLayered){
      const detail:any=decodeFunctionResult({abi:activeLayered.abi,functionName:method,data:result});meters.at(-1)!.detail=detail;
      if(method!=='quote')return {data:encodeFunctionResult({abi:layeredArtifact.abi,functionName:'quote',result:{...detail,memo:'0x',blockNumber:BigInt(block)}})};
    }
    return { data: result };
  } } as AggregatorRpc;
  let fees: FeeConfig | undefined;
  const output: any = { block, rpcOrigin: new URL(rpcUrl).origin, fixture: fixturePath, scope, measuredAt: new Date().toISOString(), contracts: deployment.contracts,
    formulaKeeps,filterPolicy:'pair-winner',filterBaseline:process.env.BSC_LEG_FILTER_BASELINE,
    routePolicy:beforeScope?'native-common-bridge':undefined,scopeBaseline:process.env.BSC_LEG_SCOPE_BASELINE,
    sourceReport:process.env.BSC_LEG_SOURCE_REPORT,sourceCollection:sourceReport&&{collectedAt:sourceReport.collectedAt,rows:sourceReport.rows},
    layered, layeredOnly, layeredGas, compareGas, layeredRuntimeBytes: layeredArtifact?.evm.deployedBytecode.object.length / 2 || undefined,
    layeredSourceSha256:createHash('sha256').update(rawLayeredSource).digest('hex'),
    baselinePayloadRouteLimit: scope === 'current' ? null : 32, greedyGroupBatch: groupBatch || null,
    note: 'Same-block eth_call, no transactions. Gas is execution metering excluding intrinsic/calldata gas; discovery/setup are separate. Layered mode preserves the exact route trie and verifies complete routes. Its manager-pool EO probes start at 32m; other probes, full checks and the baseline retain 4m/32m empty-failure retry. Quotes use zero external transfer-loss observations. Replay mode uses the recorded corpus/block and does not rerun discovery or the exhaustive baseline.', cases: [] };
  const save = async () => { await fs.mkdir(path.dirname(destination), { recursive: true });await fs.writeFile(destination, json(output) + '\n'); };
  if(process.env.BSC_LEG_STREAM_REPLAY){
    expect(beforeArtifact&&layeredArtifact&&process.env.BSC_LEG_STREAM_BASELINE).toBeTruthy();
    const baseline=(await import(/* @vite-ignore */ path.resolve(process.env.BSC_LEG_STREAM_BASELINE!))).backendCandidates as typeof backendCandidates;
    const recorded=JSON.parse(await fs.readFile(process.env.BSC_LEG_STREAM_REPLAY,'utf8'));
    output.streamReplay=process.env.BSC_LEG_STREAM_REPLAY;
    output.note='Recorded backend event timing, real frontend queue/continuations and same-block eth_call code overrides. Source/depth latency is replayed, not a new cold-backend measurement. Includes the recorded quick-route candidate, freshly quoted at the same block. Setup RPC is excluded; all quote RPC and execution gas are counted.';
    const revive=(value:any):any=>JSON.parse(JSON.stringify(value),(k,v)=>
      ['maxHops','sourceIndex','leg'].includes(k)&&typeof v==='string'?BigInt(v):['roots','next'].includes(k)&&Array.isArray(v)?v.map(BigInt):v);
    const paths=(groups:any[])=>groups.flatMap(g=>{
      const out:string[]=[];
      const walk=(n:number,p:string[])=>{const node=g.group.nodes[n],next=[...p,legIdentity(g.legs[Number(node.leg)])];
        if(!node.next.length)out.push(json([g.group.currencies.map((t:string)=>t.toLowerCase()),next]));else node.next.forEach((i:bigint)=>walk(Number(i),next));};
      g.group.roots.forEach((r:bigint)=>walk(Number(r),[]));return out;
    });
    const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,Math.max(0,ms)));
    for(const c of recorded.report){
      if(!c.serviceEvents?.[0]?.length)continue;
      const eo=c.sample.quoteSide==='exactOut',label=c.sample.token;
      if(process.env.BSC_LEG_SAMPLE&&!label.toLowerCase().includes(process.env.BSC_LEG_SAMPLE.toLowerCase()))continue;
      if(process.env.BSC_LEG_DIRECTION&&(eo?'EO':'EI')!==process.env.BSC_LEG_DIRECTION)continue;
      block=toHex(BigInt(await rpc('eth_blockNumber',[]))-confirmations);
      const sample=revive(c.searches.find((s:any)=>s.selection.kind==='layered').selection);
      const fastSearch=c.searches.find((s:any)=>s.selection.kind==='known-pools');
      const events=c.serviceEvents[0].map((e:any)=>revive(e));
      const amount=parseUnits(c.sample.amount,eo?c.decimals:18);
      const entry:any={sample:c.sample,eo,amount,block,arrivalMs:events.map((e:any)=>e.auditReceivedMs-c.startedMs),before:[],after:[]};output.cases.push(entry);
      for(let round=0;round<Number(process.env.BSC_LEG_REPEATS??'1');round++)for(const version of round%2?['after','before']:['before','after']){
        activeLayered=version==='before'?beforeArtifact:layeredArtifact;
        const integrated=new AggregatorClient({...deployment,contracts:{...deployment.contracts,LayeredPathQuoter:layeredAddress}},clientRpc);
        const begin=performance.now(),offset=meters.length,timers:ReturnType<typeof setTimeout>[]=[];
        const stages:any[]=[],receivedGroups:any[]=[],receivedPools=new Set<string>();let winner:RouteQuote|undefined,firstMs:number|undefined,covered=false;
        const fetcher:typeof fetch=async(_url,init)=>{
          const id=(parseCandidates(String(init?.body)) as CandidateStreamRequest).requestId;
          const encoder=new TextEncoder();return new Response(new ReadableStream({start(controller){
            events.forEach((event:any,i:number)=>timers.push(setTimeout(()=>{
              controller.enqueue(encoder.encode(stringifyCandidates({...event,requestId:id})+'\n'));
              if(i+1===events.length)controller.close();
            },Math.max(0,event.auditReceivedMs-c.startedMs-(performance.now()-begin)))));
          }}));
        };
        const fast=fastSearch?sleep(fastSearch.startedMs-c.startedMs).then(()=>revive(fastSearch.selection)):undefined;
        const iterator=(version==='before'?baseline:backendCandidates)({...profile.sources,tokenIn:sample.tokenIn,tokenOut:sample.tokenOut,
          wrappedNative:sample.wrappedNative,maxHops:sample.maxHops,intermediates:[]},integrated,
          {current:()=>true,amount,exactOutput:eo,context,tokens:[],onCoverage:c=>{covered=c;}},
          {endpoint:'https://recorded.invalid/v2/candidates',quoter:layeredAddress,revision:'local-replay'},fast,fetcher);
        try{for await(const selection of iterator){
          const start=performance.now(),before=meters.length;
          if(selection.kind==='layered'){
            receivedGroups.push(...selection.groups);for(const p of selection.pools)receivedPools.add(poolIdentity(p));
          }
          const result=await integrated.search(selection,amount,eo,{context,account:user});
          if(result.status===0&&(!winner||betterRouteQuote(result.quote,winner,eo))){winner=result.quote;firstMs??=performance.now()-begin;}
          stages.push({kind:selection.kind,startedMs:start-begin,ms:performance.now()-start,selection,result,
            calls:meters.slice(before).map(m=>({method:m.method,ms:m.ms,gas:m.gas,...m.detail}))});
          if(selection.kind==='layered')expect(result.evaluationComplete).toBe(true);
        }}finally{timers.forEach(clearTimeout);}
        const calls=meters.slice(offset),allPaths=[...new Set(paths(receivedGroups))].sort();
        const measured={ms:performance.now()-begin,firstMs,covered,quote:winner,stages,rpc:calls.length,
          layeredRpc:stages.filter(s=>s.kind==='layered').reduce((n,s)=>n+s.calls.length,0),
          gasUsed:calls.reduce((n,m)=>n+(m.gas??0n),0n),layeredGas:stages.filter(s=>s.kind==='layered').flatMap(s=>s.calls).reduce((n,m)=>n+(m.gas??0n),0n),
          maxCallGas:calls.reduce((n,m)=>m.gas&&m.gas>n?m.gas:n,0n),groups:receivedGroups.length,uniquePaths:allPaths,pools:[...receivedPools].sort()};
        entry[version].push(measured);await save();expect(covered).toBe(true);expect(winner).toBeDefined();
        console.log(json({sample:label,eo,round,version,ms:measured.ms,rpc:measured.rpc,layeredRpc:measured.layeredRpc,gas:measured.layeredGas,amount:eo?winner?.amountIn:winner?.amountOut}));
        if(entry.before.length&&entry.after.length){
          const b=entry.before.at(-1),a=entry.after.at(-1);
          expect(a.uniquePaths).toEqual(b.uniquePaths);expect(a.pools).toEqual(b.pools);
          expect(json(a.quote)).toBe(json(b.quote));
          entry.sameQuote=true;entry.sameCoverage=true;await save();
        }
      }
    }
    output.completed=true;output.totalDiagnosticRpc=meters.length;await save();return;
  }
  // Replay an existing same-block corpus to profile/compare the prototype without
  // rerunning pool discovery or the expensive exhaustive baseline on every edit.
  if (process.env.BSC_LEG_REPLAY) {
    expect(layeredArtifact).toBeDefined();
    const prior = JSON.parse(await fs.readFile(process.env.BSC_LEG_REPLAY, 'utf8'));
    output.replay = process.env.BSC_LEG_REPLAY;output.profile = process.env.BSC_LEG_PROFILE === '1';
    // Rebuild the directional trie, not just the EO flag, for the same allowed
    // routes in EI. Pool discovery/filtering stays identical in the comparison.
    if(process.env.BSC_LEG_EI_AMOUNT){
      const reverseCases=prior.cases.filter((c:any)=>c.prepared&&c.eo).map((c:any)=>{
        const groups=c.prepared.groups.map((g:any)=>{
          const routes:QuoteLeg[][]=[];
          const visit=(index:number,path:QuoteLeg[])=>{const n=g.group.nodes[index],next=[...path,g.legs[Number(n.leg)]];
            if(!n.next.length)routes.push(next.reverse());else for(const child of n.next)visit(Number(child),next);};
          for(const root of g.group.roots)visit(Number(root),[]);
          const rebuilt=layeredGroups(routes,false);
          expect(rebuilt.groups).toHaveLength(1);
          return {...g,legs:rebuilt.legs,group:rebuilt.groups[0]};
        });
        return {...c,eo:false,amount:process.env.BSC_LEG_EI_AMOUNT,prepared:{...c.prepared,groups}};
      });
      prior.cases.push(...reverseCases);
    }
    for (const c of prior.cases) {
      if(c.prepared){
        if(process.env.BSC_LEG_DIRECTION&&(c.eo?'EO':'EI')!==process.env.BSC_LEG_DIRECTION)continue;
        if(process.env.BSC_LEG_SAMPLE&&!c.sample.toLowerCase().includes(process.env.BSC_LEG_SAMPLE.toLowerCase()))continue;
        if(process.env.BSC_LEG_CASE_BLOCK==='1')block=toHex(BigInt(await rpc('eth_blockNumber',[]))-confirmations);
        const p=c.prepared;
        const groups=p.groups.map((x:any)=>({...x,group:{...x.group,nodes:x.group.nodes.map((n:any)=>({leg:BigInt(n.leg),next:n.next.map(BigInt)})),roots:x.group.roots.map(BigInt)}}));
        const entry:any={sample:c.sample,eo:c.eo,amount:c.amount,block,prepared:p,servicePolicy:c.servicePolicy,before:[],after:[]};output.cases.push(entry);
        if (process.env.BSC_LEG_PROFILE === '1') {
          const pools = p.pools.filter((pool:any) => pool.protocol === 4 && pool.infinityKey
            && [pool.infinityKey.currency0,pool.infinityKey.currency1].some((t:string) => t.toLowerCase() === p.tokenOut.toLowerCase()));
          if (pools.length) {
            const abi = parseAbi(['function readInfinitySnapshots(uint8,address,bytes32[]) view returns ((uint256 depth,uint8 state,uint256 data)[])']);
            const ids = pools.map(managerPoolId), start = meters.length;
            const raw = await rpc('eth_call', [{ to: deployment.contracts.CandidatePools, gas: toHex(2_000_000n),
              data: encodeFunctionData({ abi, functionName: 'readInfinitySnapshots', args: [4,pools[0].source,ids] }) },block]);
            const states = decodeFunctionResult({abi,functionName:'readInfinitySnapshots',data:raw});
            entry.poolDiagnostics = pools.map((pool:any,i:number) => ({id:ids[i],key:pool.infinityKey,...states[i]}));
            entry.diagnosticRpc = meters.length-start;
          }
        }
        const integrated=new AggregatorClient({...deployment,contracts:{...deployment.contracts,LayeredPathQuoter:layeredAddress}},clientRpc);
        for(let round=0;round<Number(process.env.BSC_LEG_REPEATS??'1');round++)for(const version of beforeArtifact?(round%2?['after','before']:['before','after']):['after']){
          activeLayered=version==='before'?beforeArtifact:layeredArtifact;
          const start=performance.now(),offset=meters.length;
          const result=await integrated.search({kind:'layered',tokenIn:p.tokenIn,tokenOut:p.tokenOut,wrappedNative:p.wrappedNative,maxHops:BigInt(p.maxHops),
            first:p.first,last:p.last,pools:p.pools,groups,sourcesComplete:true},BigInt(c.amount),c.eo,{context:p.context,account:user});
          const calls=meters.slice(offset);entry[version].push({...result,ms:performance.now()-start,rpc:calls.length,gasUsed:calls.reduce((n,m)=>n+(m.gas??0n),0n),
            calls:calls.map(m=>({ms:m.ms,gas:m.gas,...m.detail}))});
          console.log(json({sample:c.sample,eo:c.eo,round,version,ms:entry[version].at(-1).ms,rpc:calls.length,gas:entry[version].at(-1).gasUsed,complete:result.evaluationComplete,amount:c.eo?result.quote.amountIn:result.quote.amountOut}));
          await save();expect(result.evaluationComplete).toBe(true);expect(result.status).toBe(0);
          if(entry.before.length&&entry.after.length){
            const b=entry.before[0].quote,a=entry.after.at(-1).quote;
            expect(c.eo?a.amountIn<=b.amountIn:a.amountOut>=b.amountOut).toBe(true);
            entry.sameQuote=json(a)===json(b);entry.samePath=quoteExecutionKey(a)===quoteExecutionKey(b);
            expect(entry.sameQuote).toBe(true);expect(entry.samePath).toBe(true);
          }
        }
        continue;
      }
      if (process.env.BSC_LEG_REPLAY_CURRENT === '1') {
        expect(beforeArtifact).toBeDefined();c.block=block;
      }
      if (process.env.BSC_LEG_DIRECTION && (c.eo ? 'EO' : 'EI') !== process.env.BSC_LEG_DIRECTION) continue;
      if (process.env.BSC_LEG_SAMPLE && !c.sample.toLowerCase().includes(process.env.BSC_LEG_SAMPLE.toLowerCase())) continue;
      const entry: any = { sample: c.sample, eo: c.eo, amount: c.amount, block: c.block, variants: [] };output.cases.push(entry);
      for (const f of c.formulas) {
        if (formulaKeeps.length && !formulaKeeps.includes(f.keep)) continue;
        const grouped = layeredGroups(f.routes, c.eo), request = { tokenIn: f.routes[0][0].tokenIn,
          tokenOut: f.routes[0].at(-1).tokenOut, maxHops: 4n, ...grouped, amount: BigInt(c.amount), context };
        const v: any = { keep: f.keep, paths: f.routes.length, groups: grouped.groups.length, rounds: [], before: [],
          baselineQuote: c.baseline[0].quote, previous: f.summary?.greedy };entry.variants.push(v);
        if (process.env.BSC_LEG_PROFILE === '1') v.request = request;
        for (let round = 0; round < Number(process.env.BSC_LEG_REPEATS ?? '1'); ++round) {
          const versions = beforeArtifact ? ['before', 'after'] : ['after'];
          for (const version of round % 2 && process.env.BSC_LEG_REPLAY_CURRENT !== '1' ? versions.reverse() : versions) {
          const built = version === 'before' ? beforeArtifact : layeredArtifact;
          const currentAbi=built.abi.some((f:any)=>f.name==='quote');
          const fn=currentAbi?'quote':c.eo?'quoteExactOutput':'quoteExactInput';
          const input = encodeFunctionData({ abi: built.abi, functionName: fn, args: [request,
            prior.contracts.FixedRouteQuoter, prior.contracts.SwapExecutor, 4_000_000n,...(currentAbi?[c.eo,0n,'0x']:[])] });
          const start = performance.now();
          try {
            const callGas = version === 'before' ? compareGas : layeredGas;
            const raw = await rpc('eth_call', [{ from: user, to: harness, gas: toHex(callGas),
              data: encodeFunctionData({ abi: artifact.abi, functionName: 'measure', args: [layeredAddress, input] }) }, c.block,
              { ...overrides, [layeredAddress]: { code: `0x${built.evm.deployedBytecode.object}` } }]);
            const [returned, gas] = decodeFunctionResult({ abi: artifact.abi, functionName: 'measure', data: raw }) as [Hex, bigint];
            const result: any = decodeFunctionResult({ abi: built.abi, functionName: fn, data: returned });
            if(process.env.BSC_LEG_REPLAY_CURRENT === '1' && version==='before')v.baselineQuote=result.quote;
            const sameQuote = json(result.quote) === json(v.baselineQuote);
            const measurements = version === 'before' ? v.before : v.rounds;
            measurements.push({ gas, callGas, ms: performance.now() - start, rpc: 1, sameQuote, ...result });
            console.log(json({ sample: c.sample, eo: c.eo, keep: f.keep, round, version, gas, ms: measurements.at(-1).ms,
              sameQuote, complete: result.evaluationComplete, probes: result.probes, fullChecks: result.fullChecks }));
            if (result.evaluationComplete && result.status === 0) {
              expect(sameQuote).toBe(true);
              for (const g of result.groups.filter((g: any) => g.valid))
                expect(f.routes.some((r: QuoteLeg[]) => routeKey(r) === routeKey(g.path.map((i: bigint) => grouped.legs[Number(i)])))).toBe(true);
            }
          } catch (error) {
            v[version === 'before' ? 'beforeError' : 'error'] = { message: error instanceof Error ? error.message : String(error), ms: performance.now() - start, rpc: 1 };
            console.log(json({ sample: c.sample, eo: c.eo, keep: f.keep, version, error: v[version === 'before' ? 'beforeError' : 'error'] }));
          }
          await save();
          }
          if (v.error) break;
        }
      }
    }
    expect(output.cases.filter((c:any)=>c.variants).flatMap((c:any)=>c.variants).every((v:any)=>!v.error&&!v.beforeError&&v.rounds.length>0)).toBe(true);
    expect(output.cases.length).toBeGreaterThan(0);output.completed = true;output.totalDiagnosticRpc = meters.length;await save();return;
  }
  try {
    const rows = fixture.report.filter((r: any) => r.searches?.some((s: any) => s.selection.candidates));
    let specs = rows.slice(0, 3).map((r: any) => ({ row: r, name: r.sample.token, amount: '1', native: false }));
    if (process.env.BSC_LEG_SMOKE !== '1') specs.push({ row: rows[0], name: 'USDT-BNB', amount: '1', native: true },
      { row: rows[1], name: `${rows[1].sample.token}-100USDT`, amount: '100', native: false });
    else specs.splice(1);
    if(sourceReport)specs=specs.filter(s=>s.name.toLowerCase()===sourceReport.request.tokenOut.toLowerCase()&&s.amount==='1');
    if (process.env.BSC_LEG_SAMPLE) specs = specs.filter((s) => s.name.toLowerCase().includes(process.env.BSC_LEG_SAMPLE!.toLowerCase()));
    if (process.env.BSC_LEG_AMOUNT) specs = specs.filter((s) => s.amount === process.env.BSC_LEG_AMOUNT);
    expect(specs.length).toBeGreaterThan(0);
    for (const spec of specs) {
      let c = structuredClone(spec.row.searches.filter((s: any) => s.selection.candidates).at(-1).selection.candidates) as Candidates;
      // Completion here means evaluating this fixed comparison corpus, not claiming global source coverage.
      c.discoveryComplete = true;
      c.maxHops = BigInt(c.maxHops);c.pools.forEach((p) => { p.sourceIndex = BigInt(p.sourceIndex); });
      for (const b of [c.first, c.last]) b.pool.sourceIndex = BigInt(b.pool.sourceIndex);
      if (spec.native) c.tokenOut = zero;
      const sourcePools=sourceReport&&mergePools(sourceReport.results.map(r=>r.result.pools));
      const sourceHints=sourceReport?connectionScope(sourceReport.request,sourcePools!,[],candidateChain(56)).hints:undefined;
      const beforeHints=sourceReport&&beforeScope?beforeScope(sourceReport.request,sourcePools!,[],candidateChain(56)).hints:undefined;
      if(sourceReport){const input=sourceReport.request,chain=candidateChain(56);
        c={tokenIn:input.tokenIn,tokenOut:input.tokenOut,wrappedNative:chain.profile.wrappedNative,maxHops:BigInt(input.maxHops),first:input.first,last:input.last,
          pools:[],snapshots:[],depths:[],depthStates:[],currencies:[],commonTokens:chain.source.common,hasRoute:true,discoveryComplete:true,liquidityFiltered:false,failures:[]};}
      const identities = structuredClone(c);
      let beforeCandidates:Candidates|undefined,beforeDepthSetup:Meter[]|undefined;
      const prepareSnapshot = async () => {
        c = structuredClone(identities);
        // Public BSC nodes retain a short historical-state window. Each direction
        // gets a fresh snapshot; all algorithms within that comparison share it.
        if (!process.env.BSC_LEG_BLOCK) block = toHex(BigInt(await rpc('eth_blockNumber', [])) - confirmations);
        let setupStart = meters.length;
        if(beforeFilter){
          const state=new PoolState(candidateChain(56),clientRpc);
          if(beforeHints){
            const rows=(await new PoolState(candidateChain(56),clientRpc).read(beforeHints.map(p=>({...p,observations:[]})),[])).filter(r=>eligible(r,sourceReport!.request));
            beforeDepthSetup=meters.slice(setupStart);setupStart=meters.length;
            beforeCandidates={...c,pools:rows.map(r=>r.pool),snapshots:rows.map(r=>r.snapshot!),depths:rows.map(r=>r.snapshot!.depth),depthStates:rows.map(r=>r.snapshot!.state)};
          }
          // For the source corpus only identities are reused; both algorithms
          // receive freshly read state from the same block, without old pool seeds.
          const read=await state.read(sourceHints?.map(p=>({...p,observations:[]}))??[],c.pools),setupCalls=meters.slice(setupStart);
          const records=sourceReport?read.filter(r=>eligible(r,sourceReport.request)):read;
          // Only the old recursive baseline needs service fee configuration.
          // This diagnostic read is not a request in the new candidate flow.
          const raw=await clientRpc.call({to:deployment.contracts.SwapExecutor,data:encodeFunctionData({abi:EXECUTOR_ABI,functionName:'getFeeConfig'})});
          fees=decodeFunctionResult({abi:EXECUTOR_ABI,functionName:'getFeeConfig',data:raw.data!});
          c.pools=records.map(r=>r.pool);c.snapshots=records.map(r=>r.snapshot!);
          c.depths=records.map(r=>r.snapshot!.depth);c.depthStates=records.map(r=>r.snapshot!.state);
          const keep=c.pools.map((_,i)=>i).filter(i=>sourceReport||c.depthStates[i]!==0&&c.depthStates[i]!==2);
          c.pools=keep.map(i=>c.pools[i]);c.snapshots=keep.map(i=>c.snapshots![i]);c.depths=keep.map(i=>c.depths[i]);c.depthStates=keep.map(i=>c.depthStates[i]);
          return {selected:selectAmountAwareCandidates(c),setupCalls};
        }
        if (formulaKeeps.length||servicePolicy) {
          const raw = await clientRpc.call({ to: deployment.contracts.SwapExecutor,
            data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: 'getFeeConfig' }) });
          fees = decodeFunctionResult({ abi: EXECUTOR_ABI, functionName: 'getFeeConfig', data: raw.data! });
          expect(fees.bps < 10_000n).toBe(true);
        }
        const groups = new Map<string, number[]>();
        c.pools.forEach((p, i) => { const key = `${p.protocol}:${p.source}`;const g = groups.get(key) ?? [];g.push(i);groups.set(key, g); });
        const indexed = [...groups.values()];
        const depth = await new AggregatorClient(deployment, clientRpc).readDepthsTogether(indexed.map((indices) => {
          const p = c.pools[indices[0]];return { protocol: p.protocol, source: p.source,
            ids: indices.map((i) => [2, 4, 5].includes(c.pools[i].protocol) ? managerPoolId(c.pools[i]) : c.pools[i].pool) };
        }));
        c.snapshots = new Array(c.pools.length);c.depths = new Array(c.pools.length);c.depthStates = new Array(c.pools.length);
        indexed.forEach((indices, j) => indices.forEach((i, k) => {
          c.depths[i] = depth[j][0][k];c.depthStates[i] = depth[j][1][k];c.snapshots![i] = depth[j][2]![k];
        }));
        const keep = c.pools.map((_, i) => i).filter((i) => c.depthStates[i] !== 0 && c.depthStates[i] !== 2);
        c.pools = keep.map((i) => c.pools[i]);c.depths = keep.map((i) => c.depths[i]);c.depthStates = keep.map((i) => c.depthStates[i]);c.snapshots = keep.map((i) => c.snapshots![i]);
        return { selected: selectAmountAwareCandidates(c), setupCalls: meters.slice(setupStart) };
      };
      let target = 0n;
      for (const eo of [false, true]) {
        const { selected, setupCalls } = await prepareSnapshot();
        const amount = eo ? target : parseUnits(spec.amount, 18);
        expect(amount).toBeGreaterThan(0n);
        const entry: any = { sample: spec.name, block, eo, amount, feeConfig: fees, candidatePools: c.pools.length,sourceHints:sourceHints?.length,
          beforeSourceHints:beforeHints?.length,beforeCandidatePools:beforeCandidates?.pools.length,beforeDepthSetup,depthSetup: setupCalls, baseline: [], greedy: [] };
        output.cases.push(entry);
        let routes: QuoteLeg[][] = [];
        let requestForFormula: RouteSearchRequest;
        const selector = createAmountRouteSelector(profile.v2FeePips);
        let seedRoutes: QuoteLeg[][] = [];
        const clientSelector: typeof selector = (request, candidates, mode) => {
          requestForFormula = request;
          const seed = selector(request, candidates, mode);seedRoutes = seed.routes;
          const normalize = (a: Address) => (a.toLowerCase() === zero ? candidates.wrappedNative : a).toLowerCase() as Address;
          const currencyPaths = seed.routes.map((r) => [r[0].tokenIn, ...r.map((l) => l.tokenOut)].map(normalize)
            .filter((a, i, list) => !i || a !== list[i - 1]));
          const r = scope === 'current' ? seed : { routes: enumerateCompleteRoutes(request, { allInteriorPools: true,
            ...(scope === 'expanded' ? { candidates: { ...request.candidates, currencyPaths } } : {}) }), pruned: false };
          routes = r.routes;return r;
        };
        if (process.env.BSC_LEG_COUNT_ONLY === '1') {
          routes = clientSelector({ candidates: { ...c, commonTokens: profile.intermediates }, amount, context,
            largestPoolIds: selected.largestPoolIds, depthFiltered: false,
            bindings: bindCandidatePools(c.pools, deployment, { context, account: user }) }, c, eo).routes;
          entry.routes = routes.length;
          console.log(json({ sample: spec.name, pools: c.pools.length, routes: routes.length }));
          await save();break;
        }
        const quoteRoutes = async (bucket: any[], fixedRoutes?: QuoteLeg[][]) => {
          const before = meters.length, start = performance.now();
          const batches: any[] = [];
          // Exhaustive diagnostics exceed the public RPC's body limit. Keep every
          // route, but cap the payload; product mode retains its normal batching.
          class ComparisonClient extends AggregatorClient {
            override async searchBatch(...args: Parameters<AggregatorClient['searchBatch']>) {
              if (scope !== 'current' && args[5] > 32n) args[5] = 32n;
              const position = args[4] === '0x' ? 0 : Number(decodeAbiParameters(parseAbiParameters('bytes32,uint256,bytes32'), args[4])[1]);
              const batch = await super.searchBatch(...args);
              const actual = fixedRoutes ?? routes;
              batches.push({ position, evaluated: batch.evaluated, retryRequired: batch.retryRequired, routeGas: args[6], gas: batch.gasUsed,
                ...(args[6] > 4_000_000n ? { retriedRoute: actual[position] } : {}) });
              return batch;
            }
          }
          const client = new ComparisonClient(deployment, clientRpc, fixedRoutes ? () => ({ routes: fixedRoutes, pruned: false }) : clientSelector);
          const result = await client.search(selected, amount, eo, { context, account: user });
          const stats = { ms: performance.now() - start, rpc: meters.length - before, gas: meters.slice(before).reduce((s, m) => s + (m.gas ?? 0n), 0n),
            quote: result.quote, status: result.status, complete: result.evaluationComplete, failures: result.failures, batches, calls: meters.slice(before) };
          bucket.push(stats);expect(result.status).toBe(0);expect(result.evaluationComplete).toBe(true);
          if (!eo && !fixedRoutes) target = result.quote.amountOut;return result;
        };
        const baseline = () => quoteRoutes(entry.baseline);
        await baseline();entry.routes = routes;entry.seedRoutes = seedRoutes;
        expect(routes.some((r) => executionKey(r) === quoteExecutionKey(entry.baseline[0].quote))).toBe(true);
        await save();
        const currencyGroupsOf = (paths: QuoteLeg[][]) => {
          const groups = new Map<string, { choices: QuoteLeg[][] }>();
          for (const route of paths) {
            const key = sequenceKey(route), group = groups.get(key) ?? { choices: route.map(() => []) };
            route.forEach((leg, i) => { if (!group.choices[i].some((v) => routeKey([v]) === routeKey([leg]))) group.choices[i].push(leg); });
            groups.set(key, group);
          }
          return [...groups.values()];
        };
        entry.currencyGroups = currencyGroupsOf(routes).map((g) => g.choices.map((xs) => xs.length));
        const greedy = async (paths: QuoteLeg[][], bucket: any,prepared?:ReturnType<typeof packCandidateGroups>) => {
          const start = performance.now(), before = meters.length;
          if (layeredArtifact) {
            const grouped = prepared??layeredGroups(paths, eo);
            // Verify serialization has not widened or truncated the formula shortlist.
            const reconstructed: QuoteLeg[][] = [];
            for (const group of grouped.groups) {
              const visit = (options: readonly (number|bigint)[], prefix: QuoteLeg[]) => {
                for (const i of options) {
                  const node = group.nodes[Number(i)], next = [...prefix, grouped.legs[Number(node.leg)]];
                  if (node.next.length) visit(node.next, next);else reconstructed.push(eo ? next.reverse() : next);
                }
              };
              visit(group.roots, []);
            }
            expect([...new Set(reconstructed.map(routeKey))].sort()).toEqual([...new Set(paths.map(routeKey))].sort());
            const request = { tokenIn: c.tokenIn, tokenOut: c.tokenOut, maxHops: c.maxHops, ...grouped, amount, context };
            const fn = 'quote';
            const data = encodeFunctionData({ abi: layeredArtifact.abi, functionName: fn,
              args: [request, deployment.contracts.FixedRouteQuoter, deployment.contracts.SwapExecutor, 4_000_000n,eo,0n,'0x'] });
            let raw: Hex;
            try {
              raw = await rpc('eth_call', [{ from: user, to: harness, gas: toHex(layeredGas),
                data: encodeFunctionData({ abi: artifact.abi, functionName: 'measure', args: [layeredAddress, data] }) }, block, overrides]);
            } catch (error) {
              bucket.greedyError = { message: error instanceof Error ? error.message : String(error), data: (error as { data?: unknown }).data,
                ms: performance.now() - start, rpc: meters.length - before, singleCall: true, gasLimit: layeredGas };
              return;
            }
            const [returned, gasUsed] = decodeFunctionResult({ abi: artifact.abi, functionName: 'measure', data: raw }) as [Hex, bigint];
            const result: any = decodeFunctionResult({ abi: layeredArtifact.abi, functionName: fn, data: returned });
            expect(meters.length - before).toBe(1);
            expect(result.groups).toHaveLength(grouped.groups.length);
            const valid = result.groups.filter((g: any) => g.valid);
            for (const g of valid) expect(paths.some((r) => routeKey(r) === routeKey(g.path.map((i: bigint) => grouped.legs[Number(i)])))).toBe(true);
            const winner = result.groups[Number(result.winningGroup)];
            // Cross-check the on-chain final selection, without choosing a winner in JS.
            if (winner) {
              for (const g of valid) expect(eo ? winner.amountIn <= g.amountIn : winner.amountOut >= g.amountOut).toBe(true);
              expect(quoteExecutionKey(result.quote)).toBe(executionKey(winner.path.map((i: bigint) => grouped.legs[Number(i)])));
              expect(result.quote.amountIn).toBe(winner.amountIn);expect(result.quote.amountOut).toBe(winner.amountOut);
            }
            bucket.greedy.push({ ...result, gasUsed, ms: performance.now() - start, rpc: 1, singleCall: true,
              requestBytes: (data.length - 2) / 2, trieNodes: grouped.groups.reduce((n, g) => n + g.nodes.length, 0),
              newCombination: false,
              compositionMismatches: valid.filter((g: any) => g.predicted !== (eo ? g.amountIn : g.amountOut)).length });
            if (result.status !== 0 || !result.evaluationComplete) bucket.greedyError = { message: 'LAYERED_SEARCH_INCOMPLETE', status: result.status };
            return;
          }
          const groups = currencyGroupsOf(paths), size = groupBatch || groups.length;
          const result: any = { groups: [], gasUsed: 0n, probes: 0n, cacheHits: 0n, failures: 0n, fullChecks: 0n };
          const pages = [];let gasUsed = 0n;
          try {
            for (let offset = 0; offset < groups.length; offset += size) {
              const data = encodeFunctionData({ abi: artifact.abi, functionName: 'run', args: [groups.slice(offset, offset + size),
                deployment.contracts.FixedRouteQuoter, deployment.contracts.SwapExecutor, eo, amount, context, 4_000_000n] });
              const raw = await rpc('eth_call', [{ from: user, to: harness, gas: toHex(50_000_000n),
                data: encodeFunctionData({ abi: artifact.abi, functionName: 'measure', args: [harness, data] }) }, block, overrides]);
              const [returned, gas] = decodeFunctionResult({ abi: artifact.abi, functionName: 'measure', data: raw }) as [Hex, bigint];
              const page: any = decodeFunctionResult({ abi: artifact.abi, functionName: 'run', data: returned });
              result.groups.push(...page.groups);gasUsed += gas;
              for (const name of ['gasUsed', 'probes', 'cacheHits', 'failures', 'fullChecks']) result[name] += page[name];
              pages.push({ offset, count: page.groups.length, gas, ms: meters.at(-1)!.ms });
            }
            const valid = result.groups.filter((g: any) => g.valid);
            valid.sort((a: any, b: any) => (eo ? a.quote.amountIn < b.quote.amountIn : a.quote.amountOut > b.quote.amountOut) ? -1 : 1);
            expect(valid.length).toBeGreaterThan(0);
            const quote: RouteQuote = valid[0].quote;
            bucket.greedy.push({ ...result, pages, selectionGasUsed: result.gasUsed, gasUsed, ms: performance.now() - start, rpc: meters.length - before, quote,
              newCombination: !paths.some((r) => routeKey(r) === routeKey(valid[0].path)),
              compositionMismatches: valid.filter((g: any) => g.predicted !== (eo ? g.quote.amountIn : g.quote.amountOut)).length });
          } catch (error) {
            bucket.greedyError = { message: error instanceof Error ? error.message : String(error), data: (error as { data?: unknown }).data,
              ms: performance.now() - start, rpc: meters.length - before, partial: { pages, result } };
          }
        };
        const rounds = process.env.BSC_LEG_SMOKE === '1' ? 1 : Number(process.env.BSC_LEG_REPEATS ?? '3');
        const summarize = (measurements: any[], gasField: 'gas' | 'gasUsed') => {
          if (!measurements.length) return undefined;
          const current = entry.baseline[0].quote, experiment = measurements[0].quote;
          for (const repeat of measurements) expect(json(repeat.quote)).toBe(json(experiment));
          const delta = (eo ? experiment.amountIn - current.amountIn : experiment.amountOut - current.amountOut);
          return { gas: measurements[0][gasField], ms: median(measurements.map((r) => r.ms)), rpc: measurements[0].rpc,
            amount: eo ? experiment.amountIn : experiment.amountOut, amountDelta: delta, worse: eo ? delta > 0n : delta < 0n,
            samePlan: json(current.plan) === json(experiment.plan) };
        };
        if(servicePolicy){
          const started=performance.now(),graph={...c,commonTokens:sourceReport?candidateChain(56).source.common:profile.intermediates};
          const input:CandidateStreamRequest={version:1,requestId:'comparison',chainId:56,tokenIn:c.tokenIn,tokenOut:c.tokenOut,
            amount:amount.toString(),exactOutput:eo,maxHops:4,context,first:c.first,last:c.last,knownPools:[],tokenDecimals:{},children:[]};
          const groups=buildGroups({...requestForFormula!,candidates:graph},graph,input,profile.v2FeePips,Date.now(),Date.now()+12000),packed=packCandidateGroups(groups);
          const selectedRoutes:QuoteLeg[][]=[];
          // Test-only expansion counts combinations; neither service nor browser does this.
          for(const g of packed.groups){const visit=(options:readonly bigint[],prefix:QuoteLeg[])=>{
            for(const index of options){const n=g.nodes[Number(index)],next=[...prefix,packed.legs[Number(n.leg)]];
              if(n.next.length)visit(n.next,next);else selectedRoutes.push(eo?next.reverse():next);}
          };visit(g.roots,[]);}
          entry.servicePolicy={groups:groups.length,legs:packed.legs.length,paths:selectedRoutes.length,formulaMs:performance.now()-started,
            originalWinnerPresent:selectedRoutes.some(r=>executionKey(r)===quoteExecutionKey(entry.baseline[0].quote))};
          entry.prepared={...input,groups,pools:c.pools,wrappedNative:c.wrappedNative};
          const beforeGraph=beforeCandidates??graph;
          const groupsBefore=beforeFilter?.({...requestForFormula!,candidates:beforeGraph,
            bindings:bindCandidatePools(beforeGraph.pools,deployment,{context})},beforeGraph,input,fees!,profile.v2FeePips,Date.now(),Date.now()+12000);
          if(groupsBefore){
            const count=(gs:typeof groups,g=graph)=>{
              const edges=createRouteEdges({...requestForFormula!,candidates:g,bindings:bindCandidatePools(g.pools,deployment,{context})}),edgeByLeg=new Map(edges.map(e=>[legIdentity(e.leg),e]));
              const used=new Set(gs.flatMap(x=>x.legs.map(legIdentity))),references=referenceAmounts(g,edges.filter(e=>used.has(legIdentity(e.leg))),amount,eo);
              const p=packCandidateGroups(gs);let paths=0n;
              for(const g of p.groups){const memo=new Map<bigint,bigint>();const walk=(i:bigint):bigint=>{const old=memo.get(i);if(old!==undefined)return old;const n=g.nodes[Number(i)],v=n.next.length?n.next.reduce((s,j)=>s+walk(j),0n):1n;memo.set(i,v);return v;};paths+=g.roots.reduce((s,i)=>s+walk(i),0n);}
              const poolCount=new Set(p.legs.filter(l=>l.adapter!==zero).map(l=>`${l.protocol}:${l.adapter}:${l.data}`)).size;
              const pairs=new Map<string,{modelled:number;unmodelled:number}>();
              for(const l of p.legs){if(l.adapter===zero)continue;
                const key=`${l.tokenIn.toLowerCase()}:${l.tokenOut.toLowerCase()}`,counts=pairs.get(key)??{modelled:0,unmodelled:0};
                const edge=edgeByLeg.get(legIdentity(l)),i=edge?.poolIndex,ref=references.get((eo?l.tokenOut:l.tokenIn).toLowerCase());
                const value=i===undefined||ref===undefined||l.context!=='0x'?undefined:formulaAmount(g.pools[i],g.snapshots?.[i],l.tokenIn,ref,eo,profile.v2FeePips[g.pools[i].source.toLowerCase()]);
                if(value===undefined||value===0n)counts.unmodelled++;else counts.modelled++;pairs.set(key,counts);
              }
              return {groups:gs.length,legs:p.legs.length,pools:poolCount,paths,pairs:[...pairs].map(([pair,counts])=>({pair,...counts})),
                sequences:gs.map(g=>({currencies:g.group.currencies,legs:g.legs.length}))};};
            entry.filterCounts={inputPools:c.pools.length,beforeInputPools:beforeGraph.pools.length,before:count(groupsBefore,beforeGraph),after:count(groups)};
            expect(entry.filterCounts.after.pairs.every((p:{modelled:number})=>p.modelled<=1)).toBe(true);
            expect(groups.every(g=>allowedSequence(g.group.currencies,graph,true))).toBe(true);
          }
          if(beforeArtifact||groupsBefore)entry.before=[];
          const integrated=new AggregatorClient({...deployment,contracts:{...deployment.contracts,LayeredPathQuoter:layeredAddress}},clientRpc);
          for(let round=0;round<rounds;round++)for(const version of beforeArtifact||groupsBefore?(round%2?['after','before']:['before','after']):['after']){
            activeLayered=version==='before'&&beforeArtifact?beforeArtifact:layeredArtifact;
            const start=performance.now(),before=meters.length;
            const result=await integrated.search({kind:'layered',tokenIn:c.tokenIn,tokenOut:c.tokenOut,wrappedNative:c.wrappedNative,maxHops:c.maxHops,
              first:c.first,last:c.last,pools:version==='before'?beforeGraph.pools:c.pools,groups:version==='before'&&groupsBefore?groupsBefore:groups,sourcesComplete:true},amount,eo,{context,account:user});
            const calls=meters.slice(before);(version==='before'?entry.before:entry.greedy).push({...result,quote:result.quote,ms:performance.now()-start,rpc:calls.length,
              gasUsed:calls.reduce((n,m)=>n+(m.gas??0n),0n),calls:calls.map(m=>({ms:m.ms,gas:m.gas,next:m.detail?.nextGroup,checks:m.detail?.fullChecks,probes:m.detail?.probes,
                hits:m.detail?.cacheHits,failures:m.detail?.failures,bounded:m.detail?.boundedSkips,
                ...(process.env.BSC_LEG_PROFILE==='1'?{traces:m.detail?.traces,groups:m.detail?.groups}: {})}))});
            await save();expect(result.evaluationComplete).toBe(true);expect(result.status).toBe(0);
          }
          entry.summary={baseline:summarize(entry.baseline,'gas'),before:entry.before&&summarize(entry.before,'gasUsed'),layered:summarize(entry.greedy,'gasUsed'),...entry.servicePolicy};
          if(beforeArtifact||groupsBefore){const b=entry.before[0].quote,a=entry.greedy[0].quote;
            entry.summary.previousAmountDelta=eo?a.amountIn-b.amountIn:a.amountOut-b.amountOut;
            entry.summary.worsePrevious=eo?a.amountIn>b.amountIn:a.amountOut<b.amountOut;
            entry.summary.previousWinnerPresent=selectedRoutes.some(r=>executionKey(r)===quoteExecutionKey(b));
            const currencies=b.plan.segments.flatMap((s:any,i:number)=>s.segment.params.tokens.slice(i?1:0));
            entry.summary.previousWinnerAllowed=allowedSequence(currencies,graph,true);
            entry.summary.samePreviousPlan=json(a.plan)===json(b.plan);}
          await save();expect(entry.greedyError).toBeUndefined();
        }else if (formulaKeeps.length) {
          const formulaStart = performance.now();
          entry.formulas = formulaKeeps.map((keep) => ({ ...formulaShortlist(routes, requestForFormula!, c, eo, keep, fees!, profile.v2FeePips), whole: [], greedy: [] }));
          entry.formulaMs = performance.now() - formulaStart;
          for (const f of entry.formulas) {
            expect(f.routes.length).toBeGreaterThan(0);
            expect(f.routes.every((r: QuoteLeg[]) => routes.some((b) => routeKey(r) === routeKey(b)))).toBe(true);
            f.originalWinnerPresent = f.routes.some((r: QuoteLeg[]) => executionKey(r) === quoteExecutionKey(entry.baseline[0].quote));
            f.originalRetryRoutes = entry.baseline[0].batches.filter((b: any) => b.retriedRoute).map((b: any) => ({
              path: b.retriedRoute, kept: f.routes.some((r: QuoteLeg[]) => routeKey(r) === routeKey(b.retriedRoute)) }));
            f.currencyGroups = currencyGroupsOf(f.routes).map((g) => g.choices.map((xs) => xs.length));
          }
          await save();
          for (let round = 0; round < rounds; round++) {
            if (round > 0 && round % 2 === 0) await baseline();
            for (const f of round % 2 ? [...entry.formulas].reverse() : entry.formulas) {
              if (round % 2 && !f.greedyError) await greedy(f.routes, f);
              if (!layeredOnly) await quoteRoutes(f.whole, f.routes);
              if (round % 2 === 0 && !f.greedyError) await greedy(f.routes, f);
              f.summary = { whole: summarize(f.whole, 'gas'), greedy: summarize(f.greedy, 'gasUsed') };
              await save();
            }
            if (round % 2) await baseline();
          }
          entry.summary = { baseline: summarize(entry.baseline, 'gas'), formulas: entry.formulas.map((f: any) => ({ keep: f.keep,
            poolsBefore: f.poolIdsBefore.length, poolsAfter: f.poolIdsAfter.length, routesBefore: routes.length, routesAfter: f.routes.length,
            originalWinnerPresent: f.originalWinnerPresent, retriesBefore: f.originalRetryRoutes.length,
            retriesRetained: f.originalRetryRoutes.filter((r: any) => r.kept).length, ...f.summary, greedyFailed: !!f.greedyError })) };
        } else {
          await greedy(routes, entry);
          if (!entry.greedyError) for (let round = 1; round < rounds; round++) {
            if (round % 2) { await greedy(routes, entry);await baseline(); } else { await baseline();await greedy(routes, entry); }
          }
          entry.summary = { baseline: summarize(entry.baseline, 'gas'), greedy: summarize(entry.greedy, 'gasUsed'), greedyFailed: !!entry.greedyError };
        }
        for (const repeat of entry.baseline) expect(json(repeat.quote)).toBe(json(entry.baseline[0].quote));
        console.log(json({ sample: spec.name, eo, ...entry.summary }));await save();
      }
    }
    output.completed = true;
  } catch (error) {
    output.completed = false;
    output.fatalError = { message: error instanceof Error ? error.message : String(error), data: (error as { data?: unknown }).data };
    throw error;
  } finally {
    output.totalDiagnosticRpc = meters.length;
    output.comparisons = { completed: output.cases.filter((c: any) => c.summary).length,
        worse: output.cases.filter((c: any) => c.formulas ? c.formulas.some((f: any) => f.summary?.whole?.worse || f.summary?.greedy?.worse) : c.summary?.layered?.worse || c.summary?.greedy?.worse).length,
      failed: output.cases.filter((c: any) => c.greedyError || c.formulas?.some((f: any) => f.greedyError)).length };
    await save();
  }
  // Preserve all differences in the report. A route-policy comparison may
  // deliberately exclude the previous winner; a still-allowed winner must not regress.
  if(servicePolicy)expect(output.cases.filter((c:any)=>c.summary?.layered?.worse||
    c.summary?.worsePrevious&&(!beforeScope||c.summary?.previousWinnerAllowed!==false))
    .map((c:any)=>({sample:c.sample,eo:c.eo}))).toEqual([]);
}, 900000);
