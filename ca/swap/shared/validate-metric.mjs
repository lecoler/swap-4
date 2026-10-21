// Three-chain read-only validation; no keys, environment loading or broadcast.
// Run after backend/candidate-service/validate-metric.ts using the backend tsx loader.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createPublicClient,http,parseAbi,encodeFunctionData,decodeFunctionResult,encodeAbiParameters,parseAbiParameters,toHex} from 'viem';
import {bytesToHex,createAddressFromString,hexToBytes} from '@ethereumjs/util';
import {compileMetric} from '../bsc/scripts/metric-build.mjs';
import {localVM,USER,MAX} from '../robinhood/test/vm.mjs';
import {simulationBalanceSlots} from '../../../scripts/lib/robinhood-v4-validation.mjs';
import {quoteDeployment} from '../../../backend/candidate-service/chains.ts';
import {METRIC_FACTORY as FACTORY} from '../../../src/ecosystems/evm/domains/swap-aggregator/metric.ts';
import {LAYERED_QUOTER_ABI} from '../../../src/ecosystems/evm/domains/swap-aggregator/abi/LayeredPathQuoter.ts';
import {ROUTER_CHAINS} from './production-router.mjs';
if(process.argv.includes('--helpers')) {
 const {validateMetricHelpers}=await import('./validate-metric-helpers.mjs');
 await validateMetricHelpers((process.argv.find(a=>a.startsWith('--chains='))?.slice(9)??'56,1,4663').split(',').map(Number));
 process.exit(process.exitCode??0);
}
const MAIN='0x650942A36cB611a50a8d518af301bb5220fFFAbc',QUOTER='0x3B9ea79f482094323d06064E637a7F4528560fcb';
const official=parseAbi(['function quoteLiveExactInSingle(address pool,address sender,address recipient,bool zeroForOne,uint128 amountIn,uint128 priceLimitX64,bytes extensionData) returns(uint256,uint256)',
 'function quoteLiveExactOutSingle(address pool,address sender,address recipient,bool zeroForOne,uint128 amountOut,uint128 priceLimitX64,bytes extensionData) returns(uint256,uint256)']);
