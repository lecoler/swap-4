/* global console, process */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  parseAbi,
  stringToHex,
  toHex,
} from 'viem';

import { compileHandlerCandidate } from './compile-handler.mjs';
import { readHandlerMigration } from './migration-config.mjs';
import { sanitizeMigrationError, takeChainArgument } from './runtime.mjs';

const ownerAbi = parseAbi(['function owner() view returns (address)']);
const scientificPriceAbi = parseAbi([
  'function getTokenPricesV2(address quoteEngine,address[] tokens) returns ((uint8 status,uint8 source,uint256 priceUsdMantissa,int32 priceUsdExponent10,uint256 quoteSpotDeviationBps)[] results)',
]);
const PROXY_SLOT_NAMES = Object.freeze([
  'eip1967.proxy.implementation',
  'eip1967.proxy.admin',
  'eip1967.proxy.beacon',
]);
const NON_OWNER = getAddress('0x0000000000000000000000000000000000000001');

function parseArguments(args) {
  const values = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument !== '--handler' && argument !== '--tx') {
      throw new Error(`Unsupported deployment verification argument: ${argument}`);
    }
    const value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`${argument} requires a value`);
    }
    values.set(argument.slice(2), value);
    index += 1;
  }
  const rawHandler = values.get('handler');
  const transactionHash = values.get('tx');
  if (!rawHandler || !transactionHash) {
    throw new Error('--handler and --tx are required');
  }
  const handler = getAddress(rawHandler);
  if (handler !== rawHandler) {
    throw new Error(`--handler must use its exact EIP-55 checksum: ${handler}`);
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(transactionHash)) {
    throw new Error('--tx must be a 32-byte transaction hash');
  }
  return { handler, transactionHash };
}

function proxySlot(name) {
  return toHex(BigInt(keccak256(stringToHex(name))) - 1n, { size: 32 });
}

async function expectCallToRevert(call, label) {
  try {
    await call();
  } catch {
    return;
  }
  throw new Error(`${label} unexpectedly succeeded`);
}

