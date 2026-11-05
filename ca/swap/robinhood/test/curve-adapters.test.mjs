import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, parseAbiParameters, encodeFunctionData, decodeErrorResult } from 'viem';
import { compileAdapterFailures } from '../../shared/adapter-failure-build.mjs';
import { localVM, USER, OTHER, ZERO, MAX } from './vm.mjs';
const build=compileAdapterFailures({tests:true,cache:'.tmp/adapter-failure-upgrade/build.json'});
const enc=(t,v)=>encodeAbiParameters(parseAbiParameters(t),v);
async function setup(forward=false) {
 const {artifacts}=await build,e=await localVM(artifacts);
 const weth=await e.deploy('MockWrapped'),usd=await e.deploy('MockToken',[0]),a=await e.deploy('MockToken',[0]);
 const main=await e.deploy('SwapExecutor',[USER,weth.address,usd.address]);
 await e.call(main,'setFeeConfig',[{recipient:USER,bps:0n,tokens:[]}]);
 const protocol=await e.deploy('CurveTestProtocol'),adapter=await e.deploy('CurveAccountingHarness',[main.address,protocol.address,forward]);
 await e.call(usd,'mint',[USER,1000000n]);await e.call(usd,'approve',[main.address,MAX]);
 await e.call(a,'mint',[protocol.address,1000000n]);await e.call(a,'mint',[adapter.address,77n]);
 const segment={adapter:adapter.address,params:{tokens:[usd.address,a.address],hopData:['0x'],recipient:OTHER,context:'0x'}};
 const request=(amount=1000n,limit=1900n,eo=false)=>({tokenIn:usd.address,tokenOut:a.address,recipient:OTHER,amount,limit,
  plan:{segments:[{segment,fundingAmount:eo?limit:amount,amountInMax:eo?limit:amount,amountOut:eo?amount:0n}],feeNode:MAX}});
 return {...e,weth,usd,a,main,protocol,adapter,segment,request};
}
test('curve funding is executor-only, exact allowance is cleared and adapter inventory is untouched',async()=>{
 for(const forward of [false,true]) {
  const e=await setup(forward),receipt={sourceDebit:0n,received:0n,targetBaseline:0n};
  await assert.rejects(()=>e.call(e.adapter,'executeExactInput',[e.segment.params,1000n,1n,receipt]),x=>decodeErrorResult({abi:e.adapter.abi,data:x.data}).errorName==='OnlyExecutor');
  const r=await e.call(e.main,'swapExactInput',[e.request()]);assert.equal(r.amountOutReceived,2000n);assert.equal(r.amountInSpent,1000n);
  assert.equal(await e.call(e.a,'balanceOf',[OTHER]),2000n);assert.equal(await e.call(e.a,'balanceOf',[e.adapter.address]),77n);
  assert.equal(await e.call(e.usd,'allowance',[e.adapter.address,e.protocol.address]),0n);
  assert.equal(await e.call(e.usd,'balanceOf',[e.adapter.address]),0n);
 }
});
test('partial input refund reaches payer and EO pays only the required input',async()=>{
 const e=await setup();await e.call(e.protocol,'setRetained',[400n]);
 let r=await e.call(e.main,'swapExactInput',[e.request(1000n,800n)]);assert.equal(r.amountInSpent,400n);assert.equal(r.amountOutReceived,800n);
 assert.equal(await e.call(e.usd,'balanceOf',[USER]),999600n);
 await e.call(e.protocol,'setRetained',[0n]);r=await e.call(e.main,'swapExactOutput',[e.request(501n,1000n,true)]);
 assert.equal(r.amountInSpent,251n);assert.equal(r.amountOutReceived,502n);assert.equal(await e.call(e.usd,'balanceOf',[USER]),999349n);
});
test('curve receipt checks detect extra loss and retain reentrancy protection through protocol callbacks',async()=>{
 const e=await setup(true);await e.call(e.a,'setTax',[1000]);
 await assert.rejects(()=>e.call(e.main,'swapExactInput',[e.request()]),x=>decodeErrorResult({abi:e.adapter.abi,data:x.data}).errorName==='TransferAmountMismatch');
 assert.equal(await e.call(e.usd,'balanceOf',[USER]),1000000n);
 await e.call(e.a,'setTax',[0]);
 await e.call(e.protocol,'attack',[e.adapter.address,encodeFunctionData({abi:e.adapter.abi,functionName:'quoteExactInput',args:[e.segment.params,1n]})]);
 await e.call(e.main,'swapExactInput',[e.request()]);assert.equal(await e.call(e.protocol,'reentryRejected'),true);
});
test('Pons EO matches independently enumerated integer minima with separately rounded fees',async()=>{
 const {artifacts}=await build,e=await localVM(artifacts);
 const token=await e.deploy('CurveTestToken',[18]),base=await e.deploy('CurveTestToken',[6]),factory=await e.deploy('CurveTestFactory');
 const curve=await e.deploy('CurveTestPonsState',[factory.address,token.address,base.address]);await e.call(token,'setCurve',[curve.address]);
 await e.call(factory,'set',[token.address,curve.address,base.address]);
 const a=await e.deploy('PonsV2CurveAdapter',[USER,factory.address]);
 const data=enc('(uint8,address,address,address,address)',[[1,factory.address,curve.address,token.address,base.address]]);
 for(const [f,c] of [[0n,0n],[100n,100n],[100n,333n],[999n,1001n]])for(const sell of [false,true]) {
  await e.call(curve,'configure',[10000n,20000n,f,c,18000n]);
  const s={tokens:sell?[token.address,base.address]:[base.address,token.address],hopData:[data],recipient:OTHER,context:'0x'};
  const net=x=>x-x*f/10000n-x*c/10000n;
  const expected=x=>sell?net(x*10000n/(20000n+x)):net(x)*20000n/(10000n+net(x));
  for(const target of [1n,2n,17n,99n,100n,101n,200n]) {
   let minimal=0n;while(expected(minimal)<target)minimal++;
   const got=await e.call(a,'quoteExactOutput',[s,target]);assert.equal(got.amountInSpent,minimal);assert.equal(got.amountOutReceived,expected(minimal));
  }
 }
 await e.call(curve,'setGraduated',[true]);
 await assert.rejects(()=>e.call(a,'quoteExactInput',[{tokens:[base.address,token.address],hopData:[data],recipient:OTHER,context:'0x'},10n]));
});

