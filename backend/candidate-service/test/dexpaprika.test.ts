import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDexPaprika } from '../dexpaprika';
import { candidateChain } from '../chains';
import { candidateSources } from '../sources';
import { PoolState } from '../pool-state';
import { SourceDiscovery } from '../discovery';
import { SharedWork } from '../work';
import { computeV2PoolAddress, computeV3PoolAddress, orderedTokens } from '../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { EMPTY_BOUNDARY } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { CandidateStreamRequest } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';

const a='0x1111111111111111111111111111111111111111',b='0x2222222222222222222222222222222222222222';
const chain=candidateChain(196),network='x_layer',key='api_test-only-dexpaprika';
const request:CandidateStreamRequest={version:1,requestId:'dexpaprika',chainId:196,tokenIn:chain.profile.wrappedNative,tokenOut:a,amount:'1000',exactOutput:false,maxHops:4,
  context:{recipient:a,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0},first:EMPTY_BOUNDARY,last:EMPTY_BOUNDARY,knownPools:[],children:[],tokenDecimals:{}};
const row=(id:string)=>({id,chain:network,tokens:[{id:a,chain:network},{id:b,chain:network}],fee:null,liquidity_usd:1000});
const page=(results:unknown[],next:string|null=null)=>({results,has_next_page:next!==null,next_cursor:next});
function configure(t:any,value=key) {
  const old=process.env.CANDIDATE_DEXPAPRIKA_API_KEY;
  process.env.CANDIDATE_DEXPAPRIKA_API_KEY=value;
  t.after(()=>{if(old===undefined)delete process.env.CANDIDATE_DEXPAPRIKA_API_KEY;else process.env.CANDIDATE_DEXPAPRIKA_API_KEY=old;});
}
const source=(r=request)=>candidateSources(r,chain).find(s=>s.id==='dexpaprika')!;

test('DexPaprika is backend X Layer only, optional and scoped to non-common effective endpoints',t=>{
  configure(t);
  assert.equal(candidateSources(request,chain).filter(s=>s.id==='dexpaprika').length,1);
  for(const chainId of [1,56,8453,42161,4663])assert.ok(!candidateSources({...request,chainId},candidateChain(chainId)).some(s=>s.id==='dexpaprika'));
  assert.ok(!candidateSources({...request,tokenOut:chain.source.common[0]},chain).some(s=>s.id==='dexpaprika'));
  const fixed=source({...request,last:{...EMPTY_BOUNDARY,enabled:true,tokenIn:b,tokenOut:a}});
  assert.ok(fixed.key.includes(b));assert.ok(!fixed.key.includes(a));
  assert.equal(source({...request,amount:'9000',exactOutput:true}).key,source().key);
  process.env.CANDIDATE_DEXPAPRIKA_API_KEY='';assert.equal(source(),undefined);
});

test('pool identities validate locally for V2, Uniswap V3 and Algebra; USD is not a live depth snapshot',()=>{
  const [token0,token1]=orderedTokens(a,b);
  const rows=[...chain.profile.sources.v2Sources.map(s=>row(computeV2PoolAddress(s.factory,token0,token1,chain.profile.initCodeHashes[s.factory.toLowerCase()]))),
    ...chain.profile.sources.v3Sources.map(s=>({...row(computeV3PoolAddress(s.factory,token0,token1,s.feeTiers[0],chain.profile.initCodeHashes[s.factory.toLowerCase()],s.poolDeployer,s.poolType)),fee:0.3}))];
  const hints=parseDexPaprika(page(rows),a,network,1000);
  assert.equal(hints.length,rows.length);
  assert.ok(hints.every(h=>h.fee===undefined&&h.observations.length===1&&h.observations[0].metric==='usd'));
  const state=new PoolState(chain,{call:async()=>{throw Error('UNEXPECTED_RPC');}} as never);
  const identified=state.identify(hints);
  assert.equal(identified.length,rows.length);
  assert.ok(identified.some(p=>chain.profile.sources.v3Sources.some(s=>s.poolType==='algebra-v1'&&s.factory.toLowerCase()===p.source.toLowerCase())));
  assert.equal(state.identify(parseDexPaprika(page([row(a)]),a,network,1000)).length,0);
});

