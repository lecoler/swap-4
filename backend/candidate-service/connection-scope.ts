import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Candidates, Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { bindCandidatePools } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { managerPoolId, isManagerPool } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { CandidateChain } from './chains';
import { connectedSequences } from './routes';
import { addressIdentityHint } from './pool-identity';

/** Known identities are resolved locally by PoolState; this scope never reads depth. */
export function connectionScope(input:CandidateStreamRequest, hints:SourcePool[], known:Pool[], chain:CandidateChain,check:()=>void=()=>{}) {
  const c:Candidates = { tokenIn: input.tokenIn, tokenOut: input.tokenOut, wrappedNative: chain.profile.wrappedNative, maxHops: BigInt(input.maxHops),
    first: input.first, last: input.last, pools: known, currencies: [], commonTokens: chain.source.common, hasRoute: true,
    depths: [], depthStates: [], liquidityFiltered: false, discoveryComplete: true, failures: [] };
  const request = { candidates: c, bindings: bindCandidatePools(known, chain.deployment, { context: input.context },check),
    amount: BigInt(input.amount), largestPoolIds: [], depthFiltered: false, context: input.context };
  const used = new Set<number>();
  for(const sequence of connectedSequences(request,c,input,check))for(const column of sequence.columns)for(const edge of column){
    check();if(edge.poolIndex!==undefined)used.add(edge.poolIndex);
  }
  const pools:Pool[]=[],identities=new Set<string>();
  for(let i=0;i<known.length;i++){
    check();if(!used.has(i))continue;
    const p=known[i];pools.push(p);
    identities.add(`${p.protocol >= 2 ? p.source : ''}:${isManagerPool(p.protocol) ? managerPoolId(p) : p.pool}`.toLowerCase());
  }
  const endpoints = [input.first.enabled ? input.first.tokenOut : input.tokenIn, input.last.enabled ? input.last.tokenIn : input.tokenOut].map((t) => t.toLowerCase());
  // Only endpoint-associated address hints join the existing depth call. No
  // token crawling or standalone identity RPC is introduced.
  return { hints: hints.filter((p) => {check();return identities.has(`${p.manager ?? ''}:${p.id}`.toLowerCase()) || addressIdentityHint(p) && p.queriedTokens.some((t) => endpoints.includes(t.toLowerCase()));}), known: pools };
}
