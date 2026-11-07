import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, createWalletClient, http, keccak256, toHex } from 'viem';
import { bsc } from 'viem/chains';
import { geniusFixture, GENIUS } from './genius.mjs';
import { deploymentAccount } from '../../shared/production-router.mjs';
import { executeRow, verifyRecord } from '../../shared/deploy.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';
const file=new URL('../deployments/bsc-genius-v2.json',import.meta.url);
const saved=JSON.parse(await fs.readFile('.tmp/genius/deployment-preview-v2.json','utf8'));
const {previewHash,...payload}=saved;
assert.equal(keccak256(toHex(json(payload))),previewHash);assert.equal(saved.status,'ready-for-review');assert.equal(saved.chainId,56);
const execute=process.argv.includes('--execute'),verify=process.argv.includes('--verify');assert(execute!==verify,'Choose --execute or --verify');
if(execute)assert.equal(process.argv[process.argv.indexOf('--preview-hash')+1],previewHash,'Reviewed preview required');
const fixture=await geniusFixture(saved.executor,{sender:saved.deployer,nonce:BigInt(saved.rows[0].nonce)});
assert.equal(fixture.artifacts.GeniusCurveAdapter.sourceHash,saved.sourceHash);
for(const [i,r] of fixture.rows.entries()) for(const [k,v] of Object.entries(r)) if(k!=='data')assert.equal(json(v),json(saved.rows[i][k]),'Preview changed: '+r.name+'.'+k);
const client=createPublicClient({chain:bsc,transport:http('https://bsc-dataseed.bnbchain.org',{retryCount:0,timeout:30000})});
assert.equal(await client.getChainId(),56);assert.equal(keccak256(await client.getCode({address:saved.executor})),saved.executorRuntimeHash);
let manifest;
try{manifest=JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
if(manifest)assert.equal(manifest.preview.previewHash,previewHash,'Unresolved earlier deployment');
manifest??={chainId:56,status:'deploying',executor:saved.executor,revision:'bsc-genius-'+saved.sourceHash.slice(0,12),preview:saved,contracts:Object.fromEntries(saved.rows.map(r=>[r.name,r.address])),deployments:{}};
const persist=async row=>{manifest.deployments[row.name]=row;await fs.writeFile(new URL(file.href+'.tmp'),json(manifest));await fs.rename(new URL(file.href+'.tmp'),file);};
const signer=execute?deploymentAccount('PRIVATE_KEY'):undefined;if(signer)assert.equal(signer.address,saved.deployer);
const wallet=signer?createWalletClient({account:signer,chain:bsc,transport:http('https://bsc-dataseed.bnbchain.org',{retryCount:0,timeout:30000})}):undefined;
if(execute){const remaining=saved.rows.filter(r=>!manifest.deployments[r.name]);assert(await client.getBalance({address:saved.deployer})>=remaining.reduce((s,r)=>s+BigInt(r.gasLimit)*BigInt(saved.gasPriceCapWei),0n));}
for(const row of saved.rows) {
  const record=manifest.deployments[row.name];
  if(record){for(const [k,v] of Object.entries(row))assert.equal(json(record[k]),json(v));await persist(await verifyRecord(client,record));}
  else{
    assert(execute,'Missing deployed contract');assert(!await client.getCode({address:row.address}),'Occupied target');
    await executeRow({client,signer,broadcast:signed=>wallet.sendRawTransaction({serializedTransaction:signed}),row,
      data:fixture.rows.find(r=>r.name===row.name).data,gasPriceCap:BigInt(saved.gasPriceCapWei),persist,chainId:56});
  }
}
for(const [functionName,expected] of Object.entries({executor:saved.executor,factory:GENIUS.factory,legacyFactory:GENIUS.legacyFactory,configurableFactory:GENIUS.configurableFactory,chainId:'56'})){
  const actual=await client.readContract({...fixture.contracts.GeniusCurveAdapter,functionName});assert.equal(String(actual).toLowerCase(),expected.toLowerCase());
}
manifest.status='complete';manifest.verifiedAt=new Date().toISOString();await fs.writeFile(file,json(manifest));
// Deploy/verify alone never activates the new protocol. Publish the compatible frontend first.
if(process.argv.includes('--sync-config')) {
  const configFile=new URL('../../../../backend/candidate-service/adapter-addresses.json',import.meta.url);
  const config=JSON.parse(await fs.readFile(configFile,'utf8'));
  assert.equal(config.chains[56].executor.toLowerCase(),manifest.executor.toLowerCase());
  config.chains[56].adapters.GeniusCurveAdapter=manifest.contracts.GeniusCurveAdapter;
  config.chains[56].genius={generation:5,reader:manifest.contracts.GeniusReader};
  await fs.writeFile(configFile,JSON.stringify(config,null,2)+'\n');
}
console.log(json({status:manifest.status,contracts:manifest.contracts,revision:manifest.revision,configSynced:process.argv.includes('--sync-config')}));
