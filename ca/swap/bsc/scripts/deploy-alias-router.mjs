import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, createWalletClient, http, keccak256, toHex } from 'viem';
import { bsc } from 'viem/chains';
import { aliasRouterFixture } from './alias-router.mjs';
import { bscSourceHashes } from './compile.mjs';
import { deploymentAccount } from '../../shared/production-router.mjs';
import { executeRow, verifyRecord } from '../../shared/deploy.mjs';
const json=value=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';
const file=new URL('../deployments/bsc-router-markets-v1.json',import.meta.url),saved=JSON.parse(await fs.readFile('.tmp/alias-router/deployment-preview.json','utf8'));
const {previewHash,...payload}=saved;assert.equal(keccak256(toHex(json(payload))),previewHash);assert.equal(saved.status,'ready-for-review');
assert.equal(saved.chainId,56);assert((await bscSourceHashes()).includes(saved.sourceHash),'Source changed: repeat preview');
const execute=process.argv.includes('--execute'),verify=process.argv.includes('--verify');assert(execute!==verify,'Choose --execute or --verify');
if(execute)assert.equal(process.argv[process.argv.indexOf('--preview-hash')+1],previewHash,'Reviewed preview required');
const fixture=await aliasRouterFixture(saved.executor,undefined,{sender:saved.deployer,nonce:BigInt(saved.rows[0].nonce)});
assert.equal(fixture.artifact.sourceHash,saved.sourceHash);assert.equal(json(fixture.config),json(saved.config));
const client=createPublicClient({chain:bsc,transport:http('https://bsc-dataseed.bnbchain.org',{retryCount:0,timeout:30000})});
assert.equal(await client.getChainId(),56);assert.equal(keccak256(await client.getCode({address:saved.executor})),saved.executorRuntimeHash);
assert.equal(keccak256(await client.getCode({address:fixture.config.router})),saved.protocolRuntimeHash);
const row=saved.rows[0];for(const [key,value]of Object.entries(fixture.row))if(key!=='data')assert.equal(json(value),json(row[key]));
let manifest;try{manifest=JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
if(manifest)assert.equal(manifest.preview.previewHash,previewHash,'Unresolved earlier deployment');
manifest??={chainId:56,status:'deploying',executor:saved.executor,revision:'bsc-alias-router-'+saved.sourceHash.slice(0,12),preview:saved,deployments:{}};
const persist=async value=>{manifest.deployments[value.name]=value;await fs.writeFile(new URL(file.href+'.tmp'),json(manifest));await fs.rename(new URL(file.href+'.tmp'),file);};
let record=manifest.deployments[row.name];
if(record)record=await verifyRecord(client,record);
else{
  assert(execute,'Missing deployed contract');const signer=deploymentAccount('PRIVATE_KEY');assert.equal(signer.address,saved.deployer);
  assert(await client.getBalance({address:signer.address})>=BigInt(row.gasLimit)*BigInt(saved.gasPriceCapWei));
  assert(!await client.getCode({address:row.address}),'Occupied target');
  const wallet=createWalletClient({account:signer,chain:bsc,transport:http('https://bsc-dataseed.bnbchain.org',{retryCount:0,timeout:30000})});
  record=await executeRow({client,signer,broadcast:signed=>wallet.sendRawTransaction({serializedTransaction:signed}),row,
    data:fixture.row.data,gasPriceCap:BigInt(saved.gasPriceCapWei),persist,chainId:56});
}
await persist(record);
for(const [functionName,expected]of Object.entries({executor:saved.executor,router:fixture.config.router,factory:fixture.config.factory,directions:fixture.config.directions,chainId:56})){
  const actual=await client.readContract({address:row.address,abi:fixture.artifact.abi,functionName});assert.equal(String(actual).toLowerCase(),String(expected).toLowerCase());
}
await client.readContract({address:row.address,abi:fixture.artifact.abi,functionName:'marketInfo'});
manifest.status='complete';manifest.verifiedAt=new Date().toISOString();manifest.sources=[{...fixture.source,adapter:row.address}];
await fs.writeFile(file,json(manifest));
const output=`// Generated after receipt, runtime and binding verification.\nimport type { AggregatorDeployment } from '../types';\nexport const BSC_ROUTER_MARKETS: { executor: string; revision: string; sources: NonNullable<AggregatorDeployment['routerMarkets']> } | undefined = ${JSON.stringify({executor:manifest.executor,revision:manifest.revision,sources:manifest.sources},null,2)};\n`;
await fs.writeFile(new URL('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc-router-markets.ts',import.meta.url),output);
console.log(json({status:manifest.status,address:row.address,revision:manifest.revision}));
