import { candidateApp } from './app';
import { candidateChain } from './chains';
import { CandidateService } from './service';
import { PoolState,candidateRpc } from './pool-state';
import { MysqlRedisPoolStore } from './storage';
import { SharedWork } from './work';
import { configuredSubgraphs } from './subgraph-config';
import { ComputePool } from './compute-pool';
import { closeSourceConnections } from './sources';
// Credentials are loaded by the process only, never logged or returned to callers.
const mysql=process.env.CANDIDATE_MYSQL_URL,redis=process.env.CANDIDATE_REDIS_URL;
if(!mysql||!redis)throw Error('CANDIDATE_DATABASE_CONFIGURATION_REQUIRED');
const background=await configuredSubgraphs(code=>console.error(code));
const store=await MysqlRedisPoolStore.connect(mysql,redis,code=>console.error(code),process.env.CANDIDATE_MYSQL_CA);
const work=new SharedWork(undefined,code=>console.error(code)),services=new Map<number,CandidateService>();
const computer=new ComputePool(2,undefined,256,()=>{
  console.error('COMPUTE_POOL_FAILED');
  // Exhausted worker recovery is a service failure. Let systemd restart the
  // process instead of continuing to advertise a healthy, unusable pool.
  setTimeout(()=>process.exit(1),5000).unref();
  void app.close().finally(()=>process.exit(1));
});
const app=candidateApp(chainId=>{
  let service=services.get(chainId);if(service)return service;
  const chain=candidateChain(chainId),url=process.env[`CANDIDATE_RPC_${chainId}`];if(!url)throw Error('CANDIDATE_RPC_NOT_CONFIGURED');
  const state=new PoolState(chain,candidateRpc(chainId,url,work));
  service=new CandidateService(chain,state,store,work,undefined,code=>console.error(code),
    input=>background.trigger(input,chain,state,rows=>service!.learnIdentities(rows)),computer);
  services.set(chainId,service);return service;
});
app.addHook('onClose',async()=>{
  await background.close();
  await computer.close();
  await Promise.all([...services.values()].map(async service=>{if(!await service.flush())console.error('POOL_WRITE_PENDING_AT_CLOSE');}));
  closeSourceConnections();
  await store.close();
});
app.get('/health',async()=>({service:'muskswap-candidates',status:'ready',subgraph:'background'}));
await app.listen({host:process.env.CANDIDATE_HOST??'127.0.0.1',port:Number(process.env.CANDIDATE_PORT??18066)});
for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{
  void app.close().catch(()=>{console.error('CANDIDATE_SHUTDOWN_FAILED');process.exitCode=1;});
});
