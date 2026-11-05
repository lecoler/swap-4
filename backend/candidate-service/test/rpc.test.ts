import test from 'node:test';
import { failureDetails } from '../diagnostics';
import assert from 'node:assert/strict';
import { candidateRpc, rpcSignal, closeCandidateRpcs, readyCandidateRpcs } from '../rpc';
import { RPC_PROBE_RESULT, rpcHealthKey, type RpcHealthRecord } from '../rpc-health';
import { SharedWork } from '../work';
const urls='https://a.example.test,https://b.example.test';
const success=()=>new Response(JSON.stringify({jsonrpc:'2.0',id:1,result:'0x38'}),{headers:{'content-type':'application/json'}});
const host=(input:RequestInfo|URL)=>new URL(input instanceof Request?input.url:String(input)).hostname;

test('depth and quote clients share least-busy selection, round robin ties and source deduplication',async t=>{
  const work=new SharedWork(),a=candidateRpc(56,urls,work),b=candidateRpc(56,urls,work),calls:string[]=[];
  assert.equal(a,b);let release!:()=>void;
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    const h=host(input);calls.push(h);
    if(calls.length===1)await new Promise<void>(r=>release=r);
    return success();
  });
  const held=a.request({method:'eth_chainId'});await new Promise(r=>setImmediate(r));
  for(let i=0;i<3;i++)await b.request({method:'eth_chainId'});
  assert.deepEqual(calls,['a.example.test','b.example.test','b.example.test','b.example.test']);
  release();await held;calls.length=0;
  // Do not hold the first response again.
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{calls.push(host(input));return success();});
  await Promise.all(Array.from({length:20},()=>work.run('same-pool',()=>a.request({method:'eth_chainId'}))));
  assert.equal(calls.length,1);
});

test('HTTP 429 keeps Retry-After and exact parameters; expiry cannot admit business before recovery probes',async t=>{
  let now=100000;t.mock.method(Date,'now',()=>now);
  const calls:{host:string;params:unknown}[]=[],work=new SharedWork(),rpc=candidateRpc(56,urls,work);
  t.after(()=>closeCandidateRpcs(work));
  let limited=true;
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const h=host(input);calls.push({host:h,params:JSON.parse(String(init?.body)).params});
    if(h==='a.example.test'&&limited)return new Response(JSON.stringify({error:{code:-32000,message:'provider quota'}}),
      {status:429,headers:{'content-type':'application/json','retry-after':new Date(now+60000).toUTCString()}});
    return success();
  });
  const params=[{to:'0x1111111111111111111111111111111111111111',data:'0xab'},'0x123',{}];
  const query=()=>rpc.request({method:'eth_call',params} as never);
  assert.equal(await query(),'0x38');assert.deepEqual(calls.map(r=>r.host),['a.example.test','b.example.test']);
  assert.deepEqual(calls[0].params,calls[1].params);
  now+=59999;await query();assert.equal(calls.at(-1)?.host,'b.example.test');
  now++;limited=false;await query();assert.equal(calls.at(-1)?.host,'b.example.test');
});

test('all nodes limited fail promptly; later requests do not repeat cooling nodes',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'60'}});});
  const work=new SharedWork(),rpc=candidateRpc(56,urls,work);t.after(()=>closeCandidateRpcs(work));
  await assert.rejects(rpc.request({method:'eth_chainId'}));assert.equal(calls,2);
  await assert.rejects(rpc.request({method:'eth_chainId'}),/RPC_NODES_UNAVAILABLE/);assert.equal(calls,2);
});

test('an unauthorized endpoint cannot fail the request while another node works',async t=>{
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    const h=host(input);calls.push(h);return h==='a.example.test'?new Response('',{status:401}):success();
  });
  const work=new SharedWork(),rpc=candidateRpc(56,urls,work);t.after(()=>closeCandidateRpcs(work));
  await rpc.request({method:'eth_chainId'});await rpc.request({method:'eth_chainId'});
  assert.deepEqual(calls,['a.example.test','b.example.test','b.example.test']);
});

test('batch retry waits until the first usable node after 5xx or unequal 429 cooldowns',async t=>{
  let now=100000,calls=0,limited=false,healthy=false;t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    calls++;if(healthy)return success();
    return new Response('',{status:limited?429:503,headers:limited?{'retry-after':host(input)==='a.example.test'?'1':'60'}:{}});
  });
  for(const rateLimit of [false,true]){
    limited=rateLimit;healthy=false;calls=0;const work=new SharedWork(),rpc=candidateRpc(56,urls,work);t.after(()=>closeCandidateRpcs(work));
    await assert.rejects(rpc.request({method:'eth_chainId'}),error=>{
      const result=failureDetails(error);assert.equal(result.retry,true);assert.equal(result.retryAfterMs,rateLimit?1000:3000);return true;
    });
    assert.equal(calls,2);now+=(rateLimit?1000:3000)-1;
    await assert.rejects(rpc.request({method:'eth_chainId'}));assert.equal(calls,2);
    now++;healthy=true;
    if(rateLimit){await assert.rejects(rpc.request({method:'eth_chainId'}));assert.equal(calls,2);}
    else{await rpc.request({method:'eth_chainId'});assert.equal(calls,3);}
  }
});

test('execution revert is not retried or counted as an unhealthy node; writes are never sent',async t=>{
  const calls:string[]=[];let revert=true;
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    calls.push(host(input));
    return revert?new Response(JSON.stringify({error:{code:3,message:'execution reverted'}}),{headers:{'content-type':'application/json'}}):success();
  });
  const work=new SharedWork(),rpc=candidateRpc(56,urls,work);t.after(()=>closeCandidateRpcs(work));
  await assert.rejects(rpc.request({method:'eth_call',params:[{},'latest']} as never));assert.equal(calls.length,1);
  revert=false;await rpc.request({method:'eth_chainId'});await rpc.request({method:'eth_chainId'});
  assert.deepEqual(calls,['a.example.test','b.example.test','a.example.test']);
  await assert.rejects(rpc.request({method:'eth_sendRawTransaction',params:['0xab']} as never),/READ_ONLY/);
  assert.equal(calls.length,3);
});

