import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeAbiParameters,parseAbiParameters,encodeErrorResult,decodeErrorResult,parseAbi,keccak256,toHex} from 'viem';
import {createAddressFromString,hexToBytes} from '@ethereumjs/util';
import {compileAdapterFailures} from '../adapter-failure-build.mjs';
import {localVM,USER,OTHER,ZERO,MAX} from '../../robinhood/test/vm.mjs';
const build=compileAdapterFailures({tests:true,cache:'.tmp/adapter-failure-upgrade/build.json'});
const enc=(type,values)=>encodeAbiParameters(parseAbiParameters(type),values);
const ERROR=parseAbi(['error Error(string)','error SwapLegFailed(address,bytes32,address,address,bytes)',
  'error LegExecutionFailed(address,address,address,address,bytes)','error ExecutionFailed(uint256,bytes)',
  'error ERC20InsufficientAllowance(address,uint256,uint256)','error CallbackPaymentFailed(bytes)']);
const reason=encodeErrorResult({abi:ERROR,errorName:'Error',args:['restricted']});
async function setup(){
 const {artifacts}=await build,e=await localVM(artifacts,{chainId:56});
 const w=await e.deploy('MockWrapped'),a=await e.deploy('MockToken',[0]),b=await e.deploy('MockToken',[0]);
 const main=await e.deploy('SwapExecutor',[USER,w.address,a.address]),fixed=await e.deploy('FixedRouteQuoter',[main.address]);
 await e.call(main,'setFeeConfig',[{recipient:OTHER,bps:0n,tokens:[]}]);
 for(const t of [a,b]){await e.call(t,'mint',[USER,1000000n]);await e.call(t,'approve',[main.address,MAX]);}
 return {...e,artifacts,w,a,b,main,fixed};
}
const params=(tokens,data)=>({tokens,hopData:data,recipient:OTHER,context:'0x'});
const req=(adapter,p,eo)=>({tokenIn:p.tokens[0],tokenOut:p.tokens.at(-1),recipient:OTHER,amount:100n,limit:eo?1000n:1n,
 plan:{feeNode:MAX,segments:[{segment:{adapter:adapter.address,params:p},fundingAmount:eo?1000n:100n,amountInMax:eo?1000n:100n,amountOut:100n}]}});
function failure(adapter,p,index){return error=>{const d=decodeErrorResult({abi:ERROR,data:error.data});assert.equal(d.errorName,'SwapLegFailed');
 assert.equal(d.args[0].toLowerCase(),adapter.address.toLowerCase());assert.equal(d.args[1],keccak256(p.hopData[index]));
 assert.equal(d.args[2].toLowerCase(),p.tokens[index].toLowerCase());assert.equal(d.args[3].toLowerCase(),p.tokens[index+1].toLowerCase());
 return true;};}

for(const eo of [false,true])for(const index of [0,1])test(`V3 ${eo?'EO':'EI'} identifies nested hop ${index}, preserves payment and pool state`,async()=>{
 const e=await setup(),c=await e.deploy('MockToken',[0]),f=await e.deploy('MockV3Factory'),q=await e.deploy('MockV3Quoter');
 const adapter=await e.deploy('UniswapV3Adapter',[e.main.address,f.address,q.address]),tokens=[e.a,e.b,c],pools=[];
 for(let i=0;i<2;i++){const p=await e.call(f,'createPool',[tokens[i].address,tokens[i+1].address,500]);pools.push(p);
  for(const t of tokens.slice(i,i+2))await e.call(t,'mint',[p,100000n]);}
 const p=params(tokens.map(t=>t.address),pools.map(pool=>enc('(address,uint24)',[[pool,500]])));
 await e.call(tokens[index+1],'setRestrictedSender',[pools[index]]);
 const before=await e.call(e.a,'balanceOf',[USER]);
 await assert.rejects(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]),failure(adapter,p,index));
 assert.equal(await e.call(e.a,'balanceOf',[USER]),before);assert.equal(await e.call(c,'balanceOf',[OTHER]),0n);
 await e.call(tokens[index+1],'setRestrictedSender',[ZERO]);
 const result=await e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]);assert.equal(result.amountOutReceived,100n);
});

