import test from 'node:test';
import assert from 'node:assert/strict';
import { SharedWork,WorkPriority } from '../work';
import { validateRequest } from '../app';
test('coalesced jobs and 429 cooldown do not retry per subscriber',async()=>{
 const work=new SharedWork();let calls=0;
 const run=()=>work.run('pool-pair',async()=>{calls++;await new Promise(r=>setTimeout(r,5));return 42;});
 assert.deepEqual(await Promise.all([run(),run(),run()]),[42,42,42]);assert.equal(calls,1);
 await assert.rejects(work.quota('provider',Date.now()+1000,async()=>{throw Object.assign(Error('429'),{status:429,retryAfter:'60'});}));
 await assert.rejects(work.quota('provider',Date.now()+1000,async()=>{calls++;return 1;}),/COOLDOWN/);assert.equal(calls,1);
 await assert.rejects(work.quota('rpc',Date.now()+1000,async()=>{throw Error('call failed',{cause:Error('transport',{cause:{status:429,headers:new Headers({'retry-after':'60'})}})});}));
 await assert.rejects(work.quota('rpc',Date.now()+1000,async()=>{calls++;return 1;}),/COOLDOWN/);assert.equal(calls,1);
});
test('request validation rejects malformed budgets and PGP',()=>{
 assert.throws(()=>validateRequest({version:1,chainId:860621}));assert.throws(()=>validateRequest({version:1,chainId:56,amount:'-1'}));
});

test('rate limit cooldown honors HTTP-date and missing Retry-After without blocking other scopes',async t=>{
 let now=100000;t.mock.method(Date,'now',()=>now);
 const work=new SharedWork();let calls=0;
 const run=(scope:string)=>work.quota(scope,Date.now()+1000,async()=>++calls);
 work.rateLimited('date',new Date(now+4000).toUTCString());work.rateLimited('default');
 assert.equal(await run('other'),1);
 now+=3999;await assert.rejects(run('date'),/COOLDOWN/);
 now++;assert.equal(await run('date'),2);
 now+=999;await assert.rejects(run('default'),/COOLDOWN/);
 now++;assert.equal(await run('default'),3);
});

test('queued duplicate work is registered once, expires in queue and enforces capacity',async()=>{
 const work=new SharedWork(()=>({concurrent:1,background:1,queued:1}));
 let release!:()=>void,calls=0;
 const first=work.quota('one',Date.now()+1000,()=>new Promise<void>(r=>release=r));
 await new Promise<void>(r=>setImmediate(r));
 const run=()=>work.run('shared',()=>work.quota('one',Date.now()+30,async()=>++calls));
 const a=run(),b=run();
 const expired=assert.rejects(a,/SOURCE_TIMEOUT/),also=assert.rejects(b,/SOURCE_TIMEOUT/);
 await new Promise<void>(r=>setImmediate(r));
 await assert.rejects(work.quota('one',Date.now()+1000,async()=>0),/QUEUE_FULL/);
 await Promise.all([expired,also]);assert.equal(calls,0);
 release();await first;
 assert.equal(await work.quota('one',Date.now()+1000,async()=>++calls),1);
});

test('RPC reserves first-result capacity and promotes a queued task without duplicating it',async()=>{
 const work=new SharedWork(),held:(()=>void)[]=[],started:string[]=[];
 const task=(name:string,priority=new WorkPriority())=>work.quota('rpc:56:0',Date.now()+1000,async()=>{
   started.push(name);await new Promise<void>(r=>held.push(r));return name;
 },priority);
 const background=[task('a'),task('b'),task('c')],priority=new WorkPriority(),queued=task('promoted',priority);
 await new Promise<void>(r=>setImmediate(r));assert.deepEqual(started,['a','b','c']);
 priority.promote();await new Promise<void>(r=>setImmediate(r));
 assert.deepEqual(started,['a','b','c','promoted']);
 held.forEach(f=>f());await Promise.all([...background,queued]);
});

test('provider tasks run concurrently but a shared cooldown rejects queued tasks',async()=>{
 const work=new SharedWork(),held:(()=>void)[]=[],started:number[]=[];
 const jobs=Array.from({length:6},(_,i)=>work.quota('geckoterminal',Date.now()+1000,async()=>{
   started.push(i);await new Promise<void>(r=>held.push(r));return i;
 }));
 const results=Promise.allSettled(jobs);
 await new Promise<void>(r=>setImmediate(r));assert.deepEqual(started,[0,1]);
 work.rateLimited('geckoterminal','60');work.rateLimited('geckoterminal','1');
 held.forEach(f=>f());
 const done=await results;
 assert.equal(done.filter(r=>r.status==='fulfilled').length,2);
 assert.equal(done.filter(r=>r.status==='rejected'&&/COOLDOWN/.test(String(r.reason))).length,4);
});
