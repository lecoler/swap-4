import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  getAddress,
  getContractAddress,
  http,
  keccak256,
  parseAbi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bsc } from 'viem/chains';

import { compileHelpers } from './compile-helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPLOYMENT_FILE = path.join(ROOT, 'deployments', 'bsc-mainnet.json');
const RPC_URL = 'https://bsc-dataseed.binance.org';
const GAS_PRICE_CAP = 100_000_000n;
const GAS_LIMIT_CAP = 8_000_000n;
const FUNDING_WEI = 1_000_000_000_000_000n;
const RESCUE_ABI = parseAbi(['function owner() view returns (address)', 'function rescueNative(address payable,uint256)']);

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
  const deployment = JSON.parse(await readFile(DEPLOYMENT_FILE, 'utf8'));
  const previous = getAddress(deployment.contracts.UnifiedTaxSimulatorV1.predictedAddress);
  const owner = await client.readContract({ address: previous, abi: RESCUE_ABI, functionName: 'owner' });
  assert(getAddress(owner) === getAddress(account.address), 'Previous simulator owner mismatch');
  const previousBalance = await client.getBalance({ address: previous });
  assert(previousBalance === FUNDING_WEI, `Previous simulator funding must equal ${FUNDING_WEI}`);
  const gasPrice = await client.getGasPrice();
  assert(gasPrice <= GAS_PRICE_CAP, `Fresh gas price ${gasPrice} exceeds cap ${GAS_PRICE_CAP}`);
  const nonce = await client.getTransactionCount({ address: account.address, blockTag: 'pending' });
  const artifacts = await compileHelpers({ ownerAddress: account.address });
  const artifact = artifacts.UnifiedTaxSimulatorV1;
  const predictedAddress = getAddress(getContractAddress({ from: account.address, nonce: BigInt(nonce) }));
  const deploymentEstimate = await client.estimateGas({ account: account.address, data: artifact.creation });
  const deploymentGas = deploymentEstimate * 120n / 100n;
  assert(deploymentGas <= GAS_LIMIT_CAP, `Buffered deployment gas ${deploymentGas} exceeds ${GAS_LIMIT_CAP}`);
  const rescueData = encodeFunctionData({ abi: RESCUE_ABI, functionName: 'rescueNative', args: [predictedAddress, FUNDING_WEI] });
  const rescueEstimate = await client.estimateGas({ account: account.address, to: previous, data: rescueData });
  const rescueGas = rescueEstimate * 120n / 100n;
  const preview = {
    schemaVersion: 1,
    action: 'replace-bsc-unified-tax-simulator-and-move-funding',
    chainId,
    from: getAddress(account.address),
    rpcUrl: RPC_URL,
    gasPrice,
    gasPriceCap: GAS_PRICE_CAP,
    previousSimulator: previous,
    previousBalanceWei: previousBalance,
    replacement: {
      nonce,
      predictedAddress,
      creationBytes: artifact.creationBytes,
      runtimeBytes: artifact.runtimeBytes,
      creationHash: artifact.creationHash,
      runtimeHash: artifact.runtimeHash,
      estimatedGas: deploymentEstimate,
      bufferedGas: deploymentGas,
    },
    fundingMove: {
      nonce: nonce + 1,
      fromContract: previous,
      toContract: predictedAddress,
      amountWei: FUNDING_WEI,
      estimatedGas: rescueEstimate,
      bufferedGas: rescueGas,
    },
  };
  const confirmationHash = `0x${createHash('sha256').update(stable(preview)).digest('hex')}`;
  return { account, client, artifact, deployment, rescueData, preview: { ...preview, confirmationHash } };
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
  assert(suppliedConfirmation === built.preview.confirmationHash, 'Fresh simulator replacement confirmation hash mismatch');
  const wallet = createWalletClient({ account: built.account, chain: bsc, transport: http(RPC_URL, { timeout: 60_000, retryCount: 0 }) });
  const deployHash = await wallet.sendTransaction({
    account: built.account,
    chain: bsc,
    data: built.artifact.creation,
    nonce: built.preview.replacement.nonce,
    gas: built.preview.replacement.bufferedGas,
    gasPrice: built.preview.gasPrice,
  });
  const deployReceipt = await built.client.waitForTransactionReceipt({ hash: deployHash, confirmations: 2, timeout: 180_000 });
  assert(deployReceipt.status === 'success', `Replacement deployment reverted: ${deployHash}`);
  assert(deployReceipt.contractAddress && getAddress(deployReceipt.contractAddress) === built.preview.replacement.predictedAddress, 'Replacement address mismatch');
  const runtime = await built.client.getCode({ address: built.preview.replacement.predictedAddress });
  assert(runtime && keccak256(runtime) === built.preview.replacement.runtimeHash, 'Replacement runtime hash mismatch');

  const rescueHash = await wallet.sendTransaction({
    account: built.account,
    chain: bsc,
    to: built.preview.previousSimulator,
    data: built.rescueData,
    nonce: built.preview.fundingMove.nonce,
    gas: built.preview.fundingMove.bufferedGas,
    gasPrice: built.preview.gasPrice,
  });
  const rescueReceipt = await built.client.waitForTransactionReceipt({ hash: rescueHash, confirmations: 2, timeout: 180_000 });
  assert(rescueReceipt.status === 'success', `Funding move reverted: ${rescueHash}`);
  const [previousBalance, replacementBalance] = await Promise.all([
    built.client.getBalance({ address: built.preview.previousSimulator }),
    built.client.getBalance({ address: built.preview.replacement.predictedAddress }),
  ]);
  assert(previousBalance === 0n, 'Previous simulator balance was not emptied');
  assert(replacementBalance === FUNDING_WEI, 'Replacement simulator funding mismatch');

  const previousRecord = built.deployment.contracts.UnifiedTaxSimulatorV1;
  built.deployment.contracts.UnifiedTaxSimulatorV1 = {
    name: 'UnifiedTaxSimulatorV1',
    ...built.preview.replacement,
    transactionHash: deployHash,
    blockNumber: deployReceipt.blockNumber,
    gasUsed: deployReceipt.gasUsed,
    effectiveGasPrice: deployReceipt.effectiveGasPrice,
    status: deployReceipt.status,
  };
  built.deployment.simulatorFunding = {
    amountWei: FUNDING_WEI,
    transactionHash: rescueHash,
    blockNumber: rescueReceipt.blockNumber,
    gasUsed: rescueReceipt.gasUsed,
    effectiveGasPrice: rescueReceipt.effectiveGasPrice,
    status: rescueReceipt.status,
    source: built.preview.previousSimulator,
  };
  built.deployment.simulatorReplacements ??= [];
  built.deployment.simulatorReplacements.push({
    previous: previousRecord,
    replacementAddress: built.preview.replacement.predictedAddress,
    reason: 'native-input funding uses direct WBNB wrapping',
    fundingMoveTransactionHash: rescueHash,
  });
  await writeFile(DEPLOYMENT_FILE, `${JSON.stringify(built.deployment, bigintJson, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({
    ok: true,
    broadcast: true,
    replacementAddress: built.preview.replacement.predictedAddress,
    deploymentTransactionHash: deployHash,
    fundingMoveTransactionHash: rescueHash,
  }, bigintJson, 2)}\n`);
}

main().catch((error) => {
  console.error('[upgrade-bsc-unified-tax-simulator] failed');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
