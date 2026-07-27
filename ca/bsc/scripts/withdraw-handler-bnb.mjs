import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPublicClient, createWalletClient, formatEther, getAddress, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bsc } from 'viem/chains';

const DEFAULT_BSC_RPC_URL = 'https://bsc-dataseed.binance.org';
const handlerAbi = [
  {
    type: 'function',
    name: 'owner',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'withdrawAllBNB',
    stateMutability: 'nonpayable',
    inputs: [],
    outputs: [],
  },
];

function requiredValue(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function readWithdrawConfig(env = process.env) {
  const privateKey = requiredValue(env, 'PRIVATE_KEY');
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error('PRIVATE_KEY must be 0x followed by 64 hex characters');
  }

  const suppliedHandlerAddress = requiredValue(env, 'HANDLER_ADDRESS');
  let handlerAddress;
  try {
    handlerAddress = getAddress(suppliedHandlerAddress);
  } catch {
    throw new Error('HANDLER_ADDRESS must be a valid 42-character Ethereum address');
  }
  if (handlerAddress !== suppliedHandlerAddress) {
    throw new Error(`HANDLER_ADDRESS must use its exact EIP-55 checksum: ${handlerAddress}`);
  }

  const confirmation = requiredValue(env, 'CONFIRM_WITHDRAW');
  if (confirmation !== handlerAddress) {
    throw new Error('CONFIRM_WITHDRAW must exactly match HANDLER_ADDRESS');
  }

  const rpcUrl = env.BSC_RPC_URL?.trim() || DEFAULT_BSC_RPC_URL;
  let parsedRpcUrl;
  try {
    parsedRpcUrl = new URL(rpcUrl);
  } catch {
    throw new Error('BSC_RPC_URL must be a valid HTTPS URL');
  }
  if (parsedRpcUrl.protocol !== 'https:') throw new Error('BSC_RPC_URL must be a valid HTTPS URL');

  return { privateKey, handlerAddress, rpcUrl };
}

export async function withdrawAllBNB(config = readWithdrawConfig()) {
  const account = privateKeyToAccount(config.privateKey);
  const transport = http(config.rpcUrl);
  const publicClient = createPublicClient({ chain: bsc, transport });
  const walletClient = createWalletClient({ account, chain: bsc, transport });

  const chainId = await publicClient.getChainId();
  if (chainId !== bsc.id) throw new Error(`RPC chain mismatch: expected ${bsc.id}, received ${chainId}`);

  const code = await publicClient.getBytecode({ address: config.handlerAddress });
  if (!code || code === '0x') throw new Error(`No contract bytecode at ${config.handlerAddress} on BSC mainnet`);

  const [owner, balance] = await Promise.all([
    publicClient.readContract({ address: config.handlerAddress, abi: handlerAbi, functionName: 'owner' }),
    publicClient.getBalance({ address: config.handlerAddress }),
  ]);
  const normalizedOwner = getAddress(owner);
  if (normalizedOwner !== account.address) {
    throw new Error(`Wallet is not Handler owner. Wallet: ${account.address}; owner: ${normalizedOwner}`);
  }
  if (balance === 0n) throw new Error(`Handler ${config.handlerAddress} has no BNB to withdraw`);

  console.log(`Network: BSC mainnet (${chainId})`);
  console.log(`Handler: ${config.handlerAddress}`);
  console.log(`Owner: ${normalizedOwner}`);
  console.log(`Balance: ${formatEther(balance)} BNB`);

  const { request } = await publicClient.simulateContract({
    account,
    address: config.handlerAddress,
    abi: handlerAbi,
    functionName: 'withdrawAllBNB',
  });
  const hash = await walletClient.writeContract(request);
  console.log(`Transaction submitted: ${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Withdrawal transaction reverted: ${hash}`);

  const remainingBalance = await publicClient.getBalance({ address: config.handlerAddress });
  console.log(`Transaction confirmed: ${hash}`);
  console.log(`Withdrawn: ${formatEther(balance)} BNB`);
  console.log(`Handler remaining balance: ${formatEther(remainingBalance)} BNB`);
  return { hash, receipt, withdrawn: balance, remainingBalance };
}

async function main() {
  try {
    await withdrawAllBNB();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Withdrawal failed: ${message}`);
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) await main();
