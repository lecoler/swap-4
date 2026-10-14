import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { compileBsc } from '../scripts/compile.mjs';
import { localVM, USER, OTHER, ZERO, MAX } from '../../robinhood/test/vm.mjs';
const build=compileBsc({tests:true});
async function setup(native=false) {
  const {artifacts}=await build,e=await localVM(artifacts,{chainId:56});
  const token=await e.deploy('GeniusTestToken'),base=await e.deploy('MockToken',[0]),wrapped=await e.deploy('MockWrapped');
  const main=await e.deploy('SwapExecutor',[USER,wrapped.address,base.address]);await e.call(main,'setFeeConfig',[{recipient:USER,bps:0n,tokens:[]}]);
  const factory=await e.deploy('CurveTestFactory'),legacy=await e.deploy('CurveTestFactory'),quote=native?ZERO:base.address;
  const curve=await e.deploy('GeniusTestCurve',[factory.address,token.address,quote]);
  await e.call(token,'setFactory',[factory.address]);await e.call(token,'setCurve',[curve.address]);await e.call(factory,'set',[token.address,curve.address,quote]);
  const adapter=await e.deploy('GeniusCurveAdapter',[main.address,factory.address,legacy.address]);
  await e.call(token,'mint',[curve.address,1000000n]);await e.call(base,'mint',[curve.address,1000000n]);await e.call(base,'mint',[USER,1000000n]);await e.call(base,'approve',[main.address,MAX]);
  const hop=encodeAbiParameters(parseAbiParameters('(uint8,address,address,address,address)'),[[1,factory.address,curve.address,token.address,quote]]);
  const params={tokens:[quote,token.address],hopData:[hop],recipient:OTHER,context:'0x'};
  const req=(amount,limit,eo=false)=>({tokenIn:quote,tokenOut:token.address,recipient:OTHER,amount,limit,
    plan:{feeNode:MAX,segments:[{segment:{adapter:adapter.address,params},fundingAmount:eo?limit:amount,amountInMax:eo?limit:amount,amountOut:eo?amount:0n}]}});
  return {...e,token,base,curve,factory,legacy,adapter,main,params,req};
}
test('Genius EI/EO matches integer curve arithmetic including recipient snipe fees',async()=>{
  const e=await setup();
  for(const [fee,creator,snipe] of [[100n,100n,0n],[100n,333n,1234n],[1n,1n,9898n]]) for(const sell of [false,true]) {
    await e.call(e.curve,'configure',[10000n,20000n,fee,creator,18000n]);await e.call(e.curve,'setSnipe',[OTHER,snipe]);
    const p={...e.params,tokens:sell?[e.token.address,e.base.address]:e.params.tokens};
    const net=x=>x-x*fee/10000n-x*creator/10000n-(sell?0n:x*snipe/10000n);
    const expected=x=>sell?net(x*10000n/(20000n+x)):net(x)*20000n/(10000n+net(x));
    for(const target of [1n,2n,17n,99n,100n,101n,200n]) {
      let min=0n;while(expected(min)<target)min++;
      const got=await e.call(e.adapter,'quoteExactOutput',[p,target]);assert.equal(got.amountInSpent,min);assert.equal(got.amountOutReceived,expected(min));
    }
  }
  const p={...e.params,recipient:USER};
  assert((await e.call(e.adapter,'quoteExactInput',[p,1000n])).amountOutReceived>(await e.call(e.adapter,'quoteExactInput',[e.params,1000n])).amountOutReceived);
});
test('Genius sends output directly to recipient; refunds graduation clamp to payer and clears allowance',async()=>{
  for(const native of [false,true]) {
    const e=await setup(native);await e.call(e.curve,'configure',[10000n,20000n,100n,100n,100n]);
    const r=await e.call(e.main,'swapExactInput',[e.req(1000n,100n)],native?{value:1000n}:{});
    assert.equal(r.amountOutReceived,100n);assert(r.amountInSpent<1000n);assert(r.inputRefundReceived>0n);
    assert.equal(await e.call(e.token,'balanceOf',[OTHER]),100n);assert.equal(await e.call(e.token,'balanceOf',[e.adapter.address]),0n);
    if(!native){assert.equal(await e.call(e.base,'balanceOf',[USER]),1000000n-r.amountInSpent);assert.equal(await e.call(e.base,'allowance',[e.adapter.address,e.curve.address]),0n);}
  }
});
test('Genius EO honors maximum; invalid factory, recipient substitution and graduated curve cannot consume funds',async()=>{
  const e=await setup();await e.call(e.curve,'configure',[10000n,20000n,100n,100n,18000n]);await e.call(e.curve,'setSnipe',[OTHER,5000n]);
  const q=await e.call(e.adapter,'quoteExactOutput',[e.params,1000n]);
  await assert.rejects(()=>e.call(e.main,'swapExactOutput',[e.req(1000n,q.amountInSpent-1n,true)]));
  const result=await e.call(e.main,'swapExactOutput',[e.req(1000n,q.amountInSpent,true)]);assert(result.amountOutReceived>=1000n);
  await e.call(e.token,'setFactory',[e.legacy.address]);await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[e.params,100n]));
  await e.call(e.token,'setFactory',[e.factory.address]);await e.call(e.curve,'setGraduated',[true]);await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[e.params,100n]));
  await assert.rejects(()=>e.call(e.adapter,'executeExactInput',[e.params,100n,1n,{sourceDebit:0n,received:0n,targetBaseline:0n}]));
});
