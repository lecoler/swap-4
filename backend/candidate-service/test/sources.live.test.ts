import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import fs from 'node:fs/promises';
import path from 'node:path';
import { candidateChain } from '../chains';
import { candidateSources,type SourceResult } from '../sources';
import { upstreamGroups } from '../upstream-routes';
import { PoolState } from '../pool-state';
import { SharedWork } from '../work';
import { SourceDiscovery } from '../discovery';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { Address } from 'viem';
import { stringifyCandidates,type CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';

// Read-only, opt-in. Authentication comes from the process; never print credentials or raw upstream bodies.
test('live source adapters expose pool identities and ordered routes independently', {skip:process.env.CANDIDATE_LIVE!=='1'}, async t=>{
  const chainId=Number(process.env.CANDIDATE_CHAIN??56),chain=candidateChain(chainId);
  const tokenIn=(chainId===56?'0x55d398326f99059ff775485246999027b3197955':chain.source.common[0]) as Address;
  const tokenOut=(process.env.CANDIDATE_TOKEN??'0xb305e6954e4e0cd021c06ec355681abc8a00dbd7') as Address;
  const request:CandidateStreamRequest={version:1,requestId:'source-validation',chainId,tokenIn,tokenOut,amount:'1000000000000000000',exactOutput:false,maxHops:4,
    first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],tokenDecimals:{[tokenIn]:18,[tokenOut]:18},
    context:{recipient:tokenIn,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
  const work=new SharedWork(),state=new PoolState(chain,{call:async()=>{throw Error('NO_CHAIN_CALL_EXPECTED');}} as never);
  const discovery = new SourceDiscovery(work), fetchOriginal = globalThis.fetch;
  let requests = 0;
  t.mock.method(globalThis, 'fetch', (...args:Parameters<typeof fetch>) => { requests++;return fetchOriginal(...args); });
  const results:{source:string;result:SourceResult}[]=[];
  const sources = candidateSources(request,chain).filter(s => !process.env.CANDIDATE_SOURCE || s.id === process.env.CANDIDATE_SOURCE);
  assert.ok(sources.length, 'selected sources must be configured');
  const rows=await Promise.all(sources.map(async source=>{
    const started=performance.now();
    try{const result=await discovery.read(source,chain.source.cacheMs,Date.now()+source.timeoutMs,undefined,()=>{});
      results.push({source:source.id,result});
      return {source:source.id,ms:Math.round(performance.now()-started),pools:result.pools.length,identifiedPools:state.identify(result.pools).length,routes:result.routes.length,
        supportedRoutes:upstreamGroups(request,result.routes,state).groups.length,complete:result.complete!==false};
    }catch(error){const e=error as Error;return {source:source.id,ms:Math.round(performance.now()-started),error:/^[A-Z_0-9]+$/.test(e.message)?e.message:e.name};}
  }));
  console.log(JSON.stringify({chainId,requests,rows}));
  if(process.env.CANDIDATE_REPORT){
    const file=path.resolve(process.env.CANDIDATE_REPORT);assert.ok(file.includes(`${path.sep}.tmp${path.sep}`));
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,stringifyCandidates({collectedAt:Date.now(),request,requests,rows,results})+'\n',{flag:'wx'});
  }
  assert.ok(rows.some(r=>(r.pools??0)>0||(r.routes??0)>0),'at least one live source must return usable data');
});
