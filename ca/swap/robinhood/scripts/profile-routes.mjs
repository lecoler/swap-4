// Diagnose the sum of selected route costs versus one aggregate search; never signs.
import fs from 'node:fs/promises';
import path from 'node:path';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { chainFixture, json } from './validate-chain.mjs';
import { prepareSearchRequest, poolId } from './request-tools.mjs';
import { parallelMap } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { ZERO, USER } from '../test/vm.mjs';
const output=path.resolve(process.argv[3]??'');
if(!output.includes(`${path.sep}.tmp${path.sep}`))throw Error('Provide .tmp output path');
try{await fs.access(output);throw Error('Preserve report');}catch(e){if(e.code!=='ENOENT')throw e;}
const spec=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
const f=await chainFixture({gasLimit:50000000n});
const request=f.discovery(spec.input,spec.output,{intermediates:spec.intermediates,maxHops:spec.maxHops,configuredHooks:true});
const c=await f.call(f.contracts.CandidatePools,'findCandidates',[request]);
const selected=prepareSearchRequest({candidates:c,bindings:c.pools.map(()=>({})),amount:BigInt(spec.amount)});
const edges=selected.candidates.pools.flatMap(p=>[false,true].map(reverse=>({
  tokenIn:reverse?p.key.currency1:p.key.currency0,tokenOut:reverse?p.key.currency0:p.key.currency1,
  adapter:f.contracts[['UniswapV2Adapter','UniswapV3Adapter','UniswapV4Adapter'][p.protocol]].address,
  protocol:p.protocol,context:'0x',largest:selected.largestPoolIds.includes(poolId(p)),
  data:encodeAbiParameters(parseAbiParameters(p.protocol===0?'address':p.protocol===1?'(address pool,uint24 fee)':'((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'),
    p.protocol===0?[p.pool]:p.protocol===1?[{pool:p.pool,fee:p.key.fee}]:[{key:p.key,hookData:'0x'}]),
})));
for(const [tokenIn,tokenOut]of[[ZERO,c.wrappedNative],[c.wrappedNative,ZERO]])edges.push({tokenIn,tokenOut,adapter:ZERO,protocol:0,data:'0x',context:'0x',largest:true});
const routes=[];
function walk(here,route,seen,swaps,largest){
  if(here.toLowerCase()===c.tokenOut.toLowerCase()){routes.push(route);return;}
  for(const e of edges){const sw=e.adapter!==ZERO,to=e.tokenOut.toLowerCase();
    if(e.tokenIn.toLowerCase()!==here.toLowerCase()||seen.has(to)||swaps+Number(sw)>Number(c.maxHops)||(sw&&swaps>=2&&!largest))continue;
    walk(e.tokenOut,[...route,e],new Set([...seen,to]),swaps+Number(sw),sw?e.largest:largest);
  }
}
walk(c.tokenIn,[],new Set([c.tokenIn.toLowerCase()]),0,true);
const report={spec,block:f.block,sourceHash:f.artifacts.PathQuoter.sourceHash,routeCount:routes.length,rows:[]};
const config=await f.call(f.contracts.SwapExecutor,'getFeeConfig',[]);
const feeToken=t=>config.tokens.some(x=>x.toLowerCase()===(t===ZERO?c.wrappedNative:t).toLowerCase());
await parallelMap(routes,async(route,index)=>{
 const row={index,route};report.rows.push(row);
 try{
  let feeNode=feeToken(route[0].tokenIn)?0:route.findIndex(e=>feeToken(e.tokenOut))+1;
  if(!feeNode&&!feeToken(route[0].tokenIn))feeNode=2n**256n-1n;
  if(feeToken(route[0].tokenIn)&&feeToken(route[route.length-1].tokenOut))feeNode=2n**256n-1n;
  const plan=await f.call(f.contracts.FixedRouteQuoter,'buildPlan',[route,BigInt(feeNode),false]);
  const args=[plan,BigInt(spec.amount),{recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}];
  const start=Date.now();row.quote=await f.call(f.contracts.FixedRouteQuoter,'requoteFixedExactInput',args);row.ms=Date.now()-start;
  row.gas=await f.estimate(f.contracts.FixedRouteQuoter,'requoteFixedExactInput',args);
 }catch(e){row.error={message:e.message,data:e.data};}
 console.log(index,row.gas?.toString()??row.error?.message);
},3);
report.rows.sort((a,b)=>a.index-b.index);
await fs.writeFile(output,json(report),{flag:'wx'});
console.log('Routes',report.routeCount,'sumSuccessfulEstimates',report.rows.reduce((a,r)=>a+(r.gas??0n),0n).toString(),'failures',report.rows.filter(r=>r.error).length);
