// Read-only curve validation. --production selects deployed/candidate adapters;
// the default LaunchpadProbe path is protocol feasibility only.
import fs from 'node:fs/promises';
import path from 'node:path';
import solc from 'solc';
import { parseAbi, encodeFunctionData, decodeFunctionResult, toHex } from 'viem';
import { rpc, contract, ZERO, CALLER, simulationBalanceSlots, tokenAbi } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
const roundTripOnly=process.argv.includes('--roundtrip-only');
const production=process.argv.includes('--production');
const positional=process.argv.slice(2).filter(arg=>!arg.startsWith('--'));
const input=positional[0]??'.tmp/launchpad-validation/inventory.json';
const reportOutput=positional[1]??`.tmp/launchpad-validation/${roundTripOnly?'roundtrips':'curves'}.json`;
const rows=JSON.parse(await fs.readFile(input,'utf8')).rows.filter(r=>!r.key&&!r.pool);
await fs.mkdir(path.dirname(reportOutput),{recursive:true});
if(production) {
 const {validateCurveAdapters}=await import('./lib/validate-curve-adapters.mjs');
 const result=await validateCurveAdapters({rows},reportOutput,process.argv.find(a=>a.startsWith('--token='))?.slice(8),process.argv.includes('--matrix'),process.argv.includes('--deployed'));
 process.exit(result.results.every(r=>r.ok)?0:1);
}
const probe='0x2222222222222222222222222222222222222222';
const source=await fs.readFile(new URL('../test/LaunchpadProbe.sol',import.meta.url),'utf8');
const compilation=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'LaunchpadProbe.sol':{content:source}},settings:{optimizer:{enabled:true,runs:200},viaIR:true,evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.deployedBytecode.object']}}}})));
if(compilation.errors?.some(e=>e.severity==='error'))throw Error(JSON.stringify(compilation.errors));
const artifact=compilation.contracts['LaunchpadProbe.sol'].LaunchpadProbe;
const ponsAbi=parseAbi(['function buy(uint256 quoteIn,uint256 minTokensOut,address recipient) payable returns(uint256)','function sell(uint256 tokensIn,uint256 minQuoteOut,address recipient) returns(uint256)']);
const flapAbi=parseAbi(['function quoteExactInput((address inputToken,address outputToken,uint256 inputAmount) params) returns(uint256)','function swapExactInput((address inputToken,address outputToken,uint256 inputAmount,uint256 minOutputAmount,bytes permitData) params) payable returns(uint256)']);
const report={at:new Date().toISOString(),method:'protocol calls from synthetic probe with verified input balance slots only; no live state mutation',results:[]};
const word=n=>toHex(n,{size:32});
async function funding(token,block){
 const extra={[probe]:{code:'0x'+artifact.evm.deployedBytecode.object,balance:toHex(100n*10n**18n)},[CALLER]:{balance:toHex(100n*10n**18n)}};
 if(token===ZERO)return extra;
 const marker=123456789123456789n;
 for(const slot of simulationBalanceSlots(probe)) {
  const candidate={[token]:{stateDiff:{[slot]:word(marker)}}};
  if(await contract(token,tokenAbi,'balanceOf',[probe],block,candidate)===marker){extra[token]={stateDiff:{[slot]:word(10n**32n)}};return extra;}
 }
 throw Error('No verified balance slot '+token);
}
for(const row of rows) {
 const pons=row.platform==='pons-v2';const token=row.token;const base=(pons?row.reads.pairToken.value:row.reads.state.value.quoteTokenAddress).toLowerCase();
 const target=pons?row.reads.curve.value:row.factory;let bought;
 if(roundTripOnly&&(pons||base!==ZERO))continue;
 const block=await rpc('eth_blockNumber');
 if(roundTripOnly){
  const extra=await funding(ZERO,block);
  for(const eo of [false,true]){
   const tx={from:CALLER,to:probe,gas:toHex(20_000_000n),data:encodeFunctionData({abi:artifact.abi,functionName:'flapRoundTrip',args:[target,token,10n**14n,eo]})};
   try{const data=await rpc('eth_call',[tx,block,extra]);report.results.push({platform:row.platform,token,mode:eo?'roundTripEO':'roundTripEI',block,ok:true,result:decodeFunctionResult({abi:artifact.abi,functionName:'flapRoundTrip',data}),gas:BigInt(await rpc('eth_estimateGas',[tx,block,extra]))});}catch(e){report.results.push({platform:row.platform,token,mode:eo?'roundTripEO':'roundTripEI',block,ok:false,error:{message:e.message,data:e.data}});}
  }
 }
 if(roundTripOnly){await fs.writeFile(reportOutput,JSON.stringify(report,(_k,x)=>typeof x==='bigint'?x.toString():x,2));continue;}
 const reserves=pons?await contract(target,parseAbi(['function getReserves() view returns(uint256,uint256)']),'getReserves',[],block):null;
 const fee=BigInt(row.reads.feeBps?.value??0), tax=BigInt(row.reads.creatorTaxBps?.value??0);
 const quote=async(sell,a)=>{
  if(!pons)return contract(target,flapAbi,'quoteExactInput',[{inputToken:sell?token:base,outputToken:sell?base:token,inputAmount:a}],block);
  const [qr,tr]=reserves;
  if(sell){const gross=a*qr/(tr+a);return gross-gross*fee/10000n-gross*tax/10000n;}
  const net=a-a*fee/10000n-a*tax/10000n;return net*tr/(qr+net);
 };
 for(const sell of [false,true]) {
  const input=sell?token:base,output=sell?base:token;const extra=await funding(input,block);
  let ei;
  for(const eo of [false,true]) {
   const r={platform:row.platform,token,sell,mode:eo?'EO':'EI',block};report.results.push(r);
   try{
    let amount=sell?(bought??10n**18n)/4n:base===ZERO?10n**14n:100000n;
    let out=await quote(sell,amount);
    if(eo){const desired=ei/2n;let lo=0n,hi=amount;while(lo+1n<hi){const mid=(lo+hi)/2n;if(await quote(sell,mid)>=desired)hi=mid;else lo=mid;}amount=hi;out=await quote(sell,amount);r.targetOut=desired;r.predecessorOut=await quote(sell,amount-1n);}
    else{ei=out;if(!sell)bought=out;}
    r.input=amount;r.quote=out;
    const min=eo?r.targetOut:out;
    const data=pons?encodeFunctionData({abi:ponsAbi,functionName:sell?'sell':'buy',args:[amount,min,CALLER]}):encodeFunctionData({abi:flapAbi,functionName:'swapExactInput',args:[{inputToken:input,outputToken:output,inputAmount:amount,minOutputAmount:min,permitData:'0x'}]});
    const tx={from:CALLER,to:probe,gas:toHex(20_000_000n),data:encodeFunctionData({abi:artifact.abi,functionName:'run',args:[target,input,output,amount,data,CALLER,!pons]})};
    const raw=await rpc('eth_call',[tx,block,extra]);r.execution=decodeFunctionResult({abi:artifact.abi,functionName:'run',data:raw});r.gas=BigInt(await rpc('eth_estimateGas',[tx,block,extra]));
    r.ok=r.execution[1]>=min;r.forwardingLoss=r.execution[2]-r.execution[1];
   }catch(e){r.ok=false;r.error={message:e.message,data:e.data};}
   console.log(`${row.platform} ${token} ${sell?'sell':'buy'} ${r.mode} ${r.ok?'pass':r.error?.message}`);
   await fs.writeFile(reportOutput,JSON.stringify(report,(_k,x)=>typeof x==='bigint'?x.toString():x,2));
  }
 }
}
