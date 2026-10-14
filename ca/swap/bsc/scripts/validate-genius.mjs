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
let fixture;
if(deployed) {
  const extension=JSON.parse(await fs.readFile(new URL('../deployments/bsc-genius-v1.json',import.meta.url),'utf8'));
  assert.equal(extension.status,'complete');assert.equal(extension.executor,address('SwapExecutor'));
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
const probe=JSON.parse(await fs.readFile(new URL('../artifacts/LiveRoundtrip.json',import.meta.url),'utf8'));
let block=await client.getBlockNumber()-5n;
const enc=(t,v)=>encodeAbiParameters(parseAbiParameters(t),v);
const sources=[[GENIUS.factory,GENIUS.hook],[GENIUS.legacyFactory,GENIUS.legacyHook]].map(([registry,hook])=>({reader:c.GeniusReader.address,registry,version:1,config:enc('address,address',[GENIUS.manager,hook])}));
const overrides={...fixture.overrides,[USER]:{balance:toHex(10n**22n)}};
async function call(contract,fn,args,extra={}) {
  const raw=await client.request({method:'eth_call',params:[{from:USER,to:contract.address,data:encodeFunctionData({abi:contract.abi,functionName:fn,args}),gas:toHex(45000000n)},toHex(block),{...overrides,...extra}]});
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
for(const token of GENIUS_SAMPLES) {
  // Public BSC nodes retain a short historical-state window; each roundtrip uses one fresh snapshot.
  block=await client.getBlockNumber()-5n;
  const [cls]=await call(c.PoolClassifier,'classifyTokens',[[{token,hints:[]}],sources]);
  const row={token:cls.token,classification:cls,block};report.cases.push(row);
  try {
    assert.equal(cls.readStatus,1);assert([1,3].includes(cls.launchStage));assert(cls.supportsRecipient);
    row.details=(await call(c.MarketLens,'refreshMarkets',[[cls.marketRef],USER]))[0];
    assert.equal(row.details.classification.readStatus,1);
    const priceSources={markets:sources,wrappedNative:CHAIN.weth,nativeDecimals:18,anchors:[],anchorsPath:[]};
    row.price=(await call(c.TokenPriceLens,'getTokenPrices',[[{token:cls.token,snapshot:{provided:false,chainId:56n,lens:c.MarketLens.address,sourcesRevision:toHex(0,{size:32}),classification:cls},path:[]}],priceSources]))[0];
    assert(row.price.quoteValid && row.price.quotePrice.mantissa>0n);
    const decimals=await call({address:cls.quoteToken,abi:tokenAbi},'decimals',[]),amount=10n**BigInt(decimals)/100n;
    const funding=await fundedToken(cls.quoteToken,amount);
    let data,adapter,protocol;
    if(cls.executionProtocol===4) {
      adapter=c.GeniusCurveAdapter.address;protocol=3;
      data=enc('(uint8,address,address,address,address)',[[1,cls.marketRef.source.registry,cls.marketRef.market,cls.token,cls.quoteToken]]);
    } else {
      assert.equal(cls.executionProtocol,5);adapter=address('InfinityCLAdapter');protocol=4;
      const k=cls.pool.key;
      data=enc('((address,address,address,address,uint24,bytes32),bytes)',[[[k.currency0,k.currency1,k.hooks,cls.pool.manager,k.fee,cls.pool.parameters],'0x']]);
    }
    row.path=[{tokenIn:cls.quoteToken,tokenOut:cls.token,adapter,protocol,data,context:'0x'}];
    row.roundtrip=[];
    for(const eo of [false,true]) {
      const start=performance.now();
      const result=await call({address:USER,abi:probe.abi},'funded',[address('SwapExecutor'),address('FixedRouteQuoter'),row.path,amount,eo],
        {[USER]:{balance:toHex(10n**22n),code:probe.runtime},[cls.quoteToken]:funding});
      row.roundtrip.push({eo,result,ms:Math.round(performance.now()-start)});
    }
    row.status='passed';
  } catch(e) {row.status='failed';row.error=e.shortMessage??e.message;row.details=e.details;row.data=e.cause?.data??e.data;}
  console.log(JSON.stringify({token:row.token,stage:cls.launchStage,protocol:cls.executionProtocol,status:row.status,error:row.error,data:row.data}));
}
await fs.mkdir('.tmp/genius',{recursive:true});await fs.writeFile(`.tmp/genius/validation${deployed?'-deployed':''}.json`,JSON.stringify(report,(_,v)=>typeof v==='bigint'?v.toString():v,2));
if(report.cases.some(r=>r.status!=='passed'))process.exitCode=1;
