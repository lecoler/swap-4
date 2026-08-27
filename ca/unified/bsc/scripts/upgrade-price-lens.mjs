import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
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
const DEPLOYMENT_FILE = path.join(ROOT, 'deployments', 'bsc-mainnet.json');
const RPC_URL = 'https://bsc-dataseed.binance.org';
const GAS_PRICE_CAP = 100_000_000n;
const GAS_LIMIT_CAP = 8_000_000n;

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
  const previous = getAddress(deployment.contracts.TokenPriceLensV1.predictedAddress);
  const gasPrice = await client.getGasPrice();
  assert(gasPrice <= GAS_PRICE_CAP, `Fresh gas price ${gasPrice} exceeds cap ${GAS_PRICE_CAP}`);
  const nonce = await client.getTransactionCount({ address: account.address, blockTag: 'pending' });
  const artifact = (await compileHelpers({ ownerAddress: account.address })).TokenPriceLensV1;
  const predictedAddress = getAddress(getContractAddress({ from: account.address, nonce: BigInt(nonce) }));
  const estimate = await client.estimateGas({ account: account.address, data: artifact.creation });
  const gas = estimate * 120n / 100n;
  assert(gas <= GAS_LIMIT_CAP, `Buffered deployment gas ${gas} exceeds ${GAS_LIMIT_CAP}`);
  const preview = {
    schemaVersion: 1,
    action: 'replace-bsc-unified-token-price-lens',
    chainId,
    from: getAddress(account.address),
    rpcUrl: RPC_URL,
    gasPrice,
    gasPriceCap: GAS_PRICE_CAP,
    previousTokenPriceLens: previous,
    replacement: {
      nonce,
      predictedAddress,
      creationBytes: artifact.creationBytes,
      runtimeBytes: artifact.runtimeBytes,
      creationHash: artifact.creationHash,
      runtimeHash: artifact.runtimeHash,
      estimatedGas: estimate,
      bufferedGas: gas,
      maxGasCostWei: gas * gasPrice,
    },
  };
  const confirmationHash = `0x${createHash('sha256').update(stable(preview)).digest('hex')}`;
  return { account, client, artifact, deployment, preview: { ...preview, confirmationHash } };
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
  assert(suppliedConfirmation === built.preview.confirmationHash, 'Fresh price lens replacement confirmation hash mismatch');
  const wallet = createWalletClient({
    account: built.account,
    chain: bsc,
    transport: http(RPC_URL, { timeout: 60_000, retryCount: 0 }),
  });
  const hash = await wallet.sendTransaction({
    account: built.account,
    chain: bsc,
    data: built.artifact.creation,
    nonce: built.preview.replacement.nonce,
    gas: built.preview.replacement.bufferedGas,
    gasPrice: built.preview.gasPrice,
  });
  const receipt = await built.client.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 180_000 });
  assert(receipt.status === 'success', `Price lens replacement deployment reverted: ${hash}`);
  assert(
    receipt.contractAddress && getAddress(receipt.contractAddress) === built.preview.replacement.predictedAddress,
    'Price lens replacement address mismatch',
  );
  const runtime = await built.client.getCode({ address: built.preview.replacement.predictedAddress });
  assert(runtime && keccak256(runtime) === built.preview.replacement.runtimeHash, 'Price lens replacement runtime hash mismatch');

  const previousRecord = built.deployment.contracts.TokenPriceLensV1;
  built.deployment.contracts.TokenPriceLensV1 = {
    name: 'TokenPriceLensV1',
    ...built.preview.replacement,
    transactionHash: hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed,
    effectiveGasPrice: receipt.effectiveGasPrice,
    status: receipt.status,
  };
  built.deployment.tokenPriceLensReplacements = [
    ...(built.deployment.tokenPriceLensReplacements ?? []),
    {
      previous: previousRecord,
      replacementAddress: built.preview.replacement.predictedAddress,
      reason: 'Pancake V3 slot0 feeProtocol uint32 decoding and low-impact quote fallback',
      transactionHash: hash,
    },
  ];
  await writeFile(DEPLOYMENT_FILE, `${JSON.stringify(built.deployment, bigintJson, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({
    ok: true,
    broadcast: true,
    previousTokenPriceLens: built.preview.previousTokenPriceLens,
    replacement: built.deployment.contracts.TokenPriceLensV1,
  }, bigintJson, 2)}\n`);
}

main().catch((error) => {
  console.error('[upgrade-bsc-unified-token-price-lens] failed');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