const enc=(t,v)=>encodeAbiParameters(parseAbiParameters(t),v),stringify=v=>JSON.stringify(v,(_,v)=>typeof v==='bigint'?v.toString():v,2);
const {artifacts}=await compileMetric();
const ids=(process.argv.find(a=>a.startsWith('--chains='))?.slice(9)??'56,1,4663').split(',').map(Number);
const selectedPool=process.argv.find(a=>a.startsWith('--pool='))?.slice(7).toLowerCase();
const deployed=process.argv.includes('--deployed');
assert(!selectedPool||ids.length===1,'Explicit pool validation requires one chain');
for(const chainId of ids){
 const v=await localVM(artifacts,{chainId});
 await v.vm.stateManager.putCode(createAddressFromString(FACTORY),hexToBytes('0x00'));
 await v.vm.stateManager.putCode(createAddressFromString(MAIN),hexToBytes('0x00'));
 const simulated=await v.deploy('MetricAdapter',[MAIN,FACTORY]);
 const code=bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(simulated.address)));
 const api=JSON.parse(await fs.readFile(`.tmp/metric-source-evaluation/api-validation-${chainId}.json`,'utf8'));
 let {a,da,b,db}=api.sample;
 const pools=api.results.find(r=>r.name==='metadata').result.pools;
 const sample=selectedPool?pools.find(p=>p.id===selectedPool):pools.find(p=>[p.token0,p.token1].includes(a)&&[p.token0,p.token1].includes(b));assert(sample,'direct sample pool');
 const deployment=quoteDeployment(chainId),fixed=deployment.contracts.FixedRouteQuoter;
 if(deployed)assert(deployment.metric,'Verified Metric deployment is required');
 const adapter={...simulated,address:deployed?deployment.metric.adapter:simulated.address};
 assert.equal(deployment.contracts.SwapExecutor.toLowerCase(),MAIN.toLowerCase());
 const rpc=chainId===4663?'https://rpc.mainnet.chain.robinhood.com':ROUTER_CHAINS.find(c=>c.id===chainId).urls[0];
 const client=createPublicClient({transport:http(rpc,{retryCount:0,timeout:20000})});assert.equal(await client.getChainId(),chainId);
 if(deployed)assert.equal(await client.getCode({address:adapter.address}),code,'Deployed Metric runtime matches reviewed artifact');
 if(selectedPool){assert([sample.token0,sample.token1].includes(a),'Pool must contain the sample input');b=sample.token0===a?sample.token1:sample.token0;db=Number(await client.readContract({address:b,abi:parseAbi(['function decimals() view returns(uint8)']),functionName:'decimals'}));}
 let block=await client.getBlockNumber(),rpcCalls=0;
 const overrides={...(!deployed?{[adapter.address]:{code}}:{}),[USER]:{balance:toHex(10n**20n)}};
 const report={chainId,deployed,adapter:adapter.address,adapterRuntimeBytes:artifacts.MetricAdapter.runtimeBytes,pool:sample.id,sample:{a,da,b,db},cases:[]};
 async function call(address,abi,fn,args,extra={},from=USER){
  rpcCalls++;const start=performance.now();
  const raw=await client.request({method:'eth_call',params:[{...(from?{from}:{}),to:address,data:encodeFunctionData({abi,functionName:fn,args}),gas:toHex(15000000n)},toHex(block),{...overrides,...extra}]});
  return{value:decodeFunctionResult({abi,functionName:fn,data:raw}),ms:Math.round(performance.now()-start)};
 }
 const identity=(await call(adapter.address,adapter.abi,'readPool',[sample.id])).value;
 const fees=(await call(MAIN,artifacts.SwapExecutor.abi,'getFeeConfig',[])).value;report.feeConfig=fees;report.poolOrder=[identity.token0,identity.token1];
 const feeIndex=path=>{
  const nodes=[path[0].tokenIn,...path.map(l=>l.tokenOut)],isFee=t=>fees.tokens.some(f=>f.toLowerCase()===t.toLowerCase());
  if(!fees.bps || (isFee(nodes[0])&&isFee(nodes.at(-1))))return MAX;
  const n=nodes.findIndex(isFee);return n<0?MAX:BigInt(n);
 };
 const hop=enc('(address pool,bytes extensionData)',[{pool:sample.id,extensionData:'0x'}]);
 const path=[{tokenIn:a,tokenOut:b,adapter:adapter.address,protocol:3,data:hop,context:'0x'}];
 async function record(label,run){const row={label,block:String(block)};try{Object.assign(row,await run(),{status:'passed'});}catch(e){Object.assign(row,{status:'failed',error:e.shortMessage??e.message,data:e.cause?.data??e.data});}report.cases.push(row);console.log(stringify({chainId,...row}));}
 for(const reverse of [false,true])for(const eo of [false,true]){
  block=await client.getBlockNumber();
  const tokens=reverse?[b,a]:[a,b],amount=reverse?(eo?10n**BigInt(da):10n**BigInt(db-2)):(eo?10n**BigInt(db-3):10n**BigInt(da)*10n);
  await record(`${reverse?'sell':'buy'}-${eo?'eo':'ei'}`,async()=>{
   const result=await call(adapter.address,adapter.abi,eo?'quoteExactOutput':'quoteExactInput',[{tokens,hopData:[hop],recipient:USER,context:'0x'},amount]);
   const zero=tokens[0].toLowerCase()===identity.token0.toLowerCase();
   const reference=await call(QUOTER,official,eo?'quoteLiveExactOutSingle':'quoteLiveExactInSingle',[sample.id,adapter.address,USER,zero,amount,zero?0n:(1n<<128n)-1n,'0x'],{},null);
   assert.deepEqual([result.value.amountInSpent,result.value.amountOutReceived],reference.value);
   return {ms:result.ms,amountIn:result.value.amountInSpent,amountOut:result.value.amountOutReceived,officialMatches:true};
  });
 }
 const tokenAbi=parseAbi(['function balanceOf(address) view returns(uint256)']);
 async function funding(token,amount){
  const probe=amount||10n**30n;
  for(const slot of simulationBalanceSlots(USER)){
   const override={stateDiff:{[slot]:toHex(probe,{size:32})}};
   if((await call(token,tokenAbi,'balanceOf',[USER],{[token]:override})).value===probe)return {stateDiff:{[slot]:toHex(amount,{size:32})}};
  }throw Error('Public simulation balance layout not found');
 }
 const balance=await funding(a,100n*10n**BigInt(da));
 async function roundtrip(label,legs,amount,override){
  for(const eo of [false,true]){
   block=await client.getBlockNumber();const reverse=legs.toReversed().map(l=>({...l,tokenIn:l.tokenOut,tokenOut:l.tokenIn}));
   await record(`${label}-${eo?'eo':'ei'}`,async()=>{const result=await call(USER,artifacts.LiveRoundtrip.abi,'fundedFees',[MAIN,fixed,legs,amount,eo,feeIndex(legs),feeIndex(reverse)],{...override,[USER]:{balance:toHex(10n**20n),code:artifacts.LiveRoundtrip.runtime}});return{ms:result.ms,result:result.value};});
  }
 }
 await roundtrip('roundtrip',path,10n*10n**BigInt(da),{[a]:balance,[b]:await funding(b,0n)});
 for(const eo of [false,true]){
  block=await client.getBlockNumber();
  await record(`layered-${eo?'eo':'ei'}`,async()=>{
   const {value:r,ms}=await call(deployment.contracts.LayeredPathQuoter,LAYERED_QUOTER_ABI,'quote',[
    {tokenIn:a,tokenOut:b,maxHops:4n,legs:path,amount:eo?10n**BigInt(db-3):10n**BigInt(da)*10n,
     groups:[{currencies:[a,b],roots:[0n],nodes:[{leg:0n,next:[]}]}],context:{recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}},fixed,MAIN,4000000n,eo,0n,'0x']);
   assert.equal(r.status,0);assert.equal(r.evaluationComplete,true);return{ms,amountIn:r.quote.amountIn,amountOut:r.quote.amountOut,fullChecks:r.fullChecks};
  });
 }
 if(chainId===56){
  const w='0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
  const pair=(await call('0xca143ce32fe78f1f7019d7d551a6402fc5350c73',parseAbi(['function getPair(address,address) view returns(address)']),'getPair',[w,a])).value;
  const legs=[{tokenIn:w,tokenOut:a,adapter:deployment.contracts.PancakeV2Adapter,protocol:0,data:enc('address',[pair]),context:'0x'},...path];
  await roundtrip('pancake-metric',legs,10n**16n,{[w]:await funding(w,10n**18n)});
 }
 const after=(await call(MAIN,artifacts.SwapExecutor.abi,'getFeeConfig',[])).value;assert.equal(stringify(after),stringify(fees),'Existing fee configuration unchanged');
 report.rpcCalls=rpcCalls;
 await fs.writeFile(`.tmp/metric-source-evaluation/contract-validation-${chainId}${selectedPool?'-'+selectedPool.slice(2,10):''}${deployed?'-deployed':''}.json`,stringify(report));
 if(report.cases.some(r=>r.status!=='passed'))process.exitCode=1;
}
