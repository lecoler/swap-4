// Read-only preview. Load PRIVATE_KEY in the process; never print or export its value.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, http, keccak256, toHex } from 'viem';
import { geniusFixture } from './genius.mjs';
import { deploymentAccount } from '../../shared/production-router.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';
const base=JSON.parse(await fs.readFile(new URL('../deployments/bsc-production-v1.json',import.meta.url),'utf8'));
assert.equal(base.status,'complete');
const client=createPublicClient({transport:http('https://bsc-dataseed.bnbchain.org',{retryCount:0,timeout:30000})});
assert.equal(await client.getChainId(),56);
const sender=deploymentAccount('PRIVATE_KEY').address;assert.equal(sender,base.auxiliaryDeployer);
const [nonce,pending,price,balance]=await Promise.all([client.getTransactionCount({address:sender}),client.getTransactionCount({address:sender,blockTag:'pending'}),client.getGasPrice(),client.getBalance({address:sender})]);
assert.equal(nonce,pending,'Pending transaction must resolve first');
const executor=base.contracts.SwapExecutor,coreCode=await client.getCode({address:executor});assert.equal(keccak256(coreCode),base.deployments.SwapExecutor.runtimeHash);
const fixture=await geniusFixture(executor,{sender,nonce:BigInt(nonce)});
const report={chainId:56,executor,executorRuntimeHash:keccak256(coreCode),deployer:sender,sourceHash:fixture.artifacts.GeniusCurveAdapter.sourceHash,
  measuredAt:new Date().toISOString(),gasPriceWei:price.toString(),gasPriceCapWei:(price*2n).toString(),rows:[]};
for(const row of fixture.rows) {
  assert(!await client.getCode({address:row.address}),'Target already occupied');
  const gas=await client.estimateGas({account:sender,data:row.data}),limit=(gas*120n+99n)/100n;
  const {data,...publicRow}=row;
  report.rows.push({...publicRow,valueWei:'0',estimatedGas:gas.toString(),gasLimit:limit.toString()});
}
report.estimatedWei=report.rows.reduce((s,r)=>s+BigInt(r.estimatedGas)*price,0n).toString();
report.maximumWei=report.rows.reduce((s,r)=>s+BigInt(r.gasLimit)*price*2n,0n).toString();
report.balanceWei=balance.toString();report.status=balance>=BigInt(report.maximumWei)?'ready-for-review':'needs-funding';
report.previewHash=keccak256(toHex(json(report)));
await fs.mkdir('.tmp/genius',{recursive:true});await fs.writeFile('.tmp/genius/deployment-preview-v2.json',json(report));console.log(json(report));
