// Quote and simulate discovered ordinary pools through the deployed aggregator.
// Only verified synthetic caller balance/allowance slots are overridden. No broadcast.
import fs from 'node:fs/promises';
import path from 'node:path';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { chainFixture, json } from './validate-chain.mjs';
import { USER, ZERO, MAX } from '../test/vm.mjs';
const positional=process.argv.slice(2).filter(arg=>arg!=='--retry');
const input=positional[0]??'.tmp/launchpad-validation/inventory.json';
const output=positional[1]??'.tmp/launchpad-validation/trades.json';
await fs.mkdir(path.dirname(output),{recursive:true});
const inventory=JSON.parse(await fs.readFile(input,'utf8'));
const f=await chainFixture({deployed:true,gasLimit:50_000_000n});
const retry=process.argv.includes('--retry');
const report=retry?JSON.parse(await fs.readFile(output,'utf8')):{at:new Date().toISOString(),chainId:4663,method:'deployed executor eth_call and eth_estimateGas, synthetic caller funding only',results:[]};
const enc=(t,a)=>encodeAbiParameters(parseAbiParameters(t),a);
for(const row of inventory.rows.filter(r=>r.key||r.pool)) {
 if(retry&&report.results.filter(x=>x.token===row.token).length===4&&report.results.filter(x=>x.token===row.token).every(x=>x.ok))continue;
 if(retry)report.results=report.results.filter(x=>x.token!==row.token);
 await f.refreshSnapshot();
 const protocol=row.key?2:row.poolReads.fee.ok?1:0;
 const token=row.token.toLowerCase();
 const tokens=(row.key?[row.key.currency0,row.key.currency1]:[row.poolReads.token0.value,row.poolReads.token1.value]).map(x=>x.toLowerCase());
 const base=tokens.find(t=>t!==token);
 const data=protocol===2?enc('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)',[{key:row.key,hookData:'0x'}]):protocol===1?enc('(address pool,uint24 fee)',[{pool:row.pool,fee:row.poolReads.fee.value}]):enc('(address pair)',[{pair:row.pool}]);
 const adapter=f.contracts[['UniswapV2Adapter','UniswapV3Adapter','UniswapV4Adapter'][protocol]].address;
 let bought;
 for(const sell of [false,true]) {
  const v8=row.reads.stateV8?.value;
  const tax=protocol===0?Number(v8?.[sell?'sellTaxRate':'buyTaxRate']??row.reads.state?.value?.taxRate??0):0;
  const tokenIn=sell?token:base,tokenOut=sell?base:token;
  const loss=tax?enc('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)',[{fundingBps:sell?tax:0,outputBps:[sell?0:tax],paymentBps:[0]}]):'0x';
  const path=[{tokenIn,tokenOut,adapter,data,context:loss,protocol}];
  const context={recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
  // Fee node is optional; use the canonical base only when it is an executor fee asset.
  const feeConfig=await f.call(f.contracts.SwapExecutor,'getFeeConfig',[]);
  const feeBase=base===ZERO?'0x0bd7d308f8e1639fab988df18a8011f41eacad73':base;
  const feeEdge=feeConfig.tokens.some(t=>t.toLowerCase()===feeBase)?(sell?1n:0n):MAX;
  let ei;
  for(const eo of [false,true]) {
   const amount=eo?(ei?.amountOut??10000n)/2n:sell?(bought??10n**18n)/4n:10n**13n;
   const r={platform:row.platform,token,sell,mode:eo?'EO':'EI',protocol,base,block:f.block,amount};report.results.push(r);
   try{
    const q=await f.call(f.contracts.FixedRouteQuoter,'quotePath',[path,feeEdge,eo,amount,context]);r.quote=q;
    if(!eo){ei=q;if(!sell)bought=q.amountOut;}
    const e=await f.execute(q,tokenIn,tokenOut,amount,eo);r.execution=e;r.ok=true;
   }catch(e){r.ok=false;r.error={message:e.message,data:e.data};}
   console.log(`${row.platform} ${token} ${sell?'sell':'buy'} ${r.mode}: ${r.ok?'pass gas='+r.execution.gas:r.error.message}`);
   await fs.writeFile(output,json(report));
  }
 }
}
console.log(`Saved ${report.results.length} cases`);
