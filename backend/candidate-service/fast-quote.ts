import { decodeAbiParameters, parseAbiParameters, type Address, type ContractFunctionReturnType } from 'viem';
import { bscLegacyFastRoutes, createBscLegacyRouteReader } from '../../ca/swap/shared/quote-comparison/bsc-fast-routes';
import { FAST_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/FastPathQuoter';
import { FAST_QUOTERS } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments/fast-quoters';
import { fastPathConfig, fastPathRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/fast-path-config';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { bindCandidatePools, stableHash, type AggregatorClient, type TimedSearchResult } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { enumerateCompleteRoutes } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { resolvePoolIdentity } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-identity';
import type { CandidateQuoteGroup, CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool, QuoteLeg, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { candidateChain } from './chains';
import { allowedSequence } from './routes';
import { BSC_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/liquidity';
import { ETHEREUM_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/ethereum/liquidity';
import { BASE_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/base/liquidity';
import { ARBITRUM_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/arbitrum/liquidity';
import { X_LAYER_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/liquidity';
import { ROBINHOOD_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/robinhood/liquidity';

const ZERO = '0x0000000000000000000000000000000000000000';
const V4_HOP = parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)');
const same = (a:string,b:string) => a.toLowerCase()===b.toLowerCase();
const liquidity = [BSC_LIQUIDITY_PROFILE,ETHEREUM_LIQUIDITY_PROFILE,BASE_LIQUIDITY_PROFILE,ARBITRUM_LIQUIDITY_PROFILE,X_LAYER_LIQUIDITY_PROFILE,ROBINHOOD_LIQUIDITY_PROFILE];
export interface FastResult { pools: Pool[]; groups: CandidateQuoteGroup[]; result?: TimedSearchResult }
export type FastQuote = (input:CandidateStreamRequest,client:AggregatorClient,signal:AbortSignal)=>Promise<FastResult|undefined>;

export function routeGroup(legs:readonly QuoteLeg[],exactOutput:boolean):CandidateQuoteGroup {
  const indices=legs.map((_,i)=>i);if(exactOutput)indices.reverse();
  const id=stableHash(legs);
  return {id,revision:id,legs,group:{currencies:[legs[0].tokenIn,...legs.map(l=>l.tokenOut)],roots:[0n],
    nodes:indices.map((leg,i)=>({leg:BigInt(leg),next:i+1<indices.length?[BigInt(i+1)]:[]}))}};
}

/** Decode the returned execution plan locally. No token/factory/PoolKey follow-up RPC. */
export function fastPlanPools(input:CandidateStreamRequest,quote:RouteQuote,client:AggregatorClient):FastResult {
  const chain=candidateChain(input.chainId),request=createDiscoveryRequest(input.chainId,input.tokenIn,input.tokenOut),pools:Pool[]=[],legs:QuoteLeg[]=[];
  const config=fastPathConfig(input.chainId);
  for(const {segment} of quote.plan.segments)for(let i=0;i<segment.params.hopData.length;i++){
    const tokenIn=segment.params.tokens[i],tokenOut=segment.params.tokens[i+1],data=segment.params.hopData[i];
    const base={tokenIn,tokenOut,adapter:segment.adapter,data,context:segment.params.context};
    if(same(segment.adapter,ZERO)){legs.push({...base,protocol:0});continue;}
    const boundary=[input.first,input.last].find(b=>b.enabled&&b.internalMarket&&same(b.adapter,segment.adapter)&&same(b.tokenIn,tokenIn)&&same(b.tokenOut,tokenOut)&&same(b.data,data));
    if(boundary){legs.push({...base,protocol:3});continue;}
    let pool:Pool|undefined;
    const v4=config.v4.find(s=>same(s.adapter,segment.adapter));
    if(v4){const [{key,hookData}]=decodeAbiParameters(V4_HOP,data);
      if(hookData!== (chain.profile.hookData[key.hooks.toLowerCase()]??'0x'))throw Error('FAST_HOOK_DATA_MISMATCH');
      pool={protocol:2,source:v4.manager,reader:v4.reader,sourceIndex:0n,pool:ZERO,key};
    }else{
      const protocol=config.v2.some(s=>same(s.adapter,segment.adapter))?0:1;
      const [address,fee]=protocol===0?[decodeAbiParameters(parseAbiParameters('address'),data)[0],0]:decodeAbiParameters(parseAbiParameters('address,uint24'),data);
      pool=resolvePoolIdentity(request,{protocol,address,fee,token0:tokenIn,token1:tokenOut,tokens:new Set([tokenIn.toLowerCase() as Address,tokenOut.toLowerCase() as Address])},chain.profile.initCodeHashes);
    }
    if(!pool)throw Error('FAST_POOL_IDENTITY_MISSING');
    if(input.children.some(c=>[tokenIn,tokenOut].some(t=>same(t,c.token))&&
      (pool.protocol!==0||!same(pool.source,c.factory)||!c.parents.some(t=>same(t,same(tokenIn,c.token)?tokenOut:tokenIn)))))throw Error('FAST_CHILD_ROUTE_MISMATCH');
    const binding=bindCandidatePools([pool],client.deployment,{context:input.context})[0];
    if(!same(binding.adapter,segment.adapter))throw Error('FAST_POOL_ADAPTER_MISMATCH');
    pools.push(pool);legs.push({...base,protocol:pool.protocol});
  }
  const graph={...input,wrappedNative:chain.profile.wrappedNative,commonTokens:chain.source.common};
  const allowed=legs.length&&allowedSequence([legs[0].tokenIn,...legs.map(l=>l.tokenOut)],graph,true);
  // A route outside our policy is not displayed, but its verified pools still
  // supplement legal combinations in this round.
  return {pools,groups:allowed?[routeGroup(legs,input.exactOutput)]:[]};
}

/** One producer per request. BSC's legacy reader is request-local, never a shared executable quote. */
export const contractFastQuote:FastQuote=async(input,client,signal)=>{
  const deployed=FAST_QUOTERS[input.chainId];if(!deployed||signal.aborted)return;
  const chain=candidateChain(input.chainId),amount=BigInt(input.amount);
  const children=input.children.map(c=>{
    const router=c.router??liquidity.find(p=>p.chainId===input.chainId)?.dexConfigs.find(d=>'router' in d&&same(d.factory,c.factory));
    const address=typeof router==='string'?router:router&&'router' in router?router.router:undefined;
    if(!address)throw Error('FAST_CHILD_ROUTER_UNAVAILABLE');
    return {...c,router:address as Address};
  });
  if(input.chainId===56){
    const request={...createDiscoveryRequest(56,input.tokenIn,input.tokenOut),maxHops:BigInt(input.maxHops)};
    const route=await bscLegacyFastRoutes(request,client,{amount,exactOutput:input.exactOutput,context:input.context,account:input.account,
      first:input.first,last:input.last,current:()=>!signal.aborted,signal,reader:createBscLegacyRouteReader(),
      childHints:children.map(c=>({childToken:c.token,router:c.router,baseTokens:c.parents}))});
    if(!route||signal.aborted)return;
    const pools=route.pools.filter(p=>input.children.every(c=>![p.key.currency0,p.key.currency1].some(t=>same(t,c.token))||
      p.protocol===0&&same(p.source,c.factory)&&c.parents.some(t=>same(t,same(p.key.currency0,c.token)?p.key.currency1:p.key.currency0))));
    const graph={...route,pools,commonTokens:chain.source.common};
    const routes=enumerateCompleteRoutes({candidates:graph,bindings:bindCandidatePools(pools,client.deployment,{context:input.context}),
      amount,context:input.context,largestPoolIds:[],depthFiltered:false},{allInteriorPools:true})
      .filter(legs=>allowedSequence([legs[0].tokenIn,...legs.map(l=>l.tokenOut)],graph,true));
    // The normal v3 quote/probe client evaluates these paths, not legacy fee/amount output.
    return {pools:[...pools],groups:routes.map(r=>routeGroup(r,input.exactOutput))};
  }
  const token=(address:Address)=>{const child=children.find(c=>same(c.token,address));return {chainId:input.chainId,address,symbol:'',name:'',decimals:input.tokenDecimals[address.toLowerCase()]??18,
    ...(child?{v2Routing:{routerAddress:child.router,additionalBaseAddresses:[...child.parents]}}:{})};};
  const request=fastPathRequest({chainId:input.chainId,inputToken:token(input.tokenIn),outputToken:token(input.tokenOut),amount,
    maxHops:BigInt(input.maxHops),context:input.context,first:input.first,last:input.last});
  const quotedAt=Date.now();
  const {result}=await client.call<ContractFunctionReturnType<typeof FAST_QUOTER_ABI,'nonpayable','quote'>>(
    deployed.address,FAST_QUOTER_ABI,'quote',[request,fastPathConfig(input.chainId),input.exactOutput],input.account);
  if(signal.aborted||result.status!==0||!result.evaluationComplete)return;
  const candidates=fastPlanPools(input,result.quote,client);
  return {...candidates,...candidates.groups.length?{result:{status:0,quote:result.quote,quotedAt,failures:[],
    evaluationComplete:true,prunedByK:false,liquidityFiltered:true,depthFiltered:true}}:{}};
};