test('one total deadline covers fallback attempts',async t=>{
  let now=100000,calls=0;t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async()=>{calls++;now+=15001;return new Response('',{status:503});});
  const rpc=candidateRpc(56,urls,new SharedWork());
  await assert.rejects(rpc.request({method:'eth_chainId'}),/RPC_DEADLINE_EXCEEDED/);assert.equal(calls,1);
});

test('unsupported override node is skipped only for override calls',async t=>{
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const h=host(input),params=JSON.parse(String(init?.body)).params;calls.push(h);
    if(h==='a.example.test'&&params?.length===3)return new Response(JSON.stringify({error:{code:-32602,message:'too many arguments, want at most 2'}}),
      {headers:{'content-type':'application/json'}});
    return success();
  });
  const rpc=candidateRpc(56,urls,new SharedWork());
  const query=()=>rpc.request({method:'eth_call',params:[{},'latest',{}]} as never);
  await query();await query();await rpc.request({method:'eth_chainId'});
  assert.deepEqual(calls,['a.example.test','b.example.test','b.example.test','a.example.test']);
});

test('cancel removes queued work without sending it or retrying another node',async t=>{
  const work=new SharedWork(()=>({concurrent:1,background:1,queued:10}));
  const rpc=candidateRpc(56,'https://a.example.test',work);let release!:()=>void,calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;await new Promise<void>(r=>release=r);return success();});
  const first=rpc.request({method:'eth_chainId'});await new Promise(r=>setImmediate(r));
  const controller=new AbortController();
  const second=rpcSignal.run(controller.signal,()=>rpc.request({method:'eth_chainId'}));
  const cancelled=assert.rejects(second);controller.abort();await cancelled;
  release();await first;assert.equal(calls,1);
});

test('paused endpoint is restored before traffic, never selected at expiry, and returns after two actual probes',async t=>{
  let now=100000;t.mock.method(Date,'now',()=>now);t.mock.timers.enable({apis:['setTimeout']});
  const advance=async(ms:number)=>{now+=ms;t.mock.timers.tick(ms);await new Promise(r=>setImmediate(r));};
  const work=new SharedWork(),calls:{host:string;method:string}[]=[],writes:(RpcHealthRecord|undefined)[]=[];
  const store={loadRpcHealth:async(keys:string[])=>keys.map(key=>key===rpcHealthKey(56,'https://a.example.test')?
    {version:1 as const,until:101000,failures:4,step:2,kind:'access' as const}:undefined),
    saveRpcHealth:async(_:string,v:RpcHealthRecord|undefined)=>{writes.push(v);}};
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const h=host(input),a=JSON.parse(String(init?.body));calls.push({host:h,method:a.method});
    const result=a.method==='eth_chainId'?'0x38':a.method==='eth_getBlockByNumber'?{number:'0x'+now.toString(16),timestamp:'0x'+Math.floor(now/1000).toString(16)}:RPC_PROBE_RESULT;
    return new Response(JSON.stringify({jsonrpc:'2.0',id:a.id,result}),{headers:{'content-type':'application/json'}});
  });
  const rpc=candidateRpc(56,urls,work,store);t.after(()=>closeCandidateRpcs(work));await readyCandidateRpcs(work);
  await rpc.request({method:'eth_chainId'});assert.deepEqual(calls,[{host:'b.example.test',method:'eth_chainId'}]);
  await advance(1000);assert.equal(calls.filter(c=>c.host==='a.example.test').length,3);
  await rpc.request({method:'eth_chainId'});assert.equal(calls.at(-1)?.host,'b.example.test');
  await advance(30000);assert.equal(calls.filter(c=>c.host==='a.example.test').length,6);
  for(let i=0;i<6;i++)await rpc.request({method:'eth_chainId'});
  await new Promise(r=>setImmediate(r));assert.equal(writes.at(-1),undefined);
  assert.equal(calls.filter(c=>c.host==='a.example.test'&&c.method==='eth_chainId').length,5);
});

test('queued work checks newly isolated node before sending and transfers unchanged to a healthy node',async t=>{
  const work=new SharedWork(()=>({concurrent:1,background:1,queued:20}));
  const rpc=candidateRpc(56,urls,work);t.after(()=>closeCandidateRpcs(work));
  let fail!:()=>void,release!:()=>void;const sent:{host:string;params:unknown}[]=[];
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const h=host(input),body=JSON.parse(String(init?.body));sent.push({host:h,params:body.params});
    if(h==='a.example.test'){await new Promise<void>(r=>fail=r);return new Response('',{status:403});}
    if(sent.filter(c=>c.host==='b.example.test').length===1)await new Promise<void>(r=>release=r);
    return success();
  });
  const params=[{to:'0x1111111111111111111111111111111111111111'},'0x123',{}];
  const query=()=>rpc.request({method:'eth_call',params} as never);
  const a=query(),b=query();await new Promise(r=>setImmediate(r));const queued=query();
  await new Promise(r=>setImmediate(r));assert.equal(sent.length,2);
  fail();await new Promise(r=>setImmediate(r));release();await Promise.all([a,b,queued]);
  assert.equal(sent.filter(c=>c.host==='a.example.test').length,1);
  assert.ok(sent.every(c=>JSON.stringify(c.params)===JSON.stringify(params)));
});
