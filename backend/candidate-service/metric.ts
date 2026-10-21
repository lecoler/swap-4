import type { Address } from 'viem';
import type { Source, SourceResult, SourceRoute } from './sources';
import type { CandidateChain } from './chains';
import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { METRIC_FACTORY, METRIC_CHAINS } from '../../src/ecosystems/evm/domains/swap-aggregator/metric';
import { orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';

const API='https://api.metric.xyz/public/v1/evm',ZERO='0x0000000000000000000000000000000000000000';
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const addr=(v:unknown):Address|undefined=>typeof v==='string'&&/^0x[\da-f]{40}$/i.test(v)&&v.toLowerCase()!==ZERO?v.toLowerCase() as Address:undefined;
const uint=(v:unknown)=>typeof v==='string'&&/^\d{1,39}$/.test(v)&&BigInt(v)>0n&&BigInt(v)<1n<<127n;
const enabled=(chain:CandidateChain)=>!!METRIC_CHAINS[chain.profile.chainId]&&chain.deployment.metric?.factory.toLowerCase()===METRIC_FACTORY;
function pool(id:unknown,a:unknown,b:unknown):SourcePool|undefined {
 const address=addr(id),x=addr(a),y=addr(b);if(!address||!x||!y||x===y)return;
 const [token0,token1]=orderedTokens(x,y);
 return{id:address,protocol:3,manager:METRIC_FACTORY,token0,token1,queriedTokens:[x,y],observations:[],sources:['metric']};
}
/** Inventory/TVL is a discovery hint, never a V2 reserve or a CL snapshot. */
export function parseMetricMetadata(body:unknown,chainId:number):SourcePool[] {
 const rows=object(body).data;if(!Array.isArray(rows))throw Error('METRIC_INVALID_METADATA');
 return rows.flatMap(raw=>{const r=object(raw);
  if(!METRIC_CHAINS[chainId]||typeof r.chain!=='string'||r.chain.toLowerCase()!==METRIC_CHAINS[chainId]||r.contractVersion!=='v1'||addr(r.poolFactoryAddress)!==METRIC_FACTORY)return[];
  const p=pool(r.poolAddress,r.token0,r.token1);if(!p)return[];
  if(typeof r.tvlFiat==='number'&&Number.isFinite(r.tvlFiat)&&r.tvlFiat>=0)p.observations.push({source:'metric',metric:'usd',value:String(r.tvlFiat),fetchedAt:Date.now()});
  return[p];
 });
}
export function parseMetricRoute(body:unknown,request:{tokenIn:Address;tokenOut:Address;tradeType:string;amountIn?:string;amountOut?:string}):SourceResult {
 const r=object(body),pools=new Map<string,SourcePool>(),routes:SourceRoute[]=[];
 if(addr(r.tokenIn)!==request.tokenIn||addr(r.tokenOut)!==request.tokenOut||r.tradeType!==request.tradeType||
  (request.amountIn!==undefined?r.amountIn!==request.amountIn:r.amountOut!==request.amountOut)||!Array.isArray(r.routes))throw Error('METRIC_INVALID_ROUTE');
 for(const raw of r.routes){const branch=object(raw);if(!Array.isArray(branch.legs)||!branch.legs.length||branch.legs.length>2)continue;
  const hints:SourcePool[]=[],directions:{tokenIn:Address;tokenOut:Address}[]=[];
  for(const rawLeg of branch.legs){const leg=object(rawLeg),a=addr(leg.tokenIn),b=addr(leg.tokenOut),p=pool(leg.poolAddress,a,b);
   if(!p||!a||!b||!uint(leg.amountIn)||!uint(leg.amountOut)||typeof leg.zeroForOne!=='boolean')break;
   hints.push(p);directions.push({tokenIn:a,tokenOut:b});
  }
  if(hints.length!==branch.legs.length||directions[0].tokenIn!==request.tokenIn||directions.at(-1)!.tokenOut!==request.tokenOut||
   directions.some((d,i)=>i>0&&directions[i-1].tokenOut!==d.tokenIn)||new Set(hints.map(p=>p.id)).size!==hints.length)continue;
  for(const p of hints)pools.set(p.id,p);
  routes.push({pools:hints,tokens:[request.tokenIn,...directions.map(d=>d.tokenOut)],directions,factories:hints.map(()=>METRIC_FACTORY)});
 }
 return{pools:[...pools.values()],routes};
}
async function json(url:string,signal:AbortSignal,body?:unknown):Promise<unknown>{
 const r=await fetch(url,{signal,redirect:'error',method:body?'POST':'GET',headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok&&r.status!==422){await r.body?.cancel();throw Object.assign(Error(`METRIC_HTTP_${r.status}`),{status:r.status,retryAfter:r.headers.get('retry-after')});}
 const reader=r.body!.getReader(),decoder=new TextDecoder();let text='',bytes=0;
 for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>8*1024*1024){await reader.cancel();throw Error('METRIC_RESPONSE_TOO_LARGE');}text+=decoder.decode(value,{stream:true});}
 const result=JSON.parse(text+decoder.decode());
 if(r.status===422){if(['no_route','insufficient_liquidity'].includes(result.code??result.error))return{empty:true};throw Error('METRIC_ROUTE_REJECTED');}
 return result;
}
/** Independent shared jobs: metadata can feed mixed DEX paths while the route
 * request supplies complete Metric branches. Neither waits for the other. */
