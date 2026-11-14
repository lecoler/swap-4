import type { Address } from 'viem';
import type { Candidates,Pool,PoolSnapshot } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { RouteEdge } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { estimatePoolAmount } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';

const ZERO='0x0000000000000000000000000000000000000000';
/** Server-owned, reviewed rule. An upstream's assertion is not a Hook model. */
export type HookFormulaRules=Readonly<Record<string,'pool-fee-only'>>;
export const hookRuleKey=(p:Pool)=>`${p.protocol}:${p.source}:${p.key.hooks}`.toLowerCase();

/** One nominal amount per currency, independent of candidate execution paths.
 * Spot conversion has no LP/service fee or price impact. Deeper same-pair input
 * reserves choose the reference price, never the winning execution pool.
 */
export function referenceAmounts(c:Candidates,edges:readonly RouteEdge[],amount:bigint,eo:boolean,check:()=>void=()=>{}):Map<string,bigint>{
  const normal=(token:string)=>(token.toLowerCase()===ZERO?c.wrappedNative:token).toLowerCase();
  type Spot={to:string;n:bigint;d:bigint;depth:bigint;id:string};
  const pairs=new Map<string,Map<string,Spot>>(),q96=1n<<96n,q192=q96*q96;
  const add=(from:string,to:string,n:bigint,d:bigint,depth:bigint,id:string)=>{
    if(n<=0n||d<=0n||depth<=0n)return;
    const adj=pairs.get(from)??new Map<string,Spot>(),old=adj.get(to);
    if(!old||depth>old.depth||depth===old.depth&&id<old.id)adj.set(to,{to,n,d,depth,id});
    pairs.set(from,adj);
  };
  for(const e of edges){
    check();
    if(e.poolIndex===undefined)continue;
    const p=c.pools[e.poolIndex],s=c.snapshots?.[e.poolIndex];if(!s||s.state!==1)continue;
    const from=normal(e.leg.tokenIn),to=normal(e.leg.tokenOut);if(from===to)continue;
    const forward=e.leg.tokenIn.toLowerCase()===p.key.currency0.toLowerCase();
    let n:bigint,d:bigint,depth:bigint,reverseDepth:bigint;
    if(p.protocol===0){[d,n]=forward?[s.reserve0,s.reserve1]:[s.reserve1,s.reserve0];depth=d;reverseDepth=n;}
    else if((p.protocol===1||p.protocol===2||p.protocol===4)&&s.sqrtPriceX96>0n){
      const price=s.sqrtPriceX96*s.sqrtPriceX96;
      [d,n]=forward?[q192,price]:[price,q192];
      depth=forward?s.depth*q96/s.sqrtPriceX96:s.depth*s.sqrtPriceX96/q96;
      reverseDepth=forward?s.depth*s.sqrtPriceX96/q96:s.depth*q96/s.sqrtPriceX96;
    }else continue;
    add(from,to,n,d,depth,e.id);add(to,from,d,n,reverseDepth,e.id);
  }
  const anchor=normal(eo?c.tokenOut:c.tokenIn),result=new Map([[anchor,amount]]);let frontier=[anchor];
  // Breadth-first spot triangulation, once per currency. Equal-length bridges
  // use the median nominal conversion so source ordering cannot choose a rate.
  while(frontier.length){
    const proposals=new Map<string,bigint[]>();
    for(const from of frontier)for(const p of pairs.get(from)?.values()??[]){
      check();
      if(result.has(p.to))continue;
      const value=result.get(from)!*p.n/p.d;if(value<=0n||value>=1n<<256n)continue;
      const values=proposals.get(p.to)??[];values.push(value);proposals.set(p.to,values);
    }
    frontier=[];
    for(const [token,values] of proposals){values.sort((a,b)=>a<b?-1:a>b?1:0);result.set(token,values[Math.floor(values.length/2)]);frontier.push(token);}
  }
  if(result.has(normal(ZERO)))result.set(ZERO,result.get(normal(ZERO))!);
  return result;
}

export function fixedFeeModel(p:Pool,rules:HookFormulaRules={}):boolean{
  if(p.protocol!==2&&p.protocol!==4)return false;
  if(p.key.fee>=1_000_000)return false; // Includes the dynamic-fee flag.
  if(p.key.hooks.toLowerCase()===ZERO)return true;
  if(rules[hookRuleKey(p)]==='pool-fee-only')return true;
  // Without swap callbacks the Hook cannot change this swap. Permissions are
  // already in the identity: no getCode, Hook state or extra RPC is necessary.
  return p.protocol===2?(BigInt(p.key.hooks)&0xccn)===0n:
    !!p.infinityKey&&(BigInt(p.infinityKey.parameters)&0xcc0n)===0n;
}

/** Indicative shortlist only; unsupported amounts stay available to the real quote. */
export function formulaAmount(p:Pool,s:PoolSnapshot|undefined,tokenIn:Address,amount:bigint,eo:boolean,
  v2Fee?:number,rules:HookFormulaRules={}):bigint|undefined{
  if(p.protocol===3)return undefined; // Metric inventory is not a Uniswap pricing formula.
  if(p.protocol!==2&&p.protocol!==4)return estimatePoolAmount(p,s,tokenIn,amount,eo,v2Fee);
  if(!fixedFeeModel(p,rules)||!s||s.state!==1)return undefined;
  // CL uses the same Q96/L virtual reserves; Infinity's directional protocol
  // fee limit is 4000 rather than Uni V4's 1000. Fold the fee once, not twice.
  const protocol=tokenIn.toLowerCase()===p.key.currency0.toLowerCase()?s.protocolFee&0xfff:s.protocolFee>>>12;
  if(protocol>(p.protocol===4?4000:1000))return undefined;
  const lp=p.key.fee,fee=lp+protocol-Math.floor(lp*protocol/1_000_000);
  const model={...p,protocol:1,key:{...p.key,fee,hooks:ZERO as Address}};
  return estimatePoolAmount(model,s,tokenIn,amount,eo);
}
