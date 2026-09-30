// Read-only prototype: partition the already selected graph by its first swap.
import fs from 'node:fs/promises';
import path from 'node:path';
import { encodeAbiParameters, keccak256 } from 'viem';
import { chainFixture, json } from './validate-chain.mjs';
import { prepareSearchRequest, poolId } from './request-tools.mjs';
import { parallelMap } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { ZERO } from '../test/vm.mjs';
const output=path.resolve(process.argv[3]??'');
if(!output.includes(`${path.sep}.tmp${path.sep}`))throw Error('Provide .tmp output');
try{await fs.access(output);throw Error('Preserve report');}catch(e){if(e.code!=='ENOENT')throw e;}
const spec=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
const f=await chainFixture({gasLimit:50000000n,live:true});
const planType=f.contracts.FixedRouteQuoter.abi.find(x=>x.name==='requoteFixedExactInput').inputs[0];
const report={spec,stateMode:'latest per call; no same-block guarantee',sourceHash:f.artifacts.PathQuoter.sourceHash,results:[]};
for(const sample of spec.tokens)for(const input of spec.inputs){
 await f.refreshSnapshot();
 const row={token:sample.token,input:input.token,block:f.block,maxHops:4};report.results.push(row);
 const c=await f.call(f.contracts.CandidatePools,'findCandidates',[f.discovery(input.token,sample.token,{intermediates:spec.intermediates,maxHops:4,configuredHooks:true})]);
 const selected=prepareSearchRequest({candidates:c,bindings:c.pools.map(()=>({})),amount:BigInt(input.amount)}).candidates;
 const native=new Set([ZERO,c.wrappedNative.toLowerCase()]);
 const starts=new Set(native.has(c.tokenIn.toLowerCase())?[...native]:[c.tokenIn.toLowerCase()]);
 const boundaries=selected.pools.flatMap(p=>[false,true].flatMap(reverse=>{
  const tokenIn=reverse?p.key.currency1:p.key.currency0,tokenOut=reverse?p.key.currency0:p.key.currency1;
  return starts.has(tokenIn.toLowerCase())?[{enabled:true,internalMarket:false,tokenIn,tokenOut,pool:p,adapter:ZERO,data:'0x'}]:[];
 }));
 for(const mode of ['ei','eo']){
  const eo=mode==='eo',amount=eo?(row.ei?.best?.quote.amountOut??0n)/2n:BigInt(input.amount);
  if(!amount)continue;
  const start=Date.now(), groups=await parallelMap(boundaries,async(first)=>{
   const part={firstPool:poolId(first.pool)};
   try {part.result=await f.search({...selected,first},amount,eo);part.gas=await f.searchGas(part.result);}
   catch(e){part.error={message:e.message,data:e.data};}return part;
  },3);
  const succeeded=groups.filter(x=>x.result?.status===0);
  succeeded.sort((a,b)=>{const x=eo?a.result.quote.amountIn:a.result.quote.amountOut,y=eo?b.result.quote.amountIn:b.result.quote.amountOut;if(x!==y)return eo?(x<y?-1:1):(x>y?-1:1);
   return keccak256(encodeAbiParameters([planType],[a.result.quote.plan])).localeCompare(keccak256(encodeAbiParameters([planType],[b.result.quote.plan])));});
  row[mode]={amount,groups,ms:Date.now()-start,best:succeeded[0]?.result};
  const max=groups.reduce((n,g)=>(g.gas??0n)>n?g.gas:n,0n);
  console.log(sample.token,input.symbol,mode,'groups',groups.length,'failures',groups.filter(x=>x.error).length,'maxGas',max.toString(),'ms',row[mode].ms);
 }
 await fs.writeFile(output,json(report));
}

if(report.results.some(r=>['ei','eo'].some(m=>!r[m]?.best||r[m].groups.some(g=>g.error))))process.exitCode=1;
