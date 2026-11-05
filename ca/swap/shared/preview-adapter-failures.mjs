// Read-only deployment preview. No private key, wallet client or broadcast path.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createPublicClient,http,encodeDeployData,getContractAddress,keccak256,parseAbi,formatEther,toFunctionSelector} from 'viem';
import {createAddressFromString,hexToBytes,bytesToHex} from '@ethereumjs/util';
import {compileAdapterFailures} from './adapter-failure-build.mjs';
import {compilePgp,pgpSourceHash} from '../pgp/scripts/compile.mjs';
import {localVM} from '../robinhood/test/vm.mjs';
import {ROUTER_CHAINS} from './production-router.mjs';
import {getAggregatorDeployment} from '../../../src/ecosystems/evm/domains/swap-aggregator/config.ts';
import {getMarketConfig} from '../../../src/ecosystems/evm/domains/swap-aggregator/market-config.ts';
import {extraFees as baseExtraFees} from '../base/scripts/deployment.mjs';

const directory='.tmp/adapter-failure-upgrade';
const OWNER='0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1';
const MAIN='0x650942A36cB611a50a8d518af301bb5220fFFAbc';
const slugs={56:'bsc',1:'ethereum',8453:'base',42161:'arbitrum',196:'xlayer',4663:'robinhood',860621:'pgp'};
const arg=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
const json=v=>JSON.stringify(v,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';
const named={FstSwapV2Adapter:'UniswapV2Adapter',DyorV2Adapter:'UniswapV2Adapter',InfinityCLAdapter:'PancakeInfinityAdapter',InfinityBinAdapter:'PancakeInfinityAdapter'};
function findRow(value,address){
 if(!value||typeof value!=='object')return;
 if(value.address?.toLowerCase()===address.toLowerCase()&&value.constructorArgs&&value.runtimeHash)return value;
 for(const child of Object.values(value)){const row=findRow(child,address);if(row)return row;}
}
async function main(){
 const ids=(arg('--chains')??'56,1,8453,42161,196,4663,860621').split(',').map(Number);
 assert(ids.every(id=>slugs[id]),'Unsupported chain');
 const built=await compileAdapterFailures({tests:true,cache:`${directory}/build.json`});
 let pgp;
 if(ids.includes(860621)){
  const sourceHash=await pgpSourceHash();
  try{pgp=JSON.parse(await fs.readFile(`${directory}/pgp-build.json`,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  if(pgp?.artifacts.UniswapV2Adapter.sourceHash!==sourceHash){pgp=await compilePgp();await fs.writeFile(`${directory}/pgp-build.json`,json(pgp));}
 }
 const report={measuredAt:new Date().toISOString(),router:MAIN,deployer:OWNER,broadcast:false,chains:[]};
 for(const chainId of ids){
  const slug=slugs[chainId],config=getAggregatorDeployment(chainId),artifacts=chainId===860621?pgp.artifacts:built.artifacts;
  assert.equal(config.contracts.SwapExecutor.toLowerCase(),MAIN.toLowerCase());
  const contracts={...config.contracts,...getMarketConfig(chainId)?.deployment.contracts,...(config.metric?{MetricAdapter:config.metric.adapter}:{})};
  const manifests=[];for(const file of await fs.readdir(`ca/swap/${slug}/deployments`))if(file.endsWith('.json'))manifests.push(JSON.parse(await fs.readFile(`ca/swap/${slug}/deployments/${file}`,'utf8')));
  const publicChain=ROUTER_CHAINS.find(c=>c.id===chainId);let client;const rpcFailures=[];
  for(const url of chainId===4663?['https://rpc.mainnet.chain.robinhood.com',...publicChain.urls]:publicChain.urls){
   try{const c=createPublicClient({transport:http(url,{timeout:15000,retryCount:0})});if(await c.getChainId()===chainId){client=c;break;}}catch(e){rpcFailures.push(e.shortMessage??e.message);}
  }
  assert(client,`${slug}: public RPC unavailable (${rpcFailures.join('; ')})`);
  const [nonce,pending,balance,gasPrice,mainCode]=await Promise.all([client.getTransactionCount({address:OWNER}),client.getTransactionCount({address:OWNER,blockTag:'pending'}),client.getBalance({address:OWNER}),client.getGasPrice(),client.getCode({address:MAIN})]);
  assert.equal(nonce,pending,'Pending deployment transaction');assert(mainCode&&mainCode!=='0x');
  const chain={chainId,slug,nonce,balanceWei:balance,gasPriceWei:gasPrice,routerRuntimeHash:keccak256(mainCode),rows:[],unchanged:[]};report.chains.push(chain);
  const v=await localVM(artifacts,{chainId,hardfork:chainId===860621?'shanghai':'cancun'});
  for(const [name,currentAddress] of Object.entries(contracts).filter(([n,a])=>n.endsWith('Adapter')&&a)){
   const artifactName=named[name]??name,artifact=artifacts[artifactName];assert(artifact,`Missing artifact ${name}`);
   const record=manifests.map(m=>findRow(m,currentAddress)).find(Boolean);assert(record,`Missing reviewed constructor: ${slug}/${name}`);
   const args=record.constructorArgs;assert.equal(args[0].toLowerCase(),MAIN.toLowerCase());
   for(const a of args.filter(a=>typeof a==='string'&&/^0x[\da-f]{40}$/i.test(a))){
    const code=await client.getCode({address:a});assert(code&&code!=='0x',`${name} dependency missing`);
    await v.vm.stateManager.putCode(createAddressFromString(a),hexToBytes('0x00'));
   }
   if(name==='FourMemeCurveAdapter'){
    const getterAbi=parseAbi(['function wrappedNative() view returns(address)','function FOUR_MEME_TOKEN_MANAGER() view returns(address)','function NATIVE_TOKEN_ADDRESS() view returns(address)']);
    const wrapped=await client.readContract({address:MAIN,abi:getterAbi,functionName:'wrappedNative'});
    assert.equal((await client.readContract({address:args[4],abi:getterAbi,functionName:'FOUR_MEME_TOKEN_MANAGER'})).toLowerCase(),args[3].toLowerCase());
    assert.equal(await client.readContract({address:args[4],abi:getterAbi,functionName:'NATIVE_TOKEN_ADDRESS'}),'0x0000000000000000000000000000000000000000');
    await v.vm.stateManager.putCode(createAddressFromString(MAIN),hexToBytes('0x73'+wrapped.slice(2)+'60005260206000f3'));
    const selector=toFunctionSelector('FOUR_MEME_TOKEN_MANAGER()').slice(2);
    await v.vm.stateManager.putCode(createAddressFromString(args[4]),hexToBytes('0x60003560e01c63'+selector+'1473'+args[3].slice(2)+'0260005260206000f3'));
   }
   const local=await v.deploy(artifactName,args),runtime=bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(local.address)));
   const oldCode=await client.getCode({address:currentAddress});assert(oldCode&&oldCode!=='0x');
   assert.equal(keccak256(oldCode),record.runtimeHash,`${slug}/${name}: deployed runtime differs from verified journal`);
   const actualExecutor=await client.readContract({address:currentAddress,abi:parseAbi(['function executor() view returns(address)']),functionName:'executor'});assert.equal(actualExecutor.toLowerCase(),MAIN.toLowerCase());
   if(keccak256(oldCode)===keccak256(runtime)){chain.unchanged.push({name,address:currentAddress});continue;}
   const n=nonce+chain.rows.length,address=getContractAddress({from:OWNER,nonce:BigInt(n)});
   assert(!await client.getCode({address}),'Target address occupied');
   const data=encodeDeployData({abi:artifact.abi,bytecode:artifact.bytecode,args});
   const gas=await client.estimateGas({account:OWNER,data,value:0n}),limit=(gas*120n+99n)/100n;
   const extra=chainId===8453?await baseExtraFees(client,{nonce:n,data,value:0n,gas:limit,gasPrice:gasPrice*2n}):0n;
   chain.rows.push({name,artifactName,currentAddress,address,nonce:n,constructorArgs:args,gas,gasLimit:limit,extraFeeWei:extra,
    estimatedWei:gas*gasPrice+extra,maximumWei:limit*gasPrice*2n+extra*2n,valueWei:0n,sourceHash:artifact.sourceHash,
    creationHash:keccak256(data),runtimeHash:keccak256(runtime),currentRuntimeHash:keccak256(oldCode)});
   console.log(`${slug}/${name}: ${address}, gas ${gas}`);
  }
  chain.estimatedWei=chain.rows.reduce((s,r)=>s+r.estimatedWei,0n);chain.maximumWei=chain.rows.reduce((s,r)=>s+r.maximumWei,0n);chain.funded=balance>=chain.maximumWei;
  console.log(json({chainId,count:chain.rows.length,unchanged:chain.unchanged.map(r=>r.name),estimated:formatEther(chain.estimatedWei),maximum:formatEther(chain.maximumWei),funded:chain.funded}));
  await fs.writeFile(`${directory}/preview.json`,json(report));
 }
}
main().catch(e=>{console.error(e.shortMessage??e.message);process.exitCode=1;});
