// Read-only preview: no signing or broadcast. PRIVATE_KEY is consumed only by the process.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createPublicClient, getContractAddress, http, keccak256, toHex } from 'viem';
import { compileBsc } from './compile.mjs';
import { DEPLOYMENT } from './deployment.mjs';
import { deploymentAccount } from '../../shared/production-router.mjs';
import { BSC_MARKET_DEPLOYMENT, BSC_AGGREGATOR_DEPLOYMENT } from '../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc.ts';

const json = value => JSON.stringify(value, (_key, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const output = new URL('../../../../.tmp/bsc-swap/', import.meta.url);

export async function compileFlapReader() {
  const { artifacts } = await compileBsc({ transformInput(input) {
    input.settings.outputSelection = { 'shared/market-lens/readers/FlapReader.sol': {
      FlapReader: ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'storageLayout'],
    } };
    return input;
  } });
  return artifacts.FlapReader;
}

async function main() {
  const base = JSON.parse(await fs.readFile(new URL('../deployments/bsc-production-v1.json', import.meta.url), 'utf8'));
  assert.equal(base.status, 'complete');
  const artifact = await compileFlapReader();
  const deployer = deploymentAccount('PRIVATE_KEY').address;
  assert.equal(deployer, base.auxiliaryDeployer, 'Auxiliary deployment wallet changed');
  const currentReader = BSC_MARKET_DEPLOYMENT.contracts.FlapReader;
  assert.equal(currentReader, base.contracts.FlapReader, 'Reader deployment changed; review the current manifest');
  const executor = BSC_AGGREGATOR_DEPLOYMENT.contracts.SwapExecutor;
  assert.equal(executor, base.contracts.SwapExecutor);
  assert.equal(BSC_MARKET_DEPLOYMENT.executor, executor);
  const client = createPublicClient({ transport: http(DEPLOYMENT.rpc, { retryCount: 0, timeout: 30000 }) });
  assert.equal(await client.getChainId(), 56);
  const [nonce, pending, gasPrice, balance, executorCode, readerCode] = await Promise.all([
    client.getTransactionCount({ address: deployer }), client.getTransactionCount({ address: deployer, blockTag: 'pending' }),
    client.getGasPrice(), client.getBalance({ address: deployer }),
    client.getCode({ address: executor }), client.getCode({ address: currentReader }),
  ]);
  assert.equal(nonce, pending, 'Pending transaction must resolve first');
  assert(executorCode && readerCode, 'Current deployment code missing');
  assert.equal(keccak256(executorCode), base.deployments.SwapExecutor.runtimeHash, 'Executor runtime changed');
  assert.equal(keccak256(readerCode), base.deployments.FlapReader.runtimeHash, 'Current Reader runtime changed');
  const address = getContractAddress({ from: deployer, nonce: BigInt(nonce) });
  const [code, targetNonce] = await Promise.all([client.getCode({ address }), client.getTransactionCount({ address })]);
  assert((!code || code === '0x') && targetNonce === 0, 'Deployment target is occupied');
  const estimatedGas = await client.estimateGas({ account: deployer, data: artifact.bytecode, value: 0n });
  const gasLimit = (estimatedGas * 120n + 99n) / 100n, gasPriceCap = gasPrice * 2n;
  const maximumWei = gasLimit * gasPriceCap;
  const report = {
    chainId: 56, measuredAt: new Date().toISOString(), status: balance >= maximumWei ? 'ready-for-review' : 'needs-funding',
    executor, executorRuntimeHash: keccak256(executorCode), currentReader, currentReaderRuntimeHash: keccak256(readerCode),
    marketRevision: BSC_MARKET_DEPLOYMENT.revision, sourceHash: artifact.sourceHash,
    compiler: artifact.compiler, runtimeBytes: artifact.runtimeBytes,
    rows: [{ name: 'FlapReader', address, deployer, nonce, constructorArgs: [], valueWei: '0',
      creationHash: keccak256(artifact.bytecode), runtimeHash: keccak256(artifact.runtime), estimatedGas, gasLimit }],
    gasPriceWei: gasPrice, gasPriceCapWei: gasPriceCap, estimatedWei: estimatedGas * gasPrice,
    maximumWei, funded: balance >= maximumWei,
    revision: `bsc-flap-reader-${artifact.sourceHash.slice(0, 12)}`,
  };
  const preview = { ...report, previewHash: keccak256(toHex(json(report))) };
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(new URL('FlapReader-v3-graduation.json', output), json(artifact));
  await fs.writeFile(new URL('flap-reader-preview.json', output), json(preview));
  console.log(json(preview));
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message : 'FLAP_READER_PREVIEW_FAILED');
  process.exitCode = 1;
});
