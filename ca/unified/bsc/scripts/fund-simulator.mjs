import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPublicClient, createWalletClient, getAddress, http, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bsc } from 'viem/chains';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECORD_PATH = path.join(ROOT, 'deployments', 'bsc-mainnet.json');
const RPC_URL = 'https://bsc-dataseed.binance.org';
const VALUE = 1_000_000_000_000_000n;
const GAS_PRICE_CAP = 100_000_000n;

function assert(condition, message) { if (!condition) throw new Error(message); }
function bigintJson(_key, value) { return typeof value === 'bigint' ? value.toString() : value; }
function stable(value) { return JSON.stringify(value, bigintJson); }

async function buildPreview() {
  const secret = process.env.PRIVATE_KEY;
  assert(typeof secret === 'string' && /^0x[0-9a-fA-F]{64}$/.test(secret), 'PRIVATE_KEY is missing or malformed');
  const account = privateKeyToAccount(secret);
  const record = JSON.parse(await readFile(RECORD_PATH, 'utf8'));
  assert(record.chainId === 56 && !record.simulatorFunding, 'Deployment record is not ready for one-time funding');
  const simulator = getAddress(record.contracts?.UnifiedTaxSimulatorV1?.predictedAddress);
  const client = createPublicClient({ chain: bsc, transport: http(RPC_URL, { timeout: 60_000, retryCount: 1 }) });
  assert(await client.getChainId() === 56, 'Unexpected chain id');
  const runtime = await client.getCode({ address: simulator });
  assert(runtime && keccak256(runtime) === record.contracts.UnifiedTaxSimulatorV1.runtimeHash, 'Simulator runtime mismatch');
  const currentSimulatorBalance = await client.getBalance({ address: simulator });
  assert(currentSimulatorBalance === 0n, `Simulator must be unfunded, current=${currentSimulatorBalance}`);
  const gasPrice = await client.getGasPrice();
  assert(gasPrice <= GAS_PRICE_CAP, `Fresh gas price ${gasPrice} exceeds cap ${GAS_PRICE_CAP}`);
  const nonce = await client.getTransactionCount({ address: account.address, blockTag: 'pending' });
  const estimate = await client.estimateGas({ account: account.address, to: simulator, value: VALUE, data: '0x' });
  const gas = estimate * 120n / 100n;
  const preview = {
    schemaVersion: 1,
    action: 'fund-bsc-unified-tax-simulator',
    chainId: 56,
    from: getAddress(account.address),
    to: simulator,
    valueWei: VALUE,
    data: '0x',
    nonce,
    gasPrice,
    estimatedGas: estimate,
    bufferedGas: gas,
    maxGasCostWei: gas * gasPrice,
  };
  return { account, client, record, preview: { ...preview, confirmationHash: `0x${createHash('sha256').update(stable(preview)).digest('hex')}` } };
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
  assert(suppliedConfirmation === built.preview.confirmationHash, 'Fresh funding confirmation hash mismatch');
  const wallet = createWalletClient({ account: built.account, chain: bsc, transport: http(RPC_URL, { timeout: 60_000, retryCount: 0 }) });
  const hash = await wallet.sendTransaction({
    account: built.account,
    chain: bsc,
    to: built.preview.to,
    value: VALUE,
    data: '0x',
    nonce: built.preview.nonce,
    gas: built.preview.bufferedGas,
    gasPrice: built.preview.gasPrice,
  });
  const receipt = await built.client.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 180_000 });
  assert(receipt.status === 'success', `Funding reverted: ${hash}`);
  const finalBalance = await built.client.getBalance({ address: built.preview.to });
  assert(finalBalance === VALUE, `Simulator funded balance mismatch: ${finalBalance}`);
  built.record.simulatorFunding = {
    transactionHash: hash,
    blockNumber: receipt.blockNumber.toString(),
    valueWei: VALUE.toString(),
    gasUsed: receipt.gasUsed.toString(),
    effectiveGasPrice: receipt.effectiveGasPrice.toString(),
  };
  await writeFile(RECORD_PATH, `${JSON.stringify(built.record, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ ok: true, broadcast: true, simulator: built.preview.to, transactionHash: hash }, null, 2)}\n`);
}

main().catch((error) => {
  console.error('[fund-bsc-unified-simulator] failed');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
