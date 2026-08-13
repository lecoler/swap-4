import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  getAddress,
  http,
  keccak256,
  parseAbi,
  toHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { readRobinhoodHandlerMigration } from './handler-migration-config.mjs';
import { robinhood } from './robinhood-chain.mjs';

const handlerAbi = parseAbi([
  'function owner() view returns (address)',
  'function withdrawAllNative()',
  'function withdrawAllToken(address token)',
]);
const tokenAbi = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);
const MAX_FEE_PER_GAS_CAP = 100_000_000n;
const WITHDRAWAL_GAS_LIMIT = 40_000n;

function requiredValue(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function parseChecksummedAddress(value, label) {
  let address;
  try {
    address = getAddress(value);
  } catch {
    throw new Error(`${label} must be a valid 42-character Robinhood address`);
  }
  if (address !== value) {
    throw new Error(`${label} must use its exact EIP-55 checksum: ${address}`);
  }
  return address;
}

function sanitizeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/https?:\/\/\S+/giu, '[redacted-url]')
    .replace(/0x[0-9a-fA-F]{128,}/gu, '[redacted-calldata]');
}

export function parseWithdrawArguments(args) {
  const values = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--native') {
      values.set('native', true);
      continue;
    }
    if (argument === '--execute') {
      values.set('execute', true);
      continue;
    }
    if (
      argument === '--token'
        || argument === '--confirm-handler'
        || argument === '--confirm-token'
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
    throw new Error(`Unsupported withdrawal argument: ${argument}`);
  }

  const native = values.get('native') === true;
  const tokenValue = values.get('token');
  if (native === Boolean(tokenValue)) {
    throw new Error('Choose exactly one withdrawal mode: --native or --token <address>');
  }
  const confirmHandler = values.get('confirm-handler');
  if (typeof confirmHandler !== 'string') {
    throw new Error('--confirm-handler <address> is required');
  }
  const execute = values.get('execute') === true;
  const confirmPreview = values.get('confirm-preview');
  if (execute && typeof confirmPreview !== 'string') {
    throw new Error('--execute requires --confirm-preview <hash> from a fresh preview');
  }
  if (
    confirmPreview !== undefined
      && (typeof confirmPreview !== 'string'
        || !/^0x[0-9a-fA-F]{64}$/.test(confirmPreview))
  ) {
    throw new Error('--confirm-preview must be a 32-byte hash');
  }

  if (native) {
    if (values.has('confirm-token')) {
      throw new Error('--confirm-token is only valid with --token');
    }
    return {
      mode: 'native',
      confirmHandler,
      execute,
      confirmPreview: confirmPreview ?? null,
    };
  }

  const token = parseChecksummedAddress(tokenValue, '--token');
  const confirmToken = values.get('confirm-token');
  if (confirmToken !== token) {
    throw new Error('--confirm-token must exactly match --token');
  }
  return {
    mode: 'token',
    token,
    confirmHandler,
    execute,
    confirmPreview: confirmPreview ?? null,
  };
}

export function readWithdrawConfig({
  env = process.env,
  args = process.argv.slice(2),
  migration = readRobinhoodHandlerMigration(),
} = {}) {
  const privateKey = requiredValue(env, 'PRIVATE_KEY');
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error('PRIVATE_KEY must be 0x followed by 64 hex characters');
  }

  const rpcUrl = requiredValue(env, 'ROBINHOOD_RPC_URL');
  let parsedRpcUrl;
  try {
    parsedRpcUrl = new URL(rpcUrl);
  } catch {
    throw new Error('ROBINHOOD_RPC_URL must be a valid HTTPS URL');
  }
  if (
    parsedRpcUrl.protocol !== 'https:'
      || parsedRpcUrl.username
      || parsedRpcUrl.password
  ) {
    throw new Error(
      'ROBINHOOD_RPC_URL must be an HTTPS URL without username/password',
    );
  }

  const withdrawal = parseWithdrawArguments(args);
  if (withdrawal.confirmHandler !== migration.oldHandler.address) {
    throw new Error(
      '--confirm-handler must exactly match the frozen old Handler migration record',
    );
  }
  if (
    withdrawal.execute
      && migration.frontendSwitch?.status !== 'completed'
  ) {
    throw new Error(
      'Old Handler withdrawal is locked until the migration records a completed frontend switch',
    );
  }
  if (migration.withdrawal.status === 'completed') {
    throw new Error('Old Robinhood Handler withdrawal is already recorded as completed');
  }

  return {
    privateKey,
    rpcUrl,
    handlerAddress: migration.oldHandler.address,
    expectedOwner: migration.oldHandler.owner,
    expectedRuntimeHash: migration.oldHandler.runtimeHash,
    withdrawal,
  };
}

