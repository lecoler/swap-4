import test from 'node:test';
import assert from 'node:assert/strict';
import { backendCandidates,readCandidateStream } from '../../../ca/swap/shared/quote-comparison/backend-candidates';
import { stringifyCandidates,parseCandidates,type CandidateStreamRequest,type CandidateQuoteGroup } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { AggregatorClient } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { candidateChain } from '../chains';
import { stringToHex } from 'viem';
import { candidateGroupIdentity } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import { CandidateStream } from '../candidate-stream';
import { readQuoteStream } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-quotes';
import { HISTORY_ROUTE_MS } from '../../../src/ecosystems/evm/domains/swap-aggregator/history-route';
const chain=candidateChain(56),a=chain.source.common[1],b=chain.source.common[2];
const tick=()=>new Promise<void>(r=>setTimeout(r,0));
function channel(){let target!:ReadableStreamDefaultController<Uint8Array>;const encoder=new TextEncoder();
  return {response:new Response(new ReadableStream<Uint8Array>({start(c){target=c;}})),send:(v:unknown)=>target.enqueue(encoder.encode(stringifyCandidates(v)+'\n')),close:()=>target.close()};}
const group=(id:string,revision:string):CandidateQuoteGroup=>({id,revision,
  legs:[{tokenIn:a,tokenOut:b,protocol:0,adapter:a,data:stringToHex(id+revision),context:'0x'}],
  group:{currencies:[a,b],nodes:[{leg:0n,next:[]}],roots:[0n]}});

test('stream chunks, sequence and truncated final messages are checked',async()=>{
  const text=stringifyCandidates({version:1,requestId:'a',sequence:1,type:'candidates',groups:[group('候选','1')],pools:[]})+'\n'+
    stringifyCandidates({version:1,requestId:'a',sequence:2,type:'end',complete:true})+'\n';
  const bytes=new TextEncoder().encode(text),response=new Response(new ReadableStream({start(c){for(const v of bytes)c.enqueue(new Uint8Array([v]));c.close();}}));
  const events=[];for await(const e of readCandidateStream(response,'a',new AbortController().signal))events.push(e);
  assert.equal(events.length,2);assert.equal(events[0].type,'candidates');
  await assert.rejects(async()=>{for await(const _ of readCandidateStream(new Response(text.split('\n')[0]+'\n'),'a',new AbortController().signal)){}},/TRUNCATED/);
  await assert.rejects(async()=>{for await(const _ of readCandidateStream(new Response(text),'other',new AbortController().signal)){}},/SEQUENCE/);
});

for(const history of [false,true])test(`a buffering proxy delivers the ${history?'history':'candidate'} line before another update or end`,async()=>{
  const abort=new AbortController(),origin=new CandidateStream(abort.signal);
  let tail=Buffer.alloc(0);
  const response=new Response(new ReadableStream<Uint8Array>({
    start(controller){
      origin.on('data',chunk=>{
        tail=Buffer.concat([tail,Buffer.from(chunk)]);
        while(tail.length>=4096){controller.enqueue(tail.subarray(0,4096));tail=tail.subarray(4096);}
      });
      origin.on('end',()=>{if(tail.length)controller.enqueue(tail);controller.close();});
      origin.on('error',e=>controller.error(e));
    },
  }));
  const observedAt=Date.now();
  const candidate=history?{version:1 as const,requestId:'proxy',sequence:1,type:'history' as const,routeId:stringToHex('path'),
    route:{legs:[...group('首批','1').legs],observedAt,expiresAt:observedAt+HISTORY_ROUTE_MS}}:
    {version:1 as const,requestId:'proxy',sequence:1,type:'candidates' as const,groups:[group('首批','1')],pools:[]};
  const iterator=history?readQuoteStream(response,'proxy',abort.signal):readCandidateStream(response,'proxy',abort.signal);
  try{
    await origin.send(candidate);
    const first=await Promise.race([iterator.next(),new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('PROXY_RETAINED_LINE_END')),1000).unref())]);
    assert.deepEqual(first.value,candidate);
    const end={version:1 as const,requestId:'proxy',sequence:2,type:'end' as const,complete:true,sourcesComplete:true,evaluationComplete:true,hasQuote:false};
    await origin.send(end);origin.push(null);
    assert.deepEqual((await iterator.next()).value,end);assert.equal((await iterator.next()).done,true);
  }finally{origin.destroy();}
});

