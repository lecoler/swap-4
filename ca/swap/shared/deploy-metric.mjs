import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createPublicClient,createWalletClient,encodeDeployData,getContractAddress,http,keccak256,toHex} from 'viem';
import {bytesToHex,createAddressFromString,hexToBytes} from '@ethereumjs/util';
import {compileMetric} from '../bsc/scripts/metric-build.mjs';
import {localVM} from '../robinhood/test/vm.mjs';
import {deploymentAccount,ROUTER_CHAINS} from './production-router.mjs';
import {executeRow,verifyRecord} from './deploy.mjs';
import {getAggregatorDeployment} from '../../../src/ecosystems/evm/domains/swap-aggregator/config.ts';
import {METRIC_FACTORY} from '../../../src/ecosystems/evm/domains/swap-aggregator/metric.ts';

const slugs={1:'ethereum',56:'bsc',4663:'robinhood'},MAIN='0x650942A36cB611a50a8d518af301bb5220fFFAbc';
const directory='.tmp/metric-source-evaluation',previewFile=`${directory}/deployment-preview.json`;
const json=v=>JSON.stringify(v,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';
const hash=v=>keccak256(toHex(json(v)));
const read=async file=>{try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}};
const write=async(file,value)=>{await fs.writeFile(file+'.tmp',json(value));await fs.rename(file+'.tmp',file);};
const arg=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};