export async function verifyHandlerDeployment({
  config,
  handler,
  transactionHash,
  migration = readHandlerMigration(config),
  publicClient: suppliedPublicClient,
  artifact: suppliedArtifact,
} = {}) {
  const owner = migration.oldHandler.owner;
  const artifact = suppliedArtifact ?? compileHandlerCandidate(config, {
    ownerAddress: owner,
  });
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
  const slots = PROXY_SLOT_NAMES.map(proxySlot);
  const [
    chainId,
    transaction,
    receipt,
    code,
    deployedOwner,
    balance,
    ...slotValues
  ] = await Promise.all([
    publicClient.getChainId(),
    publicClient.getTransaction({ hash: transactionHash }),
    publicClient.getTransactionReceipt({ hash: transactionHash }),
    publicClient.getBytecode({ address: handler }),
    publicClient.readContract({
      address: handler,
      abi: ownerAbi,
      functionName: 'owner',
    }),
    publicClient.getBalance({ address: handler }),
    ...slots.map((slot) => publicClient.getStorageAt({ address: handler, slot })),
  ]);
  if (chainId !== config.chainId) {
    throw new Error(`RPC chain mismatch: expected ${config.chainId}, received ${chainId}`);
  }
  if (receipt.status !== 'success') {
    throw new Error(`${config.name} Handler deployment receipt failed`);
  }
  if (transaction.to !== null || transaction.value !== 0n) {
    throw new Error(`${config.name} Handler deployment must be direct creation with zero value`);
  }
  if (getAddress(transaction.from) !== owner) {
    throw new Error(`${config.name} Handler deployer does not match frozen owner`);
  }
  if (!receipt.contractAddress || getAddress(receipt.contractAddress) !== handler) {
    throw new Error(`${config.name} Handler deployment receipt address mismatch`);
  }
  if (keccak256(transaction.input) !== artifact.creationHash) {
    throw new Error(`${config.name} Handler deployment input does not match current source`);
  }
  if (!code || code === '0x' || keccak256(code) !== artifact.runtimeHash) {
    throw new Error(`${config.name} Handler deployed runtime does not match current source`);
  }
  if (getAddress(deployedOwner) !== owner) {
    throw new Error(`${config.name} Handler immutable owner mismatch`);
  }
  if (balance !== 0n) {
    throw new Error(`${config.name} Handler must have zero balance before funding`);
  }
  if (slotValues.some((value) => BigInt(value ?? '0x0') !== 0n)) {
    throw new Error(`${config.name} Handler has a non-zero EIP-1967 proxy slot`);
  }
  const withdrawData = encodeFunctionData({
    abi: artifact.abi,
    functionName: config.withdrawFunction,
  });
  await expectCallToRevert(
    () => publicClient.call({ account: NON_OWNER, to: handler, data: withdrawData }),
    `${config.name} non-owner native withdrawal`,
  );
  await expectCallToRevert(
    () => publicClient.call({ account: owner, to: handler, data: withdrawData }),
    `${config.name} zero-balance owner native withdrawal`,
  );
  let priceProbe = null;
  if (config.priceProbe) {
    const quoteEngine = getAddress(config.priceProbe.quoteEngine);
    const token = getAddress(config.priceProbe.token);
    const quoteEngineCode = await publicClient.getBytecode({ address: quoteEngine });
    if (!quoteEngineCode || quoteEngineCode === '0x') {
      throw new Error(`${config.name} price probe QuoteEngine has no runtime`);
    }
    const data = encodeFunctionData({
      abi: scientificPriceAbi,
      functionName: 'getTokenPricesV2',
      args: [quoteEngine, [token]],
    });
    const callResult = await publicClient.call({ to: handler, data });
    if (!callResult.data) {
      throw new Error(`${config.name} Handler V2 price probe returned no data`);
    }
    const result = decodeFunctionResult({
      abi: scientificPriceAbi,
      functionName: 'getTokenPricesV2',
      data: callResult.data,
    });
    const first = result[0];
    if (!first || Number(first.status) !== 1 || first.priceUsdMantissa <= 0n) {
      throw new Error(
        `${config.name} Handler V2 price probe was unavailable or zero (status=${
          first ? Number(first.status) : 'missing'
        }, mantissa=${first?.priceUsdMantissa?.toString() ?? 'missing'})`,
      );
    }
    priceProbe = {
      quoteEngine,
      token,
      status: Number(first.status),
      source: Number(first.source),
      mantissa: first.priceUsdMantissa.toString(),
      exponent10: Number(first.priceUsdExponent10),
    };
  }
  const result = {
    chainId,
    handler,
    transactionHash,
    blockNumber: receipt.blockNumber.toString(),
    owner,
    creationHash: artifact.creationHash,
    runtimeHash: artifact.runtimeHash,
    runtimeBytes: artifact.runtimeBytes,
    sourceSha256: artifact.sourceSha256,
    balanceWei: balance.toString(),
    proxySlotsZero: true,
    withdrawalGuardsVerified: true,
    priceProbe,
  };
  console.log(`Verified ${config.name} Handler deployment`);
  console.log(`Chain ID: ${chainId}`);
  console.log(`Handler: ${handler}`);
  console.log(`Deployment transaction: ${transactionHash}`);
  console.log(`Block: ${result.blockNumber}`);
  console.log(`Owner: ${owner}`);
  console.log(`Creation hash: ${artifact.creationHash}`);
  console.log(`Runtime hash: ${artifact.runtimeHash}`);
  console.log(`Runtime bytes: ${artifact.runtimeBytes}`);
  console.log(`Source SHA-256: ${artifact.sourceSha256}`);
  console.log('Pre-funding balance: 0');
  console.log('EIP-1967 implementation/admin/beacon slots: zero');
  console.log('Owner and non-owner withdrawal guards: verified by eth_call');
  if (priceProbe) {
    console.log(`V2 price probe token: ${priceProbe.token}`);
    console.log(
      `V2 price probe: status=${priceProbe.status}, source=${priceProbe.source}, mantissa=${priceProbe.mantissa}, exponent10=${priceProbe.exponent10}`,
    );
  }
  return result;
}

async function main() {
  const parsed = takeChainArgument(process.argv.slice(2));
  const operation = parseArguments(parsed.args);
  await verifyHandlerDeployment({ config: parsed.config, ...operation });
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  try {
    await main();
  } catch (error) {
    console.error(`Handler deployment verification failed: ${sanitizeMigrationError(error)}`);
    process.exitCode = 1;
  }
}
