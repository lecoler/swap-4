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
  return values;
}

export function parseFundArguments(args) {
  const values = readArgumentValues(args);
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

function assertExactExecutionConfirmations(input) {
  const { confirmations, preview, previewHash } = input;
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

export async function fundRobinhoodHandler({
  env = process.env,
  args = process.argv.slice(2),
  migration = readRobinhoodHandlerMigration(),
  publicClient: suppliedPublicClient,
  walletClient: suppliedWalletClient,
} = {}) {
  if (!migration.newHandler) {
    throw new Error('Robinhood V2 Handler deployment is not recorded');
  }
  if (
    migration.newHandler.fundingTxHash !== null
      || migration.newHandler.fundedAmountWei !== null
  ) {
    throw new Error('Robinhood V2 Handler funding is already recorded');
  }
  const funding = parseFundArguments(args);
  const privateKey = requiredPrivateKey(env);
  const account = privateKeyToAccount(privateKey);
  if (account.address !== migration.newHandler.owner) {
    throw new Error('Funding account does not match the new Handler owner');
  }
  const amount = BigInt(migration.fixedTaxSampleWei);
  const transport = http(OFFICIAL_RPC_URL, {
    batch: false,
    retryCount: 0,
    timeout: 30_000,
  });
  const publicClient = suppliedPublicClient
    ?? createPublicClient({ chain: robinhood, transport });
  const [chainId, code, owner, handlerBalance, walletBalance, nonce, fees] =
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
      publicClient.estimateFeesPerGas(),
    ]);
  if (chainId !== robinhood.id) {
    throw new Error(`RPC chain mismatch: expected ${robinhood.id}, received ${chainId}`);
  }
  if (!code || code === '0x' || keccak256(code) !== migration.newHandler.runtimeHash) {
    throw new Error('New Robinhood Handler runtime hash mismatch');
  }
  if (getAddress(owner) !== account.address) {
    throw new Error('New Robinhood Handler owner mismatch');
  }
  if (handlerBalance !== 0n) {
    throw new Error(
      `New Robinhood Handler must have zero balance before fixed funding; received ${handlerBalance} wei`,
    );
  }
  const estimatedGas = await publicClient.estimateGas({
    account: account.address,
    to: migration.newHandler.address,
    value: amount,
    data: '0x',
  });
  const gasLimit = (estimatedGas * 120n + 99n) / 100n;
  const requiredMaxFeePerGas = fees.maxFeePerGas ?? await publicClient.getGasPrice();
  if (requiredMaxFeePerGas > MAX_FEE_PER_GAS_CAP) {
    throw new Error(
      `Current fee requirement ${requiredMaxFeePerGas} exceeds the fixed funding cap ${MAX_FEE_PER_GAS_CAP}`,
    );
  }
  const maxFeePerGas = MAX_FEE_PER_GAS_CAP;
  const maxPriorityFeePerGas = 0n;
  const maxGasCostWei = gasLimit * maxFeePerGas;
  if (walletBalance <= amount + maxGasCostWei) {
    throw new Error('Funding wallet balance cannot cover amount plus maximum gas');
  }
  const preview = {
    action: 'fund-robinhood-handler-price-v2',
    chainId,
    from: account.address,
    handler: migration.newHandler.address,
    amountWei: amount.toString(),
    data: '0x',
    nonce,
    gasLimit: gasLimit.toString(),
    maxFeePerGas: maxFeePerGas.toString(),
    maxPriorityFeePerGas: maxPriorityFeePerGas.toString(),
    maxGasCostWei: maxGasCostWei.toString(),
  };
  const previewHash = keccak256(toHex(JSON.stringify(preview)));

  console.log('Action: fund Robinhood Handler price V2');
  console.log(`Network: Robinhood mainnet (${chainId})`);
  console.log(`From: ${account.address}`);
  console.log(`To Handler: ${migration.newHandler.address}`);
  console.log(`Amount: ${formatEther(amount)} ETH (${amount} wei)`);
  console.log('Calldata: 0x');
  console.log(`Nonce: ${nonce}`);
  console.log(`Gas limit: ${gasLimit}`);
  console.log(`Maximum fee per gas: ${maxFeePerGas} wei`);
  console.log(`Maximum gas cost: ${formatEther(maxGasCostWei)} ETH`);
  console.log(`Preview hash: ${previewHash}`);

  if (!funding.execute) {
    console.log('Preview only. No signing or transaction broadcast performed.');
    return { preview, previewHash, transactionBroadcast: false };
  }
  assertExactExecutionConfirmations({
    confirmations: funding.confirmations,
    preview,
    previewHash,
  });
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
  const walletClient = suppliedWalletClient
    ?? createWalletClient({ account, chain: robinhood, transport });
  const hash = await walletClient.sendTransaction({
    account,
    chain: robinhood,
    to: migration.newHandler.address,
    value: amount,
    data: '0x',
    gas: gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas,
    nonce,
  });
  console.log(`Funding submitted: ${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`Robinhood Handler funding reverted: ${hash}`);
  }
  const fundedBalance = await publicClient.getBalance({
    address: migration.newHandler.address,
  });
  if (fundedBalance !== amount) {
    throw new Error(
      `Robinhood Handler funded balance mismatch: expected ${amount}, received ${fundedBalance}`,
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
  try {
    await fundRobinhoodHandler();
  } catch (error) {
    console.error(`Robinhood Handler funding failed: ${sanitizeError(error)}`);
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) await main();
