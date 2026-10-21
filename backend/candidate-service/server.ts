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
// Credentials are loaded by the process only, never logged or returned to callers.
const mysql=process.env.CANDIDATE_MYSQL_URL,redis=process.env.CANDIDATE_REDIS_URL;
if(!mysql||!redis)throw Error('CANDIDATE_DATABASE_CONFIGURATION_REQUIRED');
const background=await configuredSubgraphs(code=>console.error(code));
const store=await MysqlRedisPoolStore.connect(mysql,redis,code=>console.error(code),process.env.CANDIDATE_MYSQL_CA);
const work=new SharedWork(undefined,code=>console.error(code)),services=new Map<string,CandidateService>();
const probeArtifacts=JSON.parse(await readFile(new URL('./quote-probe.json',import.meta.url),'utf8')) as ProbeArtifacts;
const computer=new ComputePool(2,undefined,256,()=>{
  console.error('COMPUTE_POOL_FAILED');
  // Exhausted worker recovery is a service failure. Let systemd restart the
  // process instead of continuing to advertise a healthy, unusable pool.
  setTimeout(()=>process.exit(1),5000).unref();
  void app.close().finally(()=>process.exit(1));
});
const serviceKey=(chainId:number,metric:boolean)=>`${chainId}:${metric&&!!candidateChain(chainId).deployment.metric}`;
const resolve=(chainId:number,metric=false)=>{
  const key=serviceKey(chainId,metric);let service=services.get(key);if(service)return service;
  const chain=candidateChain(chainId,metric),url=process.env[`CANDIDATE_RPC_${chainId}`];if(!url)throw Error('CANDIDATE_RPC_NOT_CONFIGURED');
  const state=new PoolState(chain,candidateRpc(chainId,url,work));
  service=new CandidateService(chain,state,store,work,undefined,code=>console.error(code),
    input=>background.trigger(input,chain,state,rows=>service!.learnIdentities(rows)),computer);
  services.set(key,service);return service;
};
const quotes=new Map<string,QuoteService>();
const app=candidateApp(resolve,(chainId,metric=false)=>{
  const key=serviceKey(chainId,metric);let service=quotes.get(key);if(service)return service;
  const candidates=resolve(chainId,metric);
  service=new QuoteService(candidates,new AggregatorClient(quoteDeployment(chainId,metric),candidateRpc(chainId,process.env[`CANDIDATE_RPC_${chainId}`]!,work)),probeArtifacts,undefined,code=>console.error(code),store);
  quotes.set(key,service);return service;
});
app.addHook('onClose',async()=>{
  await background.close();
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
