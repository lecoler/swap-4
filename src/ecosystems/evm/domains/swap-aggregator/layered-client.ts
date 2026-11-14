import type { ContractFunctionReturnType,Hex } from 'viem';
import { LAYERED_QUOTER_ABI } from './abi/LayeredPathQuoter';
import { packCandidateGroups,legIdentity,type LayeredCandidates,type CandidateQuoteGroup } from './layered-types';
import { prepareLayeredGraph } from './layered-preparation';
import { betterRouteQuote,stableHash,type AggregatorClient,type QuotePreparation,type TimedSearchResult } from './client';
import type { RouteQuote } from './types';
type Result=ContractFunctionReturnType<typeof LAYERED_QUOTER_ABI,'nonpayable','quote'>;
export interface LayeredPageProgress {
  completed:readonly CandidateQuoteGroup[];page:number;cursor:number;groups:number;preparationMs:number;rpcMs:number;
  probes:number;cacheHits:number;fullChecks:number;memoBytes:number;evaluationComplete:boolean;
}
export async function searchLayered(client:AggregatorClient,selection:LayeredCandidates,amount:bigint,eo:boolean,prepare:QuotePreparation,
  current:()=>boolean,publish?:(r:TimedSearchResult)=>void|Promise<void>):Promise<TimedSearchResult>{
  const preparing=performance.now();
  const target=client.deployment.contracts.LayeredPathQuoter;if(!target)throw Error('LAYERED_QUOTER_NOT_CONFIGURED');
  const packed=packCandidateGroups(selection.groups);
  const {allowed}=prepare.layeredGraph?.get(selection,client.deployment,prepare)??prepareLayeredGraph(selection,client.deployment,prepare);
  for(const leg of packed.legs)if(!allowed.has(legIdentity({...leg,context:'0x'})))throw Error('CANDIDATE_LEG_UNSUPPORTED');
  packed.legs=packed.legs.map(l=>({...l,context:prepare.legContext?.(l)??l.context}));
  const request={tokenIn:selection.tokenIn,tokenOut:selection.tokenOut,maxHops:selection.maxHops,...packed,amount,context:prepare.context};
  let cursor=0n,winner:RouteQuote|undefined,quotedAt:number|undefined,last!:Result;
  const session=prepare.layeredSession;
  const reuse=session&&Date.now()>=session.observedAt&&Date.now()-session.observedAt<5000;
  let memo:Hex=reuse?session.memo:'0x',blockNumber:bigint|undefined=reuse?session.blockNumber:undefined;
  const startedAt=reuse?session.observedAt:Date.now();
  let winnerBlock:bigint|undefined;
  let incumbent:(typeof packed.groups)[number]|undefined;
  const failures:TimedSearchResult['failures'][number][]=[];
  const preparationMs=performance.now()-preparing;let page=0;
  const output=(complete:boolean):TimedSearchResult=>({status:winner?0:last.status,quote:winner??last.quote,quotedAt,blockNumber:winnerBlock,
    prunedByK:false,liquidityFiltered:false,depthFiltered:true,evaluationComplete:complete,failures});
  for(;;){
    if(!current())throw new DOMException('Quote superseded','AbortError');
    // Revalidate only the incumbent route when continuing EO. This supplies a current
    // feasible upper bound inside the next eth_call; do not restart completed groups.
    const prefix=eo&&incumbent?1:0,groups=[...(prefix?[incumbent!]:[]),...packed.groups.slice(Number(cursor))];
    const rpcStarted=performance.now();
    last=await client.call<Result>(target,LAYERED_QUOTER_ABI,'quote',
      [{...request,groups},client.deployment.contracts.FixedRouteQuoter,client.deployment.contracts.SwapExecutor,4000000n,eo,0n,memo],prepare.account,0n,50000000n,blockNumber);
    if(!current())throw new DOMException('Quote superseded','AbortError');
    const rpcMs=performance.now()-rpcStarted;
    if(session){session.memo=last.memo;session.blockNumber=last.blockNumber;session.observedAt=startedAt;}
    if(last.nextGroup>BigInt(groups.length))throw Error('LAYERED_CURSOR_INVALID');
    if(prefix){winner=undefined;incumbent=undefined;}
    if(last.status===0&&(!winner||betterRouteQuote(last.quote,winner,eo))){
      winner=last.quote;quotedAt=startedAt;winnerBlock=last.blockNumber;
      const at=Number(last.winningGroup),path=[...last.groups[at].path];if(eo)path.reverse();
      incumbent={currencies:groups[at].currencies,roots:[0n],nodes:path.map((leg,i)=>({leg,next:i+1<path.length?[BigInt(i+1)]:[]}))};
      await publish?.(output(false));
    }
    for(let i=prefix;i<Number(last.nextGroup);i++)if(!last.groups[i].valid)failures.push({routeId:stableHash(selection.groups[Number(cursor)+i-prefix].id),reason:last.groups[i].error});
    const advance=last.nextGroup>BigInt(prefix)?last.nextGroup-BigInt(prefix):0n;
    prepare.onLayeredPage?.({completed:selection.groups.slice(Number(cursor),Number(cursor+advance)),page:++page,cursor:Number(cursor+advance),groups:groups.length,
      preparationMs:page===1?preparationMs:0,rpcMs,probes:Number(last.probes),cacheHits:Number(last.cacheHits??0n),fullChecks:Number(last.fullChecks??0n),
      memoBytes:(last.memo.length-2)/2,evaluationComplete:last.evaluationComplete});
    if(last.evaluationComplete)return output(true);
    // Cached probes are progress even when a group itself did not finish.
    // A zero-progress call must not restart indefinitely.
    if(advance===0n&&(last.probes===0n||last.memo==='0x'))return output(false);
    memo=last.memo;blockNumber=last.blockNumber;
    cursor+=advance;
  }
}