async function readTokenDetails(publicClient, token, handlerAddress) {
  const code = await publicClient.getBytecode({ address: token });
  if (!code || code === '0x') {
    throw new Error(`No token contract bytecode at ${token} on Robinhood mainnet`);
  }
  const [balance, decimalsResult, symbolResult] = await Promise.all([
    publicClient.readContract({
      address: token,
      abi: tokenAbi,
      functionName: 'balanceOf',
      args: [handlerAddress],
    }),
    publicClient
      .readContract({ address: token, abi: tokenAbi, functionName: 'decimals' })
      .catch(() => 18),
    publicClient
      .readContract({ address: token, abi: tokenAbi, functionName: 'symbol' })
      .catch(() => 'TOKEN'),
  ]);
  const decimals = Number(decimalsResult);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Invalid token decimals returned by ${token}`);
  }
  return { balance, decimals, symbol: symbolResult };
}

export async function withdrawHandlerAssets(
  config = readWithdrawConfig(),
  dependencies = {},
) {
  const account = privateKeyToAccount(config.privateKey);
  const transport = http(config.rpcUrl, { batch: false });
  const publicClient = dependencies.publicClient
    ?? createPublicClient({ chain: robinhood, transport });

  const chainId = await publicClient.getChainId();
  if (chainId !== robinhood.id) {
    throw new Error(`RPC chain mismatch: expected ${robinhood.id}, received ${chainId}`);
  }
  const code = await publicClient.getBytecode({ address: config.handlerAddress });
  if (!code || code === '0x') {
    throw new Error(`No contract bytecode at ${config.handlerAddress} on Robinhood mainnet`);
  }
  const runtimeHash = keccak256(code);
  if (runtimeHash !== config.expectedRuntimeHash) {
    throw new Error(
      `Old Handler runtime hash mismatch: expected ${config.expectedRuntimeHash}, received ${runtimeHash}`,
    );
  }
  const owner = getAddress(
    await publicClient.readContract({
      address: config.handlerAddress,
      abi: handlerAbi,
      functionName: 'owner',
    }),
  );
  if (owner !== config.expectedOwner || owner !== account.address) {
    throw new Error(`Wallet is not Handler owner. Wallet: ${account.address}; owner: ${owner}`);
  }

  console.log(`Network: Robinhood mainnet (${chainId})`);
  console.log(`Handler: ${config.handlerAddress}`);
  console.log(`Owner: ${owner}`);

  let functionName;
  let functionArgs;
  let withdrawn;
  if (config.withdrawal.mode === 'native') {
    withdrawn = await publicClient.getBalance({ address: config.handlerAddress });
    if (withdrawn === 0n) throw new Error('Robinhood Handler has no ETH to withdraw');
    console.log(`Asset: ETH`);
    console.log(`Balance: ${formatEther(withdrawn)} ETH`);
    functionName = 'withdrawAllNative';
  } else {
    const token = config.withdrawal.token;
    const details = await readTokenDetails(publicClient, token, config.handlerAddress);
    if (details.balance === 0n) {
      throw new Error(`Robinhood Handler has no ${details.symbol} to withdraw`);
    }
    withdrawn = details.balance;
    console.log(`Asset contract: ${token}`);
    console.log(`Asset: ${details.symbol}`);
    console.log(`Balance: ${formatUnits(withdrawn, details.decimals)} ${details.symbol}`);
    functionName = 'withdrawAllToken';
    functionArgs = [token];
  }

  const { request } = await publicClient.simulateContract({
    account,
    address: config.handlerAddress,
    abi: handlerAbi,
    functionName,
    args: functionArgs,
  });
  const [estimatedGas, fees, nonce] = await Promise.all([
    publicClient.estimateContractGas({
      account,
      address: config.handlerAddress,
      abi: handlerAbi,
      functionName,
      args: functionArgs,
    }),
    publicClient.estimateFeesPerGas(),
    publicClient.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    }),
  ]);
  const bufferedGas = (estimatedGas * 120n + 99n) / 100n;
  if (bufferedGas > WITHDRAWAL_GAS_LIMIT) {
    throw new Error(
      `Buffered withdrawal gas ${bufferedGas} exceeds the fixed limit ${WITHDRAWAL_GAS_LIMIT}`,
    );
  }
  const gasLimit = WITHDRAWAL_GAS_LIMIT;
  const requiredMaxFeePerGas = fees.maxFeePerGas ?? await publicClient.getGasPrice();
  if (requiredMaxFeePerGas > MAX_FEE_PER_GAS_CAP) {
    throw new Error(
      `Current fee requirement ${requiredMaxFeePerGas} exceeds the fixed withdrawal cap ${MAX_FEE_PER_GAS_CAP}`,
    );
  }
  const maxFeePerGas = MAX_FEE_PER_GAS_CAP;
  const maxPriorityFeePerGas = 0n;
  const preview = {
    chainId,
    from: account.address,
    handler: config.handlerAddress,
    owner,
    mode: config.withdrawal.mode,
    token: config.withdrawal.mode === 'token'
      ? config.withdrawal.token
      : null,
    amountWei: withdrawn.toString(),
    nonce,
    gasLimit: gasLimit.toString(),
    maxFeePerGas: maxFeePerGas.toString(),
    maxPriorityFeePerGas: maxPriorityFeePerGas.toString(),
  };
  const previewHash = keccak256(toHex(JSON.stringify(preview)));
  console.log(`Nonce: ${nonce}`);
  console.log(`Gas limit: ${gasLimit}`);
  console.log(`Maximum fee per gas: ${maxFeePerGas} wei`);
  console.log(`Preview hash: ${previewHash}`);
  if (!config.withdrawal.execute) {
    console.log('Preview only. No signing or transaction broadcast performed.');
    return {
      preview,
      previewHash,
      transactionBroadcast: false,
      withdrawn,
    };
  }
  if (config.withdrawal.confirmPreview !== previewHash) {
    throw new Error('Fresh withdrawal preview does not match --confirm-preview');
  }

  const currentAmount = config.withdrawal.mode === 'native'
    ? await publicClient.getBalance({ address: config.handlerAddress })
    : await publicClient.readContract({
        address: config.withdrawal.token,
        abi: tokenAbi,
        functionName: 'balanceOf',
        args: [config.handlerAddress],
      });
  const currentNonce = await publicClient.getTransactionCount({
    address: account.address,
    blockTag: 'pending',
  });
  if (currentAmount !== withdrawn || currentNonce !== nonce) {
    throw new Error('Withdrawal balance or owner nonce changed after preview; rerun preview');
  }
  const walletClient = dependencies.walletClient
    ?? createWalletClient({ account, chain: robinhood, transport });
  const hash = await walletClient.writeContract({
    ...request,
    gas: gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas,
    nonce,
  });
  console.log(`Transaction submitted: ${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`Withdrawal transaction reverted: ${hash}`);
  }
  console.log(`Transaction confirmed: ${hash}`);
  return {
    hash,
    receipt,
    withdrawn,
    preview,
    previewHash,
    transactionBroadcast: true,
  };
}

async function main() {
  try {
    await withdrawHandlerAssets();
  } catch (error) {
    console.error(`Withdrawal failed: ${sanitizeError(error)}`);
    process.exitCode = 1;
  }
}

const isDirectRun =
  process.argv[1]
    && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) await main();
