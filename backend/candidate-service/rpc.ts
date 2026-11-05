import { createPublicClient, createTransport, http, type Transport, type EIP1193RequestFn } from 'viem';
import type { AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { candidateRpcUrls } from './rpc-config.mjs';
import { rpcPriority, SharedWork } from './work';
import { AsyncLocalStorage } from 'node:async_hooks';
import { RpcNodeHealth, rpcFailure, rpcHealthKey, checkRpcRecovery, type RpcHealthStore } from './rpc-health';

export const rpcSignal = new AsyncLocalStorage<AbortSignal>();

// One pool per chain/SharedWork: depth and quote clients share reservations and
// cooldowns. Nothing here caches quote results or broadcasts parallel copies.
const pools = new WeakMap<SharedWork, Map<number, { urls:string[]; rpc:AggregatorRpc; health:RpcNodeHealth[]; ready:Promise<void> }>>();
export async function readyCandidateRpcs(work:SharedWork){await Promise.all([...(pools.get(work)?.values()??[])].map(p=>p.ready));}
export async function closeCandidateRpcs(work:SharedWork){await Promise.all([...(pools.get(work)?.values()??[])].flatMap(p=>p.health.map(h=>h.close())));}

export function candidateRpc(chainId:number,url:string,work:SharedWork,store?:RpcHealthStore):AggregatorRpc {
  const urls=candidateRpcUrls(url),existing=pools.get(work)?.get(chainId);
  if(existing){
    if(existing.urls.length!==urls.length||existing.urls.some((u,i)=>u!==urls[i]))throw Error('RPC_POOL_CONFIGURATION_CHANGED');
    return existing.rpc;
  }
  let cursor=0,ready=Promise.resolve();const health:RpcNodeHealth[]=[];
  const transport:Transport=options=>{
    const nodes=urls.map((endpoint,index)=>({
      index,active:0,overrideUnsupported:false,
      transport:http(endpoint,{retryCount:0,timeout:10000,onFetchResponse:async response=>{
        // viem otherwise turns HTTP errors with JSON-RPC bodies into RPC errors,
        // discarding the HTTP status/Retry-After. Do not include URL/body here.
        if(!response.ok){
          await response.body?.cancel();
          throw Object.assign(Error('RPC_HTTP_ERROR'),{status:response.status,retryAfter:response.headers.get('retry-after')??undefined});
        }
      }})(options)
    })).map(node=>{
      const state=new RpcNodeHealth(rpcHealthKey(chainId,urls[node.index]),chainId,node.index+1,
        (signal,previous)=>checkRpcRecovery(chainId,args=>node.transport.request(args as never,{signal,retryCount:0}),previous),
        (code,details)=>work.observe(code,details!),store);
      health.push(state);return {...node,health:state};
    });
    if(store)ready=store.loadRpcHealth(health.map(h=>h.key)).then(rows=>rows.forEach((row,i)=>health[i].restore(row))).catch(()=>{
      throw Error('RPC_HEALTH_RESTORE_FAILED');
    });
    return createTransport({
      key:'candidate-balanced',name:'Candidate balanced RPC',type:'custom',retryCount:0,
      request:(async(args,requestOptions)=>{
        if(!['eth_call','eth_chainId','eth_blockNumber','eth_getCode','eth_getBalance'].includes(args.method))throw Error('RPC_READ_ONLY_METHOD_REQUIRED');
        await ready;
        const deadline=Date.now()+15000,tried=new Set<number>();
        const override=args.method==='eth_call'&&Array.isArray(args.params)&&args.params.length>=3;
        const signal=requestOptions?.signal??rpcSignal.getStore();
        let last:unknown;
        while(tried.size<nodes.length){
          if(signal?.aborted)throw signal.reason;
          if(Date.now()>=deadline)throw Error('RPC_DEADLINE_EXCEEDED');
          const choices=nodes.filter(n=>!tried.has(n.index)&&n.health.available(n.active)&&!(override&&n.overrideUnsupported));
          choices.sort((a,b)=>a.active-b.active||((a.index-cursor+nodes.length)%nodes.length)-((b.index-cursor+nodes.length)%nodes.length));
          const node=choices[0];
          if(!node)break;
          tried.add(node.index);cursor=(node.index+1)%nodes.length;node.active++;
          let started=false,epoch=node.health.epoch;
          try{
            const result=await work.quota(`rpc:${chainId}:${node.index}`,deadline,async innerSignal=>{
              if(!node.health.available(0))throw Error('RPC_NODE_COOLDOWN');
              if(override&&node.overrideUnsupported)throw Error('RPC_OVERRIDE_UNSUPPORTED');
              epoch=node.health.epoch;started=true;return node.transport.request(args,{...requestOptions,signal:innerSignal,retryCount:0});
            },rpcPriority.getStore(),{signal,handleFailure:()=>{}});
            node.health.success(epoch);return result;
          }catch(error){
            last=error;
            if(signal?.aborted)throw signal.reason;
            if(!(error instanceof Error&&['RPC_NODE_COOLDOWN','RPC_OVERRIDE_UNSUPPORTED','SOURCE_QUEUE_FULL'].includes(error.message)))
              work.reportFailure(started?'RPC_REQUEST_FAILED':'RPC_QUEUE_FAILED',error,{chainId,node:node.index+1,stage:args.method});
            if(error instanceof Error&&['RPC_NODE_COOLDOWN','RPC_OVERRIDE_UNSUPPORTED','SOURCE_QUEUE_FULL'].includes(error.message))continue;
            const kind=rpcFailure(error,override);
            if(started)node.health.failed(kind,epoch);
            if(Date.now()>=deadline)throw Error('RPC_DEADLINE_EXCEEDED');
            if(!kind.retry)throw error;
            if(kind.unsupportedOverride)node.overrideUnsupported=true;
          }finally{node.active--;}
        }
        const eligible=nodes.filter(n=>!(override&&n.overrideUnsupported)),now=Date.now();
        if(eligible.length&&eligible.every(n=>!n.health.available(n.active))){
          // The batch retry must wait for an actually usable node, including
          // 5xx/network cooldowns, rather than spend its retry while all are held.
          throw Object.assign(Error('RPC_NODES_UNAVAILABLE',{cause:last}),{
            retryAfter:String(Math.max(1,Math.ceil((Math.min(...eligible.map(n=>n.health.until))-now)/1000)))});
        }
        throw last??Error(override&&nodes.every(n=>n.overrideUnsupported)?'RPC_OVERRIDE_UNSUPPORTED':'RPC_NODES_UNAVAILABLE');
      }) as EIP1193RequestFn
    });
  };
  const client=createPublicClient({transport});
  const rpc={call:(args)=>client.call(args as Parameters<typeof client.call>[0]),request:client.request} as AggregatorRpc;
  let byChain=pools.get(work);if(!byChain){byChain=new Map();pools.set(work,byChain);}
  byChain.set(chainId,{urls,rpc,health,ready});return rpc;
}
