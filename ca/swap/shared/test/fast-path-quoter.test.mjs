import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { compileFastPath } from '../../../../scripts/compile-fast-path-quoter.mjs';
import { localVM, USER, ZERO } from '../../robinhood/test/vm.mjs';

const coin=n=>'0x'+n.toString(16).padStart(40,'0');
const a=coin(101),w=coin(102),b=coin(103),c=coin(104);
const pool={protocol:0,source:ZERO,reader:ZERO,pool:ZERO,key:{currency0:ZERO,currency1:ZERO,fee:0,tickSpacing:0,hooks:ZERO},sourceIndex:0n};
const boundary={enabled:false,internalMarket:false,tokenIn:ZERO,tokenOut:ZERO,pool,adapter:ZERO,data:'0x'};
const context={recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
const built=compileFastPath({extraSources:{
  'FastPathMocks.sol':{content:await fs.readFile('ca/swap/shared/test/FastPathMocks.sol','utf8')}},
  contracts:['FastPathQuoter','LayeredPathQuoter','FixedRouteQuoter','FastTestMarket','FastTestPool','FastBadFactory','FastTestRouter','FastStatefulCurve']});
async function setup(){
  const e=await localVM(await built,{chainId:56}),market=await e.deploy('FastTestMarket',[w]);
  const fixed=await e.deploy('FixedRouteQuoter',[market.address]),layered=await e.deploy('LayeredPathQuoter'),fast=await e.deploy('FastPathQuoter');
  const config={chainId:56n,executor:market.address,fixedQuoter:fixed.address,layeredQuoter:layered.address,wrapped:w,common:[w],
    v2:[{factory:market.address,adapter:market.address,fee:3000}],v3:[],v4:[]};
  const add=async(x,y,reserve=1000000n,fee=3000,kind=0)=>{
    if(BigInt(x)>BigInt(y))[x,y]=[y,x];
    const p=await e.deploy('FastTestPool',[x,y,reserve,reserve,fee]);
    await e.call(market,'setPool',[x,y,kind===0?0:fee,p.address]);return p;
  };
  const request={tokenIn:a,tokenOut:b,amount:1000n,maxHops:4n,context,first:boundary,last:boundary,children:[]};
  return{...e,market,fixed,layered,fast,config,add,request,quote:(r=request,cfg=config,eo=false)=>e.call(fast,'quote',[r,cfg,eo])};
}
test('one call contains the same full EI/EO result as discovery plus layered quoting',async()=>{
  const s=await setup();await s.add(a,w);await s.add(w,b);await s.add(a,b,10000n);
  for(const eo of [false,true]){
    const q=await s.quote(s.request,s.config,eo);
    const [prepared]=await s.call(s.fast,'prepare',[s.request,s.config,eo]);
    const old=await s.call(s.layered,'quote',[prepared,s.fixed.address,s.market.address,4000000n,eo,0n,'0x']);
    assert.equal(q.result.status,0);assert.equal(q.result.evaluationComplete,true);
    assert.deepEqual(q.result.quote,old.quote);
    assert.equal(q.counts.groups,2n);
    // Middle fee is charged in w; direct no-fee shallow pool loses at this size.
    assert.equal(q.result.quote.feeToken,w);assert.ok(q.result.quote.feeAmount>0n);
    assert.equal(eo?q.result.quote.amountOut:q.result.quote.amountIn,1000n);
  }
});
test('V3 fees and V4 compete within one currency sequence rather than route products',async()=>{
  const s=await setup();await s.add(a,b);
  await s.add(a,b,1000000n,500,1);const low=await s.add(a,b,1000000n,100,1);
  s.config.v3=[{factory:s.market.address,adapter:s.market.address,fees:[100,500],algebra:false}];
  // A common endpoint allows the bounded V4 template to be probed.
  s.config.common=[w,b];
  const key={currency0:a,currency1:b,fee:100,tickSpacing:1,hooks:ZERO};
  await s.call(s.market,'setV4',[key,low.address]);
  s.config.v4=[{manager:s.market.address,reader:s.market.address,adapter:s.market.address,templates:[{fee:100,tickSpacing:1,hooks:ZERO}]}];
  const [p,counts]=await s.call(s.fast,'prepare',[s.request,s.config,false]);
  assert.equal(counts.pools,4n);assert.equal(p.groups.length,1);assert.equal(p.groups[0].nodes.length,1);
  const q=await s.quote();assert.equal(q.result.status,0);
  assert.ok(q.result.quote.amountOut>995n);
});
test('common-token corridor excludes unrelated common intermediates and wrap preserves amount',async()=>{
  const s=await setup();s.config.common=[a,w,b,c];
  await s.add(a,c);await s.add(c,b);await s.add(a,w);await s.add(w,b);
  const [p]=await s.call(s.fast,'prepare',[s.request,s.config,false]);
  assert.deepEqual(p.groups.map(g=>g.currencies),[[a,w,b]]);
  const q=await s.quote({...s.request,tokenIn:ZERO,tokenOut:b});
  assert.equal(q.result.status,0);assert.equal(q.result.quote.plan.segments[0].segment.adapter,ZERO);
});
test('fixed legs cannot be bypassed by native wrapping or alternate endpoint pools',async()=>{
  const s=await setup();await s.add(a,w);await s.add(w,b);const forced=await s.add(a,b,10000n);
  const last={...boundary,enabled:true,tokenIn:a,tokenOut:b,adapter:s.market.address,
    data:encodeAbiParameters(parseAbiParameters('address'),[forced.address])};
  const req={...s.request,tokenIn:ZERO,last};
  const [p]=await s.call(s.fast,'prepare',[req,s.config,true]);
  assert.ok(p.groups.length>0);assert.ok(p.groups.every(g=>g.currencies.at(-2)===a));
  const q=await s.quote(req,s.config,true);assert.equal(q.result.status,0);
});

test('internal buy/sell EI/EO retain the fixed curve even without ordinary liquidity at that endpoint',async()=>{
  const s=await setup();await s.add(a,w);
  const curve=await s.deploy('FastTestPool',[w,b,1000000n,1000000n,1000]);
  const data=encodeAbiParameters(parseAbiParameters('address'),[curve.address]);
  for(const sell of [false,true])for(const eo of [false,true]){
    const bound={...boundary,enabled:true,internalMarket:true,tokenIn:sell?b:w,tokenOut:sell?w:b,
      adapter:s.market.address,data};
    const req={...s.request,tokenIn:sell?b:a,tokenOut:sell?a:b,
      first:sell?bound:boundary,last:sell?boundary:bound};
    const q=await s.quote(req,s.config,eo);
    assert.equal(q.result.status,0);assert.equal(q.result.evaluationComplete,true);
    assert.equal(q.counts.pools,1n);
    const segment=sell?q.result.quote.plan.segments[0]:q.result.quote.plan.segments.at(-1);
    assert.equal(segment.segment.params.hopData[0],data);
    const [p]=await s.call(s.fast,'prepare',[req,s.config,eo]);
    const old=await s.call(s.layered,'quote',[p,s.fixed.address,s.market.address,4000000n,eo,0n,'0x']);
    assert.deepEqual(q.result.quote,old.quote);
  }
});

test('two internal endpoints retain both boundaries and only discover their fundraising bridge',async()=>{
  const s=await setup();await s.add(w,c);
  const firstPool=await s.deploy('FastTestPool',[a,w,1000000n,1000000n,1000]);
  const lastPool=await s.deploy('FastTestPool',[c,b,1000000n,1000000n,1000]);
  const bound=(from,to,p)=>({...boundary,enabled:true,internalMarket:true,tokenIn:from,tokenOut:to,
    adapter:s.market.address,data:encodeAbiParameters(parseAbiParameters('address'),[p.address])});
  const req={...s.request,first:bound(a,w,firstPool),last:bound(c,b,lastPool)};
  for(const eo of [false,true]){
    const q=await s.quote(req,s.config,eo);
    assert.equal(q.result.status,0);assert.equal(q.counts.probes,1n);assert.equal(q.counts.pools,1n);
    const [p]=await s.call(s.fast,'prepare',[req,s.config,eo]);
    assert.deepEqual(p.groups.map(g=>g.currencies),[[a,w,c,b]]);
  }
});

test('a stateful fixed leg supplies a reference without leaking simulated state',async()=>{
  const s=await setup(),curve=await s.deploy('FastStatefulCurve');
  await s.add(a,w);await s.add(a,w,1000000n,100,1);
  s.config.v3=[{factory:s.market.address,adapter:s.market.address,fees:[100],algebra:false}];
  const last={...boundary,enabled:true,internalMarket:true,tokenIn:w,tokenOut:b,adapter:curve.address};
  const req={...s.request,last};
  const q=await s.quote(req,s.config,true);
  assert.equal(q.result.status,0);assert.equal(q.result.evaluationComplete,true);
  assert.equal(q.result.quote.plan.segments.at(-1).segment.adapter,curve.address);
  assert.equal(await s.call(curve,'touched'),0n);
  await assert.rejects(s.call(s.fast,'quoteReference',[curve.address,'0x',false]));
});

test('child metadata limits discovery to its factory and all configured parents before V3/V4 probes',async()=>{
  const s=await setup();
  const router=await s.deploy('FastTestRouter',[s.market.address,w]);
  const other=await s.deploy('FastTestMarket',[w]);
  s.config.v2.push({factory:other.address,adapter:other.address,fee:100});
  s.config.v3=[{factory:s.market.address,adapter:s.market.address,fees:[100],algebra:false}];
  await s.add(a,b);await s.add(a,w);await s.add(b,w);await s.add(a,c);await s.add(c,b);
  const cheaper=await s.add(a,b,1000000000n,100,1);
  await s.call(other,'setPool',[a,b,0,cheaper.address]);
  const children=[{token:a,router:router.address,parents:[b,c]}];
  for(const sell of [false,true])for(const eo of [false,true]){
    const req={...s.request,tokenIn:sell?a:b,tokenOut:sell?b:a,children};
    const [p]=await s.call(s.fast,'prepare',[req,s.config,eo]);
    const touches=p.legs.filter(l=>l.tokenIn===a||l.tokenOut===a);
    assert.equal(touches.length,2);
    assert.ok(touches.every(l=>l.protocol===0&&l.adapter===s.market.address));
    assert.ok(touches.every(l=>[b,c].includes(l.tokenIn===a?l.tokenOut:l.tokenIn)));
    const q=await s.quote(req,s.config,eo);
    assert.equal(q.result.status,0);assert.equal(q.result.evaluationComplete,true);
  }
});

test('two children can connect through non-common parents and reject inconsistent router metadata',async()=>{
  const s=await setup(),d=coin(105);
  const router=await s.deploy('FastTestRouter',[s.market.address,w]);
  await s.add(a,c);await s.add(c,d);await s.add(d,b);
  const req={...s.request,children:[{token:a,router:router.address,parents:[c]},{token:b,router:router.address,parents:[d]}]};
  const [p]=await s.call(s.fast,'prepare',[req,s.config,false]);
  assert.deepEqual(p.groups.map(g=>g.currencies),[[a,c,d,b]]);
  for(const eo of [false,true])assert.equal((await s.quote(req,s.config,eo)).result.status,0);
  const bad=await s.deploy('FastTestRouter',[s.market.address,c]);
  await assert.rejects(s.quote({...req,children:[{token:a,router:bad.address,parents:[c]}]}));
  await assert.rejects(s.quote({...req,children:[{token:a,router:router.address,parents:[]}]}));
});
test('EO native conversion stays valid after a direct V4 route established an input bound',async()=>{
  const s=await setup();s.config.common=[w,b];await s.add(w,b);
  const direct=await s.add(ZERO,b,1000000n,1000);
  const shallow=await s.add(w,b,100n,500,1);
  await s.call(s.market,'setV4',[{currency0:ZERO,currency1:b,fee:1000,tickSpacing:10,hooks:ZERO},direct.address]);
  await s.call(s.market,'setV4',[{currency0:w,currency1:b,fee:500,tickSpacing:10,hooks:ZERO},shallow.address]);
  s.config.v4=[{manager:s.market.address,reader:s.market.address,adapter:s.market.address,
    templates:[1000,500].map(fee=>({fee,tickSpacing:10,hooks:ZERO}))}];
  const q=await s.quote({...s.request,tokenIn:ZERO,context:{...context,feePayoutBps:1}},s.config,true);
  assert.equal(q.result.status,0);assert.equal(q.result.evaluationComplete,true);
  assert.equal(q.counts.groups,2n);assert.equal(q.result.quote.amountOut,1000n);
});
test('EO current-capacity failures are excluded from the fast shortlist instead of treated as unknown',async()=>{
  const s=await setup();await s.add(a,b,1000000n,3000);
  await s.add(a,b,100n,500,1);
  s.config.v3=[{factory:s.market.address,adapter:s.market.address,fees:[500],algebra:false}];
  const [p]=await s.call(s.fast,'prepare',[s.request,s.config,true]);
  assert.equal(p.legs.length,1);assert.equal(p.legs[0].protocol,0);
  const q=await s.quote(s.request,s.config,true);
  assert.equal(q.result.status,0);assert.equal(q.result.failures,0n);
});
test('wrong-chain input rejected; a failing factory does not suppress other pools',async()=>{
  const s=await setup();await s.add(a,b);const bad=await s.deploy('FastBadFactory');
  await assert.rejects(s.quote(s.request,{...s.config,chainId:1n}));
  const cfg={...s.config,v2:[{factory:bad.address,adapter:s.market.address,fee:3000},...s.config.v2]};
  const q=await s.quote(s.request,cfg);assert.equal(q.result.status,0);assert.ok(q.counts.readFailures>0n);
});
test('Algebra uses poolByPair and the pool globalState fee for both EI and EO',async()=>{
  const s=await setup();const p=await s.add(a,b,1000000n,1500);
  s.config.v2=[];s.config.v3=[{factory:s.market.address,adapter:s.market.address,fees:[],algebra:true}];
  for(const eo of [false,true]){
    const q=await s.quote(s.request,s.config,eo);
    const expected=await s.call(p,'quote',[a,s.request.amount,eo]);
    assert.equal(q.result.status,0);
    assert.equal(eo?q.result.quote.amountIn:q.result.quote.amountOut,expected);
  }
});