for(const eo of [false,true])test(`V3 ${eo?'EO':'EI'} callback payment failure is not tagged as pool failure`,async()=>{
 const e=await setup(),f=await e.deploy('MockV3Factory'),q=await e.deploy('MockV3Quoter');
 const adapter=await e.deploy('UniswapV3Adapter',[e.main.address,f.address,q.address]),pool=await e.call(f,'createPool',[e.a.address,e.b.address,500]);
 await e.call(e.b,'mint',[pool,100000n]);await e.call(e.a,'approve',[e.main.address,0n]);
 const p=params([e.a.address,e.b.address],[enc('(address,uint24)',[[pool,500]])]);
 await assert.rejects(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]),error=>{
  assert.equal(decodeErrorResult({abi:ERROR,data:error.data}).errorName,'Error');return true;});
});

for(const name of ['UniswapV4Adapter','InfinityCL','InfinityBin'])for(const eo of [false,true])test(`${name} ${eo?'EO':'EI'} single-hop failure binds complete PoolKey`,async()=>{
 const e=await setup(),router=await e.deploy('FailingManagerRouter');await e.call(router,'setFailure',[reason]);
 const infinity=name!=='UniswapV4Adapter';
 const adapter=await e.deploy(infinity?'PancakeInfinityAdapter':name,infinity?[e.main.address,router.address,router.address,router.address,router.address,name==='InfinityBin']:[e.main.address,router.address,router.address,router.address]);
 const [a,b]=[e.a.address,e.b.address].sort();
 const hop=infinity?enc('((address,address,address,address,uint24,bytes32),bytes)',[[[a,b,ZERO,router.address,500,toHex(10n<<16n,{size:32})],'0x']]):
  enc('((address,address,uint24,int24,address),bytes)',[[[a,b,500,10,ZERO],'0x']]);
 const p=params([e.a.address,e.b.address],[hop]);
 const before=await e.call(e.a,'balanceOf',[USER]);
 await assert.rejects(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]),failure(adapter,p,0));
 assert.equal(await e.call(e.a,'balanceOf',[USER]),before);
});

for(const eo of [false,true])test(`Curve ${eo?'EO':'EI'} protocol failure isolated from funding and self-call gated`,async()=>{
 const e=await setup(),protocol=await e.deploy('CurveTestProtocol'),adapter=await e.deploy('CurveAccountingHarness',[e.main.address,protocol.address,false]);
 await e.call(e.b,'mint',[protocol.address,100000n]);await e.call(e.b,'setRestrictedSender',[protocol.address]);
 const p=params([e.a.address,e.b.address],['0x1234']);
 await assert.rejects(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]),failure(adapter,p,0));
 await assert.rejects(()=>e.call(adapter,'executeCurveSwap',[{protocol:protocol.address,token:e.b.address,quoteToken:e.a.address,sell:false,forward:false,extension:'0x'},100n,1n,OTHER]));
 await e.call(e.b,'setRestrictedSender',[ZERO]);const result=await e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]);
 assert.equal(result.amountOutReceived,eo?100n:200n);
});

test('backend identity accepts all protocols, rejects unrelated identities and empty/funding errors',async()=>{
 const e=await setup(),h=await e.deploy('LegFailureHarness');
 const leg={tokenIn:e.a.address,tokenOut:e.b.address,adapter:OTHER,data:'0x1234',context:'0x',protocol:0};
 const encoded=(l,r)=>encodeErrorResult({abi:ERROR,errorName:'SwapLegFailed',args:[l.adapter,keccak256(l.data),l.tokenIn,l.tokenOut,r]});
 for(let protocol=0;protocol<6;protocol++)assert.equal(await e.call(h,'matches',[encoded(leg,reason),{...leg,protocol}]),true);
 for(const changed of [{adapter:USER},{tokenIn:e.b.address},{data:'0x1235'}])assert.equal(await e.call(h,'matches',[encoded(leg,reason),{...leg,...changed}]),false);
 for(const invalid of ['0x',encodeErrorResult({abi:ERROR,errorName:'ERC20InsufficientAllowance',args:[USER,0n,100n]}),encodeErrorResult({abi:ERROR,errorName:'CallbackPaymentFailed',args:[reason]})]){
  assert.equal(await e.call(h,'matches',[encoded(leg,invalid),leg]),false);
  const wrapped=encodeErrorResult({abi:ERROR,errorName:'ExecutionFailed',args:[0n,invalid]});assert.equal(await e.call(h,'matches',[encoded(leg,wrapped),leg]),false);
 }
 assert.equal(await e.call(h,'matches',[encoded(leg,reason).slice(0,2+200*2),leg]),false);
});

