import { readFile,writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import { isIP } from 'node:net';
import { createPool } from 'mysql2/promise';
import { createClient } from 'redis';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { stringifyCandidates,parseCandidates,type CandidateStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { CANDIDATE_COMPACT_MEDIA,candidateWireDecoder,type CompactCandidateEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';

async function main(){
  const option=(name:string,fallback:string)=>process.argv.find(arg=>arg.startsWith(`--${name}=`))?.slice(name.length+3)??fallback;
  const publicCheck=process.argv.includes('--public');
  const origin=option('origin','https://muskswap.club');
  const compact=process.argv.includes('--compact');
  const tokens=option('tokens','0x87033d521f1a5db206860f2688ca161719f85187').toLowerCase().split(',');
  const amount=option('amount','1000000000000000000'),repetitions=process.argv.includes('--repeat')?2:1;
  const waitMs=Number(option('fresh-wait-ms','0')),output=option('report','');
  const traceChunks=process.argv.includes('--trace-chunks'),direct=process.argv.includes('--direct-origin');
  const connectAddress=option('connect-address','119.8.120.179');
  const requestPrefix=option('request-prefix','');
  if(!/^[a-zA-Z0-9_-]{0,64}$/.test(requestPrefix)||direct&&(!publicCheck||!traceChunks||!isIP(connectAddress)))throw Error();
  if(!tokens.every(t=>/^0x[0-9a-f]{40}$/.test(t))||!/^[1-9]\d*$/.test(amount)||!Number.isInteger(waitMs)||waitMs<0||waitMs>60000)throw Error();
  // Explicit token suites use the caller's verified decimals (18 by default).
  const decimals=Number(option('decimals','18'));
  if(!Number.isInteger(decimals)||decimals<0||decimals>255)throw Error();
  const results:unknown[]=[];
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
  const modes=process.argv.includes('--ei-only')?[false]:[false,true];
  for(const token of tokens)for(const exactOutput of modes){
   let previousStates=new Map<string,number>();
   if(waitMs)await delay(waitMs);
   for(let repeat=0;repeat<repetitions;repeat++){
    const start=performance.now(),elapsed=()=>Math.round((performance.now()-start)*10)/10;
    let first:number|undefined,firstLine:number|undefined,firstByte:number|undefined,count=0,end=false,complete=false,buffer='',bytes=0,firstGroups=0;
    const identities=new Map<string,number>(),states=new Map<string,number>(),events:unknown[]=[],chunks:unknown[]=[];
    const connection:Record<string,number|string|boolean>={};
    const observations:number[]=[];
    const decode=candidateWireDecoder();
    const input={version:1,requestId:requestPrefix+randomUUID(),chainId:56,
      tokenIn:'0x55d398326f99059ff775485246999027b3197955',tokenOut:token,
      amount,exactOutput,maxHops:4,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],
      tokenDecimals:{'0x55d398326f99059ff775485246999027b3197955':18,[token]:decimals},
      context:{recipient:'0x0000000000000000000000000000000000000000',finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
    const headers={'content-type':'application/json',
      ...(compact?{accept:CANDIDATE_COMPACT_MEDIA}:{}),
      ...(publicCheck?{origin,'user-agent':'MuskSwapDeploymentCheck'}:{})};
    const body=stringifyCandidates(input),signal=AbortSignal.timeout(40000);
    // The diagnostic transport keeps the domain/SNI and normal certificate
    // validation. Only DNS resolution changes when bypassing the CDN.
    const response=publicCheck&&traceChunks?await new Promise<Response>((resolve,reject)=>{
      const request=httpsRequest(endpoint+'/v2/candidates',{method:'POST',headers:{...headers,'content-length':Buffer.byteLength(body),'accept-encoding':'identity'},
        signal,...direct?{lookup:(_hostname,options,callback)=>{
          const family=isIP(connectAddress);
          if(options.all)callback(null,[{address:connectAddress,family}]);else callback(null,connectAddress,family);
        }}:{}},res=>{
        connection.httpVersion=res.httpVersion;
        const selected=new Headers();
        for(const [name,value] of Object.entries(res.headers))if(value!==undefined)selected.set(name,Array.isArray(value)?value.join(', '):value);
        resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>,{status:res.statusCode,headers:selected}));
      });
      request.once('error',reject);request.once('finish',()=>{connection.uploadMs=elapsed();});
      request.once('socket',socket=>{
        connection.reusedSocket=request.reusedSocket;
        socket.once('lookup',()=>{connection.dnsMs=elapsed();});
        socket.once('connect',()=>{connection.tcpMs=elapsed();});
        socket.once('secureConnect',()=>{connection.tlsMs=elapsed();connection.peer=socket.remoteAddress??'';});
      });request.end(body);
    }):await fetch(endpoint+'/v2/candidates',{method:'POST',headers,body,signal});
    if(!response.ok||!response.body)throw Error();
    const headersMs=elapsed();
    const reader=response.body.getReader(),decoder=new TextDecoder();
    for(;;){const {value,done}=await reader.read();if(done)break;
      if(value.length){firstByte??=elapsed();bytes+=value.length;
        if(traceChunks)chunks.push({ms:elapsed(),bytes:value.length,total:bytes,newlines:value.reduce((n,b)=>n+Number(b===10),0)});
      }buffer+=decoder.decode(value,{stream:true});
      let at:number;while((at=buffer.indexOf('\n'))>=0){
        const line=buffer.slice(0,at);buffer=buffer.slice(at+1);if(!line.trim())continue;
        const lineReceivedMs=elapsed();
        const wire=parseCandidates(line) as CandidateStreamEvent|CompactCandidateEvent;
        const event=wire.version===2?decode(wire):wire;
        if(event.requestId!==input.requestId||event.sequence!==events.length+1||end)throw Error();
        if(event.type==='candidates'){
          if(event.groups.length&&first===undefined){first=elapsed();firstLine=lineReceivedMs;firstGroups=event.groups.length;}count+=event.groups.length;
          for(const [i,pool] of event.pools.entries()){
            const id=poolIdentity(pool);identities.set(id,pool.protocol);
            const state=event.poolStates?.[i];if(state){states.set(id,state.observedAt);observations.push(Date.now()-state.observedAt);}
          }
        }
        if(event.type!=='candidates'&&event.type!=='end')throw Error();
        if(event.type==='end'){end=true;complete=event.complete;}
        events.push({ms:elapsed(),...(traceChunks?{lineReceivedMs}:{}),lineBytes:Buffer.byteLength(line)+1,type:event.type,...event.type==='candidates'?{groups:event.groups.length,pools:event.pools.length}: {complete:event.complete}});
      }
    }
    const sharedSnapshots=[...states].filter(([id,at])=>previousStates.get(id)===at).length;
    const row={check:'candidate-stream',at:new Date().toISOString(),requestId:input.requestId,token,amount,repeat,direction:exactOutput?'EO':'EI',
      status:response.status,allowOrigin:response.headers.get('access-control-allow-origin'),headersMs,firstByteMs:firstByte??null,
      ...(traceChunks?{requestedOriginAddress:direct?connectAddress:undefined,firstCandidateLineMs:firstLine??null,connection,chunks,responseHeaders:Object.fromEntries(
        ['server','content-type','content-encoding','transfer-encoding','cache-control','x-accel-buffering','via','x-cache'].map(name=>[name,response.headers.get(name)]))}:{}),
      firstCandidateMs:first??null,totalMs:elapsed(),firstGroups,groups:count,pools:identities.size,
      protocols:[...identities.values()].reduce<Record<string,number>>((out,id)=>(out[id]=(out[id]??0)+1,out),{}),
      snapshots:states.size,sharedSnapshots,maxReceivedStateAgeMs:observations.length?Math.max(...observations):null,
      bytes,end,complete,compact,events};
    results.push(row);console.log(JSON.stringify(row));previousStates=states;
    if(output)await writeFile(output,JSON.stringify({endpoint,origin,cacheWaitMs:waitMs,results},null,2));
    if(!end||!count||buffer.trim())throw Error();
   }
  }
}
main().catch(()=>{console.error('CANDIDATE_VERIFICATION_FAILED');process.exitCode=1;});
