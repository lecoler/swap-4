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

import { compileRobinhoodHandler } from './compile-handler.mjs';
import { readRobinhoodHandlerMigration } from './handler-migration-config.mjs';
import { robinhood } from './robinhood-chain.mjs';

const OFFICIAL_RPC_URL = 'https://rpc.mainnet.chain.robinhood.com';
const MAX_FEE_PER_GAS_CAP = 100_000_000n;
const ownerAbi = parseAbi(['function owner() view returns (address)']);

function requiredPrivateKey(env) {
  const privateKey = env.PRIVATE_KEY?.trim();
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error('PRIVATE_KEY must be available to the process as 32-byte hex');
  }
  return privateKey;
}

function sanitizeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/https?:\/\/\S+/giu, '[redacted-url]')
    .replace(/0x[0-9a-fA-F]{128,}/gu, '[redacted-calldata]');
}

function readArgumentValues(args) {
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
  return values;
}

export function parseDeployArguments(args) {
  const values = readArgumentValues(args);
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

function assertExactExecutionConfirmations(input) {
  const { confirmations, preview, previewHash } = input;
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

export async function deployRobinhoodHandler({
  env = process.env,
  args = process.argv.slice(2),
  migration = readRobinhoodHandlerMigration(),
  publicClient: suppliedPublicClient,
  walletClient: suppliedWalletClient,
  artifact: suppliedArtifact,
} = {}) {
  if (migration.newHandler !== null) {
    throw new Error('Robinhood V2 Handler is already recorded in the migration file');
  }
  const deployment = parseDeployArguments(args);
  const privateKey = requiredPrivateKey(env);
  const account = privateKeyToAccount(privateKey);
  if (account.address !== migration.oldHandler.owner) {
    throw new Error(
      `Deployment account ${account.address} does not match frozen old Handler owner ${migration.oldHandler.owner}`,
    );
  }
  const transport = http(OFFICIAL_RPC_URL, {
    batch: false,
    retryCount: 0,
    timeout: 30_000,
  });
  const publicClient = suppliedPublicClient
    ?? createPublicClient({ chain: robinhood, transport });
  const artifact = suppliedArtifact
    ?? compileRobinhoodHandler({ ownerAddress: account.address });

  const [chainId, oldCode, oldOwner, balance, nonce, fees] = await Promise.all([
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
    publicClient.estimateFeesPerGas(),
  ]);
  if (chainId !== robinhood.id) {
    throw new Error(`RPC chain mismatch: expected ${robinhood.id}, received ${chainId}`);
  }
  if (!oldCode || oldCode === '0x') {
    throw new Error('Frozen old Robinhood Handler has no runtime code');
  }
  if (keccak256(oldCode) !== migration.oldHandler.runtimeHash) {
    throw new Error('Frozen old Robinhood Handler runtime hash mismatch');
  }
  if (getAddress(oldOwner) !== account.address) {
    throw new Error('Frozen old Robinhood Handler owner no longer matches deployer');
  }

  const predictedContract = getContractAddress({
    from: account.address,
    nonce: BigInt(nonce),
  });
  const predictedCode = await publicClient.getBytecode({
    address: predictedContract,
  });
  if (predictedCode && predictedCode !== '0x') {
    throw new Error(`Predicted deployment address already has code: ${predictedContract}`);
  }
  const estimatedGas = await publicClient.estimateGas({
    account: account.address,
    data: artifact.creation,
  });
  const gasLimit = (estimatedGas * 120n + 99n) / 100n;
  const requiredMaxFeePerGas = fees.maxFeePerGas ?? await publicClient.getGasPrice();
  if (requiredMaxFeePerGas > MAX_FEE_PER_GAS_CAP) {
    throw new Error(
      `Current fee requirement ${requiredMaxFeePerGas} exceeds the fixed deployment cap ${MAX_FEE_PER_GAS_CAP}`,
    );
  }
  const maxFeePerGas = MAX_FEE_PER_GAS_CAP;
  const maxPriorityFeePerGas = 0n;
  const maxDeploymentCostWei = gasLimit * maxFeePerGas;
  const fundingReserveWei = BigInt(migration.fixedTaxSampleWei);
  if (balance <= maxDeploymentCostWei + fundingReserveWei) {
    throw new Error(
      'Deployment wallet balance cannot cover the maximum deployment cost plus fixed Handler funding',
    );
  }
  const preview = {
    action: 'deploy-robinhood-handler-price-v2',
    chainId,
    from: account.address,
    nonce,
    predictedContract,
    creationHash: artifact.creationHash,
    expectedRuntimeHash: artifact.runtimeHash,
    sourceSha256: artifact.sourceSha256,
    creationBytes: artifact.creationBytes,
    runtimeBytes: artifact.runtimeBytes,
    gasLimit: gasLimit.toString(),
    maxFeePerGas: maxFeePerGas.toString(),
    maxPriorityFeePerGas: maxPriorityFeePerGas.toString(),
    maxDeploymentCostWei: maxDeploymentCostWei.toString(),
    fixedFundingReservedWei: migration.fixedTaxSampleWei,
  };
  const previewHash = keccak256(toHex(JSON.stringify(preview)));

  console.log(`Action: deploy Robinhood Handler price V2`);
  console.log(`Network: Robinhood mainnet (${chainId})`);
  console.log(`From / owner: ${account.address}`);
  console.log(`Nonce: ${nonce}`);
  console.log(`Predicted contract: ${predictedContract}`);
  console.log(`Creation hash: ${artifact.creationHash}`);
  console.log(`Expected runtime hash: ${artifact.runtimeHash}`);
  console.log(`Creation/runtime bytes: ${artifact.creationBytes}/${artifact.runtimeBytes}`);
  console.log(`Gas limit: ${gasLimit}`);
  console.log(`Maximum fee per gas: ${maxFeePerGas} wei`);
  console.log(`Maximum deployment cost: ${formatEther(maxDeploymentCostWei)} ETH`);
  console.log(`Wallet balance: ${formatEther(balance)} ETH`);
  console.log(`Reserved post-deployment funding: ${formatEther(fundingReserveWei)} ETH`);
  console.log(`Preview hash: ${previewHash}`);

  if (!deployment.execute) {
    console.log('Preview only. No signing or transaction broadcast performed.');
    return {
      preview,
      previewHash,
      transactionBroadcast: false,
      artifact,
    };
  }
  assertExactExecutionConfirmations({
    confirmations: deployment.confirmations,
    preview,
    previewHash,
  });

  const [freshChainId, freshNonce, freshPredictedCode] = await Promise.all([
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
      || (freshPredictedCode && freshPredictedCode !== '0x')
  ) {
    throw new Error('Deployment chain, nonce, or predicted address changed after preview');
  }
  const walletClient = suppliedWalletClient
    ?? createWalletClient({ account, chain: robinhood, transport });
  const hash = await walletClient.deployContract({
    account,
    abi: artifact.abi,
    bytecode: artifact.creation,
    chain: robinhood,
    gas: gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas,
    nonce,
  });
  console.log(`Deployment submitted: ${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (
    receipt.status !== 'success'
      || !receipt.contractAddress
      || getAddress(receipt.contractAddress) !== predictedContract
  ) {
    throw new Error(`Robinhood Handler deployment failed or address mismatched: ${hash}`);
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
    throw new Error('Deployed Robinhood Handler runtime does not match candidate');
  }
  if (getAddress(deployedOwner) !== account.address) {
    throw new Error('Deployed Robinhood Handler owner mismatch');
  }
  console.log(`Deployment confirmed: ${hash}`);
  console.log(`Block: ${receipt.blockNumber}`);
  console.log('Funding was not performed; it requires a separate preview and confirmation.');
  return {
    preview,
    previewHash,
    transactionBroadcast: true,
    hash,
    receipt,
    artifact,
  };
}

async function main() {
  try {
    await deployRobinhoodHandler();
  } catch (error) {
    console.error(`Robinhood Handler deployment failed: ${sanitizeError(error)}`);
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) await main();