export function metricSources(input:CandidateStreamRequest,chain:CandidateChain):Source[]{
 if(!enabled(chain))return[];
 const chainId=chain.profile.chainId,api=`${API}/${chainId}`;
 const sources:Source[]=[{id:'metric-pools',quota:'metric',key:`${chainId}:v1:all`,timeoutMs:5000,paged:true,run:async(signal,context)=>{
  const pools:SourcePool[]=[];let offset=0;
  try{for(;;){
   const url=`${api}/metadata?contract_version=v1&minTvlFiat=0&count=500&offset=${offset}`;
   const result=context?(await context.page(url,s=>json(url,s))).body:await json(url,signal),body=object(result);
   const next=parseMetricMetadata(body,chainId);pools.push(...next);if(next.length)context?.progress({pools:next,routes:[],complete:false});
   if(body.nextOffset===null)break;
   if(!Number.isSafeInteger(body.nextOffset)||Number(body.nextOffset)<=offset)throw Error('METRIC_INVALID_PAGINATION');
   offset=Number(body.nextOffset);
  }}catch(error){if(!pools.length)throw error;const e=error as {status?:number;retryAfter?:string};return{pools,routes:[],complete:false,...(e.status===429?{rateLimit:{retryAfter:e.retryAfter}}:{failure:'SOURCE_FAILED' as const})};}
  return{pools,routes:[]};
 }}];
 // A fixed endpoint changes the ordinary segment's scale. Metadata still runs;
 // do not invent an intermediate amount or send the endpoint amount in its place.
 if(input.exactOutput?input.last.enabled:input.first.enabled)return sources;
 const normal=(a:Address)=>(a.toLowerCase()===ZERO?chain.profile.wrappedNative:a).toLowerCase() as Address;
 const tokenIn=normal(input.first.enabled?input.first.tokenOut:input.tokenIn),tokenOut=normal(input.last.enabled?input.last.tokenIn:input.tokenOut);
 if(tokenIn===tokenOut||!uint(input.amount))return sources;
 const request={tokenIn,tokenOut,tradeType:input.exactOutput?'exact_out':'exact_in',...(input.exactOutput?{amountOut:input.amount}:{amountIn:input.amount}),maxRoutes:1};
 sources.push({id:'metric-route',quota:'metric',key:`${chainId}:${JSON.stringify(request)}`,timeoutMs:5000,run:async signal=>{
  const body=await json(`${api}/route`,signal,request);return object(body).empty?{pools:[],routes:[]}:parseMetricRoute(body,request);
 }});
 return sources;
}
