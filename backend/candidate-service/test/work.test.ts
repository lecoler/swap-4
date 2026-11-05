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
 await assert.rejects(work.quota('rpc:56:0',Date.now()+1000,async()=>{throw Error('call failed',{cause:Error('transport',{cause:{status:429,headers:new Headers({'retry-after':'60'})}})});}));
 await assert.rejects(work.quota('rpc:56:0',Date.now()+1000,async()=>{calls++;return 1;}),/COOLDOWN/);assert.equal(calls,1);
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

test('RPC queued duplicate work is registered once, expires in queue and enforces capacity',async()=>{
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

test('40 distinct source queries start immediately, duplicates share work and 429 only stops new calls',async t=>{
 let now=100000;t.mock.method(Date,'now',()=>now);
 const reports:string[]=[],work=new SharedWork(undefined,code=>reports.push(code));
 for(const scope of ['geckoterminal','pancake']){
   const held:(()=>void)[]=[],started:number[]=[];
   const query=(i:number)=>work.run(`${scope}:${i}`,()=>work.quota(scope,Date.now()+5000,async signal=>{
     started.push(i);await new Promise<void>(r=>held.push(r));assert.equal(signal.aborted,false);
     if(i===0)throw Object.assign(Error('UPSTREAM_HTTP_429'),{status:429,retryAfter:'60'});
     return i;
   }));
   const jobs=Array.from({length:40},(_,i)=>[query(i),query(i)]).flat();
   const results=Promise.allSettled(jobs);
   await new Promise<void>(r=>setImmediate(r));
   assert.equal(started.length,40);assert.equal(held.length,40);
   held[0]();await new Promise<void>(r=>setImmediate(r));
   await assert.rejects(query(40),/COOLDOWN/);assert.equal(started.length,40);
   held.slice(1).forEach(f=>f());
   const done=await results;
   assert.equal(done.filter(r=>r.status==='fulfilled').length,78);
   assert.equal(done.filter(r=>r.status==='rejected').length,2);
   assert.deepEqual(reports.splice(0),[`UPSTREAM_HTTP_ERROR:${scope}:429`]);
   work.rateLimited(scope,'1'); // Neither a shorter cooldown nor late successes erase the 60 seconds.
   now+=59999;await assert.rejects(query(41),/COOLDOWN/);
   now++;assert.equal(await work.quota(scope,now+1000,async()=>42),42);
   assert.equal(started.length,40); // No automatic retry after recovery.
 }
});

test('other upstream failures cool down for 3 seconds and log original HTTP status without error contents',async t=>{
 let now=100000;t.mock.method(Date,'now',()=>now);
 const reports:string[]=[],work=new SharedWork(undefined,code=>reports.push(code));
 for(const error of [
   Object.assign(Error('TRANSIT_HTTP_ERROR'),{status:502,upstreamStatus:500}),
   Object.assign(Error('UPSTREAM_HTTP_403'),{status:403}),
   Error('connection failed: PRIVATE_URL_AND_BODY'),
 ]){
   await assert.rejects(work.quota('transit',now+1000,async()=>{throw error;}));
   assert.equal(await work.quota('other',now+1000,async()=>42),42);
   now+=2999;await assert.rejects(work.quota('transit',now+1000,async()=>0),/COOLDOWN/);
   now++;assert.equal(await work.quota('transit',now+1000,async()=>42),42);
 }
 assert.deepEqual(reports,['UPSTREAM_HTTP_ERROR:transit:500','UPSTREAM_HTTP_ERROR:transit:403','UPSTREAM_REQUEST_FAILED:transit']);
 // Transit legacy errors carry a normalized retry delay; v2 uses the actual header (missing -> 5s).
 await assert.rejects(work.quota('transit',now+1000,async()=>{
   throw Object.assign(Error('TRANSIT_RATE_LIMITED'),{status:429,upstreamStatus:429,retryAfter:'1'});
 }));
 now+=4999;await assert.rejects(work.quota('transit',now+1000,async()=>0),/COOLDOWN/);
 now++;assert.equal(await work.quota('transit',now+1000,async()=>42),42);
});

test('source timeout aborts the active HTTP call once and enters cooldown without retry',async()=>{
 const reports:string[]=[],work=new SharedWork(undefined,code=>reports.push(code));
 let started=0,aborted=0;
 await assert.rejects(work.quota('provider',Date.now()+30,signal=>new Promise((_,reject)=>{
   started++;signal.addEventListener('abort',()=>{aborted++;reject(Error('AbortError'));},{once:true});
 })),/SOURCE_TIMEOUT/);
 await assert.rejects(work.quota('provider',Date.now()+1000,async()=>{started++;}),/COOLDOWN/);
 assert.equal(started,1);assert.equal(aborted,1);
 assert.deepEqual(reports,['UPSTREAM_REQUEST_TIMEOUT:provider']);
});

test('consecutive 429 recovery backs off 5/10/20/30 seconds, concurrent late success cannot reset it',async t=>{
 let now=100000;t.mock.method(Date,'now',()=>now);const work=new SharedWork();
 let release!:()=>void;
 const old=work.quota('gecko',now+1000,()=>new Promise<void>(r=>release=r));await new Promise<void>(r=>setImmediate(r));
 const fail=()=>work.quota('gecko',now+1000,async()=>{throw Object.assign(Error('limited'),{status:429});});
 await assert.rejects(fail());release();await old;
 for(const wait of [5000,10000,20000,30000]){
   now+=wait-1;await assert.rejects(fail(),/COOLDOWN/);now++;await assert.rejects(fail(),/limited/);
 }
 now+=30000;await work.quota('gecko',now+1000,async()=>42);await assert.rejects(fail());
 now+=4999;await assert.rejects(fail(),/COOLDOWN/);now++;
 assert.equal(await work.quota('gecko',now+1000,async()=>42),42);
 work.rateLimited('blank','  ');now+=4999;await assert.rejects(work.quota('blank',now+1000,async()=>0),/COOLDOWN/);now++;
 assert.equal(await work.quota('blank',now+1000,async()=>42),42);
});

test('Gecko honors the first Retry-After; a short header on consecutive recovery cannot defeat backoff',async t=>{
  let now=100000;
  t.mock.method(Date,'now',()=>now);
  const work=new SharedWork();
  const fail=(header:string)=>work.quota('geckoterminal',now+5000,async()=>{
    throw Object.assign(Error('rate limited'),{status:429,retryAfter:header});
  });
  const ok=()=>work.quota('geckoterminal',now+5000,async()=>42);
  for(const [header,delay] of [['1',1000],['1',10000],['1',20000],['1',30000],['60',60000]] as const){
    await assert.rejects(fail(header),/rate limited/);
    now+=delay-1;await assert.rejects(ok(),/COOLDOWN/);now++;
  }
  assert.equal(await ok(),42);
  await assert.rejects(fail('1'));now+=1000;assert.equal(await ok(),42);
});
