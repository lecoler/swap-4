// Isolated, read-only production-data benchmark. Run from the release directory
// with Node --experimental-vm-modules. Only the requested bundle is evaluated;
// the application bootstrap is excluded. No SQL writes, no service restart.
// --bundle-dir=/absolute/dist --output=/tmp/result.json [--tokens=0x...,0x...]

import vm from 'node:vm';
import {ServerResponse} from 'node:http';
import {Socket} from 'node:net';
import {spawn} from 'node:child_process';
import {readFile,writeFile,realpath} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {AsyncLocalStorage} from 'node:async_hooks';
const ctx=new AsyncLocalStorage(),traces=[];
const ms=n=>Math.round(n*10)/10;
const safeError=e=>/^[A-Z][A-Z_0-9:.-]{1,90}$/.test(e?.message??'')?e.message:e?.name??'Error';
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
 '\nexport {CandidateService,PoolState,candidateRpc,candidateChain,MysqlRedisPoolStore,MemoryPoolStore,SharedWork,ComputePool,candidateSources,candidateTiming,recordId,parseCandidates,stringifyCandidates,candidateApp,CandidateStream,configuredSubgraphs};'+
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
 work.quota=(scope,deadline,run,priority)=>timed(scope.startsWith('rpc:')?'rpc.request':'source.request',{scope,urgent:!!priority?.urgent},row=>
  quota(scope,deadline,signal=>{
   if(row){row.start=ms(performance.now()-ctx.getStore().trace.start);row.queueMs=ms(row.start-row.t);}
   return run(signal);
  },priority));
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
 const app=api.candidateApp(()=>service);
 app.addHook('onRequest',async(req,reply)=>{responseTrace.set(reply.raw,currentTrace);responseTrace.set(reply.raw.socket,currentTrace);currentTrace.receivedMs=ms(performance.now()-currentTrace.start);});
 const originalStream=service.stream.bind(service);
 service.stream=(input,send,signal)=>ctx.run({trace:currentTrace,id:0},()=>originalStream(input,send,signal));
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
 const tokens=option('tokens','0x46f2564e0fa8248d15125e7e54173cfbdef91be7,0xd89b7dd376e671c124352267516bef1c2cc231a3,0xaa242a47f4cc074e59cbc7d65309b1f21202aaa3,0xc12efb9e4a1a753e7f6523482c569793c2271dbb,0x904567252d8f48555b7447c67dca23f0372e16be').split(',');
 const decimals={};for(const token of tokens){try{decimals[token]=Number(BigInt((await rpc.call({to:token,data:'0x313ce567',batch:false})).data));}catch{throw Error('TOKEN_DECIMALS_FAILED');}}
 console.log(JSON.stringify({setup:true,release,timing,decimals}));
 try{
 for(const token of tokens)for(const repeat of [0,1]){
  const trace={token,repeat,start:performance.now(),serial:0,spans:[],events:[],reports:[]};traces.push(trace);
  const lag=monitorEventLoopDelay({resolution:10});lag.enable();const cpu=process.cpuUsage();
  const input={version:1,requestId:'phase-audit-'+Date.now(),chainId:56,tokenIn:'0x55d398326f99059ff775485246999027b3197955',tokenOut:token,amount:'10000000000000000000',exactOutput:false,maxHops:4,first:boundary,last:boundary,knownPools:[],children:[],tokenDecimals:{'0x55d398326f99059ff775485246999027b3197955':18,[token]:decimals[token]},context:{recipient:zero,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};

  currentTrace=trace;
  

  const client=spawn(process.execPath,['--input-type=module','-e',"\nconst input=JSON.parse(await new Promise(resolve=>{let s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>resolve(s));}));\nconst start=performance.now(),ms=n=>Math.round(n*10)/10,result={events:[]};\nconst response=await fetch(input.url,{method:'POST',headers:{'content-type':'application/json',accept:'application/vnd.muskswap.candidates.v2+ndjson'},body:input.body,signal:AbortSignal.timeout(40000)});\nresult.headersMs=ms(performance.now()-start);result.status=response.status;const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';\nfor(;;){const{value,done}=await reader.read();if(done)break;if(result.firstByteMs===undefined)result.firstByteMs=ms(performance.now()-start);buffer+=decoder.decode(value,{stream:true});let i;while((i=buffer.indexOf('\\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!line)continue;const e=JSON.parse(line),at=ms(performance.now()-start);result.events.push({t:at,type:e.type,groups:e.groups?.length,pools:e.pools?.length,states:e.states?.length,complete:e.complete});if(e.type==='candidates'&&e.groups.length&&result.firstCandidateMs===undefined)result.firstCandidateMs=at;}}\nresult.clientTotalMs=ms(performance.now()-start);console.log(JSON.stringify(result));"],{env:{},stdio:['pipe','pipe','pipe']});
  client.stdin.end(JSON.stringify({url:address+'/v2/candidates',body:api.stringifyCandidates(input)}));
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
main().catch(e=>{console.error(JSON.stringify({auditError:safeError(e)}));process.exitCode=1;});
