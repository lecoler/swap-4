import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatEther,
  getAddress,
  http,
  keccak256,
  parseAbi,
  toHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { readHandlerMigration } from '../../ca/shared/handler-migration/migration-config.mjs';
import {
  assertNetworkFeeWithinCap,
  feePreview,
  requiredPrivateKey,
  sanitizeMigrationError,
  takeChainArgument,
  transactionFeeFields,
} from '../../ca/shared/handler-migration/runtime.mjs';

const handlerAbi = parseAbi([
  'function owner() view returns (address)',
  'function withdrawAllNative()',
  'function withdrawAllBNB()',
]);

function parseArguments(args) {
  const values = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--native' || argument === '--execute') {
      values.set(argument.slice(2), true);
      continue;
    }
    if (argument === '--confirm-handler' || argument === '--confirm-preview') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`${argument} requires a value`);
      }
      values.set(argument.slice(2), value);
      index += 1;
      continue;
    }
    throw new Error(`Unsupported native withdrawal argument: ${argument}`);
  }
  if (values.get('native') !== true) {
    throw new Error('Only the explicit --native withdrawal mode is supported');
  }
  const confirmHandler = values.get('confirm-handler');
  if (typeof confirmHandler !== 'string') {
    throw new Error('--confirm-handler <frozen-old-address> is required');
  }
  const execute = values.get('execute') === true;
  const confirmPreview = values.get('confirm-preview') ?? null;
  if (execute && !confirmPreview) {
    throw new Error('--execute requires --confirm-preview <fresh-hash>');
  }
  if (confirmPreview && !/^0x[0-9a-fA-F]{64}$/.test(confirmPreview)) {
    throw new Error('--confirm-preview must be a 32-byte hash');
  }
  return { execute, confirmHandler, confirmPreview };
}

