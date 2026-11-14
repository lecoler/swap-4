import { encodeAbiParameters, encodeFunctionData, decodeFunctionResult, parseAbiParameters, type Abi, type Address, type Hex } from 'viem';
import { AggregatorClient, type QuotePreparation } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { prepareLayeredGraph,type LayeredGraph } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-preparation';
import type { LayeredCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { QuoteLeg } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';

export interface ProbeArtifacts { abi: Abi; runtime: Hex; overlay: { abi: Abi; runtime: Hex } }
const FUNDING = parseAbiParameters('(address token,(address tokenIn,address tokenOut,address adapter,bytes data,bytes context,uint8 protocol)[] path)[]');
const ZERO = '0x0000000000000000000000000000000000000000';
/** Funding templates do not rank/prune quote routes. Missing funding is unknown.
 * Only known pool identities participate; no token storage slots are guessed. */
function fundingPaths(edges:LayeredGraph['edges']){
  const outgoing = new Map<string, QuoteLeg[]>();
  for (const {leg} of [...edges].sort((a,b) => a.leg.protocol-b.leg.protocol)) {
    const rows=outgoing.get(leg.tokenIn.toLowerCase())??[];rows.push(leg);outgoing.set(leg.tokenIn.toLowerCase(),rows);
  }
  const paths=new Map<string,QuoteLeg[]>([[ZERO,[]]]), queue=[ZERO];
  for(let i=0;i<queue.length;i++){
    const prefix=paths.get(queue[i])!;
    if(prefix.length>=5)continue;
    for(const leg of outgoing.get(queue[i])??[]){
      const key=leg.tokenOut.toLowerCase();
      if(paths.has(key))continue;paths.set(key,[...prefix,leg]);queue.push(key);
    }
  }
  return paths;
}
export function probeFunding(selection: LayeredCandidates, client: AggregatorClient, prepare: QuotePreparation): Hex {
  const graph=prepare.layeredGraph?.get(selection,client.deployment,prepare)??prepareLayeredGraph(selection,client.deployment,prepare);
  return encodeFunding(selection,fundingPaths(graph.edges));
}
function encodeFunding(selection:LayeredCandidates,paths:Map<string,QuoteLeg[]>):Hex{
  const tokens=new Set(selection.groups.flatMap(g=>g.legs.map(l=>l.tokenIn.toLowerCase())));
  return encodeAbiParameters(FUNDING,[[...paths].filter(([token,path])=>tokens.has(token)&&path.length)
    .map(([token,path])=>({token:token as Address,path}))]);
}

/** This client has no transaction/signing method. The overlay is supplied only
 * in eth_call and cannot change deployed code, balances, allowances or storage. */
export class ProbeClient extends AggregatorClient {
  private funding: Hex=encodeAbiParameters(FUNDING,[[]]);
  private session:NonNullable<QuotePreparation['layeredSession']>={memo:'0x',observedAt:0};
  private preparedFunding?:{graph:LayeredGraph;paths:Map<string,QuoteLeg[]>};
  constructor(deployment: AggregatorClient['deployment'],rpc: AggregatorClient['rpc'],private artifacts: ProbeArtifacts) { super(deployment,rpc); }
  async search(...args: Parameters<AggregatorClient['search']>): ReturnType<AggregatorClient['search']> {
    const started=performance.now();
    const [selection,,,prepare]=args;
    if ('kind' in selection && selection.kind==='layered') {
      const graph=prepare.layeredGraph?.get(selection,this.deployment,prepare)??prepareLayeredGraph(selection,this.deployment,prepare);
      if(this.preparedFunding?.graph!==graph)this.preparedFunding={graph,paths:fundingPaths(graph.edges)};
      this.funding=encodeFunding(selection,this.preparedFunding.paths);
    }
    const fundingMs=performance.now()-started;
    return super.search(args[0],args[1],args[2],{...prepare,layeredSession:this.session,
      onLayeredPage:prepare.onLayeredPage?row=>prepare.onLayeredPage!({...row,preparationMs:row.preparationMs+(row.page===1?fundingMs:0)}):undefined},args[4],args[5]);
  }
  async call<T>(address: Address,abi: Abi,functionName: string,args: readonly unknown[],account?: Address,value=0n,gas=50_000_000n,blockNumber?:bigint):Promise<T>{
    const target=this.deployment.contracts.LayeredPathQuoter;
    if(target?.toLowerCase()!==address.toLowerCase()||functionName!=='quote')return super.call(address,abi,functionName,args,account,value,gas,blockNumber);
    const executor=this.deployment.contracts.SwapExecutor;
    const [request,fixed,,probeGas,eo,start,memo]=args;
    const data=encodeFunctionData({abi:this.artifacts.overlay.abi,functionName:'quote',
      args:[request,fixed,target,getAggregatorProfile(this.deployment.chainId).wrappedNative,probeGas,eo,start,memo,this.funding]});
    const result=await this.rpc.call({to:executor,data,account,gas,batch:false,
      ...(blockNumber===undefined?{blockTag:'latest' as const}:{blockNumber}),
      stateOverride:[{address:executor,code:this.artifacts.overlay.runtime,balance:10n**24n},{address:target,code:this.artifacts.runtime}]});
    if(!result.data||result.data==='0x')throw Error('PROBE_QUOTE_EMPTY');
    return decodeFunctionResult({abi:this.artifacts.overlay.abi,functionName:'quote',data:result.data}) as T;
  }
}
