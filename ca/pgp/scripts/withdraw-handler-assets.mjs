import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  formatUnits,
  getAddress,
  http,
  parseAbi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { readPgpHandlerDeployment } from './handler-deployment-config.mjs';

const pgp = defineChain({
  id: 860621,
  name: 'PGP',
  nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://pgpnode.pgachain.org'] },
  },
  blockExplorers: {
    default: { name: 'PGP Explorer', url: 'https://pgp.elastos.io' },
  },
});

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
    throw new Error(`${label} must be a valid 42-character Ethereum address`);
  }
  if (address !== value) {
    throw new Error(`${label} must use its exact EIP-55 checksum: ${address}`);
  }
  return address;
}

export function parseWithdrawArguments(args) {
  const values = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--native') {
      values.set('native', true);
      continue;
    }
    if (
      argument === '--token'
        || argument === '--confirm-handler'
        || argument === '--confirm-token'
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

  if (native) {
    if (values.has('confirm-token')) {
      throw new Error('--confirm-token is only valid with --token');
    }
    return { mode: 'native', confirmHandler };
  }

  const token = parseChecksummedAddress(tokenValue, '--token');
  const confirmToken = values.get('confirm-token');
  if (confirmToken !== token) {
    throw new Error('--confirm-token must exactly match --token');
  }
  return { mode: 'token', token, confirmHandler };
}

export function readWithdrawConfig({
  env = process.env,
  args = process.argv.slice(2),
  deployment = readPgpHandlerDeployment(),
} = {}) {
  const privateKey = requiredValue(env, 'PRIVATE_KEY');
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error('PRIVATE_KEY must be 0x followed by 64 hex characters');
  }

  const rpcUrl = requiredValue(env, 'PGP_RPC_URL');
  let parsedRpcUrl;
  try {
    parsedRpcUrl = new URL(rpcUrl);
  } catch {
    throw new Error('PGP_RPC_URL must be a valid HTTPS URL');
  }
  if (
    parsedRpcUrl.protocol !== 'https:'
      || parsedRpcUrl.username
      || parsedRpcUrl.password
  ) {
    throw new Error(
      'PGP_RPC_URL must be an HTTPS URL without username/password',
    );
  }

  if (!deployment.handlerAddress) {
    throw new Error(
      'PGP Handler is not deployed; set deployments/pgp-mainnet.json after deployment verification',
    );
  }
  const withdrawal = parseWithdrawArguments(args);
  if (withdrawal.confirmHandler !== deployment.handlerAddress) {
    throw new Error(
      '--confirm-handler must exactly match deployments/pgp-mainnet.json',
    );
  }

  return {
    privateKey,
    rpcUrl,
    handlerAddress: deployment.handlerAddress,
    withdrawal,
  };
}

async function readTokenDetails(publicClient, token, handlerAddress) {
  const code = await publicClient.getBytecode({ address: token });
  if (!code || code === '0x') {
    throw new Error(`No token contract bytecode at ${token} on PGP mainnet`);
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

export async function withdrawHandlerAssets(config = readWithdrawConfig()) {
  const account = privateKeyToAccount(config.privateKey);
  const transport = http(config.rpcUrl, { batch: false });
  const publicClient = createPublicClient({ chain: pgp, transport });
  const walletClient = createWalletClient({ account, chain: pgp, transport });

  const chainId = await publicClient.getChainId();
  if (chainId !== pgp.id) {
    throw new Error(`RPC chain mismatch: expected ${pgp.id}, received ${chainId}`);
  }
  const code = await publicClient.getBytecode({ address: config.handlerAddress });
  if (!code || code === '0x') {
    throw new Error(`No contract bytecode at ${config.handlerAddress} on PGP mainnet`);
  }
  const owner = getAddress(
    await publicClient.readContract({
      address: config.handlerAddress,
      abi: handlerAbi,
      functionName: 'owner',
    }),
  );
  if (owner !== account.address) {
    throw new Error(`Wallet is not Handler owner. Wallet: ${account.address}; owner: ${owner}`);
  }

  console.log(`Network: PGP mainnet (${chainId})`);
  console.log(`Handler: ${config.handlerAddress}`);
  console.log(`Owner: ${owner}`);

  let functionName;
  let functionArgs;
  let withdrawn;
  if (config.withdrawal.mode === 'native') {
    withdrawn = await publicClient.getBalance({ address: config.handlerAddress });
    if (withdrawn === 0n) throw new Error('PGP Handler has no PGA to withdraw');
    console.log('Asset: PGA');
    console.log(`Balance: ${formatEther(withdrawn)} PGA`);
    functionName = 'withdrawAllNative';
  } else {
    const token = config.withdrawal.token;
    const details = await readTokenDetails(publicClient, token, config.handlerAddress);
    if (details.balance === 0n) {
      throw new Error(`PGP Handler has no ${details.symbol} to withdraw`);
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
  const hash = await walletClient.writeContract(request);
  console.log(`Transaction submitted: ${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`Withdrawal transaction reverted: ${hash}`);
  }
  console.log(`Transaction confirmed: ${hash}`);
  return { hash, receipt, withdrawn };
}

async function main() {
  try {
    await withdrawHandlerAssets();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Withdrawal failed: ${message}`);
    process.exitCode = 1;
  }
}

const isDirectRun =
  process.argv[1]
    && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) await main();
