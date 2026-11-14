// Isolated, read-only production-data benchmark. Run from the release directory
// with Node --experimental-vm-modules. Only the requested bundle is evaluated;
// the application bootstrap is excluded. No SQL writes, no service restart.
// --bundle-dir=/absolute/dist --output=/tmp/result.json [--tokens=0x...,0x...]
// --request-file=/path/request.json preserves fixed markets/context; --repeats=1
// --quote-server also runs the production quote/probe pipeline in isolation.

import vm from 'node:vm';
import {ServerResponse} from 'node:http';
import {Socket} from 'node:net';
import {spawn} from 'node:child_process';
import {readFile,writeFile,realpath} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {AsyncLocalStorage} from 'node:async_hooks';
import {channel} from 'node:diagnostics_channel';
import {randomUUID,createHash} from 'node:crypto';
const ctx=new AsyncLocalStorage(),traces=[];
const ms=n=>Math.round(n*10)/10;
const safeError=e=>/^[A-Z][A-Z_0-9:.-]{1,90}$/.test(e?.message??'')?e.message:e?.name??'Error';
// Only timings/statuses are retained: never persist a request URL, headers,
// socket address or configuration. These hooks do not change HTTP behavior.
function observeRpcHttp(){
 const requests=new WeakMap(),sockets=new WeakMap(),listeners=[];let nextSocket=0;
 const subscribe=(name,fn)=>{const c=channel(name);c.subscribe(fn);listeners.push(()=>c.unsubscribe(fn));};
 subscribe('undici:request:create',({request})=>{
  const rpc=ctx.getStore()?.rpc;if(!rpc)return;
  const row={createdMs:ms(performance.now()-rpc.start)};(rpc.http??=[]).push(row);requests.set(request,{rpc,row});
 });
 for(const [name,field] of [['undici:client:sendHeaders','sendHeadersMs'],['undici:request:bodySent','bodySentMs'],
   ['undici:request:headers','headersMs'],['undici:request:trailers','bodyDoneMs']]){
  subscribe(name,({request,response,socket})=>{
   const found=requests.get(request);if(!found)return;
   found.row[field]=ms(performance.now()-found.rpc.start);
   if(response)found.row.status=response.statusCode;
   if(socket){
    if(!sockets.has(socket))sockets.set(socket,++nextSocket);found.row.socket=sockets.get(socket);
   }
  });
 }
 return ()=>listeners.forEach(stop=>stop());
}
function timed(kind,info,fn,done){
 const parent=ctx.getStore();if(!parent)return fn();
 const t=parent.trace,row={id:++t.serial,parent:parent.id,kind,t:ms(performance.now()-t.start),...info};
 t.spans.push(row);
 const end=(v,error)=>{row.end=ms(performance.now()-t.start);row.ms=ms(row.end-row.t);if(error)row.error=safeError(error);else if(done)Object.assign(row,done(v));};
 try{const result=ctx.run({trace:t,id:row.id},()=>fn(row));
  if(result?.then){void result.then(v=>{end(v);},e=>{end(undefined,e);});return result;}
  end(result);return result;
 }catch(e){end(undefined,e);throw e;}
}
function wrap(obj,name,kind,info=()=>({}),done){
 const original=obj[name];
 obj[name]=function(...args){return timed(kind,info.call(this,args),()=>original.apply(this,args),done);};
}
const option=(name,fallback)=>process.argv.find(arg=>arg.startsWith('--'+name+'='))?.slice(name.length+3)??fallback;
async function main(){
 const release=await realpath(option('bundle-dir','/opt/muskswap-candidate/current/dist')),file=release+'/server.mjs';
 const source=await readFile(file,'utf8'),stop=source.lastIndexOf('var mysql = process.env.CANDIDATE_MYSQL_URL;');
 if(stop<0)throw Error('BUNDLE_BOOTSTRAP_NOT_FOUND');
 const isolatedStorage=process.argv.includes('--storage-isolated');
 const addition=(isolatedStorage?'\nCANDIDATE_CACHE_REVISION='+JSON.stringify('candidate:benchmark:'+randomUUID())+';':'')+
 '\nexport {CandidateService,PoolState,candidateRpc,candidateChain,MysqlRedisPoolStore,MemoryPoolStore,SharedWork,ComputePool,candidateSources,candidateTiming,recordId,parseCandidates,stringifyCandidates,candidateApp,CandidateStream,configuredSubgraphs,QuoteService,AggregatorClient,quoteDeployment,closeCandidateRpcs,closeSourceConnections,computeGroups,connectionScope,candidateGroupIdentity,historyLegs};'+
 '\nexport function instrument(hook,capture){const oldScope=connectionScope;connectionScope=(...a)=>{capture(a);return hook("cpu.connectionScope",{hints:a[1].length,known:a[2].length},()=>oldScope(...a),r=>({selected:r.known.length}));};const oldUp=upstreamGroups;upstreamGroups=(...a)=>hook("cpu.upstreamGroups",{routes:a[1].length},()=>oldUp(...a),r=>({groups:r.groups.length}));}';
 const mod=new vm.SourceTextModule(source.slice(0,stop)+addition,{identifier:file,initializeImportMeta(meta){meta.url=pathToFileURL(file).href;}});
 const modules=new Map();
 await mod.link(async name=>{
  if(modules.has(name))return modules.get(name);
  const external=await import(name),keys=Object.keys(external);
  const synthetic=new vm.SyntheticModule(keys,function(){for(const key of keys)this.setExport(key,external[key]);});
  modules.set(name,synthetic);return synthetic;
 });await mod.evaluate();
 const api=mod.namespace;api.instrument(timed,a=>{const t=ctx.getStore()?.trace;if(t)t.scopeTask={input:a[0],hints:a[1],known:a[2]};});
 if(process.argv.includes('--history-replay')){await historyReplay(api,release,source);return;}
 if(process.argv.includes('--storage-synthetic')){await storageSynthetic(api);return;}
 const config=JSON.parse(await readFile('/etc/muskswap-candidate/runtime.json','utf8'));
 process.env.GRAPH_API_KEYS=config.GRAPH_API_KEYS;
 if(config.CANDIDATE_UNISWAP_API_KEY)process.env.CANDIDATE_UNISWAP_API_KEY=config.CANDIDATE_UNISWAP_API_KEY;
 const chain=api.candidateChain(56),timing=api.candidateTiming(56);
 const report=code=>{const p=ctx.getStore();if(p)p.trace.reports.push({t:ms(performance.now()-p.trace.start),code});};
 const store=await api.MysqlRedisPoolStore.connect(config.CANDIDATE_MYSQL_URL,config.CANDIDATE_REDIS_URL,report,config.CANDIDATE_MYSQL_CA);
 if(process.argv.includes('--storage-contract')){
  if(!isolatedStorage||!store.writeRedis||!store.flushCacheFills)throw Error('ISOLATED_CURRENT_STORE_REQUIRED');
  try{await storageContract(api,store);}finally{await store.close();}return;
 }
 // Database queries use the normal store. Diagnostic discoveries and cache
 // writes stay in this process; the deployed service and durable rows are not modified.
 const overlay=new api.MemoryPoolStore();
 store.put=(chainId,rows)=>overlay.put(chainId,rows);
 store.saveCandidates=(key,groups,ttl)=>overlay.saveCandidates(key,groups,ttl);
 const readCandidates=store.candidates.bind(store);
 store.candidates=async key=>(await overlay.candidates(key))??readCandidates(key);
 wrap(store,'adjacent','store.adjacent',a=>({tokens:a[1].length}),r=>({rows:r.length}));
 wrap(store,'byIdentity','store.byIdentity',a=>({pools:a[1].length}),r=>({rows:r.length,fresh:r.filter(x=>x.snapshot&&Date.now()-x.observedAt<timing.depthMs).length}));
 wrap(store,'candidates','cache.redisGroups',()=>({}),r=>({hit:!!r,groups:r?.length??0}));
 wrap(store.db,'execute','db.execute',a=>({query:/candidate_pool_states/.test(a[0])?'states':/candidate_pools/.test(a[0])?'identities':'other'}),r=>({rows:Array.isArray(r[0])?r[0].length:0}));
 const acquire=store.db.getConnection.bind(store.db),instrumented=new WeakSet();
 store.db.getConnection=async()=>{
  const connection=await acquire();if(!instrumented.has(connection)){
   instrumented.add(connection);wrap(connection,'execute','db.execute',a=>({query:/candidate_pool_states/.test(a[0])?'states':/candidate_pools/.test(a[0])?'identities':'other'}),r=>({rows:Array.isArray(r[0])?r[0].length:0}));
  }return connection;
 };
 wrap(store.redis,'mGet','redis.mGet',a=>({keys:a[0].length,type:a[0][0]?.includes(':adj:')?'identity-index':'state'}),r=>{
  const states=r.filter(Boolean).flatMap(v=>{try{const p=JSON.parse(v);return p?.snapshot?[p]:[];}catch{return [];}});
  return {hits:r.filter(Boolean).length,stateRows:states.length,fresh:states.filter(s=>Date.now()-s.observedAt<timing.depthMs).length};
 });
 wrap(api.MemoryPoolStore.prototype,'adjacent','cache.memoryAdjacent',a=>({tokens:a[1].length}),r=>({rows:r.length,fresh:r.filter(x=>x.snapshot&&Date.now()-x.observedAt<timing.depthMs).length}));
 wrap(api.MemoryPoolStore.prototype,'candidates','cache.memoryGroups',()=>({}),r=>({hit:!!r,groups:r?.length??0}));
 const work=new api.SharedWork(undefined,report),quota=work.quota.bind(work);
 work.quota=(scope,deadline,run,priority,options)=>timed(scope.startsWith('rpc:')?'rpc.request':'source.request',{scope,urgent:!!priority?.urgent},row=>
  quota(scope,deadline,signal=>{
   if(row){row.start=ms(performance.now()-ctx.getStore().trace.start);row.queueMs=ms(row.start-row.t);}
   return run(signal);
  },priority,options));
 const rpc=api.candidateRpc(56,config.CANDIDATE_RPC_56,work),state=new api.PoolState(chain,rpc);
 wrap(rpc,'call','rpc.call',([tx])=>({phase:tx.to?.toLowerCase()===chain.deployment.contracts.CandidatePools.toLowerCase()?'depth':tx.stateOverride?'probeQuote':'quote'}));
 wrap(state,'identify','cpu.identify',a=>({hints:a[0].length,known:a[1]?.length??0}),r=>({pools:r.length}));
 wrap(state,'read','state.read',a=>({hints:a[0].length,known:a[1].length,urgent:!!a[2]?.urgent,cachedOnly:!!a[2]?.cachedOnly}),r=>({rows:r.length}));
 wrap(state,'readBatch','state.batch',a=>({pools:a[0].length}),r=>({rows:r.filter(Boolean).length}));
 wrap(state.client,'readPoolsWithIdentity','state.pages',a=>({identities:a[0].length,pools:(a[1]??[]).reduce((s,j)=>s+j.ids.length,0)}));
 wrap(state.client,'call','rpc.contractPage',a=>({method:a[2],cursor:a[2]==='readPoolPage'?a[3].slice(2).map(String):[]}),r=>({snapshots:r?.snapshots?.values?.length??0,identities:r?.identities?.length??0}));
 const computer=new api.ComputePool(2,pathToFileURL(release+'/compute-worker.mjs'),256,undefined,undefined,true);
 const cpuRows=new Map();
 for(const slot of computer.slots){
  const post=slot.worker.postMessage.bind(slot.worker);
  slot.worker.postMessage=(value,...rest)=>{
   const ref=cpuRows.get(value.id);if(ref){ref.row.start=ms(performance.now()-ref.trace.start);ref.row.queueMs=ms(ref.row.start-ref.row.t);}
   return post(value,...rest);
  };
 }
 const compute=computer.compute.bind(computer);
 computer.compute=(key,task,signal)=>timed('compute',{pools:task.candidates.pools.length},row=>{
  const active=ctx.getStore(),prior=computer.jobs.get(`groups:${key}`)??computer.jobs.get(key);
  if(row){row.shared=!!prior;cpuRows.set(prior?.id??computer.serial+1,{row,trace:active.trace});active.trace.groupTask=task;}
  return compute(key,task,signal);
 },r=>({groups:r.length}));
 if(computer.scope){
 const scope=computer.scope.bind(computer);
 computer.scope=(key,task,signal)=>timed('compute.scope',{pools:task.known.length},row=>{
  const active=ctx.getStore();if(row){cpuRows.set(computer.serial+1,{row,trace:active.trace});active.trace.scopeTask=task;}
  return scope(key,task,signal);
 },r=>({pools:r.known.length}));
 }
 if(computer.prepare){
 const prepare=computer.prepare.bind(computer);
 computer.prepare=(key,task,signal)=>timed('compute.prepare',{stage:task.kind,pools:task.known?.length??task.rows?.length??0},row=>{
  const active=ctx.getStore();if(row){cpuRows.set(computer.serial+1,{row,trace:active.trace});if(task.kind==='directory')active.trace.scopeTask=task;}
  return prepare(key,task,signal);
 });
 }
 // Isolated storage validation must not launch production background indexing.
 const background=isolatedStorage?{trigger(){},async close(){}}:await api.configuredSubgraphs(report);
 const sources=(input,c)=>api.candidateSources(input,c,computer).map(s=>({...s,run:(signal,context)=>timed('source.run',{source:s.id},()=>s.run(signal,context),r=>({pools:r.pools.length,routes:r.routes.length,complete:r.complete!==false}))}));
 const service=new api.CandidateService(chain,state,store,work,sources,report,input=>background.trigger(input,chain,state,rows=>service.learnIdentities(rows)),computer);

 const responseTrace=new WeakMap();let currentTrace;
 const quoteServer=process.argv.includes('--quote-server');
 const quotes=quoteServer?new api.QuoteService(service,new api.AggregatorClient(api.quoteDeployment(56),rpc),
   JSON.parse(await readFile(release+'/quote-probe.json','utf8')),undefined,report):undefined;
 const app=api.candidateApp(()=>service,quotes?()=>quotes:undefined,true,report);
 app.addHook('onRequest',async(req,reply)=>{responseTrace.set(reply.raw,currentTrace);responseTrace.set(reply.raw.socket,currentTrace);currentTrace.receivedMs=ms(performance.now()-currentTrace.start);});
 const originalStream=service.stream.bind(service);
 service.stream=(input,send,...rest)=>ctx.run({trace:currentTrace,id:0},()=>originalStream(input,send,...rest));
 if(quotes){const original=quotes.stream.bind(quotes);quotes.stream=(input,send,signal)=>ctx.run({trace:currentTrace,id:0},()=>original(input,send,signal));}
 const send=api.CandidateStream.prototype.send;
 api.CandidateStream.prototype.send=function(event){
  const t=ctx.getStore()?.trace;
  if(t&&event.type==='candidates'&&event.groups.length&&t.readyCandidatesMs===undefined)t.readyCandidatesMs=ms(performance.now()-t.start);
  return timed('stream.send',{groups:event.groups?.length,pools:event.pools?.length},()=>send.call(this,event));
 };
 const push=api.CandidateStream.prototype.push;
 api.CandidateStream.prototype.push=function(value,...args){return timed('stream.push',{bytes:typeof value==='string'?Buffer.byteLength(value):value?.length??0},()=>push.call(this,value,...args));};
 for(const method of ['write','writeHead']){
  const original=ServerResponse.prototype[method];
  ServerResponse.prototype[method]=function(...args){
   const t=responseTrace.get(this);
   if(!t)return original.apply(this,args);
   return ctx.run({trace:t,id:0},()=>timed('http.'+method,{bytes:typeof args[0]==='string'?Buffer.byteLength(args[0]):args[0]?.length??0},()=>original.apply(this,args)));
  };
 }

 for(const method of ['_write','_writev']){
  const original=Socket.prototype[method];
  Socket.prototype[method]=function(...args){
   const t=responseTrace.get(this);if(!t)return original.apply(this,args);
   return ctx.run({trace:t,id:0},()=>timed('socket.'+method,{},()=>original.apply(this,args)));
  };
 }
 const address=await app.listen({host:'127.0.0.1',port:0});
 const zero='0x0000000000000000000000000000000000000000',recipient='0x1111111111111111111111111111111111111111';
 const boundary={enabled:false,internalMarket:false,tokenIn:zero,tokenOut:zero,adapter:zero,data:'0x',pool:{protocol:0,source:zero,reader:zero,sourceIndex:0n,pool:zero,key:{currency0:zero,currency1:zero,hooks:zero,fee:0,tickSpacing:0}}};
 const requestFile=option('request-file'),prepared=requestFile?api.parseCandidates(await readFile(requestFile,'utf8')):undefined;
 if(prepared&&prepared.chainId!==56)throw Error('BENCHMARK_CHAIN_UNSUPPORTED');
 const repeats=Number(option('repeats','2'));
 if(!Number.isInteger(repeats)||repeats<1||repeats>3)throw Error('INVALID_REPEATS');
 const tokens=prepared?[prepared.tokenOut]:option('tokens','0x46f2564e0fa8248d15125e7e54173cfbdef91be7,0xd89b7dd376e671c124352267516bef1c2cc231a3,0xaa242a47f4cc074e59cbc7d65309b1f21202aaa3,0xc12efb9e4a1a753e7f6523482c569793c2271dbb,0x904567252d8f48555b7447c67dca23f0372e16be').split(',');
 const decimals={};for(const token of tokens){try{decimals[token]=Number(BigInt((await rpc.call({to:token,data:'0x313ce567',batch:false})).data));}catch{throw Error('TOKEN_DECIMALS_FAILED');}}
 console.log(JSON.stringify({setup:true,release,timing,decimals}));
 try{
 for(const token of tokens)for(let repeat=0;repeat<repeats;repeat++){
  const trace={token,repeat,start:performance.now(),serial:0,spans:[],events:[],reports:[]};traces.push(trace);
  const lag=monitorEventLoopDelay({resolution:10});lag.enable();const cpu=process.cpuUsage();
  const input=prepared?{...prepared,requestId:'phase-audit-'+Date.now()}:{version:1,requestId:'phase-audit-'+Date.now(),chainId:56,tokenIn:'0x55d398326f99059ff775485246999027b3197955',tokenOut:token,amount:'10000000000000000000',exactOutput:false,maxHops:4,first:boundary,last:boundary,knownPools:[],children:[],tokenDecimals:{'0x55d398326f99059ff775485246999027b3197955':18,[token]:decimals[token]},context:{recipient,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};

  currentTrace=trace;
  if(quoteServer&&!prepared)input.account=recipient;
  

  const client=spawn(process.execPath,['--input-type=module','-e',"\nconst input=JSON.parse(await new Promise(resolve=>{let s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>resolve(s));}));\nconst start=performance.now(),ms=n=>Math.round(n*10)/10,result={events:[]};\nconst response=await fetch(input.url,{method:'POST',headers:{'content-type':'application/json',accept:'application/vnd.muskswap.candidates.v2+ndjson'},body:input.body,signal:AbortSignal.timeout(40000)});\nresult.headersMs=ms(performance.now()-start);result.status=response.status;const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';\nfor(;;){const{value,done}=await reader.read();if(done)break;if(result.firstByteMs===undefined)result.firstByteMs=ms(performance.now()-start);buffer+=decoder.decode(value,{stream:true});let i;while((i=buffer.indexOf('\\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!line)continue;const e=JSON.parse(line),at=ms(performance.now()-start);result.events.push({t:at,type:e.type,groups:e.groups?.length,pools:e.pools?.length,states:e.states?.length,complete:e.complete});if(e.type==='candidates'&&e.groups.length&&result.firstCandidateMs===undefined)result.firstCandidateMs=at;if(e.type==='quote'){result.firstQuoteMs??=at;result.quote=e.quote;result.routeId=e.routeId;}if(e.type==='end')result.end=e;}}\nresult.clientTotalMs=ms(performance.now()-start);console.log(JSON.stringify(result));"],{env:{},stdio:['pipe','pipe','pipe']});
  client.stdin.end(JSON.stringify({url:address+(quoteServer?'/v3/quote':'/internal/benchmark/candidates'),body:api.stringifyCandidates(input)}));
  let output='';client.stdout.on('data',c=>output+=c);
  await new Promise((resolve,reject)=>{client.on('error',()=>reject(Error('CLIENT_FAILED')));client.on('close',code=>code?reject(Error('CLIENT_FAILED')):resolve());});
  Object.assign(trace,JSON.parse(output));
  await service.flush();
  await store.flushCacheFills?.();trace.storage=structuredClone(store.activity());
  trace.totalMs=ms(performance.now()-trace.start);const used=process.cpuUsage(cpu);trace.cpuMs=ms((used.user+used.system)/1000);lag.disable();trace.maxLoopDelayMs=ms(lag.max/1e6);
  // Child-client and server clocks have different origins. Attribute server
  // work only up to its first socket write, clipping unfinished async spans.
  // Async spans overlap; their totals must not be added as a serial waterfall.
  const readyAt=trace.readyCandidatesMs??trace.spans.find(s=>s.kind==='stream.send')?.t;
  const cutoff=trace.spans.find(s=>s.kind.startsWith('socket.')&&s.t>=readyAt)?.t??trace.totalMs;
  const spans=trace.spans.filter(s=>s.t<=cutoff),kinds={};
  for(const s of spans){const duration=Math.max(0,Math.min(s.end??cutoff,cutoff)-s.t),queue=Math.max(0,Math.min(s.start??s.t,cutoff)-s.t);
   const a=kinds[s.kind]??={count:0,totalMs:0,maxMs:0,queueMs:0,maxQueueMs:0};a.count++;a.totalMs=ms(a.totalMs+duration);a.maxMs=ms(Math.max(a.maxMs,duration));a.queueMs=ms(a.queueMs+queue);a.maxQueueMs=ms(Math.max(a.maxQueueMs,queue));}
  trace.beforeFirst=kinds;
  console.log(JSON.stringify(isolatedStorage?{token,repeat,firstQuoteMs:trace.firstQuoteMs,totalMs:trace.clientTotalMs,end:trace.end}:
    {token,repeat,firstCandidateMs:trace.firstCandidateMs,totalMs:trace.totalMs,cpuMs:trace.cpuMs,maxLoopDelayMs:trace.maxLoopDelayMs,beforeFirst:kinds,readyCandidatesMs:trace.readyCandidatesMs,firstWriteMs:trace.spans.find(s=>s.kind==='http.write')?.t,socketWrite:trace.spans.find(s=>s.kind.startsWith('socket.')),receivedMs:trace.receivedMs,events:trace.events,reports:trace.reports,cpuSamples:trace.cpuSamples}));
  await writeFile(option('output','/tmp/muskswap-ei-benchmark.json'),api.stringifyCandidates({at:new Date().toISOString(),release,timing,isolatedStorage,decimals,traces}));
 }
 }finally{await app.close();await background.close();await computer.close();await store.close();await api.closeCandidateRpcs(work);api.closeSourceConnections();}
}
// A few real Redis commands under a random five-second test namespace. SQL is
// replaced with a fixed fixture; no production records or service are changed.
async function storageContract(api,store){
 const {default:assert}=await import('node:assert/strict');
 const a='0x0000000000000000000000000000000000000001',b='0x0000000000000000000000000000000000000002';
 const pool={protocol:0,source:a,reader:a,pool:b,sourceIndex:0n,key:{currency0:a,currency1:b,fee:0,hooks:a,tickSpacing:0}};
 const snapshot={state:1,depth:10n,reserve0:10n,reserve1:20n,sqrtPriceX96:0n,tick:0,lpFee:3000,protocolFee:0};
 const original=store.db,checks=[];let queries=0,invalidate=false,stage='STATE';
 store.db={getConnection:async()=>({release(){},execute:async sql=>{
  queries++;
  if(sql.includes('candidate_pool_states'))return [[{pool_id:api.recordId(pool),body:api.stringifyCandidates(snapshot),observed_at:123}]];
  if(invalidate)await store.writeRedis.set(store.indexKey(56,a)+':generation','1',{PX:5000});
  return [[{body:api.stringifyCandidates(pool)}]];
 }})};
 try{
  const stateKey=store.stateKey(56,pool),start=performance.now();
  const row=await store.byIdentity(56,[pool]);assert.equal(row[0].observedAt,123);
  await store.writeRedis.set(stateKey,api.stringifyCandidates({snapshot:{...snapshot,depth:20n},observedAt:456}),{PX:5000});
  await store.flushCacheFills();
  const actual=api.parseCandidates(await store.redis.get(stateKey));assert.equal(actual.observedAt,456);assert.equal(actual.snapshot.depth,20n);
  checks.push({name:'late SQL state cannot overwrite newer Redis observation',passed:true,elapsedMs:ms(performance.now()-start)});
  stage='GENERATION';invalidate=true;assert.equal((await store.adjacent(56,[a])).length,1);await store.flushCacheFills();
  assert.equal(await store.redis.get(store.indexKey(56,a)),null);
  checks.push({name:'late directory fill rejected after generation changes',passed:true});
  stage='TTL';invalidate=false;assert.equal((await store.adjacent(56,[a])).length,1);await store.flushCacheFills();
  assert.equal(api.parseCandidates(await store.redis.get(store.indexKey(56,a))).length,1);
  // Observe expiry with normal GET permission; do not widen the application ACL.
  await new Promise(resolve=>setTimeout(resolve,5100));assert.equal(await store.redis.get(store.indexKey(56,a)),null);
  checks.push({name:'current generation fills complete directory and expires after five seconds',passed:true});
  assert.equal(store.activity().cacheFills.pending,0);assert.equal(store.activity().sharedReads.directory.pending,0);
  await writeFile(option('output','/tmp/muskswap-storage-contract.json'),JSON.stringify({at:new Date().toISOString(),scope:'isolated real Redis Lua; fixture SQL; no production cache keys',queries,checks,activity:store.activity()},null,2));
  console.log(JSON.stringify({checks,queries}));
 }catch(e){throw Error('STORAGE_CONTRACT_'+stage+(/NOPERM/.test(e.message)?'_PERMISSION_DENIED':e.code==='ERR_ASSERTION'?'_ASSERTION':'_FAILED'));}
 finally{store.db=original;}
}
async function storageSynthetic(api){
 const {createHash}=await import('node:crypto'),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const a='0x0000000000000000000000000000000000000001',b='0x0000000000000000000000000000000000000002';
 const pools=Array.from({length:1000},(_,i)=>({protocol:0,source:a,reader:a,pool:'0x'+(i+3).toString(16).padStart(40,'0'),sourceIndex:0n,key:{currency0:a,currency1:b,fee:0,hooks:a,tickSpacing:0}}));
 const snapshot={state:1,depth:100n,reserve0:100n,reserve1:200n,sqrtPriceX96:0n,tick:0,lpFee:3000,protocolFee:0};
 const state=api.stringifyCandidates({snapshot,observedAt:123}),body=api.stringifyCandidates(pools),results=[];
 for(const scenario of ['cached','directory-fill','state-fill-failed']){
  let sql=0,fills=0;const reports=[],keys=new Map(),jobs=new Set(),ttl=new Set();
  const read={isReady:true,mGet:async names=>names.map(k=>k.includes(':generation')?null:k.includes(':adj:')?(scenario==='cached'?body:keys.get(k)??null):scenario==='state-fill-failed'?null:state)};
  const write={isReady:true,multi:()=>{
   const values=[];const tx={eval(_code,args){values.push(args);ttl.add(args.arguments[2]);return tx;},exec:()=>{
    fills++;const job=sleep(100).then(()=>{if(scenario==='state-fill-failed')throw Error('REDIS_CONNECTION_RESET');
     for(const row of values)keys.set(row.keys[0],row.arguments[1]);return values.map(r=>r.arguments[1]);});
    jobs.add(job);void job.then(()=>jobs.delete(job),()=>jobs.delete(job));return job;
   }};return tx;
  }};
  // The older transport combined these methods; the new one separates them.
  Object.assign(read,write);
  const db={getConnection:async()=>({release(){},execute:async(query,args)=>{
   sql++;await sleep(10);
   if(query.includes('candidate_pool_states'))return [args.slice(1).map(id=>({pool_id:id,body:api.stringifyCandidates(snapshot),observed_at:123}))];
   return [pools.map(p=>({body:api.stringifyCandidates(p)}))];
  }}),end:async()=>{}};
  const report=(code,details)=>reports.push({code,...details}),current=api.MysqlRedisPoolStore.length>=4;
  const store=current?new api.MysqlRedisPoolStore(db,read,read,write,report):new api.MysqlRedisPoolStore(db,read,read,report);
  const at=performance.now();let firstReadyMs;const ready=()=>{firstReadyMs??=ms(performance.now()-at);};
  const action=()=>scenario==='state-fill-failed'?store.byIdentity(56,pools.slice(0,10),ready):store.adjacent(56,[a],ready);
  const initial=Array.from({length:4},action);
  const late=sleep(25).then(action);
  const calls=await Promise.allSettled([...initial,late]),deliveredMs=ms(performance.now()-at);
  await store.flushCacheFills?.();await Promise.allSettled([...jobs]);
  const rows=calls.filter(r=>r.status==='fulfilled').map(r=>r.value);
  results.push({scenario,firstReadyMs: firstReadyMs??null,deliveredMs,settledMs:ms(performance.now()-at),sql,fills,ttl:[...ttl],
   rejected:calls.filter(r=>r.status==='rejected').length,counts:rows.map(r=>r.length),
   hashes:rows.map(r=>createHash('sha256').update(api.stringifyCandidates(r)).digest('hex')),
   originalObservedAt:rows.every(r=>r.every(p=>p.observedAt===123)),activity:store.activity(),reports});
  await store.close();
 }
 const result={at:new Date().toISOString(),scope:'controlled real store code; fixture SQL 10ms, cache fill 100ms; four concurrent and one late same-key reader; no external network',pools:1000,results};
 await writeFile(option('output','/tmp/muskswap-storage-synthetic.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify(results.map(({scenario,firstReadyMs,deliveredMs,settledMs,sql,fills,rejected,counts})=>({scenario,firstReadyMs,deliveredMs,settledMs,sql,fills,rejected,counts}))));
}
async function quoteLocal(){
 const [{candidateChain,quoteDeployment},{CandidateService},{QuoteService},{PoolState,candidateRpc},{MemoryPoolStore},{SharedWork,rpcPriority},{ComputePool},{candidateApp},
   {AggregatorClient},{createDiscoveryRequest},{backendCandidates},{backendQuotes},{closeSourceConnections,candidateSources}]=await Promise.all([
   import('./chains.ts'),import('./service.ts'),import('./quote-service.ts'),import('./pool-state.ts'),import('./storage.ts'),import('./work.ts'),
   import('./compute-pool.ts'),import('./app.ts'),import('../../src/ecosystems/evm/domains/swap-aggregator/client.ts'),
   import('../../src/ecosystems/evm/domains/swap-aggregator/candidate-request.ts'),
   import('../../ca/swap/shared/quote-comparison/backend-candidates.ts'),
   import('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-quotes.ts'),import('./sources.ts')]);
 const url=process.env.CANDIDATE_RPC_56??process.env.CANDIDATE_RPC_URLS_56;
 if(!url)throw Error('CANDIDATE_RPC_NOT_CONFIGURED');
 const artifacts=JSON.parse(await readFile(new URL('./dist/quote-probe.json',import.meta.url),'utf8'));
 const chain=candidateChain(56),deployment=quoteDeployment(56),inputToken='0x55d398326f99059ff775485246999027b3197955';
 const tokens=option('tokens','0x46f2564e0fa8248d15125e7e54173cfbdef91be7,0xd89b7dd376e671c124352267516bef1c2cc231a3,0xaa242a47f4cc074e59cbc7d65309b1f21202aaa3,0xc12efb9e4a1a753e7f6523482c569793c2271dbb,0x904567252d8f48555b7447c67dca23f0372e16be').split(',');
 if(!tokens.every(t=>/^0x[\da-f]{40}$/i.test(t)))throw Error('INVALID_TOKEN');
 const modes=option('modes','').split(',').filter(Boolean);
 if(modes.some(mode=>!['quote','candidates'].includes(mode)))throw Error('INVALID_MODE');
 const report={at:new Date().toISOString(),scope:'Local loopback, live BSC RPC and sources; empty in-memory catalog; no SQL/Redis or CDN; candidate lane only (no separate frontend fast lane)',
   amount:'10000000000000000000',cacheMs:5000,computeThreads:3,rows:[]};
 const output=option('output','.tmp/backend-candidates-validation/stream-quote-live.json');
 const fs=await import('node:fs/promises'),path=await import('node:path');
 if(!path.resolve(output).includes(`${path.sep}.tmp${path.sep}`))throw Error('REPORT_PATH_REQUIRED');
 await fs.mkdir(path.dirname(output),{recursive:true});
 const computer=new ComputePool(2,new URL('./dist/compute-worker.mjs',import.meta.url),256,undefined,undefined,true);
 for(const [method,kind] of [['compute','groups'],['scope','scope'],['prepare','prepare']]){
  const original=computer[method].bind(computer);
  computer[method]=async(...args)=>{
   const owner=ctx.getStore()?.row,start=performance.now(),row={atMs:owner?ms(start-owner.start):0,kind:kind==='prepare'?args[1].kind:kind};
   if(owner)(owner.computes??=[]).push(row);
   try{return await original(...args);}finally{row.ms=ms(performance.now()-start);}
  };
 }
 try{
 for(const token of tokens)for(const mode of modes.length?modes:tokens.indexOf(token)%2?['quote','candidates']:['candidates','quote']){
  const events=[],record=(code,details)=>events.push({code,...details}),work=new SharedWork(undefined,record),base=candidateRpc(56,url,work),rpcs=[],requests=new Map();
  const quota=work.quota.bind(work);
  work.quota=(scope,deadline,run,priority,options)=>{const t=performance.now(),row=ctx.getStore()?.rpc;return quota(scope,deadline,signal=>{
    if(row){row.queueMs=ms(performance.now()-t);(row.nodes??=[]).push(scope);}return run(signal);},priority,options);};
  const metered=base=>({...base,call:async(tx)=>{const start=performance.now(),phase=tx.to?.toLowerCase()===chain.deployment.contracts.CandidatePools.toLowerCase()?'depth':tx.stateOverride?'probeQuote':'quote';
    const row={phase,start,owner:ctx.getStore()?.row?.round,urgent:!!rpcPriority.getStore()?.urgent,requestBytes:Buffer.byteLength(JSON.stringify(tx,(_k,v)=>typeof v==='bigint'?v.toString():v))};
    rpcs.push(row);try{return await ctx.run({...ctx.getStore(),rpc:row},()=>base.call(tx));}catch(e){row.error=safeError(e);throw e;}finally{row.ms=ms(performance.now()-start);}}});
  const rpc=metered(base),frontRpc=metered(candidateRpc(56,url,new SharedWork()));
  const state=new PoolState(chain,rpc),store=new MemoryPoolStore();
  const sources=(input,chain)=>candidateSources(input,chain,computer).map(source=>({...source,run:async(signal,context)=>{
   const owner=ctx.getStore()?.row,start=performance.now(),row={id:source.id,atMs:owner?ms(start-owner.start):0};
   if(owner)(owner.sources??=[]).push(row);
   const progress=result=>{if(result.pools.length)row.firstPoolsMs??=ms(performance.now()-start);context?.progress(result);};
   try{const result=await source.run(signal,context?{...context,progress}:undefined);row.pools=result.pools.length;return result;}
   catch(e){row.error=safeError(e);throw e;}finally{row.ms=ms(performance.now()-start);}
  }}));
  const service=new CandidateService(chain,state,store,work,sources,record,undefined,computer);
  const qs=new QuoteService(service,new AggregatorClient(deployment,rpc),artifacts,undefined,record);
  const produce=service.stream.bind(service);
  service.stream=(input,send,...rest)=>{
    const measurement=requests.get(input.requestId);
    return ctx.run({row:measurement},()=>produce(input,async e=>{
      if(measurement&&e.type==='candidates'){
        if(e.groups.length)measurement.firstPreparedMs??=ms(performance.now()-measurement.start);
        for(const p of e.pools)measurement.ids.add(`${p.source}:${p.pool}:${JSON.stringify(p.key)}`);
        measurement.serverGroups+=e.groups.length;measurement.capture.push(e);
      }return send(e);
    },...rest));
  };
  const quoteStream=qs.stream.bind(qs);
  qs.stream=(input,send,signal)=>ctx.run({row:requests.get(input.requestId)},()=>quoteStream(input,e=>{
    const measurement=requests.get(input.requestId);
    if(measurement&&e.type==='quote')measurement.firstSentMs??=ms(performance.now()-measurement.start);
    if(measurement&&e.type==='end')measurement.coverage={sourcesComplete:e.sourcesComplete,evaluationComplete:e.evaluationComplete,hasQuote:e.hasQuote};
    return send(e);
  },signal));
  const app=candidateApp(()=>service,()=>qs,true),endpoint=await app.listen({host:'127.0.0.1',port:0});
  const request=createDiscoveryRequest(56,inputToken,token),recipient='0x1111111111111111111111111111111111111111';
  const context={recipient,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
  let warm;const warmReady=()=>{warm??=run('warm');};
  async function run(round){
   const start=performance.now(),controller=new AbortController(),row={token,mode,round,firstQuoteMs:null,firstCandidateMs:null,bytes:0,quotes:0,pools:0,groups:0,complete:false,rpcs:[],publications:[]};
   const timer=setTimeout(()=>controller.abort(),40000),client=new AggregatorClient(deployment,frontRpc),ids=new Set();
   const measurement={start,round,ids,serverGroups:0,capture:[]};
   const options={amount:BigInt(report.amount),exactOutput:false,context,account:recipient,current:()=>!controller.signal.aborted,signal:controller.signal,
     tokens:[{chainId:56,address:inputToken,decimals:18},{chainId:56,address:token,decimals:18}],tokenDecimals:{[inputToken]:18,[token]:18},onCoverage:v=>row.complete=v};
   const fetcher=async(...args)=>{const posted=JSON.parse(args[1].body);requests.set(posted.requestId,measurement);
     const response=await fetch(...args);if(!response.body)return response;const reader=response.body.getReader();
     return new Response(new ReadableStream({async pull(c){const n=await reader.read();if(n.done)c.close();else{row.bytes+=n.value.length;c.enqueue(n.value);}},cancel(){return reader.cancel();}}),
       {status:response.status,headers:response.headers});};
   const publish=r=>{if(r.status!==0)return;row.quotes++;row.amountOut=r.quote.amountOut.toString();
     row.publications.push({atMs:ms(performance.now()-start),amountOut:row.amountOut,evaluationComplete:r.evaluationComplete});
     if(row.firstQuoteMs===null){row.firstQuoteMs=ms(performance.now()-start);console.log(JSON.stringify({token,mode,round,firstQuoteMs:row.firstQuoteMs,amountOut:row.amountOut}));
       if(round==='cold')warmReady();}};
   try{
    if(mode==='quote'){
      for await(const stage of backendQuotes(request,client,options,endpoint+'/v3/quote',[],fetcher))publish(stage.result);
    }else for await(const stage of backendCandidates(request,client,options,{endpoint:endpoint+'/internal/benchmark/candidates',quoter:deployment.contracts.LayeredPathQuoter,revision:'benchmark'},undefined,fetcher)){
      row.firstCandidateMs??=ms(performance.now()-start);row.groups+=stage.groups?.length??0;
      for(const p of stage.pools)ids.add(`${p.source}:${p.pool}:${JSON.stringify(p.key)}`);
      const result=await ctx.run({row:measurement},()=>client.search(stage,options.amount,false,{context,account:recipient},options.current,publish));publish(result);
    }
   }catch(e){row.error=safeError(e);}
   finally{clearTimeout(timer);controller.abort();row.totalMs=ms(performance.now()-start);row.pools=ids.size;
     Object.assign(row,{serverPools:measurement.ids.size,serverGroups:measurement.serverGroups,firstPreparedMs:measurement.firstPreparedMs,firstSentMs:measurement.firstSentMs,
       sources:measurement.sources,computes:measurement.computes,coverage:measurement.coverage});
     row.rpcs=rpcs.filter(r=>r.owner===round).map(({start:t,...r})=>({...r,atMs:ms(t-start)}));
     if(mode==='quote'&&round==='cold')await fs.writeFile(output.replace(/\.json$/,`-${token}-candidates.json`),
       JSON.stringify({input:{...request,amount:report.amount,context},events:measurement.capture},(_k,v)=>typeof v==='bigint'?{$uint:v.toString()}:v));
     report.rows.push(row);await fs.writeFile(output,JSON.stringify(report,null,2));}
  }
  try{await run('cold');if(warm)await warm;}
  finally{await app.close();await service.flush();}
  report.rows.filter(r=>r.token===token&&r.mode===mode).forEach(r=>{r.sourceReports=events;});
  await fs.writeFile(output,JSON.stringify(report,null,2));
 }
 }finally{await computer.close();closeSourceConnections();}
 console.log(JSON.stringify({report:output,rows:report.rows.map(({token,mode,round,firstQuoteMs,totalMs,bytes,error,complete})=>({token,mode,round,firstQuoteMs,totalMs,bytes,error,complete}))}));
}
async function quoteReplay(){
 const [{candidateChain,quoteDeployment},{ProbeClient},{candidateRpc},{SharedWork},{AggregatorClient},{decodeFunctionResult},
  {parseCandidates},{uniqueCandidateGroups},{EMPTY_BOUNDARY}]=await Promise.all([
  import('./chains.ts'),import('./probe-client.ts'),import('./pool-state.ts'),import('./work.ts'),
  import('../../src/ecosystems/evm/domains/swap-aggregator/client.ts'),import('viem'),import('../../src/ecosystems/evm/domains/swap-aggregator/layered-types.ts'),
  import('../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity.ts'),import('../../src/ecosystems/evm/domains/swap-aggregator/candidate-request.ts')]);
 const input=option('input',''),output=option('output',''),path=await import('node:path');
 if(!path.resolve(input).includes(`${path.sep}.tmp${path.sep}`)||!path.resolve(output).includes(`${path.sep}.tmp${path.sep}`))throw Error('REPORT_PATH_REQUIRED');
 const cases=JSON.parse(await readFile(input,'utf8')).rows.filter(r=>r.mode==='quote'&&r.round==='cold');
 const rpc=candidateRpc(56,process.env.CANDIDATE_RPC_56??process.env.CANDIDATE_RPC_URLS_56,new SharedWork());
 const artifacts=JSON.parse(await readFile(new URL('./dist/quote-probe.json',import.meta.url),'utf8')),deployment=quoteDeployment(56),rows=[];
 const rounds=Number(option('rounds','1')),firstBatch=option('batches','all')==='first',padded=process.argv.includes('--padded');
 if(!Number.isInteger(rounds)||rounds<1||rounds>10)throw Error('INVALID_ROUNDS');
 const variants=padded?['ordinary','padded','checked']:['ordinary','checked'];
 for(const sample of cases){
  const saved=parseCandidates(await readFile(input.replace(/\.json$/,`-${sample.token}-candidates.json`),'utf8'));
  const events=firstBatch?saved.events.slice(0,1):saved.events;
  const groups=uniqueCandidateGroups(events.flatMap(e=>e.groups),new Set()),pools=[...new Map(events.flatMap(e=>e.pools).map(p=>[`${p.source}:${p.pool}:${JSON.stringify(p.key)}`,p])).values()];
  const selection={kind:'layered',tokenIn:saved.input.tokenIn,tokenOut:saved.input.tokenOut,wrappedNative:candidateChain(56).profile.wrappedNative,
    maxHops:4n,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,pools,groups,sourcesComplete:true};
  const block=BigInt(await rpc.request({method:'eth_blockNumber'})),row={token:sample.token,block:block.toString(),pools:pools.length,groups:groups.length,versions:[]};
  for(let round=0;round<rounds;round++)for(let at=0;at<variants.length;at++){
   const version=variants[(at+round+cases.indexOf(sample))%variants.length];
   const calls=[],pinned={...rpc,call:async(tx)=>{const start=performance.now();
    // Unused code overrides isolate large RPC payload/override processing
    // without changing the deployed ordinary quote's execution.
    if(version==='padded')tx={...tx,stateOverride:[
      {address:'0x0000000000000000000000000000000000b3e101',code:artifacts.runtime},
      {address:'0x0000000000000000000000000000000000b3e102',code:artifacts.overlay.runtime}]};
    const call={requestBytes:Buffer.byteLength(JSON.stringify(tx,(_k,v)=>typeof v==='bigint'?v.toString():v))};
    Object.defineProperty(call,'start',{value:start});calls.push(call);
    try{
     const result=await ctx.run({rpc:call},()=>rpc.call({...tx,blockTag:undefined,blockNumber:block}));
     call.rpcMs=ms(performance.now()-start);call.responseBytes=(result.data.length-2)/2;
     const decoded=decodeFunctionResult({abi:version==='checked'?artifacts.overlay.abi:artifacts.abi,functionName:'quote',data:result.data});
     for(const name of ['probes','cacheHits','fullChecks'])call[name]=Number(decoded[name]);
     return result;
    }finally{call.ms=ms(performance.now()-start);}}};
   const client=version==='checked'?new ProbeClient(deployment,pinned,artifacts):new AggregatorClient(deployment,pinned);
   const start=performance.now();let first;
   try{
    const result=await client.search(selection,10000000000000000000n,false,{context:saved.input.context,account:saved.input.context.recipient},()=>true,()=>{first??=ms(performance.now()-start);});
    row.versions.push({version,round,firstMs:first,totalMs:ms(performance.now()-start),status:result.status,complete:result.evaluationComplete,
     amountOut:result.quote.amountOut.toString(),feeAmount:result.quote.feeAmount.toString(),failures:result.failures.length,calls});
   }catch(e){row.versions.push({version,round,error:safeError(e),calls});}
  }
  rows.push(row);await writeFile(output,JSON.stringify({at:new Date().toISOString(),scope:'same candidate DAG, same block, 10 USDT EI; actual eth_call, no source timing or CDN',rounds,firstBatch,padded,rows},null,2));
  console.log(JSON.stringify({token:row.token,block:row.block,pools:row.pools,groups:row.groups,
   versions:row.versions.map(({calls,...v})=>({...v,rpcMs:calls[0]?.rpcMs}))}));
 }
}
// Replay an already captured public eth_call. Configuration is loaded normally;
// the report contains only timings/counts/classifications, never URLs or secrets.
async function batchReplay(){
 const [{candidateRpc},{SharedWork},{QuoteQueue,quoteCost},{failureDetails},{parseCandidates,packCandidateGroups},
   {decodeFunctionData,encodeFunctionData,decodeFunctionResult}]=await Promise.all([
   import('./rpc.ts'),import('./work.ts'),import('./quote-queue.ts'),import('./diagnostics.ts'),
   import('../../src/ecosystems/evm/domains/swap-aggregator/layered-types.ts'),import('viem')]);
 const path=await import('node:path'),input=option('input',''),output=option('output','');
 if(!path.resolve(input).includes(`${path.sep}.tmp${path.sep}`)||!path.resolve(output).includes(`${path.sep}.tmp${path.sep}`))throw Error('REPORT_PATH_REQUIRED');
 const saved=parseCandidates(await readFile(input,'utf8')),tx=saved.rows?.flatMap(r=>r.failedCalls??[])[Number(option('call','0'))];
 if(!tx?.data||tx.blockNumber===undefined)throw Error('CAPTURED_CALL_REQUIRED');
 const artifacts=JSON.parse(await readFile(new URL('./dist/quote-probe.json',import.meta.url),'utf8'));
 const {args}=decodeFunctionData({abi:artifacts.overlay.abi,data:tx.data});
 if(args[5]!==false||args[0].amount!==10000000000000000000n)throw Error('TEN_USDT_EI_REQUIRED');
 const reports=[],rpc=candidateRpc(56,process.env.CANDIDATE_RPC_56??process.env.CANDIDATE_RPC_URLS_56,new SharedWork(undefined,(code,details)=>reports.push({code,...details})));
 const request=args[0],groups=request.groups.map((group,i)=>{
   const indices=[...new Set(group.nodes.map(n=>Number(n.leg)))],mapping=new Map(indices.map((v,j)=>[v,BigInt(j)]));
   return {id:String(i),revision:'captured',legs:indices.map(n=>request.legs[n]),group:{...group,nodes:group.nodes.map(n=>({...n,leg:mapping.get(Number(n.leg))}))}};
 });
 const paths=g=>{const counts=g.group.nodes.map(()=>0n);for(let i=counts.length-1;i>=0;i--)counts[i]=g.group.nodes[i].next.length?g.group.nodes[i].next.reduce((n,j)=>n+counts[Number(j)],0n):1n;return g.group.roots.reduce((n,j)=>n+counts[Number(j)],0n);};
 const countPaths=rows=>rows.reduce((n,g)=>n+paths(g),0n).toString();
 const report={at:new Date().toISOString(),scope:'Same captured block, exact candidate graph and 50M gas; eth_call only; no source refresh, no deployment',
   block:tx.blockNumber.toString(),amount:request.amount.toString(),originalGroups:groups.length,originalPaths:countPaths(groups),originalNodes:quoteCost(groups).nodes,
   baseline:{},batches:[],reports};
 let start=performance.now();
 try{const value=await rpc.call(tx),result=decodeFunctionResult({abi:artifacts.overlay.abi,functionName:'quote',data:value.data});report.baseline={ms:ms(performance.now()-start),complete:result.evaluationComplete,nextGroup:Number(result.nextGroup)};}
 catch(error){report.baseline={ms:ms(performance.now()-start),...failureDetails(error).details};}
 const queue=new QuoteQueue(),completed=[];queue.add(groups);start=performance.now();
 const retryDeadline=Date.now()+30000;
 while(queue.waiting){
   const job=queue.take();if(!job){await new Promise(r=>setTimeout(r,queue.delay??1));continue;}
   const at=performance.now(),row={...quoteCost(job.groups),calls:0,atMs:ms(at-start)};report.batches.push(row);
   try{
     const packed=packCandidateGroups(job.groups);let cursor=0,memo=args[7];
     for(;;){
       const callArgs=[{...request,...packed,groups:packed.groups.slice(cursor)},...args.slice(1)];callArgs[6]=0n;callArgs[7]=memo;
       const data=encodeFunctionData({abi:artifacts.overlay.abi,functionName:'quote',args:callArgs});row.requestBytes=(data.length-2)/2;row.calls++;
       const value=await rpc.call({...tx,data}),result=decodeFunctionResult({abi:artifacts.overlay.abi,functionName:'quote',data:value.data});
       if(result.status===0){row.amountOut=result.quote.amountOut.toString();report.firstQuoteMs??=ms(performance.now()-start);}
       if(result.evaluationComplete){row.complete=true;queue.complete(job.groups);completed.push(...job.groups);break;}
       if(result.nextGroup===0n&&(result.probes===0n||result.memo==='0x'))throw Error('QUOTE_BATCH_INCOMPLETE');
       cursor+=Number(result.nextGroup);memo=result.memo;
     }
   }catch(error){Object.assign(row,failureDetails(error).details,{recovery:queue.recover(job,error,retryDeadline)});}
   row.ms=ms(performance.now()-at);await writeFile(output,JSON.stringify(report,null,2));
 }
 Object.assign(report,{totalMs:ms(performance.now()-start),completedTasks:completed.length,completedPaths:countPaths(completed),failedTasks:queue.failed.size,
   complete:!queue.failed.size&&countPaths(completed)===report.originalPaths});
 await writeFile(output,JSON.stringify(report,null,2));console.log(JSON.stringify({...report,reports:undefined,batches:report.batches.map(({amountOut,...row})=>row)}));
}
async function fastCompare(){
 const historyMode=process.argv.includes('--history-compare');
 const amountMultiplier=BigInt(option('history-amount-multiplier','1'));
 if(amountMultiplier<1n||amountMultiplier>100n)throw Error('INVALID_AMOUNT_MULTIPLIER');
 const [{candidateChain,quoteDeployment},{CandidateService},{QuoteService},{contractFastQuote},{PoolState,candidateRpc},{MemoryPoolStore},{SharedWork},
  {ComputePool},{AggregatorClient},{candidateSources,closeSourceConnections},{EMPTY_BOUNDARY},{decodeQuote},{parseCandidates,stringifyCandidates}]=await Promise.all([
  import('./chains.ts'),import('./service.ts'),import('./quote-service.ts'),import('./fast-quote.ts'),import('./pool-state.ts'),import('./storage.ts'),import('./work.ts'),
  import('./compute-pool.ts'),import('../../src/ecosystems/evm/domains/swap-aggregator/client.ts'),import('./sources.ts'),
  import('../../src/ecosystems/evm/domains/swap-aggregator/candidate-request.ts'),import('../../src/ecosystems/evm/domains/swap-aggregator/quote-wire.ts'),
  import('../../src/ecosystems/evm/domains/swap-aggregator/layered-types.ts')]);
 const fs=await import('node:fs/promises'),path=await import('node:path'),output=path.resolve(option('output','../../.tmp/backend-fast-quote/comparison.json'));
 if(!output.includes(`${path.sep}.tmp${path.sep}`))throw Error('REPORT_PATH_REQUIRED');await fs.mkdir(path.dirname(output),{recursive:true});
 const artifacts=JSON.parse(await fs.readFile(new URL('./dist/quote-probe.json',import.meta.url),'utf8'));
 const computer=new ComputePool(2,new URL('./dist/compute-worker.mjs',import.meta.url)),report={at:new Date().toISOString(),scope:'Empty candidate memory per variant; no SQL/Redis/CDN. History comparison alone reuses the baseline winning route. Same pinned block per pair. Sources called once, then their partial/final results replayed at identical relative times in both variants. RPC latency may change batching. Setup RPC/source collection excluded and reported separately. No wallet/signing.',rows:[]};
 const fixtures={56:['0x55d398326f99059ff775485246999027b3197955',18],1:['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',6],8453:['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',6],42161:['0xaf88d065e77c8cc2239327c5edb3a432268e5831',6],196:['0x779ded0c9e1022225f8e0630b35a9b54be713736',6],4663:['0x5fc5360d0400a0fd4f2af552add042d716f1d168',6]};
 const sideNames=option('sides','ei,eo').split(',');
 const save=()=>fs.writeFile(output,stringifyCandidates(report));
 try{for(const chainId of option('chains','56').split(',').map(Number)){
  const url=process.env[`CANDIDATE_RPC_${chainId}`];if(!url)throw Error('CANDIDATE_RPC_NOT_CONFIGURED');
  const chain=candidateChain(chainId),deployment=quoteDeployment(chainId),[tokenIn,decimals]=fixtures[chainId];
  const setup=candidateRpc(chainId,url,new SharedWork()),tokens=option('tokens',chainId===56?'0xfc27580f7e395b1bc7ae0ac336f8277078077777':chain.profile.wrappedNative).split(',');
  for(const tokenOut of tokens){
   const block=BigInt(await setup.request({method:'eth_blockNumber'}));let eiOut;
   for(const side of sideNames){const exactOutput=side==='eo';
    const input={version:1,requestId:'fast-compare',chainId,tokenIn,tokenOut,amount:(exactOutput?(eiOut??10n**15n):10n*10n**BigInt(decimals)).toString(),exactOutput,maxHops:4,
      context:{recipient:'0x1111111111111111111111111111111111111111',finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],tokenDecimals:{[tokenIn]:decimals}};
    // Keep source timings, including partial successes. No secret URLs/headers are recorded.
    const sourceStart=performance.now(),capture=await Promise.all(candidateSources(input,chain).map(async source=>{
      const events=[],start=performance.now();let result,error;
      const signal=AbortSignal.timeout(source.timeoutMs);
      try{result=await source.run(signal,{progress:r=>events.push({at:performance.now()-start,value:r}),page:async(_url,load)=>({body:await load(signal),at:Date.now()})});}
      catch(e){error=safeError(e);result={pools:[],routes:[],complete:false};}
      return {id:source.id,key:source.key,quota:source.quota,timeoutMs:source.timeoutMs,paged:source.paged,events,result,ms:performance.now()-start,error};
    }));
    const row={chainId,tokenIn,tokenOut,side,amount:input.amount,block:block.toString(),sourceCollectionMs:ms(performance.now()-sourceStart),sources:capture.map(({id,ms:t,error,result})=>({id,ms:ms(t),error,pools:result.pools.length,routes:result.routes.length})),variants:[]};
    const historyStore=new MemoryPoolStore();
    const versions=historyMode?['baseline','history',...(amountMultiplier>1n?['baseline-changed','history-changed']:[])]:
      (report.rows.length%2?['fast','baseline']:['baseline','fast']);
    for(const version of versions){
      const changed=version.endsWith('-changed'),historical=version.startsWith('history');
      const variantInput={...input,amount:(BigInt(input.amount)*(changed?amountMultiplier:1n)).toString()};
      const start=performance.now(),calls=[],codes=[],work=new SharedWork(),base=candidateRpc(chainId,url,work);
      const rpc={...base,call:async tx=>{const t=performance.now(),call={phase:ctx.getStore()?.history?'frontendHistory':tx.to.toLowerCase()===deployment.contracts.CandidatePools.toLowerCase()?'depth':tx.to.toLowerCase()==='0x65d38161de6fe7377297ef3a845c0c9ffa312ab7'?'legacyFast':tx.stateOverride?'probe':'quote',atMs:ms(t-start)};calls.push(call);
        try{return await base.call({...tx,blockTag:undefined,blockNumber:block});}catch(e){call.error=safeError(e);throw e;}finally{call.ms=ms(performance.now()-t);}}};
      const sources=()=>capture.map(source=>({id:source.id,key:source.key,quota:source.quota,timeoutMs:source.timeoutMs,paged:source.paged,run:async(signal,context)=>{
        let last=0;for(const event of [...source.events,{at:source.ms,value:source.result,final:true}]){
          await new Promise(resolve=>setTimeout(resolve,Math.max(0,event.at-last)));last=event.at;
          if(signal.aborted)throw Error('SOURCE_TIMEOUT');if(event.final)return event.value;context?.progress(event.value);
        }
      }}));
      const service=new CandidateService(chain,new PoolState(chain,rpc),new MemoryPoolStore(),work,sources,code=>codes.push(code),undefined,computer);
      const measurement={version,amount:variantInput.amount,firstMs:null,lastQuoteMs:null,totalMs:0,groups:0,calls,publications:[],codes};
      const stream=service.stream.bind(service);service.stream=(r,send,...rest)=>stream(r,e=>{if(e.type==='candidates')measurement.groups+=e.groups.length;return send(e);},...rest);
      const fast=async(...args)=>{const t=performance.now();const value=await contractFastQuote(...args);measurement.fast={atMs:ms(performance.now()-start),ms:ms(performance.now()-t),pools:value?.pools.length??0,groups:value?.groups.length??0};return value;};
      // The changed-amount control must not seed the cache before its history variant.
      const browser=new AggregatorClient(deployment,rpc),quotes=new QuoteService(service,new AggregatorClient(deployment,rpc),artifacts,historyMode||version==='fast'?fast:false,code=>codes.push(code),historyMode&&version!=='baseline-changed'?historyStore:undefined);
      let historyWork;
      const accept=(q,kind)=>{measurement.firstMs??=ms(performance.now()-start);measurement.lastQuoteMs=ms(performance.now()-start);
        if(!measurement.quote||(exactOutput?q.amountIn<measurement.quote.amountIn:q.amountOut>measurement.quote.amountOut))measurement.quote=q;
        measurement.publications.push({kind,atMs:measurement.lastQuoteMs,amountIn:q.amountIn.toString(),amountOut:q.amountOut.toString()});};
      try{await quotes.stream({...variantInput,...historical?{history:true}:{}},async e=>{
        if(e.type==='history'){measurement.historyMs=ms(performance.now()-start);measurement.historyLegs=e.route.legs.length;
          historyWork=ctx.run({history:true},()=>browser.quoteHistory(e.route.legs,BigInt(variantInput.amount),exactOutput,{context:input.context})).then(q=>accept(q,'history')).catch(e=>{measurement.historyError=safeError(e);});}
        if(e.type==='quote'){measurement.firstLiveMs??=ms(performance.now()-start);accept(decodeQuote(e.quote),'live');}
        if(e.type==='end')measurement.complete=e.complete;
      },AbortSignal.timeout(25000));await historyWork;}catch(e){measurement.error=safeError(e);}finally{measurement.totalMs=ms(performance.now()-start);await service.flush();await quotes.flushHistory();}
      row.variants.push(measurement);console.log(JSON.stringify({chainId,tokenOut,side,version,firstMs:measurement.firstMs,lastQuoteMs:measurement.lastQuoteMs,totalMs:measurement.totalMs,rpcs:calls.length,groups:measurement.groups,fast:measurement.fast,codes,error:measurement.error}));
    }
    const baseline=row.variants.find(v=>v.version==='baseline'),fast=row.variants.find(v=>v.version===(historyMode?'history':'fast'));
    row.notWorse=!!fast.quote&&(!baseline.quote||(exactOutput?fast.quote.amountIn<=baseline.quote.amountIn:fast.quote.amountOut>=baseline.quote.amountOut));
    if(amountMultiplier>1n&&historyMode){
      const control=row.variants.find(v=>v.version==='baseline-changed'),changed=row.variants.find(v=>v.version==='history-changed');
      row.changedNotWorse=!!changed.quote&&(!control.quote||(exactOutput?changed.quote.amountIn<=control.quote.amountIn:changed.quote.amountOut>=control.quote.amountOut));
    }
    if(!exactOutput)eiOut=baseline.quote?.amountOut??fast.quote?.amountOut;
    report.rows.push(row);await save();
   }
  }
 }}finally{await computer.close();closeSourceConnections();await save();}
 console.log(JSON.stringify({report:output,rows:report.rows.length,notWorse:report.rows.filter(r=>r.notWorse).length}));
}
// Read-only production catalog benchmark; only counts, classifications and hashes leave this process.
async function quoteTail(){
 const {createHash}=await import('node:crypto'),{gzipSync}=await import('node:zlib'),{createConnection}=await import('mysql2/promise');
const start=performance.now(),at=()=>Math.round(performance.now()-start),ctx=new AsyncLocalStorage();
const report={startedAt:new Date().toISOString(),events:[],searches:[],computes:[],sources:[]};
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,16);
let db,computer,work,api;
try{
 const release=await realpath(option('bundle-dir','/opt/muskswap-candidate/current/dist')),source=await readFile(release+'/server.mjs','utf8');
 const stop=source.lastIndexOf('var mysql = process.env.CANDIDATE_MYSQL_URL;');if(stop<0)throw Error();
 const names=['CandidateService','QuoteService','ProbeClient','AggregatorClient','PoolState','candidateRpc','candidateChain','quoteDeployment','MemoryPoolStore','SharedWork','ComputePool','candidateSources','closeSourceConnections','closeCandidateRpcs','QuoteQueue','quoteCost','candidateGroupIdentity','parseCandidates','stringifyCandidates','failureDetails','EMPTY_BOUNDARY','connectionScope','computeGroups','bindCandidatePools','eligible','recordId'];
 const module=new vm.SourceTextModule(source.slice(0,stop)+'\nexport {'+names.join(',')+'};',{identifier:release+'/server.mjs',initializeImportMeta:m=>{m.url=pathToFileURL(release+'/server.mjs').href;}});
 const modules=new Map();await module.link(async name=>{if(modules.has(name))return modules.get(name);const value=await import(name),keys=Object.keys(value);
  const dependency=new vm.SyntheticModule(keys,function(){for(const key of keys)this.setExport(key,value[key]);});modules.set(name,dependency);return dependency;});
 await module.evaluate();api=module.namespace;
 const cfg=JSON.parse(await readFile('/etc/muskswap-candidate/runtime.json','utf8'));
 if(cfg.CANDIDATE_UNISWAP_API_KEY)process.env.CANDIDATE_UNISWAP_API_KEY=cfg.CANDIDATE_UNISWAP_API_KEY;
 const inputToken='0x55d398326f99059ff775485246999027b3197955',token=option('token','0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c');if(!/^0x[\da-f]{40}$/i.test(token))throw Error('INVALID_TOKEN');report.token=token;
 const fixtureFile=option('tail-fixture','');
 if(fixtureFile&&!/^\/tmp\/muskswap-quote-tail-validation\/[a-z0-9-]+\.json$/.test(fixtureFile))throw Error('INVALID_FIXTURE_PATH');
 let fixture=fixtureFile?await readFile(fixtureFile,'utf8').then(api.parseCandidates,error=>{if(error.code!=='ENOENT')throw error;}):undefined;
 let stored=[];
 if(!fixture){
 db=await createConnection({uri:cfg.CANDIDATE_MYSQL_URL,ssl:{ca:await readFile(cfg.CANDIDATE_MYSQL_CA),rejectUnauthorized:true},connectTimeout:3000});
 const tokens=[...new Set([inputToken,token,...api.candidateChain(56).source.common].map(t=>t.toLowerCase()))],places=tokens.map(()=>'?').join(',');
 const columns=fixtureFile?'p.body,s.body snapshot,s.observed_at observedAt':'p.body',join=fixtureFile?' LEFT JOIN candidate_pool_states s ON s.chain_id=p.chain_id AND s.pool_id=p.pool_id':'';
 [stored]=await db.execute('SELECT /*+ MAX_EXECUTION_TIME(3000) */ '+columns+' FROM candidate_pools p'+join+' WHERE p.chain_id=56 AND p.token0 IN ('+places+') UNION SELECT '+columns+' FROM candidate_pools p'+join+' WHERE p.chain_id=56 AND p.token1 IN ('+places+')',[...tokens,...tokens]);
 await db.end();db=undefined;
 }
 const store=new api.MemoryPoolStore(stored.length+10000);await store.put(56,stored.map(r=>({pool:api.parseCandidates(r.body),observedAt:0})));
 report.catalogCount=stored.length;report.storage='READ_ONLY_SQL_IDENTITIES_WITH_PRIVATE_MEMORY_STORE';
 const record=(code,details)=>{if(!/^[A-Za-z0-9_:.\-]+$/.test(code))return;
  const row={kind:'report',at:at(),code};for(const k of ['reason','source','stage','recovery'])if(typeof details?.[k]==='string'&&/^[A-Za-z0-9_:.\-]+$/.test(details[k]))row[k]=details[k];
  for(const k of ['status','rpcCode','groups','nodes','bytes','elapsedMs','pools','batchId','parentBatchId','attempt','page','cursor','completedGroups','preparationMs','rpcMs','probes','cacheHits','fullChecks','memoBytes'])if(typeof details?.[k]==='number')row[k]=details[k];report.events.push(row);};
 work=new api.SharedWork(undefined,record);
 const pinFixture=!process.argv.includes('--tail-latest');
 const base=api.candidateRpc(56,cfg.CANDIDATE_RPC_56,work),rpc={...base,call:tx=>base.call(fixture&&pinFixture?{...tx,blockTag:undefined,blockNumber:BigInt(fixture.block)}:tx)},chain=api.candidateChain(56),state=new api.PoolState(chain,rpc);
 computer=new api.ComputePool(2,pathToFileURL(option('worker','/opt/muskswap-candidate/current/dist/compute-worker.mjs')));
 for(const method of ['compute','scope']){const original=computer[method].bind(computer);computer[method]=async(...args)=>{
  const row={kind:method,at:at()};report.computes.push(row);try{return await original(...args);}finally{row.ms=at()-row.at;}};}
 const sources=(input,c)=>api.candidateSources(input,c).map(source=>({...source,run:async(...args)=>{
  const row={id:source.id,at:at()};report.sources.push(row);try{const r=await source.run(...args);row.pools=r.pools.length;row.routes=r.routes.length;return r;}finally{row.ms=at()-row.at;}}}));
 const service=new api.CandidateService(chain,state,store,work,sources,record,undefined,computer);
 const produce=service.stream.bind(service);
 service.stream=(input,send,...rest)=>produce(input,e=>{
  if(e.type==='end')report.events.push({kind:'sourceEnd',at:at(),complete:e.complete});
  else if(e.groups.length)report.events.push({kind:'candidate',at:at(),...api.quoteCost(e.groups),pools:e.pools.length,keys:e.groups.map(api.candidateGroupIdentity)});return send(e);
 },...rest);
 const search=api.ProbeClient.prototype.search;
 api.ProbeClient.prototype.search=async function(...args){
  const row={id:report.searches.length+1,at:at(),...api.quoteCost(args[0].groups),pools:args[0].pools.length,keys:args[0].groups.map(api.candidateGroupIdentity),
   sessionAgeMs:this.session.observedAt?Date.now()-this.session.observedAt:null,calls:[]};report.searches.push(row);
  try{return await ctx.run(row,async()=>{const r=await search.apply(this,args);row.status=r.status;row.complete=r.evaluationComplete;return r;});}
  catch(error){row.error=api.failureDetails(error).details;throw error;}finally{row.ms=at()-row.at;}
 };
 const call=api.ProbeClient.prototype.call;
 api.ProbeClient.prototype.call=async function(...args){
  const parent=ctx.getStore();if(!parent||args[2]!=='quote')return call.apply(this,args);
  const [request,,,,,,memo]=args[3];
  const row={at:at(),groups:request.groups.length,nodes:request.groups.reduce((n,g)=>n+g.nodes.length,0),legs:request.legs.length,
   groupsHash:hash(api.stringifyCandidates(request.groups)),inputMemoHash:hash(memo),inputMemoBytes:(memo.length-2)/2,
   fundingHash:hash(this.funding),fundingBytes:(this.funding.length-2)/2,block:args[8]?.toString()};parent.calls.push(row);
  try{const r=await call.apply(this,args);Object.assign(row,{nextGroup:Number(r.nextGroup),probes:Number(r.probes),cacheHits:Number(r.cacheHits),fullChecks:Number(r.fullChecks),complete:r.evaluationComplete,
    outputMemoHash:hash(r.memo),outputMemoBytes:(r.memo.length-2)/2,block:r.blockNumber.toString(),status:r.status});return r;}
  catch(error){row.error=api.failureDetails(error).details;throw error;}finally{row.ms=at()-row.at;}
 };
 const recover=api.QuoteQueue.prototype.recover;
 api.QuoteQueue.prototype.recover=function(job,error,deadline){const result=recover.call(this,job,error,deadline);
  report.events.push({kind:'recover',at:at(),result,...api.failureDetails(error).details,...api.quoteCost(job.groups),remainingBudgetMs:deadline-Date.now(),pending:this.pending.size,retries:this.retries.length,active:this.active.size,completed:this.completed.size,failed:this.failed.size});return result;};
 const artifacts=JSON.parse(await readFile(release+'/quote-probe.json','utf8'));
 const account='0x1111111111111111111111111111111111111111';
 const input={version:1,requestId:'isolated-btcb-tail',chainId:56,tokenIn:inputToken,tokenOut:token,amount:'10000000000000000000',exactOutput:false,maxHops:4,
  first:api.EMPTY_BOUNDARY,last:api.EMPTY_BOUNDARY,knownPools:[],children:[],tokenDecimals:{[inputToken]:18,[token]:18},account,context:{recipient:account,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
 if(fixtureFile&&!fixture){
  // Historical snapshots build a fixed workload only; their timestamps are
  // retained, not renewed or presented as fresh production cache hits.
  const rows=stored.map(r=>({pool:api.parseCandidates(r.body),snapshot:r.snapshot?api.parseCandidates(r.snapshot):undefined,observedAt:Number(r.observedAt)}));
  const scope=api.connectionScope(input,[],rows.map(r=>r.pool),chain),used=new Set(scope.known.map(api.recordId));
  const active=rows.filter(r=>used.has(api.recordId(r.pool))&&api.eligible(r,input)).sort((a,b)=>api.recordId(a.pool).localeCompare(api.recordId(b.pool)));
  const c={tokenIn:inputToken,tokenOut:token,wrappedNative:chain.profile.wrappedNative,maxHops:4n,first:input.first,last:input.last,
   pools:active.map(r=>r.pool),snapshots:active.map(r=>r.snapshot),depths:active.map(r=>r.snapshot.depth),depthStates:active.map(r=>r.snapshot.state),
   currencies:[],commonTokens:chain.source.common,liquidityFiltered:false,hasRoute:true,discoveryComplete:true,failures:[]};
  const request={candidates:c,bindings:api.bindCandidatePools(c.pools,chain.deployment,{context:input.context}),amount:BigInt(input.amount),largestPoolIds:[],depthFiltered:true,context:input.context};
  const observedAt=Math.min(...active.map(r=>r.observedAt)),groups=api.computeGroups({input,request,candidates:c,v2Fees:chain.profile.v2FeePips,
   observedAt,expiresAt:observedAt+5000,hookRules:chain.hookFormulaRules,allowZeroLiquidityFallback:false,retainAlternatives:true});
  fixture={input,pools:c.pools,groups,block:String(BigInt(await base.request({method:'eth_blockNumber'}))),catalogCount:stored.length,
   oldestObservedAt:observedAt,newestObservedAt:Math.max(...active.map(r=>r.observedAt))};
  await writeFile(fixtureFile,api.stringifyCandidates(fixture),{mode:0o600,flag:'wx'});
 }
 if(fixture){
  report.storage=pinFixture?'HISTORICAL_SNAPSHOT_CANDIDATES_SAME_BLOCK_REAL_QUOTES':'HISTORICAL_SNAPSHOT_CANDIDATES_LATEST_REAL_QUOTES';report.catalogCount=fixture.catalogCount;
  report.fixture={pools:fixture.pools.length,...api.quoteCost(fixture.groups),block:fixture.block,
   groupsHash:hash(api.stringifyCandidates(fixture.groups)),oldestObservedAt:fixture.oldestObservedAt,newestObservedAt:fixture.newestObservedAt};
 }
 const producer=fixture?{stream:async(_r,send)=>{
  await send({version:1,requestId:input.requestId,sequence:1,type:'candidates',pools:fixture.pools,groups:fixture.groups});
  await send({version:1,requestId:input.requestId,sequence:2,type:'end',complete:true});
 }}:service;
 const quotes=new api.QuoteService(producer,new api.AggregatorClient(api.quoteDeployment(56),rpc),artifacts,fixture?false:undefined,record);
 const timeout=Number(option('tail-timeout-ms','95000'));if(!Number.isInteger(timeout)||timeout<1000||timeout>180000)throw Error('INVALID_TAIL_TIMEOUT');
 report.timeoutMs=timeout;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 report.streamStartedMs=at();
 try{await quotes.stream(input,async e=>{report.events.push({kind:e.type,at:at(),...(e.type==='quote'?{amountOut:e.quote.amountOut,routeId:e.routeId}:{}),...(e.type==='end'?{complete:e.complete,evaluationComplete:e.evaluationComplete,sourcesComplete:e.sourcesComplete,hasQuote:e.hasQuote}:{})});},controller.signal);}
 finally{clearTimeout(timer);controller.abort();report.streamEndedMs=at();await service.flush();}
}catch(error){report.fatal=api?api.failureDetails(error).details:{reason:'DIAGNOSTIC_SETUP_FAILED'};}
finally{await db?.end();await computer?.close();if(api&&work)await api.closeCandidateRpcs(work);api?.closeSourceConnections();}
report.finishedAt=new Date().toISOString();
console.log(gzipSync(JSON.stringify(report)).toString('base64'));

}
// Same captured public identities/states, no config or network. Only this
// synthetic fixture refreshes timestamps; it is not a live-cache benchmark.
async function historyReplay(api,release,source){
 const fixture=api.parseCandidates(await readFile(option('input',''),'utf8'));
 const output=option('output','');if(!output)throw Error('OUTPUT_REQUIRED');
 const digest=value=>createHash('sha256').update(api.stringifyCandidates(value)).digest('hex');
 const report={at:new Date().toISOString(),bundleHash:createHash('sha256').update(source).digest('hex'),
  scope:'Offline captured public pools; fresh fixture timestamps, history I/O 5ms and quote RPC 5ms stubs. Actual production service and configured workers. No config, DB, RPC, HTTP or signing. This does not measure public/UI quote latency.',coverage:[],rows:[]};
 const workerEntry=await realpath(option('worker-entry',release+'/compute-worker.mjs'));
 const lifecycle=[];let unhealthy=false;
 const computer=new api.ComputePool(2,pathToFileURL(workerEntry),256,()=>{unhealthy=true;},(code,details)=>lifecycle.push({code,...details}),true);
 const expected=computer.activity().workers,boot=performance.now();
 while(computer.activity().memory.length<expected){
  if(unhealthy||performance.now()-boot>5000){await computer.close();throw Error('BENCHMARK_WORKER_BOOT_FAILED');}
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 report.workerBootMs=ms(performance.now()-boot);report.workers=expected;
 try{for(const trace of fixture.traces){
  const {input,known,hints}=trace.scopeTask,chain=api.candidateChain(input.chainId),deployment=api.quoteDeployment(input.chainId);
  const snapshots=new Map(trace.groupTask.candidates.pools.map((pool,i)=>[api.recordId(pool),trace.groupTask.candidates.snapshots[i]]));
  const local=new api.MemoryPoolStore(20000),state=new api.PoolState(chain,{call:async()=>{throw Error('OFFLINE_RPC_DISABLED');}});
  state.client.readPoolsWithIdentity=async(_identities,jobs)=>({identities:[],depths:jobs.map(j=>[0,0,j.ids.map(()=>undefined)])});
  state.client.call=async(_address,_abi,method,[ids])=>{
   if(method!=='readPools')throw Error('OFFLINE_RPC_DISABLED');
   const zero='0x0000000000000000000000000000000000000000';
   return ids.map(()=>({valid:false,token0:zero,token1:zero,balance0:0n,balance1:0n})); // Complete ABI shape; no captured inventory.
  };
  let stages=[];
  const restore=[];
  for(const method of ['compute','scope','prepare'])if(computer[method]){
   const previous=computer[method],original=previous.bind(computer);restore.push(()=>computer[method]=previous);computer[method]=async(...args)=>{
    const start=performance.now(),stage={kind:method==='prepare'?args[1].kind:method,items:args[1].known?.length??args[1].rows?.length??args[1].candidates?.pools.length};stages.push(stage);
    try{return await original(...args);}finally{stage.ms=ms(performance.now()-start);}
   };
  }
  let candidateLogs=[];
  const service=new api.CandidateService(chain,state,local,new api.SharedWork(),()=>[],(code,details)=>candidateLogs.push({code,...details}),undefined,computer);
  try{for(const round of ['initial','warm','concurrent-3']){
   await local.put(input.chainId,known.map(pool=>({pool,observedAt:snapshots.has(api.recordId(pool))?Date.now():0,snapshot:snapshots.get(api.recordId(pool))})));
   const observedAt=Date.now(),route={legs:api.historyLegs(trace.quote.plan,deployment),observedAt,expiresAt:observedAt+7*86400000};
   const historyStore={historical:()=>new Promise(resolve=>setTimeout(()=>resolve([route,undefined]),5)),saveHistorical:async()=>{}};
   const logs=[],events=[],quotes=new api.QuoteService(service,new api.AggregatorClient(deployment,{}),undefined,false,(code,details)=>logs.push({code,...details}),historyStore);
   quotes.createClient=()=>({deployment,search:async()=>{await new Promise(resolve=>setTimeout(resolve,5));return {status:1,evaluationComplete:true,failures:[],prunedByK:false,liquidityFiltered:false,depthFiltered:false};}});
   stages=[];candidateLogs=[];const start=performance.now(),count=round==='concurrent-3'?3:1;
   const memory={rssStart:process.memoryUsage.rss(),rssPeak:0,heapPeak:0},sample=()=>{const m=process.memoryUsage();memory.rssPeak=Math.max(memory.rssPeak,m.rss);memory.heapPeak=Math.max(memory.heapPeak,m.heapUsed);};
   sample();const sampling=setInterval(sample,10);
   try{await Promise.all(Array.from({length:count},(_,i)=>quotes.stream({...input,history:true,requestId:`offline-${round}-${i}`},e=>events.push({type:e.type,requestId:e.requestId,ms:ms(performance.now()-start)}),AbortSignal.timeout(10000))));}
   finally{sample();clearInterval(sampling);}
   await service.flush();
   report.rows.push({token:trace.token,round,count,historyMs:events.filter(e=>e.type==='history').map(e=>e.ms),
    totalMs:ms(performance.now()-start),outcomes:logs.filter(r=>r.code==='HISTORY_READ'),errors:[...logs,...candidateLogs].filter(r=>/FAILED|UNAVAILABLE/.test(r.code)),memory,workers:computer.activity(),activity:service.activity(),stages});
   if(unhealthy||computer.activity().workers!==expected)throw Error('BENCHMARK_WORKER_UNHEALTHY');
  }}finally{restore.forEach(fn=>fn());}
 }
 // Coverage calculation runs after timing, so it cannot warm main-thread-only
 // identity caches before measuring either release. Workers live across pairs
 // as in the deployed single-process service.
 for(const trace of fixture.traces){
  const {input,known,hints}=trace.scopeTask,scoped=api.connectionScope(input,hints,known,api.candidateChain(input.chainId)),groups=api.computeGroups(trace.groupTask);
  const signal=AbortSignal.timeout(5000),task={input,hints,known};
  const actualScope=computer.prepare?(await computer.prepare('coverage:'+trace.token,{kind:'directory',...task},signal)).value:
   await computer.scope('coverage:'+trace.token,task,signal);
  const actualGroups=await computer.compute('coverage:'+trace.token,trace.groupTask,signal);
  if(digest(actualScope.known.map(api.recordId).sort())!==digest(scoped.known.map(api.recordId).sort())||
   digest(actualScope.hints)!==digest(scoped.hints)||digest(actualGroups.map(api.candidateGroupIdentity).sort())!==digest(groups.map(api.candidateGroupIdentity).sort()))throw Error('BENCHMARK_WORKER_COVERAGE_MISMATCH');
  report.coverage.push({token:trace.token,directoryPools:known.length,selectedPools:scoped.known.length,
   selectedHash:digest(scoped.known.map(api.recordId).sort()),hintsHash:digest(scoped.hints),groups:groups.length,groupsHash:digest(groups.map(api.candidateGroupIdentity).sort()),workerVerified:true});
 }
 }finally{await computer.close();}
 await writeFile(output,JSON.stringify(report,null,2));
 console.log(JSON.stringify({check:'history-replay',rows:report.rows.length,coverage:report.coverage.map(({token,directoryPools,selectedPools,groups})=>({token,directoryPools,selectedPools,groups}))}));
}
const stopRpcTiming=process.argv.includes('--rpc-timing')?observeRpcHttp():()=>{};
(process.argv.includes('--quote-tail-server')?quoteTail():process.argv.includes('--batch-replay')?batchReplay():process.argv.includes('--fast-compare')||process.argv.includes('--history-compare')?fastCompare():process.argv.includes('--quote-replay')?quoteReplay():process.argv.includes('--quote-local')?quoteLocal():main())
 .catch(e=>{console.error(JSON.stringify({auditError:safeError(e)}));process.exitCode=1;}).finally(stopRpcTiming);