test('invalid network, pair, token or PoolId rows cannot become pool hints',()=>{
  const valid=row(a),wrong={...valid,tokens:[{id:a,chain:'ethereum'},{id:b,chain:network}]};
  const hints=parseDexPaprika(page([valid,{...valid,chain:'bsc'},wrong,{...valid,id:`0x${'a'.repeat(64)}`},
    {...valid,tokens:[{id:b,chain:network},{id:b,chain:network}]},{...valid,tokens:[null,{}]},null]),a,network,1000);
  assert.equal(hints.length,1);
  assert.throws(()=>parseDexPaprika({pools:[]},a,network,1000),/INVALID_RESPONSE/);
  const unknown=parseDexPaprika(page([{...valid,liquidity_usd:null}]),a,network,1000);
  assert.equal(unknown[0].observations.length,0);
});

test('authenticated cursor pages publish early, merge duplicates and share cache across amounts',async t=>{
  configure(t);let calls=0;
  t.mock.method(globalThis,'fetch',async(url:any,options:any)=>{
    calls++;const parsed=new URL(String(url));assert.equal(parsed.origin,'https://api.dexpaprika.com');
    assert.equal(parsed.pathname,'/networks/x_layer/pools/search');assert.equal(parsed.searchParams.get('token_address'),a);
    assert.equal(parsed.searchParams.get('cursor'),calls===1?null:'next/+?');
    assert.ok(options.headers.Authorization===key);assert.equal(options.redirect,'error');assert.ok(!String(url).includes(key));
    return Response.json(calls===1?page([row(a)],'next/+?'):page([row(a),row(b)]));
  });
  const discovery=new SourceDiscovery(new SharedWork()),progress:number[]=[];
  const result=await discovery.read(source(),30000,Date.now()+2000,undefined,r=>progress.push(r.pools.length));
  assert.deepEqual(progress,[1,2]);assert.equal(result.complete,true);assert.equal(result.pools.length,2);assert.equal(calls,2);
  await discovery.read(source({...request,amount:'9000',exactOutput:true}),30000,Date.now()+2000,undefined,()=>{});
  assert.equal(calls,2);
});

test('later-page 429 retains successful pools and cools down without retries',async t=>{
  configure(t);let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;return calls===1?Response.json(page([row(a)],'next')):new Response('',{status:429,headers:{'retry-after':'30'}});
  });
  const discovery=new SourceDiscovery(new SharedWork());
  const read=()=>discovery.read(source(),30000,Date.now()+2000,undefined,()=>{});
  const result=await read();assert.equal(result.complete,false);assert.equal(result.pools.length,1);assert.equal(result.rateLimit?.retryAfter,'30');
  const again=await read();assert.equal(again.pools.length,1);assert.equal(again.failure,'SOURCE_COOLDOWN');assert.equal(calls,2);
});

test('invalid repeated cursor stops without looping and keeps completed pages',async t=>{
  configure(t);let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json(page([row(a)],'same'));});
  const result=await source().run(AbortSignal.timeout(2000));
  assert.equal(result.complete,false);assert.equal(result.failure,'SOURCE_FAILED');assert.equal(result.pools.length,1);assert.equal(calls,2);
});

test('failed authentication follows shared failure cooldown and never echoes upstream errors',async t=>{
  configure(t);let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({message:'upstream-private-error'},{status:401});});
  const discovery=new SourceDiscovery(new SharedWork());
  const read=()=>discovery.read(source(),30000,Date.now()+2000,undefined,()=>{});
  await assert.rejects(read(),{message:'UPSTREAM_HTTP_401'});
  await assert.rejects(read(),{message:'SOURCE_COOLDOWN'});assert.equal(calls,1);
});
