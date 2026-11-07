// Public RPC, eth_call only. --deployed retains live contract code; caller funding is simulated.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, http, parseAbi, encodeFunctionData, decodeFunctionResult, encodeAbiParameters, parseAbiParameters, keccak256, toHex } from 'viem';
import { geniusFixture, GENIUS, GENIUS_SAMPLES } from './genius.mjs';
import { CHAIN, RPC } from './deployment.mjs';
import { USER } from '../../robinhood/test/vm.mjs';
import { simulationBalanceSlots } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
const client=createPublicClient({transport:http(RPC,{retryCount:0,timeout:30000})});
assert.equal(await client.getChainId(),56);
const manifest=JSON.parse(await fs.readFile(new URL('../deployments/bsc-production-v1.json',import.meta.url),'utf8'));
assert.equal(manifest.status,'complete');
const address=n=>manifest.contracts[n].address??manifest.contracts[n];
const deployed=process.argv.includes('--deployed');
const option=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
const samples=option('--samples')?JSON.parse(await fs.readFile(option('--samples'),'utf8')).map(r=>typeof r==='string'?r:r.token):GENIUS_SAMPLES;
const reportFile=option('--report')??`.tmp/genius/validation${deployed?'-deployed':''}.json`;
const liveAdapters=JSON.parse(await fs.readFile(new URL('../../../../backend/candidate-service/adapter-addresses.json',import.meta.url),'utf8')).chains[56].adapters;
const helpers=JSON.parse(await fs.readFile(new URL('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/metric-prices.json',import.meta.url),'utf8'))[56];
let fixture,configurable=!deployed;
if(deployed) {
  const extension=JSON.parse(await fs.readFile(option('--deployment')??new URL('../deployments/bsc-genius-v1.json',import.meta.url),'utf8'));
  assert.equal(extension.status,'complete');assert.equal(extension.executor,address('SwapExecutor'));
  configurable=extension.preview?.rows?.find(row=>row.name==='GeniusCurveAdapter')?.constructorArgs
    .some(value=>String(value).toLowerCase()===GENIUS.configurableFactory)??false;
  const contracts={};
  for(const [name,location] of Object.entries(extension.contracts)) {
    assert.equal(keccak256(await client.getCode({address:location})),extension.deployments[name].runtimeHash);
    contracts[name]={address:location,abi:JSON.parse(await fs.readFile(new URL('../artifacts/'+name+'.json',import.meta.url),'utf8')).abi};
  }
  fixture={contracts,overrides:{}};
} else fixture=await geniusFixture(address('SwapExecutor'));
const c={...fixture.contracts};
for(const [name,artifact] of [['PoolClassifier','PoolClassifier'],['MarketLens','MarketLens'],['TokenPriceLens','TokenPriceLens'],['SwapExecutor','SwapExecutorBsc'],['FixedRouteQuoter','FixedRouteQuoter']])
  c[name]={address:address(name),abi:JSON.parse(await fs.readFile(new URL('../artifacts/'+artifact+'.json',import.meta.url),'utf8')).abi};
