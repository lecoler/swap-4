// Single-adapter deployment. Reuse the reviewed preview and shared transaction journal.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createAddressFromString, bytesToHex, hexToBytes } from '@ethereumjs/util';
import { createPublicClient, createWalletClient, encodeDeployData, getContractAddress, http, keccak256 } from 'viem';
import { bsc } from 'viem/chains';
import { compileBsc } from './compile.mjs';
import { localVM } from '../../robinhood/test/vm.mjs';
import { deploymentAccount } from '../../shared/production-router.mjs';
import { executeRow, verifyRecord } from '../../shared/deploy.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';

async function main() {
  const args = process.argv.slice(2), execute = args.includes('--execute'), verify = args.includes('--verify');
  assert(execute !== verify, 'Choose --execute or --verify');
  const option = (name) => { const i = args.indexOf(name); assert(i >= 0 && args[i + 1], `Missing ${name}`); return args[i + 1]; };
  const previewFile = path.resolve(option('--preview')), manifestName = option('--manifest');
  assert(/^bsc-pancake-v2-v\d+\.json$/.test(manifestName), 'Invalid adapter manifest name');
  const preview = JSON.parse(await fs.readFile(previewFile, 'utf8'));
  assert.equal(keccak256(Buffer.from(json(preview))), option('--preview-hash'), 'Reviewed preview changed');
  assert.equal(preview.chainId, 56); assert.equal(preview.status, 'ready-for-review');
  assert.equal(preview.contract, 'PancakeV2Adapter'); assert.equal(preview.valueWei, '0');
  assert.equal(getContractAddress({ from: preview.deployer, nonce: BigInt(preview.nonce) }), preview.address);
  const { artifacts } = await compileBsc({ transformInput(input) {
    input.settings.outputSelection = { '*': Object.fromEntries(['PancakeV2Adapter', 'SwapExecutor', 'FixedRouteQuoter'].map(name => [name,
      ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'storageLayout']])) };
    return input;
  } });
  const artifact = artifacts.PancakeV2Adapter, [executor, factory] = preview.constructorArgs;
  assert.equal(artifact.sourceHash, preview.sourceHash, 'Reviewed source changed');
  const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: preview.constructorArgs });
  assert.equal(keccak256(data), preview.creationHash, 'Reviewed bytecode changed');
  const vm = await localVM({ PancakeV2Adapter: artifact }, { sender: preview.deployer, nonce: BigInt(preview.nonce), chainId: 56 });
  await vm.vm.stateManager.putCode(createAddressFromString(factory), hexToBytes('0x00'));
  const local = await vm.deploy('PancakeV2Adapter', preview.constructorArgs);
  assert.equal(local.address, preview.address);
  const runtimeHash = keccak256(bytesToHex(await vm.vm.stateManager.getCode(createAddressFromString(local.address))));
  const transport = http('https://bsc-dataseed.bnbchain.org', { retryCount: 0, timeout: 30000 });
  const client = createPublicClient({ chain: bsc, transport });
  assert.equal(await client.getChainId(), 56);
  const base = JSON.parse(await fs.readFile(new URL('../deployments/bsc-production-v1.json', import.meta.url), 'utf8'));
  assert.equal(executor, base.contracts.SwapExecutor);
  assert.equal(keccak256(await client.getCode({ address: executor })), base.deployments.SwapExecutor.runtimeHash, 'Executor changed');
  const file = new URL('../deployments/' + manifestName, import.meta.url);
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (manifest) assert.deepEqual(manifest.preview, preview, 'Earlier deployment requires recovery');
  manifest ??= { chainId: 56, status: 'deploying', executor, factory, revision: 'bsc-pancake-v2-' + preview.sourceHash.slice(0, 12),
    preview, contracts: { PancakeV2Adapter: preview.address }, deployments: {} };
  const write = async () => {
    await fs.writeFile(new URL(file.href + '.tmp'), json(manifest));
    await fs.rename(new URL(file.href + '.tmp'), file);
  };
  const persist = async record => { manifest.deployments[record.name] = record; await write(); };
  const row = { name: 'PancakeV2Adapter', address: preview.address, deployer: preview.deployer, nonce: Number(preview.nonce),
    constructorArgs: preview.constructorArgs, creationHash: preview.creationHash, runtimeHash, valueWei: '0',
    estimatedGas: preview.estimatedGas, gasLimit: preview.gasLimit };
  let record = manifest.deployments.PancakeV2Adapter;
  if (record) {
    for (const [key, value] of Object.entries(row)) assert.equal(json(record[key]), json(value));
    record = await verifyRecord(client, record);
  } else {
    assert(execute, 'Deployment record missing');
    const signer = deploymentAccount('PRIVATE_KEY');
    assert.equal(signer.address, preview.deployer);
    assert(!await client.getCode({ address: preview.address }), 'Target occupied');
    assert.equal(await client.getTransactionCount({ address: preview.address }), 0, 'Target nonce occupied');
    assert.equal((await client.readContract({ address: preview.currentAdapter, abi: artifact.abi, functionName: 'factory' })).toLowerCase(), factory.toLowerCase());
    const cap = BigInt(preview.gasPriceCapWei), budget = BigInt(preview.gasLimit) * cap;
    assert(await client.getBalance({ address: signer.address }) >= budget, 'Insufficient deployment balance');
    const wallet = createWalletClient({ chain: bsc, transport });
    record = await executeRow({ client, signer, row, data, gasPriceCap: cap, persist, chainId: 56,
      broadcast: signed => wallet.sendRawTransaction({ serializedTransaction: signed }) });
  }
  await persist(record);
  for (const [functionName, expected] of Object.entries({ executor, factory, chainId: 56 }))
    assert.equal(String(await client.readContract({ address: preview.address, abi: artifact.abi, functionName })).toLowerCase(), String(expected).toLowerCase());
  manifest.status = 'complete'; manifest.verifiedAt = new Date().toISOString();
  await write();
  console.log(json({ status: manifest.status, address: preview.address, transactionHash: record.transactionHash, executor, factory,
    paidWei: String(BigInt(record.gasUsed) * BigInt(record.effectiveGasPrice)), revision: manifest.revision }));
}
main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message : 'PANCAKE_V2_DEPLOYMENT_CHECK_FAILED');
  process.exitCode = 1;
});
