import type { Address } from 'viem';
import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { CandidateChain } from './chains';
import { allowedSequence } from './routes';

const zero='0x0000000000000000000000000000000000000000';
const pair=(a:string,b:string)=>[a.toLowerCase(),b.toLowerCase()].sort().join(':');
/** Identity-only reachability. No depth reads or Cartesian pool-route enumeration. */
export function connectionScope(input:CandidateStreamRequest,hints:SourcePool[],known:Pool[],chain:CandidateChain){
  const adj=new Map<string,Set<Address>>(),used=new Set<string>();
  const add=(a:Address,b:Address)=>{a=a.toLowerCase() as Address;b=b.toLowerCase() as Address;
    if(a===b)return;for(const [from,to] of [[a,b],[b,a]]){const list=adj.get(from)??new Set<Address>();list.add(to);adj.set(from,list);}};
  for(const p of hints)if(p.token0&&p.token1)add(p.token0,p.token1);
  for(const p of known)add(p.key.currency0,p.key.currency1);
  for(const b of [input.first,input.last])if(b.enabled)add(b.tokenIn,b.tokenOut);
  add(zero,chain.profile.wrappedNative);
  const c={tokenIn:input.tokenIn,tokenOut:input.tokenOut,wrappedNative:chain.profile.wrappedNative,first:input.first,last:input.last,commonTokens:chain.source.common};
  const tokens:Address[]=[input.tokenIn.toLowerCase() as Address];
  const visit=(here:Address,hops:number)=>{
    if(here===input.tokenOut.toLowerCase()){
      if(!allowedSequence(tokens,c,true))return;
      if(input.first.enabled&&tokens[1]!==input.first.tokenOut.toLowerCase()||input.last.enabled&&tokens.at(-2)!==input.last.tokenIn.toLowerCase())return;
      for(let i=1;i<tokens.length;i++)used.add(pair(tokens[i-1],tokens[i]));return;
    }
    for(const to of adj.get(here)??[]){
      if(tokens.includes(to))continue;
      const wrap=pair(here,to)===pair(zero,chain.profile.wrappedNative),next=hops+Number(!wrap);
      if(next>input.maxHops)continue;
      tokens.push(to);if(allowedSequence(tokens,c,false))visit(to,next);tokens.pop();
    }
  };visit(tokens[0],0);
  return {hints:hints.filter(p=>p.token0&&p.token1&&used.has(pair(p.token0,p.token1))),known:known.filter(p=>used.has(pair(p.key.currency0,p.key.currency1)))};
}