test('Flap EO preserves recorded buy/sell fee rounding and minimal input',async()=>{
 const {artifacts}=await build,e=await localVM(artifacts),portal=await e.deploy('FlapRecordedPortal');
 const a=await e.deploy('FlapCurveAdapter',[USER,portal.address,8]),token=await e.deploy('CurveTestToken',[18]);
 const data=enc('(uint8,address,address,address,bytes)',[[1,portal.address,token.address,ZERO,'0x']]);
 for(const [sell,target,input] of [[false,25463555136560548348566n,49598808890492n],[true,11573127901769n,6314923459363147255864n]]) {
  const s={tokens:sell?[token.address,ZERO]:[ZERO,token.address],hopData:[data],recipient:OTHER,context:'0x'};
  const result=await e.call(a,'quoteExactOutput',[s,target]);assert.equal(result.amountInSpent,input);assert.ok(result.amountOutReceived>=target);
  const prev=await e.call(a,'quoteExactInput',[s,input-1n]);assert.ok(prev.amountOutReceived<target);
 }
});

test('native curve EO refunds unused budget while preserving old native inventory',async()=>{
 const e=await setup(true);await e.raw({to:e.adapter.address,value:77n});
 const req=e.request(501n,1000n,true);req.tokenIn=ZERO;req.plan.segments[0].segment.params.tokens[0]=ZERO;
 const r=await e.call(e.main,'swapExactOutput',[req],{value:1000n});
 assert.equal(r.amountInSpent,251n);assert.equal(r.amountOutReceived,502n);
 const {createAddressFromString}=await import('@ethereumjs/util');
 assert.equal((await e.vm.stateManager.getAccount(createAddressFromString(e.adapter.address))).balance,77n);
 assert.equal(await e.call(e.a,'balanceOf',[e.adapter.address]),77n);
});
