// Read-only live launchpad inventory. Reuses the guarded public RPC; never signs or loads secrets.
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseAbi } from 'viem';
import { flapInitAbi } from '../../../../src/ecosystems/evm/domains/quotes/internal/flap-init-abi.ts';
import { rpc, contract, parallelMap, ZERO, poolId, STATEVIEW, stateAbi } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
const withPrices = process.argv.includes('--prices');
const output = process.argv.slice(2).find(arg=>!arg.startsWith('--')) ?? '.tmp/launchpad-validation/inventory.json';
const samplePath = process.argv.find(arg=>arg.startsWith('--samples='))?.slice('--samples='.length)
  ?? new URL('../test/launchpad-samples.json', import.meta.url);
const samples = JSON.parse(await fs.readFile(samplePath, 'utf8'));
if(process.argv.includes('--instant-only')) {
 const {readInstantEvidence}=await import('../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/instant-launch-evidence.ts');
 const {ROBINHOOD_INSTANT_SOURCES}=await import('../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/instant-launch.ts');
 const end=BigInt(await rpc('eth_blockNumber'))-12n,results=[];
 for(const [platform,,token] of samples.filter(x=>x[0]==='pools-instant')) {
  let evidence;
  for(const source of ROBINHOOD_INSTANT_SOURCES) {
   const page=await readInstantEvidence(rpc,4663,source,token,end);if(page.evidence){evidence=page.evidence;break;}
  }
  results.push({platform,token,evidence,ok:!!evidence});console.log(`${token}: ${evidence?'official launch verified':'not found in latest bounded pages'}`);
 }
 await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(results,(_k,v)=>typeof v==='bigint'?v.toString():v,2)+'\n');
 process.exit(results.every(r=>r.ok)?0:1);
}
if (process.argv.includes('--helpers-only')) {
 const report=JSON.parse(await fs.readFile(output,'utf8'));
 const {validateMarketHelpers}=await import('./lib/validate-market-helpers.mjs');
 report.helperValidation=await validateMarketHelpers(report,{deployed:process.argv.includes('--deployed')});
 await fs.writeFile(output,JSON.stringify(report,(_k,v)=>typeof v==='bigint'?v.toString():v,2)+'\n');
 process.exit(report.helperValidation.ok?0:1);
}
if (!Array.isArray(samples) || samples.some(row=>!Array.isArray(row) || row.length!==3
  || !['pons-v1','pons-v2','flap','flap-tax','long','bankr','pools-instant'].includes(row[0])
  || typeof row[1]!=='string' || !/^0x[0-9a-fA-F]{40}$/.test(row[2]))) {
  throw Error('Expected samples: [[platform, declaredStage, tokenAddress], ...]');
}
const json = v => JSON.stringify(v, (_k,x)=>typeof x==='bigint'?x.toString():x,2);
const chainId = Number(BigInt(await rpc('eth_chainId')));
if(chainId!==4663) throw Error('Wrong chain');
const block = await rpc('eth_blockNumber');
async function read(address, sig, args=[]) {
  try { const abi=parseAbi([sig]); return {ok:true,value:await contract(address,abi,abi[0].name,args,block)}; }
  catch(e) { return {ok:false,error:e.message,data:e.data}; }
}
const v1='function getLaunchedToken(address) view returns ((address token,address deployer,address pairedToken,address positionManager,uint256 positionId,uint256 dexId,uint256 launchConfigId,uint256 restrictionsEndBlock,uint256 supply,bool isToken0,uint24 poolFee,bool exists,uint256 initialBuyAmount))';
const v2='function getLaunchedToken(address) view returns ((address token,address curve,address deployer,address creatorFeeRecipient,address pairToken,uint256 graduationThreshold,uint24 poolFee,int24 tickSpacing,uint16 creatorTaxBps,bool buybackEnabled,uint8 phase,uint256 sweptQuote,uint256 sweptTokens,uint256 sweptAt,bool exists))';
const flap='function getTokenV7(address) view returns ((uint8 status,uint256 reserve,uint256 circulatingSupply,uint256 price,uint8 tokenVersion,uint256 r,uint256 h,uint256 k,uint256 dexSupplyThresh,address quoteTokenAddress,bool nativeToQuoteSwapEnabled,bytes32 extensionID,uint256 taxRate,address pool,uint256 progress,uint8 lpFeeProfile,uint8 dexId))';
const rows=await parallelMap(samples, async ([platform,declaredStage,token])=>{
 const r={platform,declaredStage,token,codeBytes:((await rpc('eth_getCode',[token,block])).length-2)/2,reads:{}};
 const put=async(name,a,s,args=[])=>r.reads[name]=await read(a,s,args);
 await put('symbol',token,'function symbol() view returns(string)');
 await put('decimals',token,'function decimals() view returns(uint8)');
 if(withPrices) await put('totalSupply',token,'function totalSupply() view returns(uint256)');
 if(platform==='pons-v1') {
  await put('pool',token,'function liquidityPool() view returns(address)');
  await put('factory',token,'function launchFactory() view returns(address)');
  for(const f of [...new Set([r.reads.factory.value,'0xa5aab3f0c6eeadf30ef1d3eb997108e976351feb','0x0c37a24f5d23a486fa692d1500881d698b1f77a4'].filter(Boolean))]) {
   const launch=await read(f,v1,[token]);
   if(launch.ok&&launch.value.exists) {r.factory=f;r.reads.launch=launch;await put('graduation',f,'function graduationStatus(address) view returns(uint256 pairedPrincipal,uint256 threshold,bool graduated)',[token]);break;}
  }
 }else if(platform==='pons-v2') {
  await put('factory',token,'function launchFactory() view returns(address)');
  await put('curve',token,'function curve() view returns(address)');
  if(r.reads.factory.ok) {r.factory=r.reads.factory.value;await put('launch',r.factory,v2,[token]);await put('memeHook',r.factory,'function memeHook() view returns(address)');}
  if(r.reads.curve.ok) for(const [name,ret] of [['pairToken','address'],['graduated','bool'],['readyToGraduate','bool'],['feeBps','uint256'],['creatorTaxBps','uint256'],['sellableTokens','uint256'],['realQuoteReserve','uint256'],['graduationThreshold','uint256'],['getReserves','uint256,uint256']]) await put(name,r.reads.curve.value,`function ${name}() view returns(${ret})`);
 }else if(platform.startsWith('flap')) {
  r.factory='0x26605f322f7ff986f381bb9a6e3f5dab0beaeb09';await put('state',r.factory,flap,[token]);
  try { r.reads.stateV8={ok:true,value:await contract(r.factory,flapInitAbi,'getTokenV8Safe',[token],block)}; }
  catch(e) { r.reads.stateV8={ok:false,error:e.message,data:e.data}; }
 }else if(platform!=='pools-instant') {
  r.factory='0xeb7c034704ef8dcd2d32324c1545f62fb4ad0862';
  await put('asset',r.factory,'function getAssetData(address) view returns(address,address,address,address,address,address,address,uint256,uint256,address)',[token]);
  if(r.reads.asset.ok && r.reads.asset.value[4]!==ZERO) {
   r.initializer=r.reads.asset.value[4];
   await put('state',r.initializer,'function getState(address) view returns(address numeraire,uint256 totalTokensOnBondingCurve,address dopplerHook,bytes graduationDopplerHookCalldata,uint8 status,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,int24 farTick)',[token]);
   if(r.reads.state.ok) await put('hookFlags',r.initializer,'function isDopplerHookEnabled(address) view returns(uint256)',[r.reads.state.value[2]]);
  }
 }
 if(platform==='pools-instant') {
  r.poolProbes=[];
  for(const tickSpacing of [25,60]) {
   const key={currency0:ZERO,currency1:token,fee:2500,tickSpacing,hooks:ZERO};const id=poolId(key);
   const slot=await read(STATEVIEW,'function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)',[id]);
   r.poolProbes.push({key,id,slot});if(slot.ok&&slot.value[0]>0n)r.key=key;
  }
 }
 if(platform==='pons-v2'&&r.reads.launch?.value?.phase===2&&r.reads.memeHook?.ok) {
  const l=r.reads.launch.value;const pair=[l.token,l.pairToken].sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase()));
  r.key={currency0:pair[0],currency1:pair[1],fee:l.poolFee,tickSpacing:l.tickSpacing,hooks:r.reads.memeHook.value};
 }
 const pool=r.reads.pool?.value??r.reads.state?.value?.pool;
 if(pool&&pool!==ZERO) {
  r.pool=pool;r.poolReads={};
  for(const [name,ret] of [['token0','address'],['token1','address'],['factory','address'],['fee','uint24'],['liquidity','uint128'],['getReserves','uint112,uint112,uint32']])r.poolReads[name]=await read(pool,`function ${name}() view returns(${ret})`);
  if(withPrices&&r.poolReads.fee.ok) r.poolReads.slot0=await read(pool,'function slot0() view returns(uint160,int24,uint16,uint16,uint16,uint8,bool)');
 }
 const st=r.reads.state?.value;
 if(Array.isArray(st)&&st[5]?.currency0)r.key=st[5];
 if(r.key) {r.poolId=poolId(r.key);try{r.slot0=await contract(STATEVIEW,stateAbi,'getSlot0',[r.poolId],block);r.liquidity=await contract(STATEVIEW,stateAbi,'getLiquidity',[r.poolId],block);}catch(e){r.poolError=e.message;}}
 console.log(`${platform} ${token} ${r.reads.symbol.value ?? '?'}: state read complete`);return r;
},3);
await fs.mkdir(path.dirname(output),{recursive:true});
const report={at:new Date().toISOString(),chainId,block,rows};
// Preserve the raw inventory even if an independent price source is unavailable.
await fs.writeFile(output,json(report)+'\n');
if(withPrices) {
 const {validateLaunchpadPrices,priceReportMarkdown}=await import('./lib/launchpad-prices.mjs');
 report.priceValidation=await validateLaunchpadPrices(rows,block);
 await fs.writeFile(output,json(report)+'\n');
 await fs.writeFile(output.replace(/\.json$/,'')+'.md',priceReportMarkdown(report));
}
console.log(`Saved ${rows.length} samples to ${output}`);
if (process.argv.includes('--helpers')) {
 const {validateMarketHelpers}=await import('./lib/validate-market-helpers.mjs');
 report.helperValidation=await validateMarketHelpers(report,{deployed:process.argv.includes('--deployed')});
 await fs.writeFile(output,json(report)+'\n');
 if(!report.helperValidation.ok)process.exitCode=1;
}
