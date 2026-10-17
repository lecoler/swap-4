import test from 'node:test';
import assert from 'node:assert/strict';
import { backendCandidates,readCandidateStream } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-candidates';
import { stringifyCandidates,parseCandidates,type CandidateStreamRequest,type CandidateGroup } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { AggregatorClient } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { candidateChain } from '../chains';
const chain=candidateChain(56),a=chain.source.common[1],b=chain.source.common[2];
const tick=()=>new Promise<void>(r=>setTimeout(r,0));
function channel(){let target!:ReadableStreamDefaultController<Uint8Array>;const encoder=new TextEncoder();
  return {response:new Response(new ReadableStream<Uint8Array>({start(c){target=c;}})),send:(v:unknown)=>target.enqueue(encoder.encode(stringifyCandidates(v)+'\n')),close:()=>target.close()};}
const group=(id:string,revision:string):CandidateGroup=>({id,revision,observedAt:1,expiresAt:2,legs:[],group:{currencies:[a,b],nodes:[],roots:[]}});

test('stream chunks, sequence and truncated final messages are checked',async()=>{
  const text=stringifyCandidates({version:1,requestId:'a',sequence:1,type:'source',source:'缓存',status:'ready'})+'\n'+
    stringifyCandidates({version:1,requestId:'a',sequence:2,type:'end',complete:true})+'\n';
  const bytes=new TextEncoder().encode(text),response=new Response(new ReadableStream({start(c){for(const v of bytes)c.enqueue(new Uint8Array([v]));c.close();}}));
  const events=[];for await(const e of readCandidateStream(response,'a',new AbortController().signal))events.push(e);
  assert.equal(events.length,2);assert.equal(events[0].type,'source');
  await assert.rejects(async()=>{for await(const _ of readCandidateStream(new Response(text.split('\n')[0]+'\n'),'a',new AbortController().signal)){}},/TRUNCATED/);
  await assert.rejects(async()=>{for await(const _ of readCandidateStream(new Response(text),'other',new AbortController().signal)){}},/SEQUENCE/);
});

test('one source stream keeps reading during quotes, coalesces updates and drains the final batch',async()=>{
  const wire=channel(),abort=new AbortController();let input!:CandidateStreamRequest,calls=0;const coverage:boolean[]=[];
  const iterator=backendCandidates({ ...chain.profile.sources,tokenIn:a,tokenOut:b,wrappedNative:chain.profile.wrappedNative,maxHops:4n,intermediates:[] },
    new AggregatorClient(chain.deployment),{current:()=>true,signal:abort.signal,amount:1000n,exactOutput:false,tokens:[],onCoverage:c=>coverage.push(c),context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}},
    {endpoint:'http://local/v2/candidates',quoter:a,revision:'test'},Promise.reject(Error('fast failed')),
    (async(_url,init)=>{calls++;input=parseCandidates(String(init?.body)) as CandidateStreamRequest;return wire.response;}) as typeof fetch);
  const first=iterator.next();await tick();
  let sequence=0;const send=(message:object)=>wire.send({version:1,requestId:input.requestId,sequence:++sequence,...message});
  send({type:'candidates',groups:[group('A','1')],pools:[]});
  const initial=await first;assert.equal(initial.done,false);
  send({type:'candidates',groups:[group('A','1')],pools:[]}); // Duplicate must not quote again.
  send({type:'candidates',groups:[group('A','2')],pools:[]});
  send({type:'candidates',groups:[group('A','3'),group('B','1')],pools:[]});
  send({type:'source',source:'slow',status:'timeout'});send({type:'end',complete:false});wire.close();await tick();
  const next=await iterator.next();assert.equal(next.value?.kind,'layered');
  assert.deepEqual((next.value as any).groups.map((g:CandidateGroup)=>[g.id,g.revision]),[['A','3'],['B','1']]);
  assert.equal((next.value as any).sourcesComplete,false);assert.equal((await iterator.next()).done,true);assert.equal(calls,1);
  assert.deepEqual(input.first,EMPTY_BOUNDARY);
  assert.deepEqual(coverage,[false,false]);
});

test('switching tokens cancels only this stream and cannot publish a late update',async()=>{
  const wire=channel(),abort=new AbortController();
  const iterator=backendCandidates({ ...chain.profile.sources,tokenIn:a,tokenOut:b,wrappedNative:chain.profile.wrappedNative,maxHops:4n,intermediates:[] },
    new AggregatorClient(chain.deployment),{current:()=>true,signal:abort.signal,amount:1000n,exactOutput:false,tokens:[],context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}},
    {endpoint:'http://local/v2/candidates',quoter:a,revision:'test'},undefined,(async()=>wire.response) as typeof fetch);
  const result=iterator.next();await tick();abort.abort();await assert.rejects(result,/superseded/);wire.close();
});
