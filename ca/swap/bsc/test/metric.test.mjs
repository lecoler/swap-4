import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { compileMetric } from '../scripts/metric-build.mjs';
import { localVM, USER, OTHER, MAX } from '../../robinhood/test/vm.mjs';
const build=compileMetric();
async function setup(unsorted=false){
 const {artifacts}=await build,e=await localVM(artifacts,{chainId:56});
 const a=await e.deploy('MockToken',[0]),b=await e.deploy('MockToken',[0]),w=await e.deploy('MockWrapped');
 const main=await e.deploy('SwapExecutor',[USER,w.address,a.address]);
 await e.call(main,'setFeeConfig',[{recipient:USER,bps:0n,tokens:[]}]);
 const order=[a.address,b.address].sort();if(unsorted)order.reverse();
 const factory=await e.deploy('MetricTestFactory'),pool=await e.deploy('MetricTestPool',[factory.address,...order]);
 await e.call(factory,'set',[pool.address,true]);
 const adapter=await e.deploy('MetricAdapter',[main.address,factory.address]);
 for(const token of [a,b]){await e.call(token,'mint',[pool.address,1000000n]);await e.call(token,'mint',[USER,1000000n]);await e.call(token,'approve',[main.address,MAX]);}
 const p={tokens:[a.address,b.address],hopData:[encodeAbiParameters(parseAbiParameters('(address,bytes)'),[[pool.address,'0x1234']])],recipient:OTHER,context:'0x'};
 const req=(p,eo)=>({tokenIn:p.tokens[0],tokenOut:p.tokens[1],recipient:OTHER,amount:eo?50n:100n,limit:eo?100n:50n,plan:{feeNode:MAX,segments:[{segment:{adapter:adapter.address,params:p},fundingAmount:100n,amountInMax:100n,amountOut:eo?50n:0n}]}});
 return{...e,a,b,main,factory,pool,adapter,p,req};
}
for(const unsorted of [false,true])test(`Metric ${unsorted?'unsorted':'sorted'} pool quote rolls back; EI/EO buy and sell match execution`,async()=>{
 const e=await setup(unsorted);
 for(const reverse of [false,true])for(const eo of [false,true]){
  const p={...e.p,tokens:reverse?[e.b.address,e.a.address]:e.p.tokens};
  const q=await e.call(e.adapter,eo?'quoteExactOutput':'quoteExactInput',[p,eo?50n:100n]);
  assert.equal(q.amountInSpent,100n);assert.equal(q.amountOutReceived,50n);
  const before=await e.call(reverse?e.a:e.b,'balanceOf',[OTHER]);
  const r=await e.call(e.main,eo?'swapExactOutput':'swapExactInput',[e.req(p,eo)]);
  assert.equal(r.amountInSpent,100n);assert.equal(r.amountOutReceived,50n);
  assert.equal(await e.call(reverse?e.a:e.b,'balanceOf',[OTHER]),before+50n);
 }
 const rows=await e.call(e.adapter,'readPools',[[e.pool.address,OTHER]]);
 assert.equal(rows[0].valid,true);assert.equal(rows[1].valid,false);
});
test('Metric rejects fake pools, direct callbacks, partial fills, altered/repeated callbacks and bounds',async()=>{
 const e=await setup();
 await assert.rejects(()=>e.call(e.adapter,'metricOmmSwapCallback',[100n,-50n,'0x']));
 await assert.rejects(()=>e.call(e.adapter,'executeExactInput',[e.p,100n,50n,{sourceDebit:0n,received:0n,targetBaseline:0n}]));
 await e.call(e.factory,'set',[e.pool.address,false]);await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[e.p,100n]));
 await e.call(e.factory,'set',[e.pool.address,true]);
 for(const mode of [1n,2n,3n,4n]){
  await e.call(e.pool,'setMode',[mode]);
  for(const eo of [false,true])await assert.rejects(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[e.req(e.p,eo)]));
  if(mode===1n||mode===2n)await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[e.p,100n]));
 }
 await e.call(e.pool,'setMode',[0n]);
 for(const amount of [0n,1n<<127n])await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[e.p,amount]));
 const req=e.req(e.p,true);req.limit=99n;req.plan.segments[0].amountInMax=99n;
 await assert.rejects(()=>e.call(e.main,'swapExactOutput',[req]));
 assert.equal(await e.call(e.b,'balanceOf',[OTHER]),0n);
});
