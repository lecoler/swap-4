import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  createWalletClient,
  getAddress,
  getContractAddress,
  http,
  keccak256,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bsc } from 'viem/chains';

import { compileHelpers } from './compile-helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RPC_URL = 'https://bsc-dataseed.binance.org';
const GAS_PRICE_CAP = 100_000_000n;
const GAS_LIMIT_CAP = 8_000_000n;
const ORDER = ['PoolClassifierV1', 'TokenPriceLensV1', 'UnifiedTaxSimulatorV1'];

function assert(condition, message) { if (!condition) throw new Error(message); }
function bigintJson(_key, value) { return typeof value === 'bigint' ? value.toString() : value; }
function stable(value) { return JSON.stringify(value, bigintJson); }

async function buildPreview() {
  const secret = process.env.PRIVATE_KEY;
  assert(typeof secret === 'string' && /^0x[0-9a-fA-F]{64}$/.test(secret), 'PRIVATE_KEY is missing or malformed');
  const account = privateKeyToAccount(secret);
  const client = createPublicClient({ chain: bsc, transport: http(RPC_URL, { timeout: 60_000, retryCount: 1 }) });
  const chainId = await client.getChainId();
  assert(chainId === 56, `Unexpected chain id ${chainId}`);
  const gasPrice = await client.getGasPrice();
  assert(gasPrice <= GAS_PRICE_CAP, `Fresh gas price ${gasPrice} exceeds cap ${GAS_PRICE_CAP}`);
  const nonce = await client.getTransactionCount({ address: account.address, blockTag: 'pending' });
  const artifacts = await compileHelpers({ ownerAddress: account.address });
  const deployments = [];
  for (const [index, name] of ORDER.entries()) {
    const artifact = artifacts[name];
    const predictedAddress = getAddress(getContractAddress({ from: account.address, nonce: BigInt(nonce + index) }));
    const estimate = await client.estimateGas({ account: account.address, data: artifact.creation });
    const gas = estimate * 120n / 100n;
    assert(gas <= GAS_LIMIT_CAP, `${name} buffered deployment gas ${gas} exceeds ${GAS_LIMIT_CAP}`);
    deployments.push({
      name,
      nonce: nonce + index,
      predictedAddress,
      creationBytes: artifact.creationBytes,
      runtimeBytes: artifact.runtimeBytes,
      creationHash: artifact.creationHash,
      runtimeHash: artifact.runtimeHash,
      estimatedGas: estimate,
      bufferedGas: gas,
      maxGasCostWei: gas * gasPrice,
    });
  }
  const preview = {
    schemaVersion: 1,
    action: 'deploy-bsc-unified-helpers',
    chainId,
    from: getAddress(account.address),
    rpcUrl: RPC_URL,
    gasPrice,
    gasPriceCap: GAS_PRICE_CAP,
    deployments,
  };
  const confirmationHash = `0x${createHash('sha256').update(stable(preview)).digest('hex')}`;
  return { account, client, artifacts, preview: { ...preview, confirmationHash } };
}

async function main() {
  const execute = process.argv.includes('--execute');
  const confirmIndex = process.argv.indexOf('--confirm');
  const suppliedConfirmation = confirmIndex >= 0 ? process.argv[confirmIndex + 1] : undefined;
  const built = await buildPreview();
  if (!execute) {
    process.stdout.write(`${JSON.stringify({ ...built.preview, broadcast: false }, bigintJson, 2)}\n`);
    return;
  }
  assert(suppliedConfirmation === built.preview.confirmationHash, 'Fresh deployment confirmation hash mismatch');
  const wallet = createWalletClient({ account: built.account, chain: bsc, transport: http(RPC_URL, { timeout: 60_000, retryCount: 0 }) });
  const receipts = [];
  for (const deployment of built.preview.deployments) {
    const artifact = built.artifacts[deployment.name];
    const hash = await wallet.sendTransaction({
      account: built.account,
      chain: bsc,
      data: artifact.creation,
      nonce: deployment.nonce,
      gas: deployment.bufferedGas,
      gasPrice: built.preview.gasPrice,
    });
    const receipt = await built.client.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 180_000 });
    assert(receipt.status === 'success', `${deployment.name} deployment reverted: ${hash}`);
    assert(receipt.contractAddress && getAddress(receipt.contractAddress) === deployment.predictedAddress, `${deployment.name} address mismatch`);
    const runtime = await built.client.getCode({ address: deployment.predictedAddress });
    assert(runtime && keccak256(runtime) === deployment.runtimeHash, `${deployment.name} runtime hash mismatch`);
    receipts.push({
      ...deployment,
      transactionHash: hash,
      blockNumber: receipt.blockNumber,
      gasUsed: receipt.gasUsed,
      effectiveGasPrice: receipt.effectiveGasPrice,
      status: receipt.status,
    });
  }
  const record = {
    schemaVersion: 1,
    chainId: 56,
    deployer: built.preview.from,
    compiler: built.artifacts.PoolClassifierV1.compiler,
    contracts: Object.fromEntries(receipts.map((receipt) => [receipt.name, receipt])),
    simulatorFunding: null,
  };
  const directory = path.join(ROOT, 'deployments');
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'bsc-mainnet.json'), `${JSON.stringify(record, bigintJson, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ ok: true, broadcast: true, record }, bigintJson, 2)}\n`);
}

main().catch((error) => {
  console.error('[deploy-bsc-unified-helpers] failed');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
