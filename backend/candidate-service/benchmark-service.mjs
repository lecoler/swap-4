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
 const addition=
 '\nexport {CandidateService,PoolState,candidateRpc,candidateChain,MysqlRedisPoolStore,MemoryPoolStore,SharedWork,ComputePool,candidateSources,candidateTiming,recordId,parseCandidates,stringifyCandidates,candidateApp,CandidateStream,configuredSubgraphs,QuoteService,AggregatorClient,quoteDeployment};'+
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
 const config=JSON.parse(await readFile('/etc/muskswap-candidate/runtime.json','utf8'));
 process.env.GRAPH_API_KEYS=config.GRAPH_API_KEYS;
 if(config.CANDIDATE_UNISWAP_API_KEY)process.env.CANDIDATE_UNISWAP_API_KEY=config.CANDIDATE_UNISWAP_API_KEY;
 const chain=api.candidateChain(56),timing=api.candidateTiming(56);
 const report=code=>{const p=ctx.getStore();if(p)p.trace.reports.push({t:ms(performance.now()-p.trace.start),code});};
 const store=await api.MysqlRedisPoolStore.connect(config.CANDIDATE_MYSQL_URL,config.CANDIDATE_REDIS_URL,report,config.CANDIDATE_MYSQL_CA);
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
 wrap(state,'identify','cpu.identify',a=>({hints:a[0].length,known:a[1]?.length??0}),r=>({pools:r.length}));
 wrap(state,'read','state.read',a=>({hints:a[0].length,known:a[1].length,urgent:!!a[2]?.urgent,cachedOnly:!!a[2]?.cachedOnly}),r=>({rows:r.length}));
 wrap(state,'readBatch','state.batch',a=>({pools:a[0].length}),r=>({rows:r.filter(Boolean).length}));
 wrap(state.client,'readPoolsWithIdentity','state.pages',a=>({identities:a[0].length,pools:(a[1]??[]).reduce((s,j)=>s+j.ids.length,0)}));
 wrap(state.client,'call','rpc.contractPage',a=>({method:a[2],cursor:a[2]==='readPoolPage'?a[3].slice(2).map(String):[]}),r=>({snapshots:r?.snapshots?.values?.length??0,identities:r?.identities?.length??0}));
 const computer=new api.ComputePool(2,new URL('file://'+release+'/compute-worker.mjs'));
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
 const background=await api.configuredSubgraphs(report);
 const sources=(input,c)=>api.candidateSources(input,c).map(s=>({...s,run:(signal,context)=>timed('source.run',{source:s.id},()=>s.run(signal,context),r=>({pools:r.pools.length,routes:r.routes.length,complete:r.complete!==false}))}));
 const service=new api.CandidateService(chain,state,store,work,sources,report,input=>background.trigger(input,chain,state,rows=>service.learnIdentities(rows)),computer);

 const responseTrace=new WeakMap();let currentTrace;
 const quoteServer=process.argv.includes('--quote-server');
 const quotes=quoteServer?new api.QuoteService(service,new api.AggregatorClient(api.quoteDeployment(56),rpc),
   JSON.parse(await readFile(release+'/quote-probe.json','utf8')),undefined,report):undefined;
 const app=api.candidateApp(()=>service,quotes?()=>quotes:undefined,true,report);
 app.addHook('onRequest',async(req,reply)=>{responseTrace.set(reply.raw,currentTrace);responseTrace.set(reply.raw.socket,currentTrace);currentTrace.receivedMs=ms(performance.now()-currentTrace.start);});
 const originalStream=service.stream.bind(service);
 service.stream=(input,send,signal)=>ctx.run({trace:currentTrace,id:0},()=>originalStream(input,send,signal));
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
 const zero='0x0000000000000000000000000000000000000000';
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
  const input=prepared?{...prepared,requestId:'phase-audit-'+Date.now()}:{version:1,requestId:'phase-audit-'+Date.now(),chainId:56,tokenIn:'0x55d398326f99059ff775485246999027b3197955',tokenOut:token,amount:'10000000000000000000',exactOutput:false,maxHops:4,first:boundary,last:boundary,knownPools:[],children:[],tokenDecimals:{'0x55d398326f99059ff775485246999027b3197955':18,[token]:decimals[token]},context:{recipient:zero,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};

  currentTrace=trace;
  

  const client=spawn(process.execPath,['--input-type=module','-e',"\nconst input=JSON.parse(await new Promise(resolve=>{let s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>resolve(s));}));\nconst start=performance.now(),ms=n=>Math.round(n*10)/10,result={events:[]};\nconst response=await fetch(input.url,{method:'POST',headers:{'content-type':'application/json',accept:'application/vnd.muskswap.candidates.v2+ndjson'},body:input.body,signal:AbortSignal.timeout(40000)});\nresult.headersMs=ms(performance.now()-start);result.status=response.status;const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';\nfor(;;){const{value,done}=await reader.read();if(done)break;if(result.firstByteMs===undefined)result.firstByteMs=ms(performance.now()-start);buffer+=decoder.decode(value,{stream:true});let i;while((i=buffer.indexOf('\\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!line)continue;const e=JSON.parse(line),at=ms(performance.now()-start);result.events.push({t:at,type:e.type,groups:e.groups?.length,pools:e.pools?.length,states:e.states?.length,complete:e.complete});if(e.type==='candidates'&&e.groups.length&&result.firstCandidateMs===undefined)result.firstCandidateMs=at;if(e.type==='quote'){result.firstQuoteMs??=at;result.quote=e.quote;result.routeId=e.routeId;}if(e.type==='end')result.end=e;}}\nresult.clientTotalMs=ms(performance.now()-start);console.log(JSON.stringify(result));"],{env:{},stdio:['pipe','pipe','pipe']});
  client.stdin.end(JSON.stringify({url:address+(quoteServer?'/v3/quote':'/internal/benchmark/candidates'),body:api.stringifyCandidates(input)}));
  let output='';client.stdout.on('data',c=>output+=c);
  await new Promise((resolve,reject)=>{client.on('error',()=>reject(Error('CLIENT_FAILED')));client.on('close',code=>code?reject(Error('CLIENT_FAILED')):resolve());});
  Object.assign(trace,JSON.parse(output));
  await service.flush();
  trace.totalMs=ms(performance.now()-trace.start);const used=process.cpuUsage(cpu);trace.cpuMs=ms((used.user+used.system)/1000);lag.disable();trace.maxLoopDelayMs=ms(lag.max/1e6);
  // Child-client and server clocks have different origins. Attribute server
  // work only up to its first socket write, clipping unfinished async spans.
  // Async spans overlap; their totals must not be added as a serial waterfall.
  const cutoff=trace.spans.find(s=>s.kind.startsWith('socket.')&&s.t>=trace.readyCandidatesMs)?.t??trace.totalMs;
  const spans=trace.spans.filter(s=>s.t<=cutoff),kinds={};
  for(const s of spans){const duration=Math.max(0,Math.min(s.end??cutoff,cutoff)-s.t),queue=Math.max(0,Math.min(s.start??s.t,cutoff)-s.t);
   const a=kinds[s.kind]??={count:0,totalMs:0,maxMs:0,queueMs:0,maxQueueMs:0};a.count++;a.totalMs=ms(a.totalMs+duration);a.maxMs=ms(Math.max(a.maxMs,duration));a.queueMs=ms(a.queueMs+queue);a.maxQueueMs=ms(Math.max(a.maxQueueMs,queue));}
  trace.beforeFirst=kinds;
  console.log(JSON.stringify({token,repeat,firstCandidateMs:trace.firstCandidateMs,totalMs:trace.totalMs,cpuMs:trace.cpuMs,maxLoopDelayMs:trace.maxLoopDelayMs,beforeFirst:kinds,readyCandidatesMs:trace.readyCandidatesMs,firstWriteMs:trace.spans.find(s=>s.kind==='http.write')?.t,socketWrite:trace.spans.find(s=>s.kind.startsWith('socket.')),receivedMs:trace.receivedMs,events:trace.events,reports:trace.reports,cpuSamples:trace.cpuSamples}));
  await writeFile(option('output','/tmp/muskswap-ei-benchmark.json'),api.stringifyCandidates({at:new Date().toISOString(),release,timing,decimals,traces}));
 }
 }finally{await app.close();await background.close();await computer.close();await store.close();}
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
   amount:'10000000000000000000',cacheMs:5000,computeThreads:2,rows:[]};
 const output=option('output','.tmp/backend-candidates-validation/stream-quote-live.json');
 const fs=await import('node:fs/promises'),path=await import('node:path');
 if(!path.resolve(output).includes(`${path.sep}.tmp${path.sep}`))throw Error('REPORT_PATH_REQUIRED');
 await fs.mkdir(path.dirname(output),{recursive:true});
 const computer=new ComputePool(2,new URL('./dist/compute-worker.mjs',import.meta.url));
 for(const [method,kind] of [['compute','groups'],['scope','scope']]){
  const original=computer[method].bind(computer);
  computer[method]=async(...args)=>{
   const owner=ctx.getStore()?.row,start=performance.now(),row={atMs:owner?ms(start-owner.start):0,kind};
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
  const sources=(input,chain)=>candidateSources(input,chain).map(source=>({...source,run:async(signal,context)=>{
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
const stopRpcTiming=process.argv.includes('--rpc-timing')?observeRpcHttp():()=>{};
(process.argv.includes('--batch-replay')?batchReplay():process.argv.includes('--fast-compare')||process.argv.includes('--history-compare')?fastCompare():process.argv.includes('--quote-replay')?quoteReplay():process.argv.includes('--quote-local')?quoteLocal():main())
 .catch(e=>{console.error(JSON.stringify({auditError:safeError(e)}));process.exitCode=1;}).finally(stopRpcTiming);
