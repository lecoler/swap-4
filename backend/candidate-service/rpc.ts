import { createPublicClient, createTransport, http, type Transport, type EIP1193RequestFn } from 'viem';
import type { AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { candidateRpcUrls } from './rpc-config.mjs';
import { rpcPriority, SharedWork } from './work';
import { AsyncLocalStorage } from 'node:async_hooks';

export const rpcSignal = new AsyncLocalStorage<AbortSignal>();

// One pool per chain/SharedWork: depth and quote clients share reservations and
// cooldowns. Nothing here caches quote results or broadcasts parallel copies.
const pools = new WeakMap<SharedWork, Map<number, { urls: string[]; rpc: AggregatorRpc }>>();
type Failure = { retry: boolean; limited?: boolean; retryAfter?: string; unsupportedOverride?: boolean; unavailable?: boolean };
function failure(error: unknown, override: boolean): Failure {
  let network=false;
  for (let e=error as {status?:number;code?:number;name?:string;message?:string;retryAfter?:string;cause?:unknown},i=0;e&&i<10;e=e.cause as typeof e,i++) {
    if(e.status!==undefined)return {retry:[401,403,404,408,429].includes(e.status)||e.status>=500,
      limited:e.status===429,retryAfter:e.retryAfter,unavailable:[401,403,404].includes(e.status)};
    const message=e.message??'';
    if(/execution reverted/i.test(message)||e.code===3)return {retry:false};
    if(e.code===429||e.code===-32005||/rate limit|too many requests|request limit|compute units.*exceed/i.test(message))
      return {retry:true,limited:true};
    if(override&&/state.?override.*(support|invalid|allow)|too many arguments|at most 2 arguments|expected.{0,12}2 (arguments|parameters)/i.test(message))
      return {retry:true,unsupportedOverride:true};
    if(/header not found|unknown block|missing trie|temporarily unavailable|timeout|timed out/i.test(message))
      return {retry:true};
    if(e.code!==undefined&&[-32600,-32601,-32602].includes(e.code))return {retry:false};
    if(e.name==='HttpRequestError'||e.name==='TimeoutError')network=true;
  }
  return {retry:network};
}
function cooldown(retryAfter?:string) {
  const seconds=retryAfter?.trim()?Number(retryAfter):NaN;
  const date=Date.parse(retryAfter??'');
  return Number.isFinite(seconds)?Date.now()+Math.max(1,seconds)*1000:
    Number.isFinite(date)?Math.max(Date.now()+1000,date):Date.now()+5000;
}

export function candidateRpc(chainId:number,url:string,work:SharedWork):AggregatorRpc {
  const urls=candidateRpcUrls(url),existing=pools.get(work)?.get(chainId);
  if(existing){
    if(existing.urls.length!==urls.length||existing.urls.some((u,i)=>u!==urls[i]))throw Error('RPC_POOL_CONFIGURATION_CHANGED');
    return existing.rpc;
  }
  let cursor=0;
  const transport:Transport=options=>{
    const nodes=urls.map((endpoint,index)=>({
      index,active:0,until:0,overrideUnsupported:false,
      transport:http(endpoint,{retryCount:0,timeout:10000,onFetchResponse:async response=>{
        // viem otherwise turns HTTP errors with JSON-RPC bodies into RPC errors,
        // discarding the HTTP status/Retry-After. Do not include URL/body here.
        if(!response.ok){
          await response.body?.cancel();
          throw Object.assign(Error('RPC_HTTP_ERROR'),{status:response.status,retryAfter:response.headers.get('retry-after')??undefined});
        }
      }})(options)
    }));
    return createTransport({
      key:'candidate-balanced',name:'Candidate balanced RPC',type:'custom',retryCount:0,
      request:(async(args,requestOptions)=>{
        if(!['eth_call','eth_chainId','eth_blockNumber','eth_getCode','eth_getBalance'].includes(args.method))throw Error('RPC_READ_ONLY_METHOD_REQUIRED');
        const deadline=Date.now()+15000,tried=new Set<number>();
        const override=args.method==='eth_call'&&Array.isArray(args.params)&&args.params.length>=3;
        const signal=requestOptions?.signal??rpcSignal.getStore();
        let last:unknown;
        while(tried.size<nodes.length){
          if(signal?.aborted)throw signal.reason;
          if(Date.now()>=deadline)throw Error('RPC_DEADLINE_EXCEEDED');
          const choices=nodes.filter(n=>!tried.has(n.index)&&n.until<=Date.now()&&!(override&&n.overrideUnsupported));
          choices.sort((a,b)=>a.active-b.active||((a.index-cursor+nodes.length)%nodes.length)-((b.index-cursor+nodes.length)%nodes.length));
          const node=choices[0];
          if(!node)break;
          tried.add(node.index);cursor=(node.index+1)%nodes.length;node.active++;
          let started=false;
          try{
            return await work.quota(`rpc:${chainId}:${node.index}`,deadline,async innerSignal=>{
              if(node.until>Date.now())throw Error('RPC_NODE_COOLDOWN');
              if(override&&node.overrideUnsupported)throw Error('RPC_OVERRIDE_UNSUPPORTED');
              started=true;return node.transport.request(args,{...requestOptions,signal:innerSignal,retryCount:0});
            },rpcPriority.getStore(),{signal,handleFailure:()=>{}});
          }catch(error){
            last=error;
            if(signal?.aborted)throw signal.reason;
            if(!(error instanceof Error&&['RPC_NODE_COOLDOWN','RPC_OVERRIDE_UNSUPPORTED','SOURCE_QUEUE_FULL'].includes(error.message)))
              work.reportFailure(started?'RPC_REQUEST_FAILED':'RPC_QUEUE_FAILED',error,{chainId,node:node.index+1,stage:args.method});
            if(Date.now()>=deadline)throw Error('RPC_DEADLINE_EXCEEDED');
            if(error instanceof Error&&['RPC_NODE_COOLDOWN','RPC_OVERRIDE_UNSUPPORTED','SOURCE_QUEUE_FULL'].includes(error.message))continue;
            const kind=failure(error,override);
            if(!kind.retry)throw error;
            if(kind.unsupportedOverride)node.overrideUnsupported=true;
            else node.until=Math.max(node.until,kind.limited?cooldown(kind.retryAfter):Date.now()+(kind.unavailable?60000:3000));
          }finally{node.active--;}
        }
        const eligible=nodes.filter(n=>!(override&&n.overrideUnsupported)),now=Date.now();
        if(eligible.length&&eligible.every(n=>n.until>now)){
          // The batch retry must wait for an actually usable node, including
          // 5xx/network cooldowns, rather than spend its retry while all are held.
          throw Object.assign(Error('RPC_NODES_UNAVAILABLE',{cause:last}),{
            retryAfter:String(Math.max(1,Math.ceil((Math.min(...eligible.map(n=>n.until))-now)/1000)))});
        }
        throw last??Error(override&&nodes.every(n=>n.overrideUnsupported)?'RPC_OVERRIDE_UNSUPPORTED':'RPC_NODES_UNAVAILABLE');
      }) as EIP1193RequestFn
    });
  };
  const client=createPublicClient({transport});
  const rpc={call:(args)=>client.call(args as Parameters<typeof client.call>[0]),request:client.request} as AggregatorRpc;
  let byChain=pools.get(work);if(!byChain){byChain=new Map();pools.set(work,byChain);}
  byChain.set(chainId,{urls,rpc});return rpc;
}
