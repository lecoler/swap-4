import { keccak256,toHex,type Address } from 'viem';
import { createRouteEdges,matchesBoundary,type RouteEdge } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { matchesCommonRoutePrefix } from '../../src/ecosystems/evm/domains/swap-aggregator/route-policy';
import { formulaAmount,referenceAmounts,type HookFormulaRules } from './formula';
import { legIdentity,stringifyCandidates,type CandidateGroup,type CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Candidates,Pool,QuoteLeg,RouteSearchRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
const ZERO='0x0000000000000000000000000000000000000000';
const hash=(v:unknown)=>keccak256(toHex(stringifyCandidates(v)));
type Scope=Pick<Candidates,'tokenIn'|'tokenOut'|'wrappedNative'|'first'|'last'|'commonTokens'>;
const normal=(a:Address,c:Scope)=>(a.toLowerCase()===ZERO?c.wrappedNative:a).toLowerCase();

/** No ordinary exchange remains between the fixed markets, apart from native wrapping. */
export function fixedMarketsOnly(input:CandidateStreamRequest,wrappedNative:Address):boolean {
  const boundaries=[input.first,input.last].filter(b=>b.enabled);
  if(!boundaries.length||boundaries.some(b=>!b.internalMarket))return false;
  const start=input.first.enabled?input.first.tokenOut:input.tokenIn;
  const end=input.last.enabled?input.last.tokenIn:input.tokenOut;
  const normalized=(token:Address)=>token.toLowerCase()===ZERO?wrappedNative.toLowerCase():token.toLowerCase();
  return normalized(start)===normalized(end);
}

/** Apply the existing common-currency corridor before loading unrelated pool states. */
export function directoryPoolFilter(input:CandidateStreamRequest,wrappedNative:Address,commonTokens:readonly Address[]):((pool:Pool)=>boolean)|undefined {
  if([input.first,input.last].some(b=>b.enabled&&!b.internalMarket))return;
  const normalize=(token:Address)=>(token.toLowerCase()===ZERO?wrappedNative:token).toLowerCase();
  const start=input.first.enabled?input.first.tokenOut:input.tokenIn;
  const end=input.last.enabled?input.last.tokenIn:input.tokenOut;
  const common=new Set([...commonTokens,wrappedNative].map(normalize));
  if(!common.has(normalize(start))||!common.has(normalize(end)))return;
  const allowed=new Set([start,end,wrappedNative].map(normalize));
  return pool=>allowed.has(normalize(pool.key.currency0))&&allowed.has(normalize(pool.key.currency1));
}

/** Enforces the new ordinary-section rules, before any pool-option expansion. */
export function allowedSequence(tokens:readonly Address[],c:Scope,complete:boolean):boolean{
  if(!matchesCommonRoutePrefix(tokens,c))return false;
  const compact=tokens.map(t=>normal(t,c)).filter((t,i,a)=>!i||t!==a[i-1]);
  if(new Set(compact).size!==compact.length)return false;
  const common=new Set([...(c.commonTokens??[]),c.wrappedNative].map(t=>normal(t,c)));
  let ordinary=compact.slice(c.first.enabled?1:0);
  if(c.last.enabled&&(complete||compact.at(-1)===normal(c.tokenOut,c)))ordinary=ordinary.slice(0,-1);
  // Across the whole common-token corridor, only this chain's native/wrapped
  // native may be interior nodes. Direct connections remain valid.
  let first=-1,last=-1;
  ordinary.forEach((t,i)=>{if(common.has(t)){if(first<0)first=i;last=i;}});
  if(first>=0&&ordinary.slice(first+1,last).some(t=>t!==c.wrappedNative.toLowerCase()))return false;
  return true;
}

export function childAllows(edge:RouteEdge,c:Candidates,input:CandidateStreamRequest):boolean{
  const l=edge.leg;
  return !input.children.some(child=>[l.tokenIn,l.tokenOut].some(t=>t.toLowerCase()===child.token.toLowerCase())&&
    (edge.poolIndex===undefined||c.pools[edge.poolIndex].protocol!==0||c.pools[edge.poolIndex].source.toLowerCase()!==child.factory.toLowerCase()||
    !child.parents.some(t=>t.toLowerCase()===(l.tokenIn.toLowerCase()===child.token.toLowerCase()?l.tokenOut:l.tokenIn).toLowerCase())));
}

/** Structural scope shared by pre-depth reads and final candidate construction. */
export function connectedSequences(request:RouteSearchRequest,c:Candidates,input:CandidateStreamRequest,check:()=>void=()=>{}){
  const edges=createRouteEdges(request,check),byPair=new Map<string,RouteEdge[]>(),adj=new Map<string,Set<Address>>();
  for(const edge of edges){const l=edge.leg;
    check();
    if(!childAllows(edge,c,input))continue;
    const key=`${l.tokenIn.toLowerCase()}:${l.tokenOut.toLowerCase()}`;
    const rows=byPair.get(key)??[];rows.push(edge);byPair.set(key,rows);
    const next=adj.get(l.tokenIn.toLowerCase())??new Set<Address>();next.add(l.tokenOut);adj.set(l.tokenIn.toLowerCase(),next);
  }
  const sequences:{currencies:Address[];columns:RouteEdge[][]}[]=[],tokens:Address[]=[c.tokenIn];
  const visit=(here:Address,swaps:number)=>{
    check();
    if(here.toLowerCase()===c.tokenOut.toLowerCase()){
      if(!allowedSequence(tokens,c,true))return;
      const columns=tokens.slice(0,-1).map((t,i)=>byPair.get(`${t.toLowerCase()}:${tokens[i+1].toLowerCase()}`)!);
      const swapIndices=columns.map((col,i)=>col.some(e=>e.leg.adapter!==ZERO)?i:-1).filter(i=>i>=0);
      if(c.first.enabled&&swapIndices.length)columns[swapIndices[0]]=columns[swapIndices[0]].filter(e=>matchesBoundary(e,c.first));
      if(c.last.enabled&&swapIndices.length)columns[swapIndices.at(-1)!]=columns[swapIndices.at(-1)!].filter(e=>matchesBoundary(e,c.last));
      if(columns.some(col=>!col.length))return;
      sequences.push({columns,currencies:[...tokens]});return;
    }
    for(const to of adj.get(here.toLowerCase())??[]){
      const wrap=normal(here,c)===normal(to,c),count=swaps+Number(!wrap);
      if(count>input.maxHops||tokens.some(t=>t.toLowerCase()===to.toLowerCase()))continue;
      tokens.push(to);if(allowedSequence(tokens,c,false))visit(to,count);tokens.pop();
    }
  };visit(c.tokenIn,0);
  return sequences;
}

export function buildGroups(request:RouteSearchRequest,c:Candidates,input:CandidateStreamRequest,
  v2Fees:Readonly<Record<string,number>>,observedAt:number,expiresAt:number,hookRules:HookFormulaRules={},allowZeroLiquidityFallback=true,check:()=>void=()=>{},retainAlternatives=false):CandidateGroup[]{
  const sequences=connectedSequences(request,c,input,check);
  // Prefer complete legal sequences without zero-active-liquidity pools. A
  // disconnected positive edge is not a route; wraps and internal fixed edges
  // have no ordinary-pool snapshot and are not classified as zero liquidity.
  const liquid=sequences.map(s=>({...s,columns:s.columns.map(col=>col.filter(e=>{
    check();
    if(e.poolIndex===undefined)return true;
    const p=c.pools[e.poolIndex],snapshot=c.snapshots?.[e.poolIndex];
    if(p.protocol===3&&snapshot)return (e.leg.tokenOut.toLowerCase()===p.key.currency0.toLowerCase()?snapshot.reserve0:snapshot.reserve1)>0n;
    return snapshot?.depth!==0n;
  }))})).filter(s=>s.columns.every(col=>col.length));
  const selected=liquid.length?liquid:allowZeroLiquidityFallback?sequences:[];
  const used=new Map<string,RouteEdge>();
  for(const sequence of selected)for(const column of sequence.columns)for(const edge of column){check();used.set(legIdentity(edge.leg),edge);}
  const amounts=referenceAmounts(c,[...used.values()],BigInt(input.amount),input.exactOutput,check);
  const shortlist=new Map<string,RouteEdge[]>();
  const select=(options:RouteEdge[])=>{
    check();
    const key=options.map(e=>{check();return legIdentity(e.leg);}).sort().join('|');
    let selected=shortlist.get(key);
    if(!selected){selected=selectLegPools(options,c,input,amounts,v2Fees,hookRules,retainAlternatives,check);shortlist.set(key,selected);}
    return selected;
  };
  const result=selected.map(s=>packGroup(s.columns.map(select),s.currencies,input.exactOutput,observedAt,expiresAt,check));
  // A short feasible route supplies EO's upper bound earlier. This changes order only.
  const swaps=(g:CandidateGroup)=>g.group.currencies.slice(1).filter((t,i)=>normal(t,c)!==normal(g.group.currencies[i],c)).length;
  return result.sort((a,b)=>swaps(a)-swaps(b));
}

function selectLegPools(options:RouteEdge[],c:Candidates,input:CandidateStreamRequest,amounts:Map<string,bigint>,
  v2Fees:Readonly<Record<string,number>>,hookRules:HookFormulaRules,retainAlternatives=false,check:()=>void=()=>{}):RouteEdge[]{
  const eo=input.exactOutput;
  const unknownContext=input.context.finalTransferBps!==0||input.context.feeCollectionBps!==0||input.context.feePayoutBps!==0;
  const values=options.map(edge=>{
    check();
    const amount=amounts.get((eo?edge.leg.tokenOut:edge.leg.tokenIn).toLowerCase());
    const p=edge.poolIndex===undefined?undefined:c.pools[edge.poolIndex];
    const value=amount===undefined||unknownContext?undefined:edge.leg.adapter===ZERO?amount:p&&edge.leg.context==='0x'?
      formulaAmount(p,c.snapshots?.[edge.poolIndex!],edge.leg.tokenIn,amount,eo,v2Fees[p.source.toLowerCase()],hookRules):undefined;
    return {edge,value:value===0n?undefined:value};
  });
  // The execution-aware consumer must be able to replace a formula winner.
  // Sorting is a priority hint, never a cap on the remaining valid pools.
  if(retainAlternatives)return values.sort((a,b)=>a.value===undefined?b.value===undefined?0:1:b.value===undefined?-1:
    a.value===b.value?0:(eo?a.value<b.value:a.value>b.value)?-1:1).map(v=>v.edge);
  // All modelled protocols/fees compete in this directed pair's currency units.
  // Equal integer estimates select a stable identity, not another pool branch.
  let winner:typeof values[number]|undefined;
  for(const v of values){
    check();
    if(v.value===undefined)continue;
    if(!winner||(eo?v.value<winner.value!:v.value>winner.value!)||
      v.value===winner.value&&legIdentity(v.edge.leg)<legIdentity(winner.edge.leg))winner=v;
  }
  // Unsupported formulas stay in the same leg for actual quotes; they do not
  // create additional currency sequences or expand complete route products.
  return values.filter(v=>v===winner||v.value===undefined).map(v=>v.edge);
}

function packGroup(columns:RouteEdge[][],currencies:Address[],eo:boolean,observedAt:number,expiresAt:number,check:()=>void):CandidateGroup{
  const legs:QuoteLeg[]=[],legIds=new Map<string,bigint>();
  const positions=(eo?[...columns].reverse():columns).map(col=>col.map(e=>{
    check();
    const key=legIdentity(e.leg);let id=legIds.get(key);
    if(id===undefined){id=BigInt(legs.length);legs.push(e.leg);legIds.set(key,id);}return id;
  }));
  const compact:{leg:bigint;next:bigint[]}[]=[];let next:bigint[]=[];
  for(let step=positions.length-1;step>=0;step--){const children=next;next=[];
    for(const leg of [...positions[step]].sort((a,b)=>Number(a-b))){check();next.push(BigInt(compact.length));compact.push({leg,next:children});}}
  const last=BigInt(compact.length-1);
  const group={currencies,nodes:compact.reverse().map(n=>{check();return {leg:n.leg,next:n.next.map(x=>{check();return last-x;})};}),roots:next.map(x=>last-x)};
  return {id:hash(currencies.map(t=>t.toLowerCase())),revision:hash([legs,group]),observedAt,expiresAt,legs,group};
}
