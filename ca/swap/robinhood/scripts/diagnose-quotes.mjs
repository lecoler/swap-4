// Read-only current-code/deployed matrix. No signer or broadcast.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { decodeErrorResult } from 'viem';
import { chainFixture, json } from './validate-chain.mjs';
import { prepareSearchRequest, poolId } from './request-tools.mjs';
import { USER } from '../test/vm.mjs';

export async function diagnoseQuotes(inputPath, outputPath) {
  const spec = JSON.parse(await fs.readFile(inputPath, 'utf8'));
  if(spec.candidateTimingRepeats!==undefined&&(!Number.isSafeInteger(spec.candidateTimingRepeats)||spec.candidateTimingRepeats<1||spec.candidateTimingRepeats>10))throw Error('candidateTimingRepeats must be 1..10');
  const protocolVariants=spec.protocolVariants??[{label:'V2+V3+V4',v2:true,v3:true,v4:true}];
  if(!Array.isArray(protocolVariants)||!protocolVariants.length)throw Error('protocolVariants must be a nonempty array');
  for(const variant of protocolVariants)for(const key of ['v2','v3','v4'])
    if(variant[key]!==undefined&&typeof variant[key]!=='boolean')throw Error(`Invalid protocol flag: ${key}`);
  const output = path.resolve(outputPath);
  if (!output.includes(`${path.sep}.tmp${path.sep}`)) throw Error('Reports must be in .tmp');
  try { await fs.access(output); throw Error('Report exists; preserve evidence'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if(spec.mode==='snapshot-pages'){
    const {profileSnapshotPages}=await import('./candidate-depth-benchmark.mjs');
    return profileSnapshotPages(spec,output);
  }
  if(spec.mode==='candidate-phases'){
    const {profileCandidatePhases}=await import('./candidate-depth-benchmark.mjs');
    return profileCandidatePhases(spec,output);
  }
  const f = await chainFixture({ deployed: spec.deployed === true, gasLimit: BigInt(spec.gasLimit ?? 50_000_000), live: spec.live === true });
  const report = { chainId:4663, spec, sourceHash:f.artifacts.SwapExecutor.sourceHash,
    contracts:Object.fromEntries(Object.entries(f.contracts).map(([n,c])=>[n,c.address])),
    note:'Current candidate depth/filtering, local top-three preparation, complete selected route quotes. Snapshot only controls this measurement. Execution uses verified payer balance/allowance overrides, not real user transactions.', results:[] };
  const abi=Object.values(f.artifacts).flatMap(a=>a.abi);
  const baseline=spec.candidateBaselineArtifact?JSON.parse(await fs.readFile(spec.candidateBaselineArtifact,'utf8')):null;
  const errorInfo=e=>{let decoded; if(typeof e.data==='string')try{decoded=decodeErrorResult({abi,data:e.data});}catch{} return {message:e.message,data:e.data,decoded};};
  await fs.mkdir(path.dirname(output),{recursive:true});
  const save=()=>fs.writeFile(output,json(report));
  for(const sample of spec.tokens) for(const buy of spec.inputs) for(const maxHops of [spec.maxHops??4].flat()) {
    let snapshotReady=false;
    // Compare protocol variants against the same live state, rather than infer
    // protocol costs from calls made at different blocks or with different tokens.
    for(const variant of protocolVariants){
    const row={group:sample.group,token:sample.token.toLowerCase(),input:buy.token,inputSymbol:buy.symbol,maxHops,protocols:variant.label??'custom'};report.results.push(row);
    try {
      if(!snapshotReady){await f.refreshSnapshot();snapshotReady=true;}row.block=f.block;
      const request=f.discovery(buy.token,row.token,{intermediates:spec.intermediates,maxHops,configuredHooks:true,
        v2:variant.v2??true,v3:variant.v3??true,v4:variant.v4??true});
      row.sourceCounts={v2Factories:request.v2Sources.length,v3FeeTiers:request.v3Sources.reduce((n,s)=>n+s.feeTiers.length,0),
        v4Templates:request.v4Sources.reduce((n,s)=>n+s.templates.length,0)};
      let start=Date.now();
      row.stage='candidate-call';
      try{row.candidates=await f.call(f.contracts.CandidatePools,'findCandidates',[request]);}finally{row.discoveryMs=Date.now()-start;}
      row.stage='candidate-gas-estimate';
      if(spec.estimateGas)row.discoveryGas=await f.estimate(f.contracts.CandidatePools,'findCandidates',[request]);
      row.stage='candidate-processing';
      if(baseline){
        row.baseline={};
        try{
          const extra={[f.contracts.CandidatePools.address]:{code:baseline.runtime}};
          const baselineStart=Date.now();
          const prior=await f.call(f.contracts.CandidatePools,'findCandidates',[request],extra);
          row.baseline.ms=Date.now()-baselineStart;
          const identities=c=>c.pools.map((p,i)=>`${poolId(p)}:${c.depths[i]}:${c.depthStates[i]}`).sort();
          row.baseline.sameCandidates=prior.hasRoute===row.candidates.hasRoute&&JSON.stringify(identities(prior))===JSON.stringify(identities(row.candidates));
          row.baseline.pools=prior.pools.length;
          if(spec.estimateGas)row.baseline.gas=await f.estimate(f.contracts.CandidatePools,'findCandidates',[request],extra);
          if(!row.baseline.sameCandidates)throw Error('Candidate identities/depths differ from baseline');
          if(spec.candidateTimingRepeats){
            row.timing=[];
            for(let repeat=0;repeat<spec.candidateTimingRepeats;++repeat){
              const timing={repeat};row.timing.push(timing);
              for(const name of repeat%2?['baseline','current']:['current','baseline']){
                const started=Date.now();
                const candidates=await f.call(f.contracts.CandidatePools,'findCandidates',[request],name==='baseline'?extra:{});
                const candidateMs=Date.now()-started;
                assert.deepEqual(identities(candidates),identities(row.candidates));
                const quoteStart=Date.now();
                try{
                  const result=await f.search(candidates,BigInt(buy.amount),false,{topPools:1});
                  if(result.status!==0)throw Error('Timed first quote failed: '+result.status);
                  timing[name]={candidateMs,quoteMs:Date.now()-quoteStart,totalMs:Date.now()-started,amountOut:result.quote.amountOut};
                }catch(error){timing[name]={candidateMs,quoteMs:Date.now()-quoteStart,totalMs:Date.now()-started,error:errorInfo(error)};}
              }
              if(!timing.current.error&&!timing.baseline.error)assert.equal(timing.current.amountOut,timing.baseline.amountOut,'Timed route quotes must agree');
            }
          }
        }catch(e){row.baseline.error=errorInfo(e);}
      }
      const selected=prepareSearchRequest({candidates:row.candidates,bindings:row.candidates.pools.map(()=>({})),amount:1n});
      row.selectedPools=selected.candidates.pools.length;row.depthFiltered=selected.depthFiltered;
      if(spec.mode!=='candidate-depth')for(const mode of ['ei','eo']) {
        const eo=mode==='eo'; const amount=eo?(row.ei?.result?.quote?.amountOut??0n)/2n:BigInt(buy.amount);
        if(!amount){row.eo={skipped:'No EI output'};continue;}
        const q={amount};row[mode]=q;start=Date.now();
        try {
          if(spec.mode==='batched'){
            q.quick={};try{q.quick.result=await f.search(row.candidates,amount,eo,{topPools:1});q.quick.gas=await f.searchGas(q.quick.result);}catch(e){q.quick.error=errorInfo(e);}
            const req=f.searchRequest(row.candidates,amount),fn=eo?'quoteBestExactOutputBatch':'quoteBestExactInputBatch';
            let cursor='0x',done=false,routeGas=BigInt(spec.routeGas??4_000_000);q.batches=[];
            for(let n=0;n<200&&!done;++n){
              const result=await f.call(f.contracts.PathQuoter,fn,[req,cursor,BigInt(spec.batchQuotes??8),routeGas]);
              q.batches.push({cursorIn:cursor,routeGas,...result});cursor=result.cursor;done=result.done;
              if(result.result.status===0&&(!q.result||(eo?result.result.quote.amountIn<q.result.quote.amountIn:result.result.quote.amountOut>q.result.quote.amountOut)))q.result=result.result;
              if(result.retryRequired){if(routeGas>=32_000_000n)throw Error('Pending route still requires retry at maximum measurement budget');routeGas*=2n;}
            }
            if(!done)throw Error('Batch traversal did not complete');
            q.evaluated=q.batches.reduce((n,b)=>n+b.evaluated,0n);q.maxBatchGas=q.batches.reduce((n,b)=>b.gasUsed>n?b.gasUsed:n,0n);
            console.log('batch',buy.symbol,row.token,'hops',maxHops,mode,'count',q.batches.length,'evaluated',q.evaluated.toString(),'max measured search gas',q.maxBatchGas.toString());
          }else q.result=await f.search(row.candidates,amount,eo,{topPools:spec.topPools??3});
          q.ms=Date.now()-start;
          if(q.result.status!==0)throw Error('Quote status '+q.result.status);
          if(spec.estimateGas&&spec.mode!=='batched')q.gas=await f.searchGas(q.result);
          if(spec.execute){
            // Search batches intentionally use latest. Refresh the winning fixed route before execution,
            // as the frontend does, rather than submit quantities retained from an earlier page.
            q.executionQuote=await f.call(f.contracts.FixedRouteQuoter,eo?'requoteFixedExactOutput':'requoteFixedExactInput',
              [q.result.quote.plan,amount,{recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}]);
            q.execution=await f.execute(q.executionQuote,buy.token,row.token,amount,eo);
          }
        }catch(e){q.error=errorInfo(e);}
      }
    }catch(e){row.error=errorInfo(e);}
    const status=q=>q?.error?.message??(q?.result?`status=${q.result.status}, gas=${q.gas??'unmeasured'}`:'not run');
    console.log(`${row.protocols} ${row.inputSymbol} ${row.token} hops=${maxHops}: pools=${row.candidates?.pools.length??0}->${row.selectedPools??0}, candidateGas=${row.discoveryGas??'unmeasured'}, EI ${status(row.ei)}, EO ${status(row.eo)}${row.error?' ERROR '+row.error.message:''}`);
    await save();
    }
  }
  await save();console.log('Read-only matrix report:',output);return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.length!==4)throw Error('Usage: node diagnose-quotes.mjs <input.json> <.tmp/report.json>');
  const r=await diagnoseQuotes(process.argv[2],process.argv[3]);
  if(r.results?.some(x=>x.error||x.ei?.error||x.eo?.error||x.baseline?.sameCandidates===false||x.timing?.some(t=>t.current?.error||t.baseline?.error)))process.exitCode=1;
}