c.PoolClassifier.address=helpers.classifier;c.MarketLens.address=helpers.marketLens;c.TokenPriceLens.address=helpers.address;
const probe=JSON.parse(await fs.readFile(new URL('../artifacts/LiveRoundtrip.json',import.meta.url),'utf8'));
let block=await client.getBlockNumber()-5n;
let timeOverride;
const enc=(t,v)=>encodeAbiParameters(parseAbiParameters(t),v);
const sources=[[GENIUS.factory,GENIUS.hook],[GENIUS.legacyFactory,GENIUS.legacyHook]].map(([registry,hook])=>({reader:c.GeniusReader.address,registry,version:1,config:enc('address,address',[GENIUS.manager,hook])}));
if(configurable)sources.push({reader:c.GeniusReader.address,registry:GENIUS.configurableFactory,version:1,config:enc('address,address,uint8',[GENIUS.manager,GENIUS.configurableHook,5])});
const overrides={...fixture.overrides,[USER]:{balance:toHex(10n**22n)}};
async function call(contract,fn,args,extra={}) {
  const raw=await client.request({method:'eth_call',params:[{from:USER,to:contract.address,data:encodeFunctionData({abi:contract.abi,functionName:fn,args}),gas:toHex(45000000n)},toHex(block),{...overrides,...extra},...(timeOverride?[timeOverride]:[])]});
  return decodeFunctionResult({abi:contract.abi,functionName:fn,data:raw});
}
const tokenAbi=parseAbi(['function balanceOf(address) view returns(uint256)','function decimals() view returns(uint8)']);
const balanceSlots=new Map();
async function fundedToken(token,amount) {
  // Discover this public ERC20's balance slot by read-only state overrides, never guess the live storage write.
  for(const key of balanceSlots.has(token)?[balanceSlots.get(token)]:simulationBalanceSlots(USER)) {
    const override={stateDiff:{[key]:toHex(amount,{size:32})}};
    const actual=await call({address:token,abi:tokenAbi},'balanceOf',[USER],{[token]:override});
    if(actual===amount){balanceSlots.set(token,key);return override;}
  }
  throw Error('Sample ERC20 balance layout not found');
}
const report={chainId:56,deployed,block,main:address('SwapExecutor'),genius:Object.fromEntries(Object.entries(fixture.contracts).map(([n,c])=>[n,c.address])),cases:[]};
const ordinary=await call(c.PoolClassifier,'classifyTokens',[[CHAIN.weth,CHAIN.usdg].map(token=>({token,hints:[]})),sources]);
assert(ordinary.every(c=>c.readStatus===0));
for(const token of samples) {
  // Public BSC nodes retain a short historical-state window; each roundtrip uses one fresh snapshot.
  block=await client.getBlockNumber()-5n;
  timeOverride=undefined;
  const [cls]=await call(c.PoolClassifier,'classifyTokens',[[{token,hints:[]}],sources]);
  const row={token:cls.token,classification:cls,block};report.cases.push(row);
  try {
    assert.equal(cls.readStatus,1);assert([1,3].includes(cls.launchStage));assert(cls.supportsRecipient);
    if(process.argv.includes('--launch-window') && cls.marketRef.source.registry.toLowerCase()===GENIUS.configurableFactory) {
      const launched=await call({address:cls.marketRef.market,abi:parseAbi(['function launchedAt() view returns(uint256)'])},'launchedAt',[]);
      timeOverride={time:toHex(launched+5n)};row.simulatedTime=launched+5n;
    }
    row.details=(await call(c.MarketLens,'refreshMarkets',[[cls.marketRef],USER]))[0];
    assert.equal(row.details.classification.readStatus,1);
    const priceSources={markets:sources,wrappedNative:CHAIN.weth,nativeDecimals:18,anchors:[],anchorsPath:[]};
    row.price=(await call(c.TokenPriceLens,'getTokenPrices',[[{token:cls.token,snapshot:{provided:false,chainId:56n,lens:c.MarketLens.address,sourcesRevision:toHex(0,{size:32}),classification:cls},path:[]}],priceSources]))[0];
    assert(row.price.quoteValid && row.price.quotePrice.mantissa>0n);
    const native=/^0x0{40}$/i.test(cls.quoteToken);
    const decimals=native?18:await call({address:cls.quoteToken,abi:tokenAbi},'decimals',[]),amount=option('--amount')?BigInt(option('--amount')):10n**BigInt(decimals)/10000n+99n;
    const funding=native?{}:{[cls.quoteToken]:await fundedToken(cls.quoteToken,amount)};
    let data,adapter,protocol;
    if(cls.executionProtocol===4) {
      adapter=c.GeniusCurveAdapter.address;protocol=3;
      data=enc('(uint8,address,address,address,address)',[[1,cls.marketRef.source.registry,cls.marketRef.market,cls.token,cls.quoteToken]]);
    } else {
      assert.equal(cls.executionProtocol,5);adapter=liveAdapters.InfinityCLAdapter;protocol=4;
      const k=cls.pool.key;
      data=enc('((address,address,address,address,uint24,bytes32),bytes)',[[[k.currency0,k.currency1,k.hooks,cls.pool.manager,k.fee,cls.pool.parameters],'0x']]);
    }
    row.path=[{tokenIn:cls.quoteToken,tokenOut:cls.token,adapter,protocol,data,context:'0x'}];
    const quoteFee=await call(c.SwapExecutor,'isFeeToken',[cls.quoteToken]),tokenFee=await call(c.SwapExecutor,'isFeeToken',[cls.token]);
    const none=2n**256n-1n,buyFee=quoteFee&&tokenFee?none:quoteFee?0n:tokenFee?1n:none,sellFee=quoteFee&&tokenFee?none:tokenFee?0n:quoteFee?1n:none;
    row.roundtrip=[];
    for(const eo of [false,true]) {
      const start=performance.now();
      const result=await call({address:USER,abi:probe.abi},'fundedFees',[address('SwapExecutor'),address('FixedRouteQuoter'),row.path,amount,eo,buyFee,sellFee],
        {[USER]:{balance:toHex(10n**22n),code:probe.runtime},...funding});
      row.roundtrip.push({eo,result,ms:Math.round(performance.now()-start)});
    }
    row.status='passed';
  } catch(e) {row.status='failed';row.error=e.shortMessage??e.message;row.details=e.details;row.data=e.cause?.data??e.data;}
  console.log(JSON.stringify({token:row.token,stage:cls.launchStage,protocol:cls.executionProtocol,status:row.status,error:row.error,data:row.data}));
}
await fs.mkdir('.tmp/genius',{recursive:true});await fs.writeFile(reportFile,JSON.stringify(report,(_,v)=>typeof v==='bigint'?v.toString():v,2));
if(report.cases.some(r=>r.status!=='passed'))process.exitCode=1;