for(const eo of [false,true])test(`Metric ${eo?'EO':'EI'} locates pool failure but preserves callback payment error`,async()=>{
 const e=await setup(),factory=await e.deploy('MetricTestFactory'),pool=await e.deploy('MetricTestPool',[factory.address,e.a.address,e.b.address]);
 await e.call(factory,'set',[pool.address,true]);await e.call(e.b,'mint',[pool.address,100000n]);
 const adapter=await e.deploy('MetricAdapter',[e.main.address,factory.address]);
 const p=params([e.a.address,e.b.address],[enc('(address,bytes)',[[pool.address,'0x1234']])]);
 await e.call(e.b,'setRestrictedSender',[pool.address]);
 await assert.rejects(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]),failure(adapter,p,0));
 await e.call(e.b,'setRestrictedSender',[ZERO]);await e.call(e.a,'approve',[e.main.address,0n]);
 await assert.rejects(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req(adapter,p,eo)]),error=>{
  assert.equal(decodeErrorResult({abi:ERROR,data:error.data}).errorName,'Error');return true;});
 assert.equal(await e.call(e.b,'balanceOf',[OTHER]),0n);
});

for(const eo of [false,true])test(`backend V3 ${eo?'EO':'EI'} excludes only the failing pool and selects the available fee tier`,async()=>{
 const e=await setup(),f=await e.deploy('MockV3Factory'),q=await e.deploy('MockV3Quoter');
 const adapter=await e.deploy('UniswapV3Adapter',[e.main.address,f.address,q.address]),pools=[];
 for(const fee of [500,3000]){
  const pool=await e.call(f,'createPool',[e.a.address,e.b.address,fee]);pools.push(pool);
  for(const token of [e.a,e.b])await e.call(token,'mint',[pool,100000n]);
 }
 await e.call(e.b,'setRestrictedSender',[pools[0]]);
 const legs=pools.map((p,i)=>({tokenIn:e.a.address,tokenOut:e.b.address,adapter:adapter.address,protocol:1,
  data:enc('(address,uint24)',[[p,i?3000:500]]),context:'0x'}));
 const layered=await e.deploy('LayeredPathQuoter');
 const request={tokenIn:e.a.address,tokenOut:e.b.address,maxHops:4n,legs,
  groups:[{currencies:[e.a.address,e.b.address],roots:[0n,1n],nodes:[{leg:0n,next:[]},{leg:1n,next:[]}]}],
  amount:100n,context:{recipient:OTHER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
 const before=await e.call(e.a,'balanceOf',[USER]);
 await e.vm.stateManager.putCode(createAddressFromString(e.main.address),hexToBytes(e.artifacts.LegProbeQuoter.runtime));
 const result=await e.call(e.at('LegProbeQuoter',e.main.address),'quote',[request,e.fixed.address,layered.address,e.w.address,4000000n,eo,0n,'0x',
  enc('(address token,(address tokenIn,address tokenOut,address adapter,bytes data,bytes context,uint8 protocol)[] path)[]',[[]])]);
 assert.equal(result.evaluationComplete,true);assert.equal(result.status,0);
 assert.equal(result.quote.plan.segments[0].segment.params.hopData[0],legs[1].data);
 assert.ok(result.failures>0n);assert.equal(await e.call(e.a,'balanceOf',[USER]),before);
 assert.equal(await e.call(e.b,'balanceOf',[OTHER]),0n);
});
