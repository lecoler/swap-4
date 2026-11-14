import { candidateApp } from './app';
import { candidateChain,quoteDeployment } from './chains';
import { CandidateService } from './service';
import { PoolState,candidateRpc } from './pool-state';
import { MysqlRedisPoolStore } from './storage';
import { SharedWork } from './work';
import { configuredSubgraphs } from './subgraph-config';
import { ComputePool } from './compute-pool';
import { closeSourceConnections } from './sources';
import { QuoteService } from './quote-service';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { readFile } from 'node:fs/promises';
import type { ProbeArtifacts } from './probe-client';
import { logReport } from './diagnostics';
import { sourceDiscovery } from './discovery';
import { readyCandidateRpcs, closeCandidateRpcs } from './rpc';
import { startMemoryMonitor } from './memory-monitor';
import { startCacheMaintenance } from './cache-maintenance';
// Credentials are loaded by the process only, never logged or returned to callers.
const mysql=process.env.CANDIDATE_MYSQL_URL,redis=process.env.CANDIDATE_REDIS_URL;
if(!mysql||!redis)throw Error('CANDIDATE_DATABASE_CONFIGURATION_REQUIRED');
const background=await configuredSubgraphs(logReport);
const store=await MysqlRedisPoolStore.connect(mysql,redis,logReport,process.env.CANDIDATE_MYSQL_CA);
const work=new SharedWork(undefined,logReport),services=new Map<string,CandidateService>();
const states=new Map<string,PoolState>();
// Restore endpoint isolation before accepting traffic; quote calls never read Redis health.
for(const chainId of [1,56,8453,42161,196,4663]){
  const url=process.env[`CANDIDATE_RPC_${chainId}`];if(url)candidateRpc(chainId,url,work,store);
}
await readyCandidateRpcs(work);
const probeArtifacts=JSON.parse(await readFile(new URL('./quote-probe.json',import.meta.url),'utf8')) as ProbeArtifacts;
const computer=new ComputePool(2,undefined,256,()=>{
  logReport('COMPUTE_POOL_FAILED',{reason:'ALL_WORKERS_UNRECOVERABLE'});
  // Only an entirely unusable pool hands recovery to systemd.
  setTimeout(()=>process.exit(1),5000).unref();
  void app.close().finally(()=>process.exit(1));
},logReport,true);
const serviceKey=(chainId:number,metric:boolean)=>`${chainId}:${metric&&!!candidateChain(chainId).deployment.metric}`;
const resolve=(chainId:number,metric=false)=>{
  const key=serviceKey(chainId,metric);let service=services.get(key);if(service)return service;
  const chain=candidateChain(chainId,metric),url=process.env[`CANDIDATE_RPC_${chainId}`];if(!url)throw Error('CANDIDATE_RPC_NOT_CONFIGURED');
  const state=new PoolState(chain,candidateRpc(chainId,url,work),computer);
  states.set(key,state);
  service=new CandidateService(chain,state,store,work,undefined,logReport,
    input=>background.trigger(input,chain,{identify:hints=>state.identifyAsync(hints)},rows=>service!.learnIdentities(rows)),computer);
  services.set(key,service);return service;
};
const quotes=new Map<string,QuoteService>();
const app=candidateApp(resolve,(chainId,metric=false)=>{
  const key=serviceKey(chainId,metric);let service=quotes.get(key);if(service)return service;
  const candidates=resolve(chainId,metric);
  service=new QuoteService(candidates,new AggregatorClient(quoteDeployment(chainId,metric),candidateRpc(chainId,process.env[`CANDIDATE_RPC_${chainId}`]!,work)),probeArtifacts,undefined,logReport,store);
  quotes.set(key,service);return service;
});
const discovery=sourceDiscovery(work);
const maintenance=startCacheMaintenance(()=>[discovery,background,...services.values()]);
const memoryMonitor=startMemoryMonitor(app.server,()=>computer.activity(),undefined,()=>({
  discovery:discovery.activity(),work:work.activity(),storage:store.activity(),subgraph:background.activity(),
  services:[...services].map(([key,service])=>({key,...service.activity(),depth:states.get(key)!.activity(),...quotes.get(key)?.activity()})),
}));
app.addHook('onClose',async()=>{
  await maintenance.close();
  memoryMonitor.close();
  await background.close();
  await sourceDiscovery(work).close();
  await closeCandidateRpcs(work);
  await computer.close();
  await Promise.all([...services.values()].map(async service=>{if(!await service.flush())console.error('POOL_WRITE_PENDING_AT_CLOSE');}));
  closeSourceConnections();
  await Promise.all([...quotes.values()].map(service=>service.flushHistory()));
  await store.close();
});
await app.listen({host:process.env.CANDIDATE_HOST??'127.0.0.1',port:Number(process.env.CANDIDATE_PORT??18066)});
for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{
  void app.close().catch(()=>{console.error('CANDIDATE_SHUTDOWN_FAILED');process.exitCode=1;});
});
