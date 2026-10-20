import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createPool } from 'mysql2/promise';
import { createClient } from 'redis';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { stringifyCandidates,parseCandidates,type CandidateStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { CANDIDATE_COMPACT_MEDIA,candidateWireDecoder,type CompactCandidateEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';

async function main(){
  const publicCheck=process.argv.includes('--public');
  const origin=process.argv.find(arg=>arg.startsWith('--origin='))?.slice('--origin='.length)??'https://muskswap.club';
  const compact=process.argv.includes('--compact');
  const endpoint=publicCheck?'https://api.muskswap.ai':'http://127.0.0.1:18066';
  if(!publicCheck){
  const config=JSON.parse(await readFile('/etc/muskswap-candidate/runtime.json','utf8'));
  const db=createPool({uri:config.CANDIDATE_MYSQL_URL,ssl:{ca:await readFile(config.CANDIDATE_MYSQL_CA),rejectUnauthorized:true},connectTimeout:3000});
  const redis=createClient({url:config.CANDIDATE_REDIS_URL,socket:{connectTimeout:3000,reconnectStrategy:false}});
  redis.on('error',()=>{}); // The awaited operation reports a sanitized failure below.
  try{
    const [rows]=await db.query('SELECT VERSION() AS version');
    if((rows as {version:string}[])[0].version!=='8.0.37')throw Error();
    const [tls]=await db.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    if(!(tls as {Value:string}[])[0]?.Value)throw Error();
    await db.execute('SELECT chain_id FROM candidate_pools LIMIT 1');
    await db.execute('SELECT observed_at FROM candidate_pool_states LIMIT 1');
    await redis.connect();await redis.ping();
    const key=`candidate:deploy-check:${randomUUID()}`;
    await redis.set(key,'ok',{EX:15});
    if(await redis.get(key)!=='ok')throw Error();await redis.del(key);
    console.log('PRIVATE_STORAGE_TLS_AND_CACHE_OK');
  }finally{await db.end();if(redis.isOpen)redis.destroy();}
  }
  const health=await fetch(endpoint+(publicCheck?'/v2/health':'/health'),{signal:AbortSignal.timeout(5000)});
  if(!health.ok||(await health.json() as {status:string}).status!=='ready')throw Error();
  for(const exactOutput of [false,true]){
    const start=Date.now();let first:number|undefined,firstByte:number|undefined,count=0,end=false,complete=false,buffer='',bytes=0;
    const decode=candidateWireDecoder();
    const input={version:1,requestId:randomUUID(),chainId:56,
      tokenIn:'0x55d398326f99059ff775485246999027b3197955',tokenOut:'0x87033d521f1a5db206860f2688ca161719f85187',
      amount:'1000000000000000000',exactOutput,maxHops:4,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],
      tokenDecimals:{'0x55d398326f99059ff775485246999027b3197955':18,'0x87033d521f1a5db206860f2688ca161719f85187':18},
      context:{recipient:'0x0000000000000000000000000000000000000000',finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
    const response=await fetch(endpoint+'/v2/candidates',{method:'POST',headers:{'content-type':'application/json',
      ...(compact?{accept:CANDIDATE_COMPACT_MEDIA}:{}),
      ...(publicCheck?{origin,'user-agent':'MuskSwapDeploymentCheck'}:{})},
      body:stringifyCandidates(input),signal:AbortSignal.timeout(40000)});
    if(!response.ok||!response.body)throw Error();
    const headersMs=Date.now()-start;
    const reader=response.body.getReader(),decoder=new TextDecoder();
    for(;;){const {value,done}=await reader.read();if(done)break;
      if(value.length){firstByte??=Date.now()-start;bytes+=value.length;}buffer+=decoder.decode(value,{stream:true});
      let at:number;while((at=buffer.indexOf('\n'))>=0){const wire=parseCandidates(buffer.slice(0,at)) as CandidateStreamEvent|CompactCandidateEvent;
        const event=wire.version===2?decode(wire):wire;buffer=buffer.slice(at+1);
        if(event.type==='candidates'){if(event.groups.length)first??=Date.now()-start;count+=event.groups.length;}
        if(event.type!=='candidates'&&event.type!=='end')throw Error();
        if(event.type==='end'){end=true;complete=event.complete;}
      }
    }
    console.log(JSON.stringify({check:'candidate-stream',direction:exactOutput?'EO':'EI',headersMs,firstByteMs:firstByte??null,
      firstCandidateMs:first??null,totalMs:Date.now()-start,groups:count,bytes,end,complete,compact}));
    if(!end||!count)throw Error();
  }
}
main().catch(()=>{console.error('CANDIDATE_VERIFICATION_FAILED');process.exitCode=1;});
