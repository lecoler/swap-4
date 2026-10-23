import test from 'node:test';
import { failureDetails } from '../diagnostics';
import assert from 'node:assert/strict';
import { candidateRpc, rpcSignal } from '../rpc';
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

test('HTTP 429 with JSON-RPC body keeps Retry-After, retries identical block and override, recovers without probes',async t=>{
  let now=100000;t.mock.method(Date,'now',()=>now);
  const calls:{host:string;params:unknown}[]=[],work=new SharedWork(),rpc=candidateRpc(56,urls,work);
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
  now++;limited=false;await query();assert.equal(calls.at(-1)?.host,'a.example.test');
});

test('all nodes limited fail promptly; later requests do not repeat cooling nodes',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'60'}});});
  const rpc=candidateRpc(56,urls,new SharedWork());
  await assert.rejects(rpc.request({method:'eth_chainId'}));assert.equal(calls,2);
  await assert.rejects(rpc.request({method:'eth_chainId'}),/RPC_NODES_UNAVAILABLE/);assert.equal(calls,2);
});

test('an unauthorized endpoint cannot fail the request while another node works',async t=>{
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    const h=host(input);calls.push(h);return h==='a.example.test'?new Response('',{status:401}):success();
  });
  const rpc=candidateRpc(56,urls,new SharedWork());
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
    limited=rateLimit;healthy=false;calls=0;const rpc=candidateRpc(56,urls,new SharedWork());
    await assert.rejects(rpc.request({method:'eth_chainId'}),error=>{
      const result=failureDetails(error);assert.equal(result.retry,true);assert.equal(result.retryAfterMs,rateLimit?1000:3000);return true;
    });
    assert.equal(calls,2);now+=(rateLimit?1000:3000)-1;
    await assert.rejects(rpc.request({method:'eth_chainId'}));assert.equal(calls,2);
    now++;healthy=true;await rpc.request({method:'eth_chainId'});assert.equal(calls,3);
  }
});

test('execution revert is not retried or counted as an unhealthy node; writes are never sent',async t=>{
  const calls:string[]=[];let revert=true;
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    calls.push(host(input));
    return revert?new Response(JSON.stringify({error:{code:3,message:'execution reverted'}}),{headers:{'content-type':'application/json'}}):success();
  });
  const rpc=candidateRpc(56,urls,new SharedWork());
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
