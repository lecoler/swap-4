/* global console, process */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  createWalletClient,
  formatEther,
  getAddress,
  getContractAddress,
  http,
  keccak256,
  parseAbi,
  toHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { compileHandlerCandidate } from './compile-handler.mjs';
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
        || argument === '--confirm-contract'
        || argument === '--confirm-creation'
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
    throw new Error(`Unsupported deployment argument: ${argument}`);
  }
  const execute = values.get('execute') === true;
  const confirmations = {
    chain: values.get('confirm-chain') ?? null,
    from: values.get('confirm-from') ?? null,
    contract: values.get('confirm-contract') ?? null,
    creation: values.get('confirm-creation') ?? null,
    preview: values.get('confirm-preview') ?? null,
  };
  if (execute && Object.values(confirmations).some((value) => value === null)) {
    throw new Error(
      '--execute requires chain, from, contract, creation, and preview confirmations',
    );
  }
  return { execute, confirmations };
}

function assertConfirmations(confirmations, preview, previewHash) {
  if (confirmations.chain !== String(preview.chainId)) {
    throw new Error('--confirm-chain does not match the fresh deployment preview');
  }
  if (confirmations.from !== preview.from) {
    throw new Error('--confirm-from does not match the fresh deployment preview');
  }
  if (confirmations.contract !== preview.predictedContract) {
    throw new Error('--confirm-contract does not match the fresh deployment preview');
  }
  if (confirmations.creation !== preview.creationHash) {
    throw new Error('--confirm-creation does not match the fresh deployment preview');
  }
  if (confirmations.preview !== previewHash) {
    throw new Error('--confirm-preview does not match the fresh deployment preview');
  }
}

