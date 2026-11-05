// Public RPC eth_call/stateOverride only; no wallet, signature or transaction broadcast.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createPublicClient,http,parseAbi,parseAbiParameters,encodeAbiParameters,encodeFunctionData,decodeFunctionResult,decodeErrorResult,toHex} from 'viem';
import {createAddressFromString,hexToBytes,bytesToHex} from '@ethereumjs/util';
import {compileAdapterFailures} from './adapter-failure-build.mjs';
import {localVM,USER,ZERO} from '../robinhood/test/vm.mjs';
import {getAggregatorDeployment} from '../../../src/ecosystems/evm/domains/swap-aggregator/config.ts';
const directory='.tmp/adapter-failure-upgrade',json=v=>JSON.stringify(v,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';
const control=process.argv.includes('--control');
const deployed=process.argv.includes('--deployed'),variants=deployed?['deployed']:['deployed','candidate'];
const token=control?'0xc9882def23bc42d53895b8361d0b1edc7570bc6a':'0xc8c7778a9b4301f3d19b1579abfc08a6d25f8888',w='0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',u='0x55d398326f99059ff775485246999027b3197955';
const factory='0x9a272d734c5a0d7d84e0a892e891a553e8066dce',pancake='0xca143ce32fe78f1f7019d7d551a6402fc5350c73';
const layered='0x3333333333333333333333333333333333333333';
const abi=parseAbi(['function getPair(address,address) view returns(address)','function getAmountsOut(uint256,address[]) view returns(uint256[])']);
const enc=(t,v)=>encodeAbiParameters(parseAbiParameters(t),v);
function revertData(e){for(let c=e;c;c=c.cause){if(typeof c.data==='string'&&c.data.startsWith('0x'))return c.data;if(typeof c.data?.data==='string')return c.data.data;}}
async function main(){
 const {artifacts}=await compileAdapterFailures({tests:true,cache:`${directory}/build.json`});
 const c=createPublicClient({transport:http('https://bsc-rpc.publicnode.com',{retryCount:0,timeout:30000})});assert.equal(await c.getChainId(),56);
 const block=await c.getBlockNumber()-5n,d={...getAggregatorDeployment(56).contracts};
 if(deployed){
  const manifest=JSON.parse(await fs.readFile('ca/swap/bsc/deployments/bsc-adapter-failures-v1.json','utf8'));
  assert.equal(manifest.status,'complete');Object.assign(d,manifest.contracts);
 }
 const pair=await c.readContract({address:factory,abi,functionName:'getPair',args:[token,u],blockNumber:block});assert.notEqual(pair,ZERO);
 const direct=await c.readContract({address:factory,abi,functionName:'getPair',args:[token,w],blockNumber:block});
 const bridge=await c.readContract({address:pancake,abi,functionName:'getPair',args:[w,u],blockNumber:block});
 const v=await localVM(artifacts,{chainId:56});await v.vm.stateManager.putCode(createAddressFromString(factory),hexToBytes('0x00'));
 const fresh=await v.deploy('UniswapV2Adapter',[d.SwapExecutor,factory]),runtime=bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(fresh.address)));
 const leg=(a,b,adapter,pool)=>({tokenIn:a,tokenOut:b,adapter,protocol:0,data:pool?enc('address',[pool]):'0x',context:'0x'});
 const funding=[leg(ZERO,w,ZERO),leg(w,u,d.PancakeV2Adapter,bridge)],fst=leg(u,token,d.FstSwapV2Adapter,pair);
 const report={chainId:56,block,token,pair,directWrappedPair:direct,bridge,router:d.SwapExecutor,adapter:d.FstSwapV2Adapter,rows:[]};
 for(const symbol of ['USDT','BNB'])for(const eo of [false,true])for(const variant of variants){
  const path=symbol==='USDT'?[fst]:[...funding,fst],input=symbol==='USDT'?10n**18n:10n**14n;
  const args=[d.SwapExecutor,d.FixedRouteQuoter,symbol==='USDT'?funding:[],path,input,eo,0n,1n];
  const tx={from:USER,to:USER,gas:toHex(45000000n),data:encodeFunctionData({abi:artifacts.LiveRoundtrip.abi,functionName:'prepared',args})};
  const overrides={[USER]:{balance:toHex(10n**20n),code:artifacts.LiveRoundtrip.runtime},...(variant==='candidate'?{[d.FstSwapV2Adapter]:{code:runtime}}:{})};
  const row={symbol,eo,variant,input,path,rpc:1},start=performance.now();
  try{
   const data=await c.request({method:'eth_call',params:[tx,toHex(block),overrides]});
   row.results=decodeFunctionResult({abi:artifacts.LiveRoundtrip.abi,functionName:'prepared',data});row.status='passed';
   row.gas=await c.request({method:'eth_estimateGas',params:[tx,toHex(block),overrides]});row.rpc++;
  }catch(e){row.status='failed';row.data=revertData(e);row.error=e.shortMessage??e.message;
   if(row.data)try{const decoded=decodeErrorResult({abi:artifacts.UniswapV2Adapter.abi,data:row.data});row.decoded={name:decoded.errorName,args:decoded.args};}catch{row.decoded={name:'unknown'};}
  }
  row.ms=Math.round(performance.now()-start);report.rows.push(row);console.log(json({symbol,eo,variant,status:row.status,decoded:row.decoded?.name,ms:row.ms}));
 }
 for(const symbol of ['USDT','BNB'])for(const eo of [false,true]){
  const matches=report.rows.filter(r=>r.symbol===symbol&&r.eo===eo),before=matches[0],after=matches.at(-1);
  if(!deployed&&before.status==='passed'){assert.equal(after.status,'passed');assert.deepEqual(after.results,before.results);}
  if(deployed&&!control)assert.equal(after.decoded?.name,'LegExecutionFailed');
  if(after.decoded?.name==='LegExecutionFailed')assert.equal(after.decoded.args[1].toLowerCase(),pair.toLowerCase());
 }
 report.probes=[];
 for(const eo of [false,true])for(const variant of variants){
  const path=[...funding,fst],legs=path;
  const params={tokens:[u,token],hopData:[fst.data],recipient:USER,context:'0x'};
  const quote=await c.call({to:d.FstSwapV2Adapter,data:encodeFunctionData({abi:artifacts.UniswapV2Adapter.abi,functionName:'quoteExactInput',args:[params,10n**18n]}),blockNumber:block});
  const target=decodeFunctionResult({abi:artifacts.UniswapV2Adapter.abi,functionName:'quoteExactInput',data:quote.data}).amountOutReceived/2n;
  const nodes=eo?[{leg:2n,next:[1n]},{leg:1n,next:[2n]},{leg:0n,next:[]}]:[{leg:0n,next:[1n]},{leg:1n,next:[2n]},{leg:2n,next:[]}];
  const request={tokenIn:ZERO,tokenOut:token,maxHops:4n,legs,groups:[{currencies:[ZERO,w,u,token],roots:[0n],nodes}],amount:eo?target:10n**14n,
   context:{recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
  const encodedFunding=enc('(address token,(address tokenIn,address tokenOut,address adapter,bytes data,bytes context,uint8 protocol)[] path)[]',[[{token:u,path:funding}]]);
  const overrides={[USER]:{balance:toHex(10n**20n)},[d.SwapExecutor]:{code:artifacts.LegProbeQuoter.runtime,balance:toHex(10n**20n)},
   [layered]:{code:artifacts.LayeredPathQuoter.runtime},...(variant==='candidate'?{[d.FstSwapV2Adapter]:{code:runtime}}:{})};
  const start=performance.now();
  const data=await c.request({method:'eth_call',params:[{from:USER,to:d.SwapExecutor,gas:toHex(45000000n),data:encodeFunctionData({abi:artifacts.LegProbeQuoter.abi,functionName:'quote',
   args:[request,d.FixedRouteQuoter,layered,w,4000000n,eo,0n,'0x',encodedFunding]})},toHex(block),overrides]});
  const result=decodeFunctionResult({abi:artifacts.LegProbeQuoter.abi,functionName:'quote',data});
  const row={eo,variant,status:result.status,complete:result.evaluationComplete,failures:result.failures,amountIn:result.quote.amountIn,amountOut:result.quote.amountOut,rpc:1,ms:Math.round(performance.now()-start)};
  report.probes.push(row);console.log(json(row));
 }
 await fs.writeFile(`${directory}/fst-${control?'control':'live'}${deployed?'-deployed':''}.json`,json(report));
 for(const eo of [false,true]){
  const matches=report.probes.filter(r=>r.eo===eo),old=matches[0],fresh=matches.at(-1);
  if(!deployed)assert.equal(old.status,0);assert.equal(fresh.complete,true);assert.equal(fresh.status,control?0:2);
  if(!deployed&&control){assert.equal(fresh.amountIn,old.amountIn);assert.equal(fresh.amountOut,old.amountOut);}
 }
 if(control)assert(report.rows.every(row=>row.status==='passed'),'Control roundtrip must pass');
}
main().catch(e=>{console.error(e.shortMessage??e.message);process.exitCode=1;});
