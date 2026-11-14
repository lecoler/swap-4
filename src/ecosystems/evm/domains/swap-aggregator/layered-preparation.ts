import { bindCandidatePools, type QuotePreparation } from './client';
import { createRouteEdges } from './route-enumeration';
import { legIdentity, type LayeredCandidates } from './layered-types';
import type { AggregatorDeployment } from './types';

export function prepareLayeredGraph(selection:LayeredCandidates,deployment:AggregatorDeployment,prepare:QuotePreparation){
  // Edge construction uses identities and boundaries, never amounts or depth.
  const edges=createRouteEdges({candidates:selection,bindings:bindCandidatePools(selection.pools,deployment,prepare),
    amount:1n,largestPoolIds:[],depthFiltered:false,context:prepare.context});
  return {edges,allowed:new Set(edges.map(e=>legIdentity({...e.leg,context:'0x'})))};
}
export type LayeredGraph=ReturnType<typeof prepareLayeredGraph>;

/** Request-owned immutable pool snapshots. Never stores depth or quote values. */
export class LayeredGraphCache {
  private saved?:{key:unknown[];at:number;graph:LayeredGraph};
  get(selection:LayeredCandidates,deployment:AggregatorDeployment,prepare:QuotePreparation):LayeredGraph{
    const key=[deployment,selection.pools,selection.tokenIn,selection.tokenOut,selection.wrappedNative,selection.maxHops,
      selection.first,selection.last,prepare.context,prepare.transferContext],now=Date.now();
    if(this.saved&&now>=this.saved.at&&now-this.saved.at<5000&&key.every((v,i)=>v===this.saved!.key[i]))return this.saved.graph;
    const graph=prepareLayeredGraph(selection,deployment,prepare);
    this.saved={key,at:now,graph};return graph;
  }
}
