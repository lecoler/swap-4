import { stableHash,bindCandidatePools } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { createRouteEdges,matchesBoundary } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Candidates,Pool,QuoteLeg } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateGroup,CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { allowedSequence,childAllows } from './routes';
import { candidateTiming } from '../../src/ecosystems/evm/config/timing';
import type { PoolIdentity } from './pool-identity';
import type { SourceRoute } from './sources';
const ZERO='0x0000000000000000000000000000000000000000';
export function upstreamGroups(input:CandidateStreamRequest,routes:SourceRoute[],state:PoolIdentity,check:()=>void=()=>{}){
  const groups:CandidateGroup[]=[],all:Pool[]=[];
  for(const route of routes){
    check();
    const pools=route.pools.map((p,i):Pool|undefined=>{
      check();
      if(p.protocol===3)return state.identify([p])[0];
      const source=route.factories[i],v4=state.chain.profile.sources.v4Sources.find(s=>s.manager.toLowerCase()===source);
      if(p.protocol===undefined||p.protocol>2||!p.token0||!p.token1||p.protocol===2&&!p.key||p.protocol===1&&p.fee===undefined)return;
      return {protocol:p.protocol,source,reader:v4?.stateView??ZERO,sourceIndex:0n,pool:p.protocol===2?ZERO:p.id as Pool['pool'],
        key:p.key??{currency0:p.token0,currency1:p.token1,fee:p.fee??0,tickSpacing:0,hooks:ZERO}};
    });
    if(pools.some(p=>!p||!state.valid(p)))continue;
    const full=pools as Pool[];for(const b of [input.first,input.last])if(b.enabled&&!b.internalMarket)full.push(b.pool);
    const c:Candidates={tokenIn:input.tokenIn,tokenOut:input.tokenOut,wrappedNative:state.chain.profile.wrappedNative,maxHops:BigInt(input.maxHops),first:input.first,last:input.last,
      pools:full,depths:[],depthStates:[],currencies:[],commonTokens:state.chain.source.common,hasRoute:true,discoveryComplete:true,liquidityFiltered:false,failures:[]};
    const edges=createRouteEdges({candidates:c,bindings:bindCandidatePools(full,state.chain.deployment,{context:input.context}),amount:BigInt(input.amount),context:input.context,largestPoolIds:[],depthFiltered:false}).filter(e=>childAllows(e,c,input));
    const legs:QuoteLeg[]=[];let here=input.tokenIn;
    const add=(leg:QuoteLeg|undefined)=>{if(!leg)return false;
      if(here.toLowerCase()!==leg.tokenIn.toLowerCase()){
        const wrap=edges.find(e=>e.leg.adapter===ZERO&&e.leg.tokenIn.toLowerCase()===here.toLowerCase()&&e.leg.tokenOut.toLowerCase()===leg.tokenIn.toLowerCase());if(!wrap)return false;legs.push(wrap.leg);
      }legs.push(leg);here=leg.tokenOut;return true;
    };
    if(input.first.enabled&&!add(edges.find(e=>matchesBoundary(e,input.first))?.leg))continue;
    let valid=true;
    for(let i=0;i<route.pools.length;i++){const direction=route.directions?.[i]??{tokenIn:route.tokens[i],tokenOut:route.tokens[i+1]};
      if(!add(edges.find(e=>e.id===poolIdentity(full[i])&&e.leg.tokenIn.toLowerCase()===direction.tokenIn&&e.leg.tokenOut.toLowerCase()===direction.tokenOut)?.leg)){valid=false;break;}}
    if(!valid||input.last.enabled&&!add(edges.find(e=>matchesBoundary(e,input.last))?.leg))continue;
    if(here.toLowerCase()!==input.tokenOut.toLowerCase()&&!add(edges.find(e=>e.leg.adapter===ZERO&&e.leg.tokenIn.toLowerCase()===here.toLowerCase()&&e.leg.tokenOut.toLowerCase()===input.tokenOut.toLowerCase())?.leg))continue;
    const tokens=[legs[0]?.tokenIn,...legs.map(l=>l.tokenOut)];
    if(!legs.length||legs.filter(l=>l.adapter!==ZERO).length>input.maxHops||!allowedSequence(tokens,c,true)||
      new Set(full.map(poolIdentity)).size!==full.length)continue;
    const indices=legs.map((_,i)=>i);if(input.exactOutput)indices.reverse();
    const group={currencies:tokens,roots:[0n],nodes:indices.map((leg,i)=>({leg:BigInt(leg),next:i+1<indices.length?[BigInt(i+1)]:[]}))},id=stableHash(legs),at=Date.now();
    groups.push({id,revision:id,observedAt:at,expiresAt:at+candidateTiming(input.chainId).cacheMs,legs,group});all.push(...full);
  }return {groups,pools:all};
}
