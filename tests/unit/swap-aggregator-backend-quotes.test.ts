import { expect,it,vi } from 'vitest';
import { backendQuotes,readQuoteStream,validateServerPlan } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-quotes';
import { encodeQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import { AggregatorClient,stableHash,planStructure } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { createDiscoveryRequest,EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { parseCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
const a='0x55d398326f99059ff775485246999027b3197955',b='0x46f2564e0fa8248d15125e7e54173cfbdef91be7';
const deployment=getAggregatorDeployment(56)!,client=new AggregatorClient(deployment),request=createDiscoveryRequest(56,a,b);
const q:RouteQuote={amountIn:10n,amountOut:20n,feeToken:a,feeAmount:0n,plan:{feeNode:0n,segments:[
 {segment:{adapter:deployment.contracts.PancakeV2Adapter!,params:{tokens:[a,b],hopData:['0x'],recipient:a,context:'0x'}},
 fundingAmount:10n,amountInMax:10n,amountOut:20n}]}};
const context={recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0} as const;
it('consumes a winning quote without frontend path RPC and retains the original timestamp and end coverage',async()=>{
 const at=Date.now()-500,onCoverage=vi.fn(),rpc=vi.spyOn(client,'search').mockRejectedValue(Error('NO_PATH_RPC'));
 const fetcher=vi.fn(async(_url,init)=>{
  const input=parseCandidates(String(init?.body)) as {requestId:string};
  return new Response(JSON.stringify({version:1,requestId:input.requestId,sequence:1,type:'quote',quote:encodeQuote(q),
    routeId:stableHash(planStructure(q.plan)),quotedAt:at,expiresAt:at+5000})+'\n'+
    JSON.stringify({version:1,requestId:input.requestId,sequence:2,type:'end',sourcesComplete:true,evaluationComplete:true,complete:true,hasQuote:true})+'\n');
 }) as typeof fetch;
 const stages=[];
 for await(const s of backendQuotes(request,client,{amount:10n,exactOutput:false,context,tokens:[],current:()=>true,onCoverage},
  'https://example.test/v2/quote',[],fetcher))stages.push(s);
 expect(stages).toHaveLength(1);expect(stages[0].quotedAt).toBe(at);expect(stages[0].result.quote).toEqual(q);
 expect(onCoverage).toHaveBeenLastCalledWith(true);expect(rpc).not.toHaveBeenCalled();rpc.mockRestore();
});
it('rejects duplicate sequences, mixed request ids, truncated streams and renewed expiry',async()=>{
 const base={version:1,requestId:'one',sequence:1,type:'quote',quote:encodeQuote(q),routeId:stableHash(planStructure(q.plan)),quotedAt:Date.now(),expiresAt:Date.now()+5000};
 for(const lines of [[base],[{...base,requestId:'other'}],[base,base],[{...base,expiresAt:base.quotedAt+5001}]]){
  const read=async()=>{for await(const _e of readQuoteStream(new Response(lines.map(e=>JSON.stringify(e)+'\n').join('')),'one',new AbortController().signal)){}};
  await expect(read()).rejects.toThrow();
 }
});
it('validates the execution adapter and request amount even when some optional chain adapters are absent',()=>{
 const input={version:1,requestId:'test',chainId:56,tokenIn:a,tokenOut:b,amount:'10',exactOutput:false,maxHops:4,context,
  first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],tokenDecimals:{},children:[]} as const;
 expect(()=>validateServerPlan(q,input,client)).not.toThrow();
 expect(()=>validateServerPlan({...q,amountIn:11n},input,client)).toThrow('QUOTE_STREAM_AMOUNT');
 expect(()=>validateServerPlan({...q,plan:{...q.plan,segments:q.plan.segments.map(s=>({...s,segment:{...s.segment,adapter:b}}))}},input,client)).toThrow('QUOTE_STREAM_ROUTE');
});
