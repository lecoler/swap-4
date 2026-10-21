// Public API validation only; no environment files or credentials.
import {mkdir,writeFile} from 'node:fs/promises';
import {metricSources} from './metric';
import {candidateChain} from './chains';
import {METRIC_FACTORY} from '../../src/ecosystems/evm/domains/swap-aggregator/metric';
import {EMPTY_BOUNDARY} from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import {upstreamGroups} from './upstream-routes';
import {PoolState} from './pool-state';
import type {CandidateStreamRequest} from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type {Address} from 'viem';
const samples:[number,Address,number,Address,number][]=[
 [56,'0x55d398326f99059ff775485246999027b3197955',18,'0x02fca66c1d1afb4e2a7884261eb00f63598a7436',18],
 [1,'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',6,'0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',18],
 [4663,'0x5fc5360d0400a0fd4f2af552add042d716f1d168',6,'0xca9c78dd337a67f6e0077f65f5e9218719d30edf',9],
];
await mkdir('.tmp/metric-source-evaluation',{recursive:true});let failed=false;
for(const [chainId,a,da,b,db] of samples){
 const chain=candidateChain(chainId);chain.deployment={...chain.deployment,metric:{factory:METRIC_FACTORY,adapter:'0x1111111111111111111111111111111111111111'}};
 const template:CandidateStreamRequest={version:1,requestId:'metric-readonly',chainId,tokenIn:a,tokenOut:b,amount:String(10n**BigInt(da)*10n),exactOutput:false,maxHops:4,
  first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,children:[],knownPools:[],tokenDecimals:{},context:{recipient:chain.deployment.contracts.SwapExecutor,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
 const results:unknown[]=[];
 const jobs:[string,CandidateStreamRequest,number][]=[['metadata',template,0],...[false,true].flatMap(reverse=>[false,true].map(eo=>[
  `${reverse?'sell':'buy'}-${eo?'eo':'ei'}`,{...template,tokenIn:reverse?b:a,tokenOut:reverse?a:b,exactOutput:eo,
   amount:String(reverse?(eo?10n**BigInt(da):10n**BigInt(db-2)):(eo?10n**BigInt(db-3):10n**BigInt(da)*10n))},1] as [string,CandidateStreamRequest,number]))];
 for(const [name,input,index] of jobs){
  const start=performance.now();
  try{const result=await metricSources(input,chain)[index].run(AbortSignal.timeout(12000));
   const groups=upstreamGroups(input,result.routes,new PoolState(chain,{} as never)).groups;
   const row={name,input,ms:Math.round(performance.now()-start),pools:result.pools.length,routes:result.routes.length,groups:groups.length,result};results.push(row);
   console.log(JSON.stringify({chainId,name,ms:row.ms,pools:row.pools,routes:row.routes,groups:row.groups}));
  }catch(e){failed=true;const row={name,ms:Math.round(performance.now()-start),error:e instanceof Error?e.message:'FAILED'};results.push(row);console.log(JSON.stringify({chainId,...row}));}
 }
 await writeFile(`.tmp/metric-source-evaluation/api-validation-${chainId}.json`,JSON.stringify({chainId,sample:{a,da,b,db},results},(_,v)=>typeof v==='bigint'?v.toString():v,2));
}
if(failed)process.exitCode=1;
