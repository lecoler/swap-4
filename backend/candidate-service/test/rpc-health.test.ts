import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import { RpcNodeHealth, rpcHealthKey, checkRpcRecovery, RPC_PROBE_RESULT, rpcFailure, type RpcHealthRecord } from '../rpc-health';
const flush=()=>new Promise<void>(r=>setImmediate(r));
function clock(t:TestContext){
  let now=100000;t.mock.method(Date,'now',()=>now);t.mock.timers.enable({apis:['setTimeout']});
  return async(ms:number)=>{now+=ms;t.mock.timers.tick(ms);await flush();};
}
const fault={retry:true};
function health(t:TestContext,probe:(signal:AbortSignal,previous?:bigint)=>Promise<bigint>=async()=>1n){
  const events:{code:string;reason?:string;cooldown?:number}[]=[],saved:(RpcHealthRecord|undefined)[]=[];
  const h=new RpcNodeHealth(rpcHealthKey(56,'https://node.test/private-key'),56,1,probe,
    (code,d)=>events.push({code,reason:d?.reason,cooldown:d?.cooldownMs}),
    {loadRpcHealth:async()=>[],saveRpcHealth:async(_,v)=>{saved.push(v);}});
  t.after(()=>h.close());return {h,events,saved};
}
test('three independent network failures isolate; parallel stale outcomes cannot change the new generation',async t=>{
  const advance=clock(t),{h,events}=health(t);const old=h.epoch;
  h.failed(fault,old);h.failed(fault,old);h.success(old);
  assert.equal(h.mode,'cooldown');await advance(2999);assert.equal(h.available(0),false);
  await advance(1);h.failed(fault,h.epoch);await advance(3000);h.failed(fault,h.epoch);
  assert.equal(h.mode,'isolated');assert.equal(h.until-Date.now(),30000);assert.equal(h.available(0),false);
  assert.equal(events.filter(e=>e.code==='RPC_NODE_ISOLATED').length,1);
});
test('403 isolates immediately; only one background check runs, fails with increasing backoff capped at 30 minutes',async t=>{
  const advance=clock(t);let calls=0;
  const {h}=health(t,async()=>{calls++;throw Object.assign(Error('paused'),{status:403});});
  h.failed({retry:true,unavailable:true},h.epoch);assert.equal(h.until-Date.now(),300000);
  await advance(299999);assert.equal(calls,0);await advance(1);assert.equal(calls,1);assert.equal(h.until-Date.now(),900000);
  await advance(900000);assert.equal(calls,2);assert.equal(h.until-Date.now(),1800000);
  await advance(1800000);assert.equal(calls,3);assert.equal(h.until-Date.now(),1800000);
  assert.equal(h.available(0),false);
});
test('healthy nodes never probe; two valid checks then three serial successes restore load balancing',async t=>{
  const advance=clock(t);let probes=0;const previous:(bigint|undefined)[]=[];
  const {h,saved}=health(t,async(_,p)=>{previous.push(p);return BigInt(++probes);});
  await advance(3600000);assert.equal(probes,0);
  h.failed({retry:true,unavailable:true},h.epoch);await advance(300000);
  assert.equal(h.mode,'isolated');assert.equal(probes,1);assert.equal(h.available(0),false);
  await advance(30000);assert.equal(h.mode,'probation');assert.deepEqual(previous,[undefined,1n]);
  assert.equal(h.available(0),true);assert.equal(h.available(1),false);
  h.success(h.epoch);h.success(h.epoch);assert.equal(h.mode,'probation');h.success(h.epoch);
  assert.equal(h.mode,'healthy');assert.equal(h.available(4),true);await flush();assert.equal(saved.at(-1),undefined);
  h.failed(fault,h.epoch);await advance(3000);h.failed(fault,h.epoch);await advance(3000);h.failed(fault,h.epoch);
  assert.equal(h.until-Date.now(),30000); // A previous access failure must not contaminate a new incident.
});
test('failed probation reopens isolation; 429 fallback escalates and Retry-After is a minimum wait',async t=>{
  const advance=clock(t);let limited=true;
  const {h}=health(t,async()=>{if(limited)throw Object.assign(Error('limited'),{status:429});return BigInt(Date.now());});
  h.failed({retry:true,limited:true},h.epoch);assert.equal(h.until-Date.now(),5000);
  await advance(5000);assert.equal(h.until-Date.now(),10000);
  await advance(10000);assert.equal(h.until-Date.now(),20000);
  limited=false;await advance(20000);await advance(30000);assert.equal(h.mode,'probation');
  h.failed({retry:true,limited:true,retryAfter:'120'},h.epoch);assert.equal(h.mode,'isolated');assert.equal(h.until-Date.now(),120000);
});

