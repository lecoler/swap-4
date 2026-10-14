// Evaluate existing bytecode against Ethereum using eth_call state overrides only.
import fs from 'node:fs/promises';
import { encodeFunctionData, decodeFunctionResult, encodeAbiParameters, parseAbiParameters, parseAbi, keccak256, toHex, padHex, decodeErrorResult } from 'viem';
import { candidateDeployment, loadArtifacts, NAMES } from '../../robinhood/scripts/validate-chain.mjs';
import { USER, ZERO } from '../../robinhood/test/vm.mjs';

import { CHAIN as chain, RPC as rpcUrl } from './deployment.mjs';
async function rpc(method,params=[]) {
  const response=await fetch(rpcUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(25000)});
  const body=await response.json();if(body.error)throw Object.assign(Error(body.error.message),body.error);return body.result;
}
const artifacts=await loadArtifacts(), block=await rpc('eth_blockNumber');
if(await rpc('eth_chainId')!=='0x1')throw Error('Wrong chain');
const report={chainId:1,block,measuredAt:new Date().toISOString(),dependencyCodes:[],results:[]};
const deployed=process.argv.includes('--deployed');
report.deployed=deployed;
const output=new URL(`../../../../.tmp/ethereum-subgraph/contracts${deployed?'-deployed':''}.json`,import.meta.url);
await fs.mkdir(new URL('./',output),{recursive:true});
const json=(x)=>JSON.stringify(x,(_k,v)=>typeof v==='bigint'?String(v):v,2);
const save=()=>fs.writeFile(output,json(report));
try {
  for(const [name,address] of Object.entries(chain)) {
    const code=await rpc('eth_getCode',[address,block]);
    report.dependencyCodes.push({name,address,bytes:(code.length-2)/2,hash:keccak256(code)});
    if(code==='0x')throw Error(`Missing dependency: ${name}`);
  }
  const formalRouter='0x650942A36cB611a50a8d518af301bb5220fFFAbc';
  report.formalRouterDeployed=(await rpc('eth_getCode',[formalRouter,block]))!=='0x';
  const manifest=deployed?JSON.parse(await fs.readFile(new URL('../deployments/ethereum-production-v1.json',import.meta.url),'utf8')):undefined;
  if(deployed && (manifest.status!=='complete'||manifest.sourceHash!==artifacts.SwapExecutor.sourceHash))throw Error('Verified deployment required');
  const {contracts,overrides}=deployed?{contracts:Object.fromEntries(NAMES.map(name=>[name,{address:manifest.contracts[name],abi:artifacts[name].abi}])),overrides:{}}
    :await candidateDeployment(artifacts,{chainId:1,chain});
  for(const name of NAMES) {
    const code=await rpc('eth_getCode',[contracts[name].address,block]);
    if(deployed?keccak256(code)!==manifest.deployments[name].runtimeHash:code!=='0x')throw Error(`Unexpected runtime: ${name}`);
  }
  overrides[USER]={balance:toHex(10n**20n)};
  const gas=toHex(16_000_000n);
  async function call(c,functionName,args,value=0n,method='eth_call') {
    const tx={from:USER,to:c.address,data:encodeFunctionData({abi:c.abi,functionName,args}),gas,value:toHex(value)};
    const result=await rpc(method,[tx,block,overrides]);
    return method==='eth_call'?decodeFunctionResult({abi:c.abi,functionName,data:result}):BigInt(result);
  }
  const factoryAbi=parseAbi(['function getPair(address,address) view returns(address)','function getPool(address,address,uint24) view returns(address)']);
  const pair=await call({address:chain.factory2,abi:factoryAbi},'getPair',[chain.weth,chain.usdg]);
  const pool=await call({address:chain.factory3,abi:factoryAbi},'getPool',[chain.weth,chain.usdg,500]);
  const enc=(type,values)=>encodeAbiParameters(parseAbiParameters(type),values);
  const key={currency0:ZERO,currency1:chain.usdg,fee:500,tickSpacing:10,hooks:ZERO};
  const keyType='(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)';
  const id=keccak256(enc(keyType,[key]));
  const jobs=[{protocol:0,source:chain.factory2,ids:[padHex(pair,{size:32})]},
    {protocol:1,source:chain.factory3,ids:[padHex(pool,{size:32})]}, {protocol:2,source:chain.manager,ids:[id]}];
  const snapshots=await call(contracts.CandidatePools,'readSnapshotPage',[jobs,0n,0n]);
  // A resumable reader can succeed with an empty page at low gas, so estimateGas
  // does not measure the budget required to finish a page. Check completion instead.
  report.snapshots={value:snapshots,gasBudget:gas};
  if(!snapshots.done||snapshots.values.length!==3||snapshots.values.some(s=>s.state!==1))throw Error('Canonical snapshots incomplete');
  const sourcesPath=new URL('sources.json',output);
  const sources=JSON.parse(await fs.readFile(sourcesPath,'utf8'));
  const indexed=sources.scenarios.find(s=>s.label==='USDC-UNI').pools;
  const indexedJobs=[0,1,2].map(protocol=>({protocol,source:protocol===2?chain.manager:ZERO,
    ids:indexed.filter(p=>p.protocol===protocol).map(p=>padHex(p.id,{size:32}))}));
  const indexedSnapshots=await call(contracts.CandidatePools,'readSnapshotPage',[indexedJobs,0n,0n]);
  report.indexedPoolSnapshots={pools:indexed.length,returned:indexedSnapshots.values.length,done:indexedSnapshots.done,
    states:indexedSnapshots.values.reduce((counts,s)=>(counts[s.state]=(counts[s.state]??0)+1,counts),{})};
  if(!indexedSnapshots.done||indexedSnapshots.values.length!==indexed.length)throw Error('Indexed snapshot page incomplete');
  const wrap={tokenIn:ZERO,tokenOut:chain.weth,adapter:ZERO,data:'0x',context:'0x',protocol:0};
  const leg=(protocol,tokenIn,tokenOut,data)=>({protocol,tokenIn,tokenOut,data,context:'0x',adapter:contracts[NAMES[4+protocol]].address});
  const routes=[
    {label:'V2',legs:[wrap,leg(0,chain.weth,chain.usdg,enc('(address pair)',[{pair}]))]},
    {label:'V3',legs:[wrap,leg(1,chain.weth,chain.usdg,enc('(address pool,uint24 fee)',[{pool,fee:500}]))]},
    {label:'V4',legs:[leg(2,ZERO,chain.usdg,enc(`(${keyType} key,bytes hookData)`,[{key,hookData:'0x'}]))]},
  ];
  const context={recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
  const dai='0x6b175474e89094c44da98b954eedeac495271d0f';
  const daiPair=await call({address:chain.factory2,abi:factoryAbi},'getPair',[dai,chain.usdg]);
  const daiPool=await call({address:chain.factory3,abi:factoryAbi},'getPool',[dai,chain.usdg,100]);
  const daiBalance=keccak256(enc('address,uint256',[USER,2n]));
  const daiAllowance=keccak256(enc('address,bytes32',[contracts.SwapExecutor.address,keccak256(enc('address,uint256',[USER,3n]))]));
  overrides[dai]={stateDiff:{[daiBalance]:toHex(10n**24n,{size:32}),[daiAllowance]:toHex(10n**24n,{size:32})}};
  const erc20=parseAbi(['function balanceOf(address) view returns(uint256)','function allowance(address,address) view returns(uint256)']);
  if(await call({address:dai,abi:erc20},'balanceOf',[USER])!==10n**24n ||
      await call({address:dai,abi:erc20},'allowance',[USER,contracts.SwapExecutor.address])!==10n**24n)throw Error('Unverified DAI simulation slots');
  routes.push(
    {label:'V2-V3-input-fee',legs:[...routes[0].legs,leg(1,chain.usdg,dai,enc('(address pool,uint24 fee)',[{pool:daiPool,fee:100}]))]},
    {label:'V4-V3-input-fee',legs:[...routes[2].legs,leg(1,chain.usdg,dai,enc('(address pool,uint24 fee)',[{pool:daiPool,fee:100}]))]},
    {label:'V2-V4-intermediate-fee',legs:[leg(0,dai,chain.usdg,enc('(address pair)',[{pair:daiPair}])),
      leg(2,chain.usdg,ZERO,enc(`(${keyType} key,bytes hookData)`,[{key,hookData:'0x'}]))]},
  );
  for(const {label,legs} of routes) for(const eo of [false,true]) {
    const item={label,mode:eo?'EO':'EI'}, start=performance.now();
    try {
      const tokenIn=legs[0].tokenIn,tokenOut=legs.at(-1).tokenOut;
      const amount=eo?(tokenOut===chain.usdg?1_000_000n:tokenOut===ZERO?10n**14n:10n**18n):tokenIn===ZERO?10n**15n:10n**18n;
      const request={tokenIn,tokenOut,maxHops:4n,routes:[legs],amount,context};
      const result=await call(contracts.PathQuoter,eo?'quoteRoutesExactOutput':'quoteRoutesExactInput',[request,padHex('0x',{size:32}),3_000_000n]);
      if(result.result.status!==0)throw Object.assign(Error('QUOTE_FAILED'),{data:result.result.failures});
      const quote=result.result.quote;
      const limit=eo?(quote.amountIn*101n+99n)/100n:quote.amountOut;
      const swap={tokenIn,tokenOut,recipient:USER,amount,limit,plan:quote.plan};
      const value=tokenIn===ZERO?(eo?limit:amount):0n, method=eo?'swapExactOutput':'swapExactInput';
      const executed=await call(contracts.SwapExecutor,method,[swap],value);
      const gasUsed=await call(contracts.SwapExecutor,method,[swap],value,'eth_estimateGas');
      Object.assign(item,{success:true,quote,executed,gas:gasUsed,outputMeetsLimit:executed.amountOutReceived>=(eo?amount:limit)});
    }catch(e){let decoded;try{if(typeof e.data==='string')decoded=decodeErrorResult({abi:Object.values(artifacts).flatMap(a=>a.abi),data:e.data});}catch{}
      Object.assign(item,{success:false,error:e.message,data:e.data,decoded});}
    item.ms=Math.round(performance.now()-start);report.results.push(item);console.log(json({...item,quote:undefined,executed:undefined}));await save();
  }
} finally {await save();}
if(report.results.length!==12||report.results.some(x=>!x.success||!x.outputMeetsLimit))process.exitCode=1;
