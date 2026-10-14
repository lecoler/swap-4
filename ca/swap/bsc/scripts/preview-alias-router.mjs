// Read-only deployment preview. PRIVATE_KEY is consumed by the program only.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, http, keccak256, toHex } from 'viem';
import { compileBsc } from './compile.mjs';
import { aliasRouterFixture, ALIAS_ROUTER_CONFIG } from './alias-router.mjs';
import { deploymentAccount } from '../../shared/production-router.mjs';
const json=value=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';
const base=JSON.parse(await fs.readFile(new URL('../deployments/bsc-production-v1.json',import.meta.url),'utf8'));
assert.equal(base.status,'complete');
const {artifacts}=await compileBsc();
await fs.writeFile(new URL('../artifacts/V2AliasRouterAdapter.json',import.meta.url),json(artifacts.V2AliasRouterAdapter));
const client=createPublicClient({transport:http('https://bsc-dataseed.bnbchain.org',{retryCount:0,timeout:30000})});
assert.equal(await client.getChainId(),56);
const deployer=deploymentAccount('PRIVATE_KEY').address;
const [nonce,pending,price,balance,code,protocol]=await Promise.all([client.getTransactionCount({address:deployer}),
  client.getTransactionCount({address:deployer,blockTag:'pending'}),client.getGasPrice(),client.getBalance({address:deployer}),
  client.getCode({address:base.contracts.SwapExecutor}),client.getCode({address:ALIAS_ROUTER_CONFIG.router})]);
assert.equal(nonce,pending,'Pending transaction must resolve first');assert.equal(keccak256(code),base.deployments.SwapExecutor.runtimeHash);
assert(protocol && protocol!=='0x');
const fixture=await aliasRouterFixture(base.contracts.SwapExecutor,undefined,{sender:deployer,nonce:BigInt(nonce)});
assert(!await client.getCode({address:fixture.address}),'Target already occupied');
const gas=await client.estimateGas({account:deployer,data:fixture.row.data}),limit=(gas*120n+99n)/100n;
const {data,...row}=fixture.row;
const report={chainId:56,executor:base.contracts.SwapExecutor,executorRuntimeHash:keccak256(code),deployer,sourceHash:fixture.artifact.sourceHash,
  protocolRuntimeHash:keccak256(protocol),config:fixture.config,gasPriceWei:price,gasPriceCapWei:price*2n,
  rows:[{...row,valueWei:'0',estimatedGas:gas,gasLimit:limit}],estimatedWei:gas*price,maximumWei:limit*price*2n,
  status:balance>=limit*price*2n?'ready-for-review':'needs-funding'};
report.previewHash=keccak256(toHex(json(report)));
await fs.mkdir('.tmp/alias-router',{recursive:true});await fs.writeFile('.tmp/alias-router/deployment-preview.json',json(report));
console.log(json(report));
