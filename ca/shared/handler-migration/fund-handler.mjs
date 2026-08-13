/* global console, process */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  createWalletClient,
  formatEther,
  getAddress,
  http,
  keccak256,
  parseAbi,
  toHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { readHandlerMigration } from './migration-config.mjs';
import {
  assertNetworkFeeWithinCap,
  feePreview,
  handlerMigrationAction,
  requiredPrivateKey,
  sanitizeMigrationError,
  takeChainArgument,
  transactionFeeFields,
} from './runtime.mjs';

const ownerAbi = parseAbi(['function owner() view returns (address)']);

function parseArguments(args) {
  const values = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--execute') {
      values.set('execute', true);
      continue;
    }
    if (
      argument === '--confirm-chain'
        || argument === '--confirm-from'
        || argument === '--confirm-handler'
        || argument === '--confirm-amount'
        || argument === '--confirm-preview'
    ) {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`${argument} requires a value`);
      }
      values.set(argument.slice(2), value);
      index += 1;
      continue;
    }
    throw new Error(`Unsupported funding argument: ${argument}`);
  }
  const execute = values.get('execute') === true;
  const confirmations = {
    chain: values.get('confirm-chain') ?? null,
    from: values.get('confirm-from') ?? null,
    handler: values.get('confirm-handler') ?? null,
    amount: values.get('confirm-amount') ?? null,
    preview: values.get('confirm-preview') ?? null,
  };
  if (execute && Object.values(confirmations).some((value) => value === null)) {
    throw new Error(
      '--execute requires chain, from, handler, amount, and preview confirmations',
    );
  }
  return { execute, confirmations };
}

function assertConfirmations(confirmations, preview, previewHash) {
  if (confirmations.chain !== String(preview.chainId)) {
    throw new Error('--confirm-chain does not match the fresh funding preview');
  }
  if (confirmations.from !== preview.from) {
    throw new Error('--confirm-from does not match the fresh funding preview');
  }
  if (confirmations.handler !== preview.handler) {
    throw new Error('--confirm-handler does not match the fresh funding preview');
  }
  if (confirmations.amount !== preview.amountWei) {
    throw new Error('--confirm-amount does not match the fresh funding preview');
  }
  if (confirmations.preview !== previewHash) {
    throw new Error('--confirm-preview does not match the fresh funding preview');
  }
}