test('a ready candidate gives pending I/O a turn before the producer resumes cached work',async()=>{
 const stream=new CandidateStream(new AbortController().signal),order:string[]=[];
 // HTTP uncorks its buffered writes in a next-tick callback.
 stream.on('data',()=>{process.nextTick(()=>order.push('socket-turn'));});
 try{
   await stream.send({version:1,requestId:'yield',sequence:1,type:'candidates',groups:[group('first','1')],pools:[]});
   order.push('producer-resumed');
   assert.deepEqual(order,['socket-turn','producer-resumed']);
 }finally{stream.destroy();}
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
  send({type:'end',complete:false});wire.close();await tick();
  const next=await iterator.next();assert.equal(next.value?.kind,'layered');
  assert.deepEqual((next.value as any).groups.map((g:CandidateQuoteGroup)=>[g.id,g.revision]),[['A','2'],['A','3'],['B','1']]);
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

test('selection handoff reuses an identical POST and replays earlier candidate batches',async()=>{
  const wire=channel();let calls=0,input!:CandidateStreamRequest;
  const fetcher=(async(_url,init)=>{calls++;input=parseCandidates(String(init?.body)) as CandidateStreamRequest;
    return calls===1?wire.response:new Response(stringifyCandidates({version:1,requestId:input.requestId,sequence:1,type:'end',complete:true})+'\n');}) as typeof fetch;
  const open=(signal:AbortSignal)=>backendCandidates({...chain.profile.sources,tokenIn:a,tokenOut:b,wrappedNative:chain.profile.wrappedNative,maxHops:4n,intermediates:[]},
    new AggregatorClient(chain.deployment),{current:()=>!signal.aborted,signal,amount:1000n,exactOutput:false,tokens:[],context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}},
    {endpoint:'http://local/v2/candidates',quoter:a,revision:'test'},undefined,fetcher);
  const oldController=new AbortController(),first=open(oldController.signal),pending=first.next();await tick();
  wire.send({version:1,requestId:input.requestId,sequence:1,type:'candidates',groups:[group('earlier','1')],pools:[]});
  await pending;oldController.abort();await first.return(undefined);
  const next=open(new AbortController().signal),ready=next.next();await tick();
  assert.equal(calls,1,'same POST body must survive selection/amount controller handoff');
  assert.equal((await ready).value?.kind,'layered');
  wire.send({version:1,requestId:input.requestId,sequence:2,type:'candidates',groups:[group('later','1')],pools:[]});
  wire.send({version:1,requestId:input.requestId,sequence:3,type:'end',complete:true});wire.close();
  assert.deepEqual(((await next.next()).value as any).groups.map((g:CandidateQuoteGroup)=>g.id),['later']);
  assert.equal((await next.next()).done,true);assert.equal(calls,1);
});

test('shared streams isolate changed amount, direction, recipient and fixed boundaries',async()=>{
  const cases=[{amount:1001n},{exactOutput:true},{context:{recipient:b,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}},
    {boundaries:{first:{...EMPTY_BOUNDARY,enabled:true,tokenIn:a,tokenOut:b,adapter:a}}}];
  for(const change of cases){
    let calls=0;const responses:ReturnType<typeof channel>[]=[];
    const fetcher=(async(_url,init)=>{
      calls++;const input=parseCandidates(String(init?.body)) as CandidateStreamRequest,wire=channel();responses.push(wire);
      wire.send({version:1,requestId:input.requestId,sequence:1,type:'candidates',groups:[group('A','1')],pools:[]});return wire.response;
    }) as typeof fetch;
    const open=(patch:object)=>backendCandidates({...chain.profile.sources,tokenIn:a,tokenOut:b,wrappedNative:chain.profile.wrappedNative,maxHops:4n,intermediates:[]},
      new AggregatorClient(chain.deployment),{current:()=>true,amount:1000n,exactOutput:false,tokens:[],context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},...patch},
      {endpoint:'http://local/v2/candidates',quoter:a,revision:'test'},undefined,fetcher);
    const first=open({}),second=open(change);await first.next();await second.next();assert.equal(calls,2);
    await first.return(undefined);await second.return(undefined);for(const wire of responses)wire.close();
  }
});

test('cross-source duplicates arriving during a quote do not repeat it or lose an unquoted revision',async()=>{
  const wire=channel();let input!:CandidateStreamRequest;
  const iterator=backendCandidates({...chain.profile.sources,tokenIn:a,tokenOut:b,wrappedNative:chain.profile.wrappedNative,maxHops:4n,intermediates:[]},
    new AggregatorClient(chain.deployment),{current:()=>true,amount:1000n,exactOutput:false,tokens:[],context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}},
    {endpoint:'http://local/v2/candidates',quoter:a,revision:'test'},undefined,
    (async(_url,init)=>{input=parseCandidates(String(init?.body)) as CandidateStreamRequest;return wire.response;}) as typeof fetch);
  const first=iterator.next();await tick();let sequence=0;
  const send=(message:object)=>wire.send({version:1,requestId:input.requestId,sequence:++sequence,...message});
  const initial=group('upstream','1'),queued=group('assembled','2'),latest=group('assembled','3');
  send({type:'candidates',groups:[initial],pools:[]});await first;
  send({type:'candidates',groups:[{...initial,id:'assembled',revision:'1'}],pools:[]});
  send({type:'candidates',groups:[queued],pools:[]});
  send({type:'candidates',groups:[latest,{...queued,id:'other-source',revision:'1'}],pools:[]});
  send({type:'end',complete:true});wire.close();await tick();
  const next=await iterator.next();assert.equal(next.value?.kind,'layered');
  const received=(next.value as any).groups as CandidateQuoteGroup[];
  assert.deepEqual(received.map(candidateGroupIdentity),[queued,latest].map(candidateGroupIdentity));
  assert.equal((await iterator.next()).done,true);
});

