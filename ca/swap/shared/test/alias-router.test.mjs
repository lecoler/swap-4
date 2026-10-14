import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, parseAbiParameters, toFunctionSelector, keccak256 } from 'viem';
import { compileBsc } from '../../bsc/scripts/compile.mjs';
import { localVM, USER, OTHER, MAX } from '../../robinhood/test/vm.mjs';
const build=compileBsc({tests:true});
async function setup(directions=1){
  const {artifacts}=await build,e=await localVM(artifacts,{chainId:56});
  const asset=await e.deploy('MockToken',[0]),parent=await e.deploy('MockToken',[0]),token=await e.deploy('MockToken',[0]);
  const wrapped=await e.deploy('MockWrapped'),main=await e.deploy('SwapExecutor',[USER,wrapped.address,asset.address]);
  await e.call(main,'setFeeConfig',[{recipient:USER,bps:0n,tokens:[]}]);
  const pair=await e.deploy('AliasTestPair',[parent.address,token.address]),factory=await e.deploy('AliasTestFactory');await e.call(factory,'set',[pair.address]);
  const router=await e.deploy('AliasTestRouter',[asset.address,parent.address,token.address,factory.address]);
  const getters=['asset()','representation()','marketToken()','underlyingRouter()'].map(toFunctionSelector);
  const adapter=await e.deploy('V2AliasRouterAdapter',[main.address,router.address,factory.address,getters,directions]);
  await e.call(asset,'mint',[USER,1000000n]);await e.call(asset,'mint',[router.address,1000000n]);await e.call(token,'mint',[router.address,1000000n]);
  await e.call(asset,'approve',[main.address,MAX]);
  const hop=(r=router.address,p=pair.address,representation=parent.address)=>encodeAbiParameters(parseAbiParameters('address,address,address'),[r,p,representation]);
  const params={tokens:[asset.address,token.address],hopData:[hop()],recipient:OTHER,context:'0x'};
  const req=(amount,limit,eo=false)=>({tokenIn:asset.address,tokenOut:token.address,recipient:OTHER,amount,limit,
    plan:{feeNode:MAX,segments:[{segment:{adapter:adapter.address,params},fundingAmount:eo?limit:amount,amountInMax:eo?limit:amount,amountOut:eo?amount:0n}]}});
  return {...e,asset,parent,token,main,pair,factory,router,adapter,params,hop,req};
}
test('alias-router reads assets and pool identity dynamically, exposes one physical pool scope',async()=>{
  const e=await setup(),m=await e.call(e.adapter,'marketInfo');assert.equal(m.asset,e.asset.address);assert.equal(m.pool,e.pair.address);
  const [ids]=await e.call(e.adapter,'getQuoteScope',[e.params]);assert.deepEqual(ids,[keccak256(encodeAbiParameters(parseAbiParameters('uint256,address'),[56n,e.pair.address]))]);
  await e.call(e.router,'setAsset',[e.parent.address]);await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[e.params,100n]));
});
test('alias-router EI/EO honors recipient, minimum, maximum and clears bounded allowance',async()=>{
  const e=await setup();
  for(const eo of[false,true]){
    const q=await e.call(e.adapter,eo?'quoteExactOutput':'quoteExactInput',[e.params,100n]);
    const result=await e.call(e.main,eo?'swapExactOutput':'swapExactInput',[e.req(100n,eo?q.amountInSpent:q.amountOutReceived,eo)]);
    assert(result.amountOutReceived>=q.amountOutReceived);assert.equal(await e.call(e.asset,'allowance',[e.adapter.address,e.router.address]),0n);
  }
  await assert.rejects(()=>e.call(e.main,'swapExactInput',[e.req(100n,201n)]));
  await assert.rejects(()=>e.call(e.main,'swapExactOutput',[e.req(100n,49n,true)]));
});
test('alias-router rejects substituted router/pool/currency and unsupported sell direction',async()=>{
  const e=await setup();
  for(const data of[e.hop(OTHER),e.hop(e.router.address,OTHER),e.hop(e.router.address,e.pair.address,e.asset.address)])
    await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[{...e.params,hopData:[data]},100n]));
  await assert.rejects(()=>e.call(e.adapter,'quoteExactInput',[{...e.params,tokens:[e.token.address,e.asset.address]},100n]));
  await assert.rejects(()=>e.call(e.adapter,'executeExactInput',[e.params,100n,1n,{sourceDebit:100n,received:100n,targetBaseline:0n}]));
});
test('alias-router preserves existing adapter funds and rolls back unexpected partial spending',async()=>{
  const e=await setup();await e.call(e.asset,'mint',[e.adapter.address,777n]);
  await e.call(e.main,'swapExactInput',[e.req(100n,200n)]);assert.equal(await e.call(e.asset,'balanceOf',[e.adapter.address]),777n);
  const before=await e.call(e.asset,'balanceOf',[USER]);await e.call(e.router,'setSpend',[9000n]);
  await assert.rejects(()=>e.call(e.main,'swapExactInput',[e.req(100n,1n)]));assert.equal(await e.call(e.asset,'balanceOf',[USER]),before);
});
