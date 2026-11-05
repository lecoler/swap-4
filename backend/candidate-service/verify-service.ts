import { readFile,writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import { isIP } from 'node:net';
import { createPool } from 'mysql2/promise';
import { createClient } from 'redis';
import { RPC_PROBE_TARGET, RPC_PROBE_CODE, RPC_PROBE_RESULT, rpcHealthKey, parseRpcHealth } from './rpc-health';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { stringifyCandidates,parseCandidates,type CandidateStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { CANDIDATE_COMPACT_MEDIA,candidateWireDecoder,type CompactCandidateEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { decodeQuote,type QuoteStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import { candidateRpcUrls } from './rpc-config.mjs';
import { candidateRpc } from './rpc';
import { SharedWork } from './work';
import { FILL_HISTORY } from './storage';
import { quoteConfig } from './adapter-config';

async function verifyRpc() {
  // Program-only secret loading. Reports identify nodes by ordinal, never URL.
  const config=JSON.parse(await readFile('/etc/muskswap-candidate/runtime.json','utf8'));
  const checks:{chain:number;node:number;chainOk:boolean;overrideOk:boolean;ms:number;errorCode?:string|number}[]=[];
  const selectedChain=Number(process.argv.find(a=>a.startsWith('--rpc-chain='))?.split('=')[1]);
  const selectedNode=Number(process.argv.find(a=>a.startsWith('--rpc-node='))?.split('=')[1]);
  for(const chain of [1,56,8453,42161,196,4663]){
    if(selectedChain&&chain!==selectedChain)continue;
    if(!config[`CANDIDATE_RPC_${chain}`])continue;
    for(const [index,url] of candidateRpcUrls(config[`CANDIDATE_RPC_${chain}`]).entries()){
      if(selectedNode&&index+1!==selectedNode)continue;
      const rpc=candidateRpc(chain,url,new SharedWork()),start=performance.now();
      let chainOk=false,overrideOk=false;let errorCode:number|string|undefined;
      try{
        chainOk=Number(await rpc.request({method:'eth_chainId'}))===chain;
        const to='0x0000000000000000000000000000000000000001';
        // Use a non-precompile address; return 42 only if code override works.
        const target=RPC_PROBE_TARGET;
        const result=await rpc.request({method:'eth_call',params:[{to:target,from:to},'latest',
          {[target]:{code:RPC_PROBE_CODE}}]} as never);
        overrideOk=result===RPC_PROBE_RESULT;
      }catch(error){
        for(let e=error as {status?:number;code?:number;cause?:unknown},i=0;e&&i<10;e=e.cause as typeof e,i++){
          if(typeof e.status==='number')errorCode=`HTTP_${e.status}`;
          else if(errorCode===undefined&&typeof e.code==='number')errorCode=e.code;
        }
        errorCode??='RPC_UNAVAILABLE';
      }
      const row={chain,node:index+1,chainOk,overrideOk,ms:Math.round(performance.now()-start),errorCode};
      checks.push(row);console.log(JSON.stringify({check:'rpc-node',...row}));
    }
  }
  console.log(JSON.stringify({check:'rpc-capabilities',checks}));
  // Unavailable nodes are isolated by the runtime; every enabled chain still
  // needs a verified usable node. A responsive node on the wrong chain is unsafe.
  if(!checks.length||checks.some(c=>!c.chainOk&&!c.errorCode)||
    [...new Set(checks.map(c=>c.chain))].some(chain=>!checks.some(c=>c.chain===chain&&c.chainOk&&c.overrideOk)))throw Error();
}

async function inspectRpcHealth(){
  const config=JSON.parse(await readFile('/etc/muskswap-candidate/runtime.json','utf8'));
  const redis=createClient({url:config.CANDIDATE_REDIS_URL,socket:{connectTimeout:3000,reconnectStrategy:false}});
  redis.on('error',()=>{}); // main emits only SERVICE_VERIFICATION_FAILED.
  try{
    await redis.connect();
    for(const chain of [1,56,8453,42161,196,4663]){
      if(!config[`CANDIDATE_RPC_${chain}`])continue;
      const keys=candidateRpcUrls(config[`CANDIDATE_RPC_${chain}`]).map(url=>rpcHealthKey(chain,url));
      const rows=(await redis.mGet(keys)).map(parseRpcHealth);
      console.log(JSON.stringify({check:'rpc-health-records',chain,nodes:rows.map((r,i)=>({node:i+1,persisted:!!r,
        ...(r?{kind:r.kind,failures:r.failures,step:r.step,until:r.until}: {})}))}));
    }
  }finally{if(redis.isOpen)redis.destroy();}
}

async function main(){
  if(process.argv.includes('--quote-config')){
    const endpoint=process.argv.includes('--public')?'https://api.muskswap.ai':'http://127.0.0.1:18066';
    const response=await fetch(`${endpoint}/quote/config`,{headers:{origin:'http://192.168.31.200:3000','user-agent':'MuskSwapDeploymentCheck'},signal:AbortSignal.timeout(10000)});
    if(!response.ok||!response.headers.get('cache-control')?.includes('no-store'))throw Error();
    const config=await response.json() as typeof quoteConfig;
    if(JSON.stringify(config)!==JSON.stringify(quoteConfig))throw Error();
    console.log(JSON.stringify({check:'quote-config',chains:Object.keys(config.chains).map(Number),adapters:Object.values(config.chains).reduce((n,c)=>n+Object.keys(c.adapters).length,0),noStore:true}));return;
  }
  if(process.argv.includes('--rpc-health'))return inspectRpcHealth();
  if(process.argv.includes('--rpc-check'))return verifyRpc();
  const option=(name:string,fallback:string)=>process.argv.find(arg=>arg.startsWith(`--${name}=`))?.slice(name.length+3)??fallback;
  const publicCheck=process.argv.includes('--public');
  const quoteMode=!process.argv.includes('--candidate-benchmark');
  const history=process.argv.includes('--history');
  if(publicCheck&&!quoteMode)throw Error();
  const route=quoteMode?'/v3/quote':'/internal/benchmark/candidates';
  const repeatAtFirst=process.argv.includes('--repeat-at-first');
  const origin=option('origin','https://muskswap.club');
  const compact=process.argv.includes('--compact');
  const tokens=option('tokens','0x87033d521f1a5db206860f2688ca161719f85187').toLowerCase().split(',');
  const initialAmount=option('amount','1000000000000000000'),repeatAmount=option('repeat-amount',initialAmount),repetitions=process.argv.includes('--repeat')?2:1;
  const chainId=Number(option('chain','56')),inputToken=option('input-token','0x55d398326f99059ff775485246999027b3197955').toLowerCase();
  const inputDecimals=Number(option('input-decimals','18'));
  if(![1,56,8453,42161,196,4663].includes(chainId)||!/^0x[0-9a-f]{40}$/.test(inputToken)||!Number.isInteger(inputDecimals)||inputDecimals<0||inputDecimals>255)throw Error();
  const waitMs=Number(option('fresh-wait-ms','0')),output=option('report','');
  const timeoutMs=Number(option('timeout-ms','40000'));
  const traceChunks=process.argv.includes('--trace-chunks'),direct=process.argv.includes('--direct-origin');
  const connectAddress=option('connect-address','119.8.120.179');
  const requestPrefix=option('request-prefix','');
  if(!/^[a-zA-Z0-9_-]{0,64}$/.test(requestPrefix)||direct&&(!publicCheck||!traceChunks||!isIP(connectAddress)))throw Error();
  if(!tokens.every(t=>/^0x[0-9a-f]{40}$/.test(t))||![initialAmount,repeatAmount].every(a=>/^[1-9]\d*$/.test(a))||!Number.isInteger(waitMs)||waitMs<0||waitMs>60000||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>120000)throw Error();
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
    const observedAt=Date.now(), newer=JSON.stringify({observedAt,expiresAt:observedAt+15000,legs:[]});
    try{
      const tx=redis.multi();
      tx.eval(FILL_HISTORY,{keys:[key],arguments:[String(observedAt),newer,'15000']});
      tx.eval(FILL_HISTORY,{keys:[key],arguments:[String(observedAt-1),JSON.stringify({observedAt:observedAt-1}),'15000']});
      const saved=await tx.exec();
      if(Number(saved[0])!==1||Number(saved[1])!==0||(await redis.mGet([key]))[0]!==newer)throw Error();
    }finally{await redis.del(key);}
    console.log('PRIVATE_STORAGE_TLS_AND_CACHE_OK');
  }finally{await db.end();if(redis.isOpen)redis.destroy();}
  }
  const modes=process.argv.includes('--ei-only')?[false]:[false,true];
  for(const token of tokens)for(const exactOutput of modes){
   let previousStates=new Map<string,number>();
   if(waitMs)await delay(waitMs);
   let warm:Promise<void>|undefined;
   async function run(repeat:number){
    const amount=repeat?repeatAmount:initialAmount;
    const start=performance.now(),elapsed=()=>Math.round((performance.now()-start)*10)/10;
    let first:number|undefined,firstLine:number|undefined,firstByte:number|undefined,count=0,end=false,complete=false,buffer='',bytes=0,firstGroups=0;
    const identities=new Map<string,number>(),states=new Map<string,number>(),events:unknown[]=[],chunks:unknown[]=[];
    let quotes=0,lastQuote:unknown,firstQuoteExpiry:number|undefined,historyMs:number|undefined;const errors:string[]=[];
    const connection:Record<string,number|string|boolean>={};
    const observations:number[]=[];
    const decode=candidateWireDecoder();
    const input={version:1,requestId:requestPrefix+randomUUID(),chainId,
      tokenIn:inputToken,tokenOut:token,
      amount,exactOutput,maxHops:4,first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],...(history?{history:true}:{}),
      ...(process.argv.includes('--metric')?{metric:true}:{}),
      tokenDecimals:{[inputToken]:inputDecimals,[token]:decimals},
      account:'0x1111111111111111111111111111111111111111',
      context:{recipient:'0x1111111111111111111111111111111111111111',finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
    const headers={'content-type':'application/json',
      ...(compact?{accept:CANDIDATE_COMPACT_MEDIA}:{}),
      ...(publicCheck?{origin,'user-agent':'MuskSwapDeploymentCheck'}:{})};
    const body=stringifyCandidates(input),signal=AbortSignal.timeout(timeoutMs);
    // The diagnostic transport keeps the domain/SNI and normal certificate
    // validation. Only DNS resolution changes when bypassing the CDN.
    const response=publicCheck&&traceChunks?await new Promise<Response>((resolve,reject)=>{
      const request=httpsRequest(endpoint+route,{method:'POST',headers:{...headers,'content-length':Buffer.byteLength(body),'accept-encoding':'identity'},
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
    }):await fetch(endpoint+route,{method:'POST',headers,body,signal});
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
        if(quoteMode){
          const event=JSON.parse(line) as QuoteStreamEvent;
          if(event.version!==1||event.requestId!==input.requestId||event.sequence!==events.length+1||end)throw Error();
          if(event.type==='quote'){
            const quote=decodeQuote(event.quote);
            if(quote.amountIn!==BigInt(amount)&&!exactOutput||quote.amountOut<BigInt(amount)&&exactOutput)throw Error();
            if(event.expiresAt-event.quotedAt!==5000)throw Error();
            quotes++;lastQuote=event.quote;
            if(first===undefined){
              first=elapsed();firstLine=lineReceivedMs;firstQuoteExpiry=event.expiresAt-Date.now();
              if(repeatAtFirst&&repeat===0&&repetitions>1){warm=run(1);void warm.catch(()=>undefined);} // Awaited and reported below.
            }
          }else if(event.type==='end'){end=true;complete=event.complete;if(event.hasQuote!==!!quotes)throw Error();}
          else if(event.type==='history'){if(!history||historyMs!==undefined)throw Error();historyMs=elapsed();}
          else if(event.type==='error')errors.push(event.code);
          else throw Error();
          events.push({ms:elapsed(),lineBytes:Buffer.byteLength(line)+1,type:event.type,
            ...(event.type==='end'?{complete:event.complete,sourcesComplete:event.sourcesComplete,evaluationComplete:event.evaluationComplete}:{})});
          continue;
        }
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
    const row={check:quoteMode?'quote-stream':'candidate-stream',at:new Date().toISOString(),requestId:input.requestId,chainId,inputToken,token,amount,repeat,direction:exactOutput?'EO':'EI',
      status:response.status,allowOrigin:response.headers.get('access-control-allow-origin'),headersMs,firstByteMs:firstByte??null,
      ...(traceChunks?{requestedOriginAddress:direct?connectAddress:undefined,firstCandidateLineMs:firstLine??null,connection,chunks,responseHeaders:Object.fromEntries(
        ['server','content-type','content-encoding','transfer-encoding','cache-control','x-accel-buffering','via','x-cache'].map(name=>[name,response.headers.get(name)]))}:{}),
      ...(quoteMode?{firstQuoteMs:first??null,historyMs:historyMs??null,quotes,firstQuoteRemainingMs:firstQuoteExpiry,lastQuote,errors}:{firstCandidateMs:first??null}),
      totalMs:elapsed(),firstGroups,groups:count,pools:identities.size,
      protocols:[...identities.values()].reduce<Record<string,number>>((out,id)=>(out[id]=(out[id]??0)+1,out),{}),
      snapshots:states.size,sharedSnapshots,maxReceivedStateAgeMs:observations.length?Math.max(...observations):null,
      bytes,end,complete,compact,events};
    results.push(row);console.log(JSON.stringify({...row,lastQuote:undefined,chunks:undefined}));previousStates=states;
    if(!end||!(quoteMode?quotes:count)||buffer.trim())throw Error();
   }
   try{
     await run(0);
     if(warm)await warm;else if(repetitions>1)await run(1);
   }finally{
     if(warm)await Promise.allSettled([warm]);
     if(output)await writeFile(output,JSON.stringify({endpoint:endpoint+route,origin,cacheWaitMs:waitMs,repeatAtFirst,results},null,2));
   }
  }
}
main().catch(()=>{console.error('SERVICE_VERIFICATION_FAILED');process.exitCode=1;});