test('persistent 429 reaches a bounded half-hour cadence and never violates a longer provider delay',async t=>{
  const advance=clock(t),{h}=health(t,async()=>{throw Object.assign(Error('limited'),{status:429,retryAfter:'1'});});
  h.failed({retry:true,limited:true},h.epoch);
  for(let i=0;i<12;i++){const delay=h.until-Date.now();assert.ok(delay<=1800000);await advance(delay);}
  assert.equal(h.until-Date.now(),1800000);
  h.failed({retry:true,limited:true,retryAfter:'7200'},h.epoch);assert.equal(h.until-Date.now(),7200000);
});
test('restart restores an expired isolation as probe-only, not healthy; keys hide credentials and separate chains',async t=>{
  const advance=clock(t);let calls=0;
  const {h}=health(t,async()=>{calls++;return 1n;});
  h.restore({version:1,until:1,failures:3,step:2,kind:'access'});
  assert.equal(h.available(0),false);await advance(1);assert.equal(calls,1);assert.equal(h.available(0),false);
  assert.doesNotMatch(h.key,/private-key|node.test|https/);
  assert.notEqual(rpcHealthKey(1,'https://a.test'),rpcHealthKey(56,'https://a.test'));
  assert.notEqual(rpcHealthKey(56,'https://a.test/key1'),rpcHealthKey(56,'https://a.test/key2'));
});
test('probe timeout and shutdown abort probes without allowing a late success to restore traffic',async t=>{
  const advance=clock(t);let calls=0;
  const {h}=health(t,signal=>new Promise((_,reject)=>{calls++;signal.addEventListener('abort',()=>reject(signal.reason),{once:true});}));
  h.failed({retry:true,limited:true},h.epoch);await advance(5000);assert.equal(calls,1);
  await advance(3000);assert.equal(h.mode,'isolated');assert.equal(h.until-Date.now(),60000);
  await advance(60000);assert.equal(calls,2);await h.close();await advance(3600000);assert.equal(calls,2);
});
test('recovery checks actual chain, fresh advancing block and real override result',async()=>{
  let chain='0x38',number='0x10',timestamp='0x'+Math.floor(Date.now()/1000).toString(16),result=RPC_PROBE_RESULT;
  const methods:string[]=[];
  const query=async(a:{method:string})=>{methods.push(a.method);return a.method==='eth_chainId'?chain:a.method==='eth_getBlockByNumber'?{number,timestamp}:result;};
  assert.equal(await checkRpcRecovery(56,query),16n);
  assert.deepEqual(methods,['eth_chainId','eth_getBlockByNumber','eth_call']);
  await assert.rejects(checkRpcRecovery(56,query,16n),/STALE_BLOCK/);
  number='0x11';assert.equal(await checkRpcRecovery(56,query,16n),17n);
  chain='0x1';await assert.rejects(checkRpcRecovery(56,query),/WRONG_CHAIN/);chain='0x38';
  result='0x';await assert.rejects(checkRpcRecovery(56,query),/OVERRIDE_FAILED/);result=RPC_PROBE_RESULT;
  timestamp='0x1';await assert.rejects(checkRpcRecovery(56,query),/STALE_BLOCK/);
});

test('provider suspension is isolated but contract reverts and invalid calls do not mark a node unhealthy',()=>{
  assert.deepEqual(rpcFailure({code:-32000,message:'Project has been suspended'},false),{retry:true,unavailable:true});
  assert.deepEqual(rpcFailure({code:-32602,message:'invalid params'},false),{retry:false});
  assert.deepEqual(rpcFailure({code:3,message:'execution reverted: account suspended'},false),{retry:false});
});

test('Redis writes do not gate failover, keep order and surface failure without losing in-memory isolation',async t=>{
  const advance=clock(t);let release!:()=>void;const writes:(RpcHealthRecord|undefined)[]=[],logs:string[]=[];
  const h=new RpcNodeHealth('candidate:rpc-health:test',56,1,async()=>BigInt(Date.now()),code=>logs.push(code),
    {loadRpcHealth:async()=>[],saveRpcHealth:async(_,v)=>{writes.push(v);if(writes.length===1)await new Promise<void>(r=>release=r);}});
  t.after(()=>h.close());h.failed({retry:true,unavailable:true},h.epoch);await flush();
  assert.equal(h.available(0),false);assert.equal(writes.length,1);
  await advance(300000);await advance(30000);h.success(h.epoch);h.success(h.epoch);h.success(h.epoch);
  assert.equal(h.mode,'healthy');assert.equal(writes.length,1);release();await flush();assert.equal(writes.at(-1),undefined);
  const failed=new RpcNodeHealth('candidate:rpc-health:failed',56,2,async()=>1n,code=>logs.push(code),
    {loadRpcHealth:async()=>[],saveRpcHealth:async()=>{throw Error('not printed');}});
  failed.failed({retry:true,unavailable:true},failed.epoch);await flush();assert.equal(failed.available(0),false);
  assert.ok(logs.includes('RPC_HEALTH_STORE_FAILED'));await failed.close();
});