async function main(){
 const ids=(arg('--chains')??'56,1,4663').split(',').map(Number);
 assert(ids.length&&new Set(ids).size===ids.length&&ids.every(id=>slugs[id]),'Unsupported or duplicate Metric chain');
 const execute=process.argv.includes('--execute'),verify=process.argv.includes('--verify');
 assert(!(execute&&verify),'Choose execute or verify');
 const {artifacts}=await compileMetric(),artifact=artifacts.MetricAdapter;
 await fs.mkdir(directory,{recursive:true});
 const saved=(execute||verify)&&await read(previewFile);
 if(execute||verify){
  assert(saved,'Reviewed preview required');const{previewHash,...payload}=saved;
  assert.equal(hash(payload),previewHash);
  if(execute){assert.equal(saved.sourceHash,artifact.sourceHash,'Reviewed source changed');assert.equal(arg('--preview-hash'),previewHash,'Reviewed preview hash required');}
  // Verification below compares exact creation/runtime hashes. An unrelated
  // source change must not prevent verifying an already deployed adapter.
 }
 const rows=[];
 for(const chainId of ids){
  const slug=slugs[chainId],executor=getAggregatorDeployment(chainId)?.contracts.SwapExecutor;
  assert.equal(executor?.toLowerCase(),MAIN.toLowerCase(),'Main router must remain unchanged');
  const rpc=chainId===4663?'https://rpc.mainnet.chain.robinhood.com':chainId===56?'https://bsc-dataseed.bnbchain.org':ROUTER_CHAINS.find(c=>c.id===chainId).urls[0];
  const transport=http(rpc,{retryCount:0,timeout:30000});
  const client=createPublicClient({transport});assert.equal(await client.getChainId(),chainId);
  const fees=await client.readContract({address:executor,abi:artifacts.SwapExecutor.abi,functionName:'getFeeConfig'});
  const mainCode=await client.getCode({address:executor}),factoryCode=await client.getCode({address:METRIC_FACTORY});
  assert(mainCode&&mainCode!=='0x'&&factoryCode&&factoryCode!=='0x','Missing protocol dependency');
  const v=await localVM(artifacts,{chainId});
  await v.vm.stateManager.putCode(createAddressFromString(METRIC_FACTORY),hexToBytes('0x00'));
  const local=await v.deploy('MetricAdapter',[executor,METRIC_FACTORY]);
  const runtime=bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(local.address)));
  const data=encodeDeployData({abi:artifact.abi,bytecode:artifact.bytecode,args:[executor,METRIC_FACTORY]});
  const binding={executor,factory:METRIC_FACTORY,mainRuntimeHash:keccak256(mainCode),factoryRuntimeHash:keccak256(factoryCode),feeConfigHash:hash(fees)};
  const manifestFile=`ca/swap/${slug}/deployments/${slug}-metric-v1.json`,manifest=await read(manifestFile);
  if(!execute&&!verify){
   assert(!manifest,'Existing deployment journal; verify it before another preview');
   const signer=deploymentAccount('PRIVATE_KEY');
   const[nonce,pending,balance,price]=await Promise.all([client.getTransactionCount({address:signer.address}),client.getTransactionCount({address:signer.address,blockTag:'pending'}),client.getBalance({address:signer.address}),client.getGasPrice()]);
   assert.equal(nonce,pending,'Pending transaction');
   const address=getContractAddress({from:signer.address,nonce:BigInt(nonce)});
   assert(!await client.getCode({address}),'Target occupied');
   const estimatedGas=await client.estimateGas({account:signer.address,data,value:0n}),gasLimit=(estimatedGas*120n+99n)/100n,gasPriceCap=price*2n;
   rows.push({chainId,slug,name:'MetricAdapter',...binding,address,deployer:signer.address,nonce,valueWei:'0',
    estimatedGas,gasLimit,gasPriceCapWei:gasPriceCap,estimatedCostWei:estimatedGas*price,maximumCostWei:gasLimit*gasPriceCap,balanceWei:balance,funded:balance>=gasLimit*gasPriceCap,
    constructorArgs:[executor,METRIC_FACTORY],creationHash:keccak256(data),runtimeHash:keccak256(runtime)});
   console.log(json(rows.at(-1)));continue;
  }
  const row=saved.rows.find(r=>r.chainId===chainId);
  assert(row&&row.creationHash===keccak256(data)&&row.runtimeHash===keccak256(runtime),'Reviewed artifact mismatch');
  for(const[k,value]of Object.entries(binding))assert.equal(row[k],value,`Binding changed: ${k}`);
  const record=manifest??{chainId,sourceHash:artifact.sourceHash,previewHash:saved.previewHash,status:'deploying'};
  assert.equal(record.previewHash,saved.previewHash,'Deployment journal differs');
  const persist=async deployment=>{record.deployment=deployment;await write(manifestFile,record);};
  if(record.deployment)await persist(await verifyRecord(client,record.deployment));
  else{
   assert(execute,'Not deployed');const signer=deploymentAccount('PRIVATE_KEY');assert.equal(signer.address,row.deployer);
   assert(!await client.getCode({address:row.address}),'Target occupied');
   assert(await client.getBalance({address:signer.address})>=BigInt(row.maximumCostWei),'Insufficient balance');
   const wallet=createWalletClient({transport,account:signer});
   await executeRow({client,signer,broadcast:signed=>wallet.sendRawTransaction({serializedTransaction:signed}),row,data,gasPriceCap:BigInt(row.gasPriceCapWei),persist,chainId});
  }
  for(const[fn,value]of [['executor',executor],['factory',METRIC_FACTORY],['chainId',BigInt(chainId)]]){
   const actual=await client.readContract({address:row.address,abi:artifact.abi,functionName:fn});assert.equal(String(actual).toLowerCase(),String(value).toLowerCase(),`Adapter binding: ${fn}`);
  }
  assert.equal(hash(await client.readContract({address:executor,abi:artifacts.SwapExecutor.abi,functionName:'getFeeConfig'})),row.feeConfigHash,'Fee configuration changed');
  assert.equal(keccak256(await client.getCode({address:executor})),row.mainRuntimeHash,'Main router changed');
  record.status='complete';record.verifiedAt=new Date().toISOString();await write(manifestFile,record);
  const configFile='src/ecosystems/evm/domains/swap-aggregator/deployments/metric-adapters.json',config=await read(configFile)??{};
  config[chainId]={executor,factory:METRIC_FACTORY,adapter:row.address,revision:`${slug}-metric-${record.sourceHash.slice(2,14)}`};
  await write(configFile,config);
  console.log(json({chainId,address:row.address,status:record.status,transactionHash:record.deployment.transactionHash}));
 }
 if(!execute&&!verify){const payload={sourceHash:artifact.sourceHash,compiler:artifact.compiler,runtimeBytes:artifact.runtimeBytes,rows};const preview={...payload,previewHash:hash(payload)};await write(previewFile,preview);console.log(json({previewHash:preview.previewHash,funded:rows.every(r=>r.funded)}));}
}
main().catch(e=>{console.error(e instanceof assert.AssertionError?e.message:`METRIC_DEPLOYMENT_CHECK_FAILED (${e.name})`);process.exitCode=1;});