export async function fundHandlerCandidate({
  config,
  env = process.env,
  args = [],
  migration = readHandlerMigration(config),
  publicClient: suppliedPublicClient,
  walletClient: suppliedWalletClient,
} = {}) {
  if (!migration.newHandler) {
    throw new Error(`${config.name} V2 Handler deployment is not recorded`);
  }
  if (
    migration.newHandler.fundingTxHash !== null
      || migration.newHandler.fundedAmountWei !== null
  ) {
    throw new Error(`${config.name} V2 Handler funding is already recorded`);
  }
  const operation = parseArguments(args);
  const account = privateKeyToAccount(requiredPrivateKey(env));
  if (account.address !== migration.newHandler.owner) {
    throw new Error('Funding account does not match the new Handler owner');
  }
  const amount = BigInt(migration.fixedTaxSampleWei);
  const transport = http(config.rpcUrl, {
    batch: false,
    retryCount: 0,
    timeout: 30_000,
    fetchOptions: config.fetchOptions,
  });
  const publicClient = suppliedPublicClient ?? createPublicClient({
    chain: config.chain,
    transport,
  });
  const [chainId, code, owner, handlerBalance, walletBalance, nonce] =
    await Promise.all([
      publicClient.getChainId(),
      publicClient.getBytecode({ address: migration.newHandler.address }),
      publicClient.readContract({
        address: migration.newHandler.address,
        abi: ownerAbi,
        functionName: 'owner',
      }),
      publicClient.getBalance({ address: migration.newHandler.address }),
      publicClient.getBalance({ address: account.address }),
      publicClient.getTransactionCount({
        address: account.address,
        blockTag: 'pending',
      }),
    ]);
  if (chainId !== config.chainId) {
    throw new Error(`RPC chain mismatch: expected ${config.chainId}, received ${chainId}`);
  }
  if (!code || code === '0x' || keccak256(code) !== migration.newHandler.runtimeHash) {
    throw new Error(`New ${config.name} Handler runtime hash mismatch`);
  }
  if (getAddress(owner) !== account.address) {
    throw new Error(`New ${config.name} Handler owner mismatch`);
  }
  if (handlerBalance !== 0n) {
    throw new Error(
      `New ${config.name} Handler must have zero balance before fixed funding; received ${handlerBalance} wei`,
    );
  }
  await assertNetworkFeeWithinCap(publicClient, config);
  const estimatedGas = await publicClient.estimateGas({
    account: account.address,
    to: migration.newHandler.address,
    value: amount,
    data: '0x',
    ...transactionFeeFields(config.fee),
  });
  const bufferedGas = (estimatedGas * 120n + 99n) / 100n;
  if (config.fundingGasLimit && bufferedGas > config.fundingGasLimit) {
    throw new Error(
      `${config.name} buffered funding gas ${bufferedGas} exceeds the fixed limit ${config.fundingGasLimit}`,
    );
  }
  const gasLimit = config.fundingGasLimit ?? bufferedGas;
  const fees = feePreview(config.fee, gasLimit);
  if (walletBalance <= amount + BigInt(fees.maxGasCostWei)) {
    throw new Error('Funding wallet cannot cover amount plus maximum gas');
  }
  const preview = {
    action: handlerMigrationAction(config, 'fund'),
    chainId,
    network: config.name,
    from: account.address,
    handler: migration.newHandler.address,
    amountWei: amount.toString(),
    data: '0x',
    nonce,
    gasLimit: gasLimit.toString(),
    ...fees,
  };
  const previewHash = keccak256(toHex(JSON.stringify(preview)));
  console.log(`Action: fund ${config.name} Handler migration ${migration.migrationId}`);
  console.log(`Network / chain ID: ${config.name} / ${chainId}`);
  console.log(`From: ${account.address}`);
  console.log(`To Handler: ${migration.newHandler.address}`);
  console.log(`Amount: ${formatEther(amount)} ${config.nativeSymbol} (${amount} wei)`);
  console.log('Calldata: 0x');
  console.log(`Nonce: ${nonce}`);
  console.log(`Gas limit: ${gasLimit}`);
  if (config.fee.type === 'legacy') {
    console.log(`Gas price cap: ${config.fee.gasPrice} wei`);
  } else {
    console.log(`Maximum fee / priority: ${config.fee.maxFeePerGas}/${config.fee.maxPriorityFeePerGas} wei`);
  }
  console.log(`Maximum gas cost: ${formatEther(BigInt(fees.maxGasCostWei))} ${config.nativeSymbol}`);
  console.log(`Preview hash: ${previewHash}`);
  if (!operation.execute) {
    console.log('Preview only. No signing or transaction broadcast performed.');
    return { preview, previewHash, transactionBroadcast: false };
  }
  assertConfirmations(operation.confirmations, preview, previewHash);
  const [freshChainId, freshNonce, freshBalance] = await Promise.all([
    publicClient.getChainId(),
    publicClient.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    }),
    publicClient.getBalance({ address: migration.newHandler.address }),
  ]);
  if (freshChainId !== chainId || freshNonce !== nonce || freshBalance !== 0n) {
    throw new Error('Funding chain, nonce, or Handler balance changed after preview');
  }
  const walletClient = suppliedWalletClient ?? createWalletClient({
    account,
    chain: config.chain,
    transport,
  });
  const hash = await walletClient.sendTransaction({
    account,
    chain: config.chain,
    to: migration.newHandler.address,
    value: amount,
    data: '0x',
    gas: gasLimit,
    nonce,
    ...transactionFeeFields(config.fee),
  });
  console.log(`Funding submitted: ${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`${config.name} Handler funding reverted`);
  }
  const fundedBalance = await publicClient.getBalance({
    address: migration.newHandler.address,
  });
  if (fundedBalance !== amount) {
    throw new Error(
      `${config.name} Handler funded balance mismatch: expected ${amount}, received ${fundedBalance}`,
    );
  }
  console.log(`Funding confirmed: ${hash}`);
  console.log(`Block: ${receipt.blockNumber}`);
  return {
    preview,
    previewHash,
    transactionBroadcast: true,
    hash,
    receipt,
    fundedBalance,
  };
}

async function main() {
  const parsed = takeChainArgument(process.argv.slice(2));
  await fundHandlerCandidate({ config: parsed.config, args: parsed.args });
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  try {
    await main();
  } catch (error) {
    console.error(`Handler funding failed: ${sanitizeMigrationError(error)}`);
    process.exitCode = 1;
  }
}
