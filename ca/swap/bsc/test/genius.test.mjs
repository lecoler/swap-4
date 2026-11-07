import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { compileBsc } from '../scripts/compile.mjs';
import { localVM, USER, OTHER, ZERO, MAX } from '../../robinhood/test/vm.mjs';
const build=compileBsc({tests:true});
async function setup(native=false,configurable=false) {
  const {artifacts}=await build,e=await localVM(artifacts,{chainId:56});
  const token=await e.deploy('GeniusTestToken'),base=await e.deploy('MockToken',[0]),wrapped=await e.deploy('MockWrapped');
  const main=await e.deploy('SwapExecutor',[USER,wrapped.address,base.address]);await e.call(main,'setFeeConfig',[{recipient:USER,bps:0n,tokens:[]}]);
  const factory=await e.deploy('CurveTestFactory'),legacy=await e.deploy('CurveTestFactory'),v5=await e.deploy('CurveTestFactory'),quote=native?ZERO:base.address;
  const selected=configurable?v5:factory;
  const curve=await e.deploy(configurable?'GeniusConfigurableTestCurve':'GeniusTestCurve',[selected.address,token.address,quote]);
  await e.call(token,'setFactory',[selected.address]);await e.call(token,'setCurve',[curve.address]);await e.call(selected,'set',[token.address,curve.address,quote]);
  const adapter=await e.deploy('GeniusCurveAdapter',[main.address,factory.address,legacy.address,v5.address]);
  await e.call(token,'mint',[curve.address,1000000n]);await e.call(base,'mint',[curve.address,1000000n]);await e.call(base,'mint',[USER,1000000n]);await e.call(base,'approve',[main.address,MAX]);
  const hop=encodeAbiParameters(parseAbiParameters('(uint8,address,address,address,address)'),[[1,selected.address,curve.address,token.address,quote]]);
  const params={tokens:[quote,token.address],hopData:[hop],recipient:OTHER,context:'0x'};
  const req=(amount,limit,eo=false)=>({tokenIn:quote,tokenOut:token.address,recipient:OTHER,amount,limit,
    plan:{feeNode:MAX,segments:[{segment:{adapter:adapter.address,params},fundingAmount:eo?limit:amount,amountInMax:eo?limit:amount,amountOut:eo?amount:0n}]}});
  return {...e,token,base,curve,factory,legacy,v5,selected,adapter,main,params,req};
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

test('Genius 5.2 reads directional live creator terms, expires only creator fees, and executes EI/EO',async()=>{
  for(const native of [false,true]) {
    const e=await setup(native,true);
    for(const expired of [false,true]) for(const sell of [false,true]) {
      await e.call(e.curve,'configure',[10000n,20000n,50n,777n,18000n]);
      await e.call(e.curve,'terms',[100n,900n,expired]);await e.call(e.curve,'setSnipe',[OTHER,1234n]);
      const p={...e.params,tokens:sell?[e.token.address,e.params.tokens[0]]:e.params.tokens};
      const creator=expired?0n:sell?900n:100n;
      const net=x=>x-x*(50n+creator+(sell?0n:1234n))/10000n;
      const expected=x=>sell?net(x*10000n/(20000n+x)):net(x)*20000n/(10000n+net(x));
      for(const target of [1n,99n,200n]) {
        let minimum=0n;while(expected(minimum)<target)minimum++;
        const q=await e.call(e.adapter,'quoteExactOutput',[p,target]);assert.equal(q.amountInSpent,minimum);
        assert.equal((await e.call(e.adapter,'quoteExactInput',[p,minimum])).amountOutReceived,expected(minimum));
      }
    }
    await e.call(e.curve,'terms',[100n,900n,false]);await e.call(e.curve,'setSnipe',[OTHER,0n]);
    const q=await e.call(e.adapter,'quoteExactOutput',[e.params,1000n]);
    const result=await e.call(e.main,'swapExactOutput',[e.req(1000n,q.amountInSpent,true)],native?{value:q.amountInSpent}:{});
    assert(result.amountOutReceived>=1000n);
    if(!native)assert.equal(await e.call(e.base,'allowance',[e.adapter.address,e.curve.address]),0n);
  }
});

test('Genius Reader keeps one shared ABI for legacy and configurable curves with asymmetric taxes',async()=>{
  for(const v5 of [false,true]) {
    const e=await setup(false,v5),reader=await e.deploy('GeniusReader');
    const source={reader:reader.address,registry:e.selected.address,version:1,
      config:encodeAbiParameters(parseAbiParameters(v5?'address,address,uint8':'address,address'),v5?[ZERO,ZERO,5]:[ZERO,ZERO])};
    await e.call(e.curve,'configure',[10000n,20000n,50n,777n,18000n]);
    if(v5)await e.call(e.curve,'terms',[100n,900n,false]);
    const info=await e.call(reader,'inspect',[e.token.address,OTHER,source]);
    assert.equal(info.classification.readStatus,1);assert.equal(info.classification.launchStage,1);
    assert.equal(info.buyTaxBps,v5?150n:827n);assert.equal(info.sellTaxBps,v5?950n:827n);
    assert.equal(!!(info.classification.validFields&2048n),!v5);
    assert.equal(info.availableAmount,18000n);assert.equal(info.availableToken,e.token.address);
    const price=await e.call(reader,'price',[e.token.address,source]);assert(price.classification.validFields&8192n);
    if(v5){await e.call(e.curve,'terms',[100n,900n,true]);const expired=await e.call(reader,'inspect',[e.token.address,OTHER,source]);assert.equal(expired.buyTaxBps,50n);assert.equal(expired.sellTaxBps,50n);}
  }
});

test('Genius 5.2 graduated Reader validates PoolKey and registration, keeps permanent fees and expires only creator fees',async()=>{
  const {artifacts}=await build,e=await localVM(artifacts,{chainId:56});
  const factory=await e.deploy('GeniusGraduatedTestFactory'),token=await e.deploy('GeniusTestToken');
  const curve=await e.deploy('GeniusConfigurableTestCurve',[factory.address,token.address,ZERO]);
  const hook=await e.deploy('GeniusConfigurableTestHook'),reader=await e.deploy('GeniusReader');
  await e.call(token,'setFactory',[factory.address]);await e.call(token,'setCurve',[curve.address]);
  const key={currency0:ZERO,currency1:token.address,hooks:hook.address,poolManager:OTHER,fee:500,parameters:`0x${(10n<<16n).toString(16).padStart(64,'0')}`};
  await e.call(factory,'set',[token.address,curve.address,ZERO,key]);
  const id=await e.call(factory,'poolIdFor',[token.address]);
  const source={reader:reader.address,registry:factory.address,version:1,config:encodeAbiParameters(parseAbiParameters('address,address,uint8'),[OTHER,hook.address,5])};
  const registration={token:token.address,quote:ZERO,processor:OTHER,policyHash:`0x${'0'.repeat(64)}`,platformBps:50,buyBps:100,sellBps:900,expiresAt:0};
  for(const [expiry,expired] of [[0,false],[281474976710655,false],[1,true]]) {
    await e.call(hook,'set',[id,{...registration,expiresAt:expiry}]);
    const info=await e.call(reader,'inspect',[token.address,USER,source],{block:{header:{timestamp:100n}}});
    assert.equal(info.classification.launchStage,3);assert.equal(info.classification.executionProtocol,5);
    assert.equal(info.buyTaxBps,expired?50n:150n);assert.equal(info.sellTaxBps,expired?50n:950n);
    assert.equal(info.classification.pool.parameters,key.parameters);assert.equal(info.classification.pool.key.tickSpacing,10);
    assert.equal(info.classification.validFields&24n,0n); // Graduated markets expose neither progress nor raised amount.
  }
  await e.call(hook,'set',[id,{...registration,token:OTHER}]);
  await assert.rejects(()=>e.call(reader,'inspect',[token.address,USER,source]));
  await assert.rejects(()=>e.call(reader,'probe',[token.address,{...source,config:encodeAbiParameters(parseAbiParameters('address,address,uint8'),[USER,hook.address,5])}]));
});
