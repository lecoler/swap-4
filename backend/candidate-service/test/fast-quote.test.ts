import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters,parseAbiParameters,type Address } from 'viem';
import { contractFastQuote,fastPlanPools,routeGroup } from '../fast-quote';
import { candidateChain,quoteDeployment } from '../chains';
import { AggregatorClient,bindCandidatePools } from '../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { createRouteEdges } from '../../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { candidateGroupIdentity } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { computeV3PoolAddress,orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool,RouteQuote } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
const zero=EMPTY_BOUNDARY.adapter,token='0x1111111111111111111111111111111111111111' as Address;
for(const chainId of [1,8453,42161,196,4663])for(const exactOutput of [false,true])test(`chain ${chainId} ${exactOutput?'EO':'EI'} uses one fast RPC and extracts a deduplicable V3 source`,async t=>{
  const chain=candidateChain(chainId),client=new AggregatorClient(quoteDeployment(chainId)),source=chain.profile.sources.v3Sources[0],other=chain.profile.wrappedNative;
  const [currency0,currency1]=orderedTokens(token,other),fee=source.feeTiers[0];
  const pool:Pool={protocol:1,source:source.factory,reader:zero,sourceIndex:0n,
    pool:computeV3PoolAddress(source.factory,token,other,fee,chain.profile.initCodeHashes[source.factory.toLowerCase()],source.poolDeployer),key:{currency0,currency1,fee,tickSpacing:0,hooks:zero}};
  const adapter=bindCandidatePools([pool],client.deployment,{context:{recipient:token,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}})[0].adapter;
  const input:CandidateStreamRequest={version:1,requestId:'one',chainId,tokenIn:token,tokenOut:other,amount:'1000',exactOutput,maxHops:4,
    context:{recipient:token,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,children:[],knownPools:[],tokenDecimals:{}};
  const data=encodeAbiParameters(parseAbiParameters('address,uint24'),[pool.pool,fee]);
  const quote:RouteQuote={amountIn:1000n,amountOut:1000n,feeAmount:0n,feeToken:zero,plan:{feeNode:(1n<<256n)-1n,
    segments:[{segment:{adapter,params:{tokens:[token,other],hopData:[data],context:'0x',recipient:token}},fundingAmount:1000n,amountInMax:1000n,amountOut:1000n}]}};
  let calls=0,now=1000;t.mock.method(Date,'now',()=>now);
  client.call=(async()=>{calls++;now=1400;return {result:{status:0,quote,evaluationComplete:true}};}) as AggregatorClient['call'];
  const value=await contractFastQuote(input,client,new AbortController().signal);assert.equal(calls,1);assert.ok(value?.result);
  assert.equal(value.result.quotedAt,1000); // RPC latency must not renew the observation time.
  assert.equal(value.pools.length,1);assert.equal(value.pools[0].pool.toLowerCase(),pool.pool.toLowerCase());
  const edges=createRouteEdges({candidates:{...input,wrappedNative:other,maxHops:4n,pools:[pool]},bindings:bindCandidatePools([pool],client.deployment,{context:input.context}),
    amount:1000n,largestPoolIds:[],depthFiltered:false,context:input.context});
  const leg=edges.find(e=>e.leg.tokenIn.toLowerCase()===token&&e.leg.tokenOut.toLowerCase()===other.toLowerCase())!.leg;
  assert.equal(candidateGroupIdentity(value.groups[0]),candidateGroupIdentity(routeGroup([leg],exactOutput)));
  assert.throws(()=>fastPlanPools({...input,children:[{token,factory:pool.source,parents:[other]}]},quote,client),/FAST_CHILD_ROUTE_MISMATCH/);
});

test('PGP never starts an independent fast contract call',async()=>{
  const client={call:()=>{throw Error('PGP_RPC_MUST_NOT_RUN');}} as unknown as AggregatorClient;
  assert.equal(await contractFastQuote({chainId:860621} as CandidateStreamRequest,client,new AbortController().signal),undefined);
});
