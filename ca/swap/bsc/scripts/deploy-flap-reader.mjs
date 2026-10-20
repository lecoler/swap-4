import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, createWalletClient, encodeAbiParameters, getContractAddress, http, keccak256, parseAbiParameters, toHex } from 'viem';
import { bsc } from 'viem/chains';
import { compileFlapReader } from './preview-flap-reader.mjs';
import { CHAIN, DEPLOYMENT } from './deployment.mjs';
import { deploymentAccount } from '../../shared/production-router.mjs';
import { executeRow, verifyRecord } from '../../shared/deploy.mjs';
import { BSC_MARKET_DEPLOYMENT as current, BSC_AGGREGATOR_DEPLOYMENT as core } from '../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc.ts';

const file = new URL('../deployments/bsc-flap-reader-v2.json', import.meta.url);
const frontend = new URL('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc.ts', import.meta.url);
const json = value => JSON.stringify(value, (_key, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const persist = async value => {
  await fs.writeFile(new URL(file.href + '.tmp'), json(value));
  await fs.rename(new URL(file.href + '.tmp'), file);
};

async function main() {
  const execute = process.argv.includes('--execute'), verify = process.argv.includes('--verify');
  assert(execute !== verify, 'Choose --execute or --verify');
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const saved = manifest?.preview ?? JSON.parse(await fs.readFile(new URL('../../../../.tmp/bsc-swap/flap-reader-preview.json', import.meta.url), 'utf8'));
  const { previewHash, ...payload } = saved;
  assert.equal(keccak256(toHex(json(payload))), previewHash, 'Preview changed');
  assert.equal(saved.status, 'ready-for-review'); assert.equal(saved.chainId, 56);
  if (execute) assert.equal(process.argv[process.argv.indexOf('--preview-hash') + 1], previewHash, 'Reviewed preview hash required');
  assert.equal(saved.rows.length, 1);
  const row = saved.rows[0];
  assert.equal(row.name, 'FlapReader'); assert.equal(row.valueWei, '0'); assert.deepEqual(row.constructorArgs, []);
  assert.equal(getContractAddress({ from: row.deployer, nonce: BigInt(row.nonce) }), row.address);
  const artifact = await compileFlapReader();
  assert.equal(artifact.sourceHash, saved.sourceHash, 'Reviewed source changed');
  assert.equal(keccak256(artifact.bytecode), row.creationHash, 'Reviewed creation code changed');
  assert.equal(keccak256(artifact.runtime), row.runtimeHash, 'Reviewed runtime changed');
  assert.equal(core.contracts.SwapExecutor, saved.executor); assert.equal(current.executor, saved.executor);
  assert([saved.currentReader, row.address].includes(current.contracts.FlapReader), 'Unrelated Reader configuration');
  const revision = saved.marketRevision + ':' + saved.revision;
  assert([saved.marketRevision, revision].includes(current.revision), 'Unrelated market revision');
  const transport = http(DEPLOYMENT.rpc, { retryCount: 0, timeout: 30000 });
  const client = createPublicClient({ chain: bsc, transport });
  assert.equal(await client.getChainId(), 56);
  const [executorCode, oldReaderCode] = await Promise.all([
    client.getCode({ address: saved.executor }), client.getCode({ address: saved.currentReader }),
  ]);
  assert(executorCode && oldReaderCode);
  assert.equal(keccak256(executorCode), saved.executorRuntimeHash, 'Executor runtime changed');
  assert.equal(keccak256(oldReaderCode), saved.currentReaderRuntimeHash, 'Old Reader runtime changed');
  manifest ??= { chainId: 56, status: 'deploying', executor: saved.executor, revision: saved.revision, preview: saved,
    contracts: { FlapReader: row.address }, deployments: {} };
  const saveRow = async deployment => { manifest.deployments.FlapReader = deployment; await persist(manifest); };
  if (manifest.deployments.FlapReader) {
    for (const [key, value] of Object.entries(row)) assert.equal(json(manifest.deployments.FlapReader[key]), json(value), 'Deployment journal differs from preview');
    // An unknown broadcast must be resolved by this recorded hash; never sign a replacement.
    await saveRow(await verifyRecord(client, manifest.deployments.FlapReader));
  } else {
    assert(execute, 'Reader not deployed');
    const signer = deploymentAccount('PRIVATE_KEY'); assert.equal(signer.address, row.deployer);
    const [code, nonce, balance] = await Promise.all([client.getCode({ address: row.address }),
      client.getTransactionCount({ address: row.address }), client.getBalance({ address: row.deployer })]);
    assert((!code || code === '0x') && nonce === 0, 'Target occupied');
    assert(balance >= BigInt(saved.maximumWei), 'Insufficient deployment balance');
    const wallet = createWalletClient({ account: signer, chain: bsc, transport });
    await executeRow({ client, signer, broadcast: signed => wallet.sendRawTransaction({ serializedTransaction: signed }),
      row, data: artifact.bytecode, gasPriceCap: BigInt(saved.gasPriceCapWei), persist: saveRow, chainId: 56 });
  }
  // Live protocol check before enabling the verified deployment.
  const token = '0xbab528425edb1e0e36d3719bc3307d9c8cce8888';
  const source = { reader: row.address, version: 1, registry: CHAIN.flap,
    config: encodeAbiParameters(parseAbiParameters('(uint8,address,address,address)'), [[8, CHAIN.pancakeFactory2, CHAIN.weth, CHAIN.pancakeFactory3]]) };
  const result = await client.readContract({ address: row.address, abi: artifact.abi, functionName: 'probe', args: [token, source] });
  assert.equal(result.readStatus, 1); assert.equal(result.launchStage, 3); assert.equal(result.executionProtocol, 2);
  assert.equal(result.pool.pool.toLowerCase(), '0x0459f493ae6ce91953012097ce24f7c851a697c9');
  assert.equal(result.pool.factory.toLowerCase(), CHAIN.pancakeFactory3); assert.equal(result.pool.key.fee, 2500);
  manifest.validation = { token, pool: result.pool.pool, protocol: result.executionProtocol, fee: result.pool.key.fee };
  manifest.status = 'complete'; manifest.verifiedAt = new Date().toISOString(); await persist(manifest);
  let text = await fs.readFile(frontend, 'utf8');
  assert.equal(text.split(JSON.stringify(current.contracts.FlapReader)).length - 1, 1);
  assert.equal(text.split(JSON.stringify(current.revision)).length - 1, 1);
  text = text.replace(JSON.stringify(current.contracts.FlapReader), JSON.stringify(row.address))
    .replace(JSON.stringify(current.revision), JSON.stringify(revision))
    .replace(/^\/\/ Generated[^\n]*/, '// Generated from verified BSC core, bsc-pancake-v2-v2.json and bsc-flap-reader-v2.json deployment records.');
  await fs.writeFile(new URL(frontend.href + '.tmp'), text); await fs.rename(new URL(frontend.href + '.tmp'), frontend);
  console.log(json({ status: manifest.status, address: row.address, transactionHash: manifest.deployments.FlapReader.transactionHash,
    gasUsed: manifest.deployments.FlapReader.gasUsed, gasPriceWei: manifest.deployments.FlapReader.effectiveGasPrice,
    marketRevision: revision, executor: saved.executor }));
}
main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message : 'FLAP_READER_DEPLOYMENT_CHECK_FAILED');
  process.exitCode = 1;
});
