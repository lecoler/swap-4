// Read-only Metric/TaxSimulator validation; --deployed also uses the actual price lens.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient,http,parseAbi,parseAbiParameters,encodeAbiParameters,encodeFunctionData,decodeFunctionResult,decodeErrorResult,toHex } from 'viem';
import { bytesToHex,hexToBytes,createAddressFromString } from '@ethereumjs/util';
import { localVM,ZERO,OTHER,MAX } from '../robinhood/test/vm.mjs';
import { compileMetricPrices } from './compile-metric-prices.mjs';
import { ROUTER_CHAINS } from './production-router.mjs';
import { quoteDeployment } from '../../../backend/candidate-service/chains.ts';
import { getMarketConfig } from '../../../src/ecosystems/evm/domains/swap-aggregator/market-config.ts';
import { getAggregatorProfile } from '../../../src/ecosystems/evm/domains/swap-aggregator/config/profiles.ts';
import { getTaxSimulatorDeployment } from '../../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config.ts';
import { TAX_SIMULATOR_ABI } from '../../../src/ecosystems/evm/domains/swap-aggregator/abi/TaxSimulator.ts';
const samples = {56:'0x720117a6d678ef37cf9792df051da87f5809d117',1:'0xaef2ad7abb651945e6d24276715f25bded0ad41e',4663:'0x9735a405cb634f5bcee2debc0f6326b0d1749661'};
const enc=(type,value)=>encodeAbiParameters(parseAbiParameters(type),value);
const scalar=p=>Number(p.mantissa)*10**p.exponent10;
const json=v=>JSON.stringify(v,(_,v)=>typeof v==='bigint'?v.toString():v,2);
const builds=new Map();
export async function validateMetricHelpers(ids=[56,1,4663]) {
 const deployed=process.argv.includes('--deployed');
 // Existing compiled ABI is sufficient here; only the prospective price lens needs compilation.
 const trading=Object.fromEntries(await Promise.all(['FixedRouteQuoter','SwapExecutor'].map(async name=>[name,JSON.parse(await fs.readFile(`ca/swap/bsc/artifacts/${name}.json`,'utf8'))])));
 trading.MetricAdapter={abi:parseAbi(['function readPool(address) view returns((bool valid,address token0,address token1,uint256 balance0,uint256 balance1))'])};
 for(const chainId of ids){
  const config=getMarketConfig(chainId),d=quoteDeployment(chainId),profile=getAggregatorProfile(chainId),tax=getTaxSimulatorDeployment(d);
  assert(config&&d.metric&&tax,'Deployed configuration required');
  const extended=!!config.deployment.poolParameters;
  if(!builds.has(extended))builds.set(extended,await compileMetricPrices({poolParameters:extended}));
  const {artifacts}=builds.get(extended),artifact=artifacts.TokenPriceLens;
  const rpc=chainId===4663?'https://rpc.mainnet.chain.robinhood.com':ROUTER_CHAINS.find(c=>c.id===chainId).urls[0];
  const client=createPublicClient({transport:http(rpc,{retryCount:0,timeout:30000})});
  assert.equal(await client.getChainId(),chainId);
  const {MarketLens:lens,PoolClassifier:classifier,TokenPriceLens:price}=config.deployment.contracts;
  const vm=await localVM(artifacts,{chainId});
  await vm.vm.stateManager.putCode(createAddressFromString(lens),hexToBytes('0x00'));
  await vm.vm.stateManager.putCode(createAddressFromString(classifier),hexToBytes(`0x73${lens.slice(2)}60005260206000f3`));
  const candidate=await vm.deploy('TokenPriceLens',[lens,classifier]);
  const code=bytesToHex(await vm.vm.stateManager.getCode(createAddressFromString(candidate.address)));
  const block=await client.getBlockNumber(), report={chainId,block:String(block),pool:samples[chainId],priceLens:price,deployed,runtimeBytes:artifact.runtimeBytes,cases:[]};
  if(deployed)assert.equal(await client.getCode({address:price,blockNumber:block}),code,'Deployed price-lens runtime must match the verified build');
  const priceOverrides=deployed?{}:{[price]:{code}};
  async function call(to,abi,functionName,args=[],override={},from=ZERO){
   const data=await client.request({method:'eth_call',params:[{from,to,data:encodeFunctionData({abi,functionName,args}),gas:toHex(25000000n)},toHex(block),override]});
   return decodeFunctionResult({abi,functionName,data});
  }
  const pool=report.pool, identity=await call(d.metric.adapter,trading.MetricAdapter.abi,'readPool',[pool]);
  const a=chainId===56?'0x55d398326f99059ff775485246999027b3197955':chainId===1?'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48':'0x5fc5360d0400a0fd4f2af552add042d716f1d168';
  const b=identity.token0.toLowerCase()===a?identity.token1:identity.token0;
  const key={currency0:ZERO,currency1:ZERO,fee:0,tickSpacing:0,hooks:ZERO};
  const pricePool={protocol:7,factory:d.metric.factory,pool,manager:ZERO,stateView:ZERO,key,...(extended?{parameters:'0x'+'00'.repeat(32)}:{})};
  async function record(name,run){const start=Date.now(),row={name};try{Object.assign(row,await run(),{status:'passed'});}catch(e){row.status='failed';row.error=e.shortMessage??e.message;}row.ms=Date.now()-start;report.cases.push(row);console.log(json({chainId,...row}));}
  await record('reference-price',async()=>{
   const observation=await call(price,artifact.abi,'observePool',[pricePool,18],priceOverrides);
   const info=await call(pool,parseAbi(['function getImmutables() view returns(address,address,address,uint256,uint256,uint256,uint256,uint256,address)']),'getImmutables');
   const provider=info[8]===ZERO?await call(pool,parseAbi(['function extsload(bytes32) view returns(bytes32)']),'extsload',[toHex(3,{size:32})]).then(x=>'0x'+x.slice(-40)):info[8];
   const [, , ref]=await call(provider,parseAbi(['function getQuote() returns(uint128,uint128,uint128)']),'getQuote');
   assert.equal(observation.valid,true);assert.ok(Math.abs(scalar(observation.price0)/(Number(ref)/2**64)-1)<1e-14);
   return {token0:observation.token0,token1:observation.token1,token1PerToken0:scalar(observation.price0)};
  });
  const w=profile.wrappedNative;
  let bridge;
  for(const source of profile.sources.v3Sources){
   for(const fee of [500,3000,10000]){
    const address=await call(source.factory,parseAbi(['function getPool(address,address,uint24) view returns(address)']),'getPool',[w,a,fee]);
    if(address!==ZERO&&await call(address,parseAbi(['function liquidity() view returns(uint128)']),'liquidity')>0n){bridge={source,address,fee};break;}
   }
   if(bridge)break;
  }
  assert(bridge,'Active native/stable funding pool required');
  const bridgePrice={...pricePool,protocol:2,factory:bridge.source.factory,pool:bridge.address,key:{...key,fee:bridge.fee}};
  const classified=await call(classifier,parseAbi(['function marketLens() view returns(address)']),'marketLens');assert.equal(classified.toLowerCase(),lens.toLowerCase());
  // Let the new lens classify with the already-deployed MarketLens; tests the legacy Pool ABI too.
  const empty=artifact.abi.find(e=>e.name==='getTokenPrices').inputs[0].components[1].components[4];
  const zeroValue=p=>p.type==='address'?ZERO:p.type==='bool'?false:p.type.startsWith('bytes')?(p.type==='bytes'?'0x':'0x'+'00'.repeat(Number(p.type.slice(5)))):p.type==='tuple'?Object.fromEntries(p.components.map(x=>[x.name,zeroValue(x)])):0n;
  const snapshot={provided:false,chainId:0n,lens:ZERO,sourcesRevision:'0x'+'00'.repeat(32),classification:zeroValue(empty)};
  const requests=[a,b].map(token=>({token,snapshot,path:token===a?[bridgePrice]:[pricePool,bridgePrice]}));
  await record('usd-prices-both-directions',async()=>{
   const values=await call(price,artifact.abi,'getTokenPrices',[requests,config.priceSources],priceOverrides);
   for(const value of values)assert(value.usdValid&&value.quoteValid,`Missing USD price: ${value.token}`);
   return {prices:values.map(v=>({token:v.token,usd:scalar(v.usdPrice)})),rpcCalls:1};
  });
  const wrap={tokenIn:ZERO,tokenOut:w,protocol:3,adapter:ZERO,data:'0x',context:'0x'};
  const bridgeLeg={tokenIn:w,tokenOut:a,protocol:1,adapter:d.sourceAdapters?.[bridge.source.factory.toLowerCase()]??d.contracts.UniswapV3Adapter,data:enc('address,uint24',[bridge.address,bridge.fee]),context:'0x'};
  const metric={tokenIn:a,tokenOut:b,protocol:3,adapter:d.metric.adapter,data:enc('(address pool,bytes extensionData)',[{pool,extensionData:'0x'}]),context:'0x'};
  const fees=await call(d.contracts.SwapExecutor,trading.SwapExecutor.abi,'getFeeConfig');
  const feeEdge=legs=>{const tokens=[legs[0].tokenIn,...legs.map(l=>l.tokenOut)],isFee=t=>fees.tokens.some(f=>f.toLowerCase()===(t===ZERO?w:t).toLowerCase());
   if(!fees.bps||(isFee(tokens[0])&&isFee(tokens.at(-1))))return MAX;
   const n=tokens.findIndex(isFee);return n<0?MAX:BigInt(n);};
  const plan=async(legs,eo=false)=>call(d.contracts.FixedRouteQuoter,trading.FixedRouteQuoter.abi,'buildPlan',[legs,feeEdge(legs),eo]);
  const stableFunding={nativeAmount:BigInt(tax.nativeSampleAmount),plan:await plan([wrap,bridgeLeg])};
  const tokenFunding={nativeAmount:stableFunding.nativeAmount,plan:await plan([wrap,bridgeLeg,metric])};
  const balanceBefore=await client.getBalance({address:tax.address,blockNumber:block});assert(balanceBefore>=stableFunding.nativeAmount,'Simulator reserve is insufficient');
  async function simulation(name,request){
   try{await call(tax.address,TAX_SIMULATOR_ABI,name,[request],{},OTHER);throw Error('Unexpected successful simulation return');}
   catch(e){let error=e,data;for(let i=0;i<8&&error;i++,error=error.cause)if(typeof error.data==='string'){data=error.data;break;}
    if(!data)throw e;const decoded=decodeErrorResult({abi:TAX_SIMULATOR_ABI,data});
    assert.equal(decoded.errorName,name==='simulatePathTax'?'PathTaxResult':'TransferTaxResult',json({error:decoded.errorName,args:decoded.args}));return decoded.args[1];
   }
  }
  for(const reverse of [false,true]){
   const legs=reverse?[{...metric,tokenIn:b,tokenOut:a}]:[metric],route=await plan(legs);let target=0n;
   for(const eo of [false,true])await record(`tax-${reverse?'sell':'buy'}-${eo?'eo':'ei'}`,async()=>{
    const request={tokenIn:reverse?b:a,tokenOut:reverse?a:b,funding:reverse?tokenFunding:stableFunding,plan:route,exactOutput:eo,amountOut:target,gasLimit:20000000n};
    const result=await simulation('simulatePathTax',request);
    assert(result.actual.amountInSpent>0n&&result.actual.amountOutReceived>0n);if(!eo)target=result.actual.amountOutReceived/4n;
    return {deductionBps:result.deductionBps,amountIn:result.actual.amountInSpent,amountOut:result.actual.amountOutReceived,rpcCalls:1};
   });
  }
  await record('transfer-tax',async()=>{const result=await simulation('simulateTransferTax',{token:b,recipient:OTHER,funding:tokenFunding,gasLimit:20000000n});assert(result.sent>0n&&result.received>0n);return{taxBps:result.taxBps,rpcCalls:1};});
  assert.equal(await client.getBalance({address:tax.address,blockNumber:block}),balanceBefore);
  await fs.writeFile(`.tmp/metric-source-evaluation/helper-validation-${chainId}${deployed?'-deployed':''}.json`,json(report));
  if(report.cases.some(r=>r.status!=='passed'))process.exitCode=1;
 }
}
