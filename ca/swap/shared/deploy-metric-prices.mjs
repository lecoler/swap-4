import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createPublicClient,createWalletClient,encodeDeployData,getContractAddress,http,keccak256,toHex,parseAbi} from 'viem';
import {bytesToHex,createAddressFromString,hexToBytes} from '@ethereumjs/util';
import {compileMetricPrices} from './compile-metric-prices.mjs';
import {localVM} from '../robinhood/test/vm.mjs';
import {deploymentAccount,ROUTER_CHAINS} from './production-router.mjs';
import {executeRow,verifyRecord} from './deploy.mjs';
import {getMarketConfig} from '../../../src/ecosystems/evm/domains/swap-aggregator/market-config.ts';
const slugs={56:'bsc',1:'ethereum',4663:'robinhood'},previewFile='.tmp/metric-source-evaluation/price-deployment-preview.json';
const json=v=>JSON.stringify(v,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n',hash=v=>keccak256(toHex(json(v)));
const read=async f=>{try{return JSON.parse(await fs.readFile(f,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}};
const write=async(f,v)=>{await fs.writeFile(f+'.tmp',json(v));await fs.rename(f+'.tmp',f);};
const arg=n=>{const i=process.argv.indexOf(n);return i<0?undefined:process.argv[i+1];};
let stage='initialization';
async function main(){
 const ids=(arg('--chains')??'56,1,4663').split(',').map(Number),execute=process.argv.includes('--execute'),verify=process.argv.includes('--verify');
 assert(ids.length&&new Set(ids).size===ids.length&&ids.every(id=>slugs[id]),'Unsupported or duplicate chain');assert(!(execute&&verify));
 const saved=(execute||verify)&&await read(previewFile);
 if(execute||verify){assert(saved,'Preview required');const{previewHash,...payload}=saved;assert.equal(hash(payload),previewHash);if(execute)assert.equal(arg('--preview-hash'),previewHash,'Confirmed preview hash required');}
 const built=new Map(),rows=[];
 for(const chainId of ids){
  stage=`${chainId}:compile`;
  const market=getMarketConfig(chainId);assert(market,'Missing market configuration');const extended=!!market.deployment.poolParameters;
  if(!built.has(extended))built.set(extended,await compileMetricPrices({poolParameters:extended}));
  const {artifacts}=built.get(extended),artifact=artifacts.TokenPriceLens;
  const {MarketLens:lens,PoolClassifier:classifier,TokenPriceLens:oldPrice}=market.deployment.contracts;
  const rpc=chainId===4663?'https://rpc.mainnet.chain.robinhood.com':chainId===56?'https://bsc-dataseed.bnbchain.org':ROUTER_CHAINS.find(c=>c.id===chainId).urls[0];
  const transport=http(rpc,{retryCount:0,timeout:30000}),client=createPublicClient({transport});assert.equal(await client.getChainId(),chainId);
  stage=`${chainId}:dependencies`;
  const binding={marketLens:lens,classifier,executor:market.deployment.executor,poolParameters:extended};
  const lensCode=await client.getCode({address:lens}),classifierCode=await client.getCode({address:classifier});
  assert(lensCode&&lensCode!=='0x'&&classifierCode&&classifierCode!=='0x','Missing helper');
  assert.equal((await client.readContract({address:classifier,abi:parseAbi(['function marketLens() view returns(address)']),functionName:'marketLens'})).toLowerCase(),lens.toLowerCase());
  binding.marketLensHash=keccak256(lensCode);binding.classifierHash=keccak256(classifierCode);
  const vm=await localVM(artifacts,{chainId});
  stage=`${chainId}:constructor`;
  await vm.vm.stateManager.putCode(createAddressFromString(lens),hexToBytes(lensCode));
  await vm.vm.stateManager.putCode(createAddressFromString(classifier),hexToBytes(classifierCode));
  const candidate=await vm.deploy('TokenPriceLens',[lens,classifier]);
  const runtime=bytesToHex(await vm.vm.stateManager.getCode(createAddressFromString(candidate.address)));
  const data=encodeDeployData({abi:artifact.abi,bytecode:artifact.bytecode,args:[lens,classifier]});
  const manifestFile=`ca/swap/${slugs[chainId]}/deployments/${slugs[chainId]}-metric-prices-v1.json`,manifest=await read(manifestFile);
  if(!execute&&!verify){
   stage=`${chainId}:wallet_configuration`;
   assert(!manifest,'Existing deployment; verify before creating another preview');
   const signer=deploymentAccount('PRIVATE_KEY');
   stage=`${chainId}:nonce_balance`;
   const [nonce,pending,balance,price]=await Promise.all([client.getTransactionCount({address:signer.address}),client.getTransactionCount({address:signer.address,blockTag:'pending'}),client.getBalance({address:signer.address}),client.getGasPrice()]);assert.equal(nonce,pending,'Pending transaction');
   const address=getContractAddress({from:signer.address,nonce:BigInt(nonce)});assert(!await client.getCode({address}),'Target occupied');
   stage=`${chainId}:estimate_gas`;
   const estimatedGas=await client.estimateGas({account:signer.address,data,value:0n}),gasLimit=(estimatedGas*120n+99n)/100n,gasPriceCap=price*2n;
   rows.push({chainId,name:'TokenPriceLens',sourceHash:artifact.sourceHash,runtimeBytes:artifact.runtimeBytes,...binding,oldPrice,address,deployer:signer.address,nonce,valueWei:'0',
    estimatedGas,gasLimit,gasPriceCapWei:gasPriceCap,estimatedCostWei:estimatedGas*price,maximumCostWei:gasLimit*gasPriceCap,funded:balance>=gasLimit*gasPriceCap,creationHash:keccak256(data),runtimeHash:keccak256(runtime)});
   console.log(json(rows.at(-1)));continue;
  }
  const row=saved.rows.find(r=>r.chainId===chainId);assert(row&&row.creationHash===keccak256(data)&&row.runtimeHash===keccak256(runtime),'Artifact mismatch');
  if(execute)assert.equal(row.sourceHash,artifact.sourceHash,'Reviewed source changed');
  for(const[k,value]of Object.entries(binding))assert.equal(row[k],value,`Binding changed: ${k}`);
  const record=manifest??{chainId,sourceHash:artifact.sourceHash,previewHash:saved.previewHash,status:'deploying'};assert.equal(record.previewHash,saved.previewHash);
  const persist=async deployment=>{record.deployment=deployment;await write(manifestFile,record);};
  if(record.deployment)await persist(await verifyRecord(client,record.deployment));
  else{
   assert(execute,'Not deployed');const signer=deploymentAccount('PRIVATE_KEY');assert.equal(signer.address,row.deployer);
   assert(!await client.getCode({address:row.address}),'Target occupied');assert(await client.getBalance({address:signer.address})>=BigInt(row.maximumCostWei),'Insufficient balance');
   const wallet=createWalletClient({transport,account:signer});
   await executeRow({client,signer,broadcast:signed=>wallet.sendRawTransaction({serializedTransaction:signed}),row,data,gasPriceCap:BigInt(row.gasPriceCapWei),persist,chainId});
  }
  for(const[fn,value]of [['marketLens',lens],['classifier',classifier]])assert.equal((await client.readContract({address:row.address,abi:artifact.abi,functionName:fn})).toLowerCase(),value.toLowerCase());
  record.status='complete';record.verifiedAt=new Date().toISOString();await write(manifestFile,record);
  const configFile='src/ecosystems/evm/domains/swap-aggregator/deployments/metric-prices.json',config=await read(configFile)??{};
  config[chainId]={marketLens:lens,classifier,address:row.address,revision:`metric-prices-${artifact.sourceHash.slice(0,12)}`};await write(configFile,config);
  console.log(json({chainId,address:row.address,status:'complete',transactionHash:record.deployment.transactionHash}));
 }
 if(!execute&&!verify){const payload={rows},preview={...payload,previewHash:hash(payload)};await write(previewFile,preview);console.log(json({previewHash:preview.previewHash,funded:rows.every(r=>r.funded)}));}
}
main().catch(e=>{console.error(e instanceof assert.AssertionError?e.message:`METRIC_PRICE_DEPLOYMENT_CHECK_FAILED (${stage}, ${e.name})`);process.exitCode=1;});