export async function deployHandlerCandidate({
  config,
  env = process.env,
  args = [],
  migration = readHandlerMigration(config),
  publicClient: suppliedPublicClient,
  walletClient: suppliedWalletClient,
  artifact: suppliedArtifact,
} = {}) {
  if (migration.newHandler !== null) {
    throw new Error(`${config.name} V2 Handler is already recorded`);
  }
  const operation = parseArguments(args);
  const account = privateKeyToAccount(requiredPrivateKey(env));
  if (account.address !== migration.oldHandler.owner) {
    throw new Error('Deployment account does not match frozen old Handler owner');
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
  const artifact = suppliedArtifact ?? compileHandlerCandidate(config, {
    ownerAddress: account.address,
  });
  const [chainId, oldCode, oldOwner, walletBalance, nonce] = await Promise.all([
    publicClient.getChainId(),
    publicClient.getBytecode({ address: migration.oldHandler.address }),
    publicClient.readContract({
      address: migration.oldHandler.address,
      abi: ownerAbi,
      functionName: 'owner',
    }),
    publicClient.getBalance({ address: account.address }),
    publicClient.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    }),
  ]);
  if (chainId !== config.chainId) {
    throw new Error(`RPC chain mismatch: expected ${config.chainId}, received ${chainId}`);
  }
  if (!oldCode || oldCode === '0x' || keccak256(oldCode) !== migration.oldHandler.runtimeHash) {
    throw new Error(`Frozen old ${config.name} Handler runtime hash mismatch`);
  }
  if (getAddress(oldOwner) !== account.address) {
    throw new Error(`Frozen old ${config.name} Handler owner mismatch`);
  }
  const predictedContract = getContractAddress({
    from: account.address,
    nonce: BigInt(nonce),
  });
  const predictedCode = await publicClient.getBytecode({ address: predictedContract });
  if (predictedCode && predictedCode !== '0x') {
    throw new Error(`Predicted deployment address already has code: ${predictedContract}`);
  }
  await assertNetworkFeeWithinCap(publicClient, config);
  const estimatedGas = config.deploymentGasCeiling
    ? BigInt(await publicClient.request({
        method: 'eth_estimateGas',
        params: [{
          from: account.address,
          data: artifact.creation,
          gas: toHex(config.deploymentGasCeiling),
          ...(config.fee.type === 'legacy'
            ? { gasPrice: toHex(config.fee.gasPrice) }
            : {
                maxFeePerGas: toHex(config.fee.maxFeePerGas),
                maxPriorityFeePerGas: toHex(
                  config.fee.maxPriorityFeePerGas,
                ),
              }),
        }],
      }))
    : await publicClient.estimateGas({
        account: account.address,
        data: artifact.creation,
        ...transactionFeeFields(config.fee),
      });
  const gasLimit = (estimatedGas * 120n + 99n) / 100n;
  if (
    config.deploymentGasCeiling
      && gasLimit > config.deploymentGasCeiling
  ) {
    throw new Error(
      `${config.name} buffered deployment gas ${gasLimit} exceeds the fixed ceiling ${config.deploymentGasCeiling}`,
    );
  }
  const fees = feePreview(config.fee, gasLimit);
  const reserve = BigInt(migration.fixedTaxSampleWei);
  if (walletBalance <= BigInt(fees.maxGasCostWei) + reserve) {
    throw new Error('Deployment wallet cannot cover maximum gas plus Handler funding reserve');
  }
  const preview = {
    action: handlerMigrationAction(config, 'deploy'),
    chainId,
    network: config.name,
    from: account.address,
    nonce,
    predictedContract,
    creationHash: artifact.creationHash,
    expectedRuntimeHash: artifact.runtimeHash,
    sourceSha256: artifact.sourceSha256,
    compiler: artifact.compiler,
    creationBytes: artifact.creationBytes,
    runtimeBytes: artifact.runtimeBytes,
    gasLimit: gasLimit.toString(),
    ...fees,
    fixedFundingReservedWei: migration.fixedTaxSampleWei,
  };
  const previewHash = keccak256(toHex(JSON.stringify(preview)));
  console.log(`Action: deploy ${config.name} Handler migration ${migration.migrationId}`);
  console.log(`Network / chain ID: ${config.name} / ${chainId}`);
  console.log(`From / owner: ${account.address}`);
  console.log(`Nonce: ${nonce}`);
  console.log(`Predicted contract: ${predictedContract}`);
  console.log(`Creation hash: ${artifact.creationHash}`);
  console.log(`Expected runtime hash: ${artifact.runtimeHash}`);
  console.log(`Creation/runtime bytes: ${artifact.creationBytes}/${artifact.runtimeBytes}`);
  console.log(`Gas limit: ${gasLimit}`);
  if (config.fee.type === 'legacy') {
    console.log(`Gas price cap: ${config.fee.gasPrice} wei`);
  } else {
    console.log(`Maximum fee / priority: ${config.fee.maxFeePerGas}/${config.fee.maxPriorityFeePerGas} wei`);
  }
  console.log(`Maximum deployment gas cost: ${formatEther(BigInt(fees.maxGasCostWei))} ${config.nativeSymbol}`);
  console.log(`Wallet balance: ${formatEther(walletBalance)} ${config.nativeSymbol}`);
  console.log(`Reserved Handler funding: ${formatEther(reserve)} ${config.nativeSymbol}`);
  console.log(`Preview hash: ${previewHash}`);
  if (!operation.execute) {
    console.log('Preview only. No signing or transaction broadcast performed.');
    return { preview, previewHash, artifact, transactionBroadcast: false };
  }
  assertConfirmations(operation.confirmations, preview, previewHash);
  const [freshChainId, freshNonce, freshCode] = await Promise.all([
    publicClient.getChainId(),
    publicClient.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    }),
    publicClient.getBytecode({ address: predictedContract }),
  ]);
  if (
    freshChainId !== chainId
      || freshNonce !== nonce
      || (freshCode && freshCode !== '0x')
  ) {
    throw new Error('Deployment chain, nonce, or predicted address changed after preview');
  }
  const walletClient = suppliedWalletClient ?? createWalletClient({
    account,
    chain: config.chain,
    transport,
  });
  const hash = await walletClient.deployContract({
    account,
    chain: config.chain,
    abi: artifact.abi,
    bytecode: artifact.creation,
    gas: gasLimit,
    nonce,
    ...transactionFeeFields(config.fee),
  });
  console.log(`Deployment submitted: ${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (
    receipt.status !== 'success'
      || !receipt.contractAddress
      || getAddress(receipt.contractAddress) !== predictedContract
  ) {
    throw new Error(`${config.name} Handler deployment failed or address mismatched`);
  }
  const [deployedCode, deployedOwner] = await Promise.all([
    publicClient.getBytecode({ address: predictedContract }),
    publicClient.readContract({
      address: predictedContract,
      abi: ownerAbi,
      functionName: 'owner',
    }),
  ]);
  if (!deployedCode || keccak256(deployedCode) !== artifact.runtimeHash) {
    throw new Error(`Deployed ${config.name} Handler runtime mismatch`);
  }
  if (getAddress(deployedOwner) !== account.address) {
    throw new Error(`Deployed ${config.name} Handler owner mismatch`);
  }
  console.log(`Deployment confirmed: ${hash}`);
  console.log(`Block: ${receipt.blockNumber}`);
  console.log('Funding requires a separate preview and user confirmation.');
  return {
    preview,
    previewHash,
    artifact,
    transactionBroadcast: true,
    hash,
    receipt,
  };
}

async function main() {
  const parsed = takeChainArgument(process.argv.slice(2));
  await deployHandlerCandidate({ config: parsed.config, args: parsed.args });
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  try {
    await main();
  } catch (error) {
    console.error(`Handler deployment failed: ${sanitizeMigrationError(error)}`);
    process.exitCode = 1;
  }
}