export async function withdrawOldHandlerNative({
  config,
  env = process.env,
  args = [],
  migration = readHandlerMigration(config),
  publicClient: suppliedPublicClient,
  walletClient: suppliedWalletClient,
} = {}) {
  const operation = parseArguments(args);
  if (operation.confirmHandler !== migration.oldHandler.address) {
    throw new Error('--confirm-handler must exactly match the frozen migration record');
  }
  if (migration.withdrawal.status === 'completed') {
    throw new Error(`${config.name} old Handler withdrawal is already completed`);
  }
  if (
    operation.execute
      && (
        migration.frontendSwitch?.status !== 'completed'
          || migration.withdrawal.status !== 'pending-user-command'
      )
  ) {
    throw new Error(
      'Withdrawal execution is locked until deployment, funding, validation, and frontend switch are complete',
    );
  }
  if (
    operation.execute
      && config.requiresStabilityGate
      && migration.stabilityWindow?.status !== 'completed'
  ) {
    throw new Error('Withdrawal execution is locked until the recorded stability window is complete');
  }
  const account = privateKeyToAccount(requiredPrivateKey(env));
  if (account.address !== migration.oldHandler.owner) {
    throw new Error('Signing account does not match frozen old Handler owner');
  }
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
  const [chainId, code, owner, balance, nonce] = await Promise.all([
    publicClient.getChainId(),
    publicClient.getBytecode({ address: migration.oldHandler.address }),
    publicClient.readContract({
      address: migration.oldHandler.address,
      abi: handlerAbi,
      functionName: 'owner',
    }),
    publicClient.getBalance({ address: migration.oldHandler.address }),
    publicClient.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    }),
  ]);
  if (chainId !== config.chainId) {
    throw new Error(`RPC chain mismatch: expected ${config.chainId}, received ${chainId}`);
  }
  if (!code || code === '0x' || keccak256(code) !== migration.oldHandler.runtimeHash) {
    throw new Error(`Frozen old ${config.name} Handler runtime hash mismatch`);
  }
  if (getAddress(owner) !== migration.oldHandler.owner || owner !== account.address) {
    throw new Error(`Frozen old ${config.name} Handler owner mismatch`);
  }
  if (balance === 0n) {
    throw new Error(`Frozen old ${config.name} Handler has no ${config.nativeSymbol}`);
  }
  const functionName = config.slug === 'bsc' ? 'withdrawAllBNB' : 'withdrawAllNative';
  const data = encodeFunctionData({ abi: handlerAbi, functionName });
  await assertNetworkFeeWithinCap(publicClient, config);
  await publicClient.call({
    account: account.address,
    to: migration.oldHandler.address,
    data,
  });
  const estimatedGas = await publicClient.estimateGas({
    account: account.address,
    to: migration.oldHandler.address,
    data,
    ...transactionFeeFields(config.fee),
  });
  const bufferedGas = (estimatedGas * 120n + 99n) / 100n;
  if (config.withdrawalGasLimit && bufferedGas > config.withdrawalGasLimit) {
    throw new Error(
      `Buffered withdrawal gas ${bufferedGas} exceeds the fixed limit ${config.withdrawalGasLimit}`,
    );
  }
  const gasLimit = config.withdrawalGasLimit ?? bufferedGas;
  const fees = feePreview(config.fee, gasLimit);
  const preview = {
    action: `withdraw-old-${migration.migrationId}-native`,
    migrationId: migration.migrationId,
    chainId,
    network: config.name,
    from: account.address,
    handler: migration.oldHandler.address,
    recipient: owner,
    functionName,
    amountWei: balance.toString(),
    nonce,
    gasLimit: gasLimit.toString(),
    ...fees,
  };
  const previewHash = keccak256(toHex(JSON.stringify(preview)));
  console.log(`Action: withdraw old ${config.name} Handler native balance`);
  console.log(`Network / chain ID: ${config.name} / ${chainId}`);
  console.log(`Old Handler: ${migration.oldHandler.address}`);
  console.log(`Owner / recipient: ${owner}`);
  console.log(`Method: ${functionName}()`);
  console.log(`Amount: ${formatEther(balance)} ${config.nativeSymbol} (${balance} wei)`);
  console.log(`Nonce: ${nonce}`);
  console.log(`Gas limit: ${gasLimit}`);
  console.log(`Preview hash: ${previewHash}`);
  if (!operation.execute) {
    console.log('Preview only. No signing or transaction broadcast performed.');
    return { preview, previewHash, withdrawn: balance, transactionBroadcast: false };
  }
  if (operation.confirmPreview !== previewHash) {
    throw new Error('--confirm-preview does not match the fresh withdrawal preview');
  }
  const [freshChainId, freshBalance, freshNonce] = await Promise.all([
    publicClient.getChainId(),
    publicClient.getBalance({ address: migration.oldHandler.address }),
    publicClient.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    }),
  ]);
  if (freshChainId !== chainId || freshBalance !== balance || freshNonce !== nonce) {
    throw new Error('Withdrawal chain, balance, or owner nonce changed after preview');
  }
  const walletClient = suppliedWalletClient ?? createWalletClient({
    account,
    chain: config.chain,
    transport,
  });
  const hash = await walletClient.sendTransaction({
    account,
    chain: config.chain,
    to: migration.oldHandler.address,
    data,
    gas: gasLimit,
    nonce,
    ...transactionFeeFields(config.fee),
  });
  console.log(`Withdrawal submitted: ${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`${config.name} old Handler withdrawal reverted`);
  }
  const remaining = await publicClient.getBalance({
    address: migration.oldHandler.address,
  });
  if (remaining !== 0n) {
    throw new Error(`${config.name} old Handler native balance is not zero after withdrawal`);
  }
  console.log(`Withdrawal confirmed: ${hash}`);
  console.log(`Block: ${receipt.blockNumber}`);
  return {
    preview,
    previewHash,
    withdrawn: balance,
    transactionBroadcast: true,
    hash,
    receipt,
  };
}

async function main() {
  const parsed = takeChainArgument(process.argv.slice(2));
  await withdrawOldHandlerNative({ config: parsed.config, args: parsed.args });
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  try {
    await main();
  } catch (error) {
    console.error(`Old Handler native withdrawal failed: ${sanitizeMigrationError(error)}`);
    process.exitCode = 1;
  }
}