test('route identity ignores numbering and ordering, but preserves differing pools and continuations',()=>{
  const one=group('source','1'),two=group('source','2');
  const graph={...one,legs:[...one.legs,...two.legs],group:{currencies:[a,b],nodes:[{leg:0n,next:[]},{leg:1n,next:[]}],roots:[0n,1n]}};
  const reordered={...graph,id:'different-source',revision:'different',legs:[...graph.legs].reverse(),
    group:{...graph.group,nodes:[{leg:1n,next:[]},{leg:0n,next:[]}],roots:[1n,0n]}};
  assert.equal(candidateGroupIdentity(graph),candidateGroupIdentity(reordered));
  assert.notEqual(candidateGroupIdentity(one),candidateGroupIdentity(two));
  assert.notEqual(candidateGroupIdentity(one),candidateGroupIdentity(graph));
  assert.notEqual(candidateGroupIdentity(one),candidateGroupIdentity({...one,legs:[{...one.legs[0],context:'0x01'}]}));
  const c=chain.profile.wrappedNative;
  const legs=[...one.legs,...two.legs].map(l=>({...l,tokenOut:c}));
  legs.push(...[...one.legs,...two.legs].map(l=>({...l,tokenIn:c})));
  const connected={...one,legs,group:{currencies:[a,c,b],roots:[0n,1n],nodes:[
    {leg:0n,next:[2n]},{leg:1n,next:[3n]},{leg:2n,next:[]},{leg:3n,next:[]}]}};
  const crossed={...connected,group:{...connected.group,nodes:[
    {leg:0n,next:[3n]},{leg:1n,next:[2n]},{leg:2n,next:[]},{leg:3n,next:[]}]}};
  assert.notEqual(candidateGroupIdentity(connected),candidateGroupIdentity(crossed));
});

test('entry 429 retries once using Retry-After; 403 and cancelled or obsolete sessions never retry',async t=>{
  t.mock.method(Math,'random',()=>0);
  for(const mode of ['recover','limited','forbidden','cancel','obsolete'] as const){
    let calls=0,current=true;const abort=new AbortController();
    const iterator=backendCandidates({...chain.profile.sources,tokenIn:a,tokenOut:b,wrappedNative:chain.profile.wrappedNative,maxHops:4n,intermediates:[]},
      new AggregatorClient(chain.deployment),{current:()=>current,signal:abort.signal,amount:1000n,exactOutput:false,tokens:[],
        context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}},
      {endpoint:'http://local/v2/candidates',quoter:a,revision:'test'},undefined,
      (async(_url,init)=>{
        calls++;
        if(mode==='cancel')setTimeout(()=>abort.abort(),5);
        if(mode==='obsolete')setTimeout(()=>{current=false;},5);
        if(mode==='recover'&&calls===2){
          const input=parseCandidates(String(init?.body)) as CandidateStreamRequest;
          return new Response(stringifyCandidates({version:1,requestId:input.requestId,sequence:1,type:'end',complete:true})+'\n');
        }
        return new Response('',{status:mode==='forbidden'?403:429,headers:{'retry-after':'0'}});
      }) as typeof fetch);
    if(mode==='recover')assert.equal((await iterator.next()).done,true);
    else await assert.rejects(iterator.next(),mode==='forbidden'?/403/:mode==='limited'?/429/:/cancel|superseded/i);
    assert.equal(calls,mode==='recover'||mode==='limited'?2:1);
  }
});

test('slow stream waits for demand, resumes without losing events, and does not block another consumer',async()=>{
 const abort=new AbortController(),slow=new CandidateStream(abort.signal,1000),fast=new CandidateStream(new AbortController().signal);
 const large={version:1 as const,requestId:'x'.repeat(100000),sequence:1,type:'end' as const,complete:true};
 let sent=false;const writing=slow.send(large).then(()=>{sent=true;});
 await new Promise<void>(r=>setImmediate(r));assert.equal(sent,false);
 await fast.send({...large,requestId:'fast'});assert.ok(fast.read());
 const data=slow.read();assert.ok(data);await writing;assert.equal(sent,true);
 assert.equal((parseCandidates(data.toString()) as {requestId:string}).requestId,large.requestId);
 slow.destroy();fast.destroy();
 const stuck=new CandidateStream(new AbortController().signal,20);stuck.on('error',()=>{});
 await assert.rejects(stuck.send(large),/SLOW_STREAM_CONSUMER/);assert.ok(stuck.destroyed);
});
