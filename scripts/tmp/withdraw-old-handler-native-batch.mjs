import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getAddress } from 'viem';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '..', '..');
const PREVIEW_HASH_PATTERN = /^0x[0-9a-fA-F]{64}$/;

export const REQUIRED_CHAIN_KEYS = Object.freeze([
  'bsc',
  'base',
  'ethereum',
  'arbitrum',
  'pgp',
  'xlayer',
  'robinhood',
]);

// This lock may only be changed after all seven migrations are complete and
// the user explicitly authorizes the combined native-withdrawal run.
export const BATCH_EXECUTION_ENABLED = false;

function exactChecksummedAddress(value, label) {
  const checksummed = getAddress(value);
  if (checksummed !== value) {
    throw new Error(`${label} must use its exact EIP-55 checksum: ${checksummed}`);
  }
  return checksummed;
}

export const READY_WITHDRAWALS = Object.freeze([
  Object.freeze({
    key: 'bsc',
    chainId: 56,
    network: 'BSC Mainnet',
    nativeSymbol: 'BNB',
    oldHandler: exactChecksummedAddress(
      '0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8',
      'BSC old Handler',
    ),
    newHandler: exactChecksummedAddress(
      '0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309',
      'BSC current Handler',
    ),
    migrationRecord: 'ca/bsc/migrations/handler-price-v2-mainnet.json',
    deploymentRecord: 'ca/bsc/deployments/bsc-handler-mainnet.json',
    profileEvidence: 'src/ecosystems/evm/config/profiles/bsc/handler.ts',
    envFile: 'ca/bsc/.env',
    runner: 'scripts/tmp/withdraw-old-handler-native.mjs',
    runnerArgs: Object.freeze(['--chain', 'bsc']),
  }),
  Object.freeze({
    key: 'base',
    chainId: 8453,
    network: 'Base Mainnet',
    nativeSymbol: 'ETH',
    oldHandler: exactChecksummedAddress(
      '0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155',
      'Base old Handler',
    ),
    newHandler: exactChecksummedAddress(
      '0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042',
      'Base current Handler',
    ),
    migrationRecord: 'ca/base/migrations/handler-price-v2-mainnet.json',
    deploymentRecord: 'ca/base/deployments/base-mainnet.json',
    profileEvidence: 'src/ecosystems/evm/config/profiles/base/handler.ts',
    envFile: 'ca/base/.env',
    runner: 'scripts/tmp/withdraw-old-handler-native.mjs',
    runnerArgs: Object.freeze(['--chain', 'base']),
  }),
  Object.freeze({
    key: 'ethereum',
    chainId: 1,
    network: 'Ethereum Mainnet',
    nativeSymbol: 'ETH',
    oldHandler: exactChecksummedAddress(
      '0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042',
      'Ethereum old Handler',
    ),
    newHandler: exactChecksummedAddress(
      '0xE1710aFa506B405F99A8c6800087a63aab00148D',
      'Ethereum current Handler',
    ),
    migrationRecord: 'ca/ethereum/migrations/handler-price-v2-mainnet.json',
    deploymentRecord: 'ca/ethereum/deployments/ethereum-mainnet.json',
    profileEvidence: 'src/ecosystems/evm/config/profiles/ethereum/handler.ts',
    envFile: 'ca/ethereum/.env',
    runner: 'scripts/tmp/withdraw-old-handler-native.mjs',
    runnerArgs: Object.freeze(['--chain', 'ethereum']),
  }),
  Object.freeze({
    key: 'arbitrum',
    chainId: 42161,
    network: 'Arbitrum One',
    nativeSymbol: 'ETH',
    oldHandler: exactChecksummedAddress(
      '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17',
      'Arbitrum old Handler',
    ),
    newHandler: exactChecksummedAddress(
      '0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3',
      'Arbitrum current Handler',
    ),
    migrationRecord: 'ca/arbitrum/migrations/handler-price-v2-mainnet.json',
    deploymentRecord: 'ca/arbitrum/deployments/arbitrum-one-mainnet.json',
    profileEvidence: 'src/ecosystems/evm/config/profiles/arbitrum/handler.ts',
    envFile: 'ca/arbitrum/.env',
    runner: 'scripts/tmp/withdraw-old-handler-native.mjs',
    runnerArgs: Object.freeze(['--chain', 'arbitrum']),
  }),
  Object.freeze({
    key: 'pgp',
    chainId: 860621,
    network: 'PGP Mainnet',
    nativeSymbol: 'PGA',
    oldHandler: exactChecksummedAddress(
      '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17',
      'PGP old Handler',
    ),
    newHandler: exactChecksummedAddress(
      '0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3',
      'PGP current Handler',
    ),
    migrationRecord: 'ca/pgp/migrations/handler-price-v2-mainnet.json',
    deploymentRecord: 'ca/pgp/deployments/pgp-mainnet.json',
    profileEvidence: 'src/ecosystems/evm/config/profiles/pgp/addresses.ts',
    envFile: 'ca/pgp/.env',
    runner: 'scripts/tmp/withdraw-old-handler-native.mjs',
    runnerArgs: Object.freeze(['--chain', 'pgp']),
  }),
  Object.freeze({
    key: 'xlayer',
    chainId: 196,
    network: 'X Layer Mainnet',
    nativeSymbol: 'OKB',
    oldHandler: exactChecksummedAddress(
      '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17',
      'X Layer old Handler',
    ),
    newHandler: exactChecksummedAddress(
      '0xd8E86f547dfD20328536F80db59aAE73D800037E',
      'X Layer current Handler',
    ),
    migrationRecord: 'ca/xlayer/migrations/handler-price-v2-mainnet.json',
    deploymentRecord: 'ca/xlayer/deployments/x-layer-mainnet.json',
    profileEvidence: 'src/ecosystems/evm/config/profiles/xlayer/addresses.ts',
    envFile: 'ca/xlayer/.env',
    runner: 'scripts/tmp/withdraw-old-handler-native.mjs',
    runnerArgs: Object.freeze(['--chain', 'xlayer']),
  }),
  Object.freeze({
    key: 'robinhood',
    chainId: 4663,
    network: 'Robinhood mainnet',
    nativeSymbol: 'ETH',
    // Frozen V1 migration record and verified Blockscout contract:
    // https://robinhoodchain.blockscout.com/address/0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17
    oldHandler: exactChecksummedAddress(
      '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17',
      'Robinhood old Handler',
    ),
    newHandler: exactChecksummedAddress(
      '0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1',
      'Robinhood current Handler',
    ),
    migrationRecord: 'ca/robinhood/migrations/handler-price-v2-mainnet.json',
    deploymentRecord: 'ca/robinhood/deployments/robinhood-mainnet.json',
    profileEvidence: 'src/ecosystems/evm/config/profiles/robinhood/addresses.ts',
    envFile: 'ca/robinhood/.env',
    runner: 'ca/robinhood/scripts/withdraw-handler-assets.mjs',
  }),
]);

export function getBatchReadiness(tasks = READY_WITHDRAWALS) {
  const taskByKey = new Map();
  for (const task of tasks) {
    if (!REQUIRED_CHAIN_KEYS.includes(task.key)) {
      throw new Error(`Unknown withdrawal chain key: ${task.key}`);
    }
    if (taskByKey.has(task.key)) {
      throw new Error(`Duplicate withdrawal chain key: ${task.key}`);
    }
    taskByKey.set(task.key, task);
  }
  const missing = REQUIRED_CHAIN_KEYS.filter((key) => !taskByKey.has(key));
  return {
    ready: missing.length === 0,
    readyCount: taskByKey.size,
    requiredCount: REQUIRED_CHAIN_KEYS.length,
    missing,
  };
}

function readValue(args, index, option) {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${option} requires a value`);
  }
  return value;
}

export function parseBatchArguments(args) {
  let mode = 'status';
  let explicitMode = false;
  let confirmAllChains = null;
  const previewHashes = new Map();

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--status' || argument === '--preview-ready' || argument === '--execute-all') {
      if (explicitMode) throw new Error('Choose exactly one batch mode');
      explicitMode = true;
      mode = argument.slice(2);
      continue;
    }
    if (argument === '--confirm-all-chains') {
      confirmAllChains = readValue(args, index, argument);
      index += 1;
      continue;
    }
    if (argument === '--confirm-preview') {
      const value = readValue(args, index, argument);
      index += 1;
      const separator = value.indexOf('=');
      const key = separator > 0 ? value.slice(0, separator) : '';
      const hash = separator > 0 ? value.slice(separator + 1) : '';
      if (!REQUIRED_CHAIN_KEYS.includes(key) || !PREVIEW_HASH_PATTERN.test(hash)) {
        throw new Error('--confirm-preview must use <chain-key>=<32-byte-hash>');
      }
      if (previewHashes.has(key)) {
        throw new Error(`Duplicate preview confirmation for ${key}`);
      }
      previewHashes.set(key, hash);
      continue;
    }
    throw new Error(`Unsupported batch withdrawal argument: ${argument}`);
  }

  if (mode !== 'execute-all' && (confirmAllChains || previewHashes.size > 0)) {
    throw new Error('Execution confirmations are only valid with --execute-all');
  }
  return { mode, confirmAllChains, previewHashes };
}

export function buildTaskProcessArgs(task, { execute = false, previewHash = null } = {}) {
  const envFile = path.resolve(repositoryRoot, task.envFile);
  const runner = path.resolve(repositoryRoot, task.runner);
  const args = [
    `--env-file=${envFile}`,
    runner,
    ...(task.runnerArgs ?? []),
    '--native',
    '--confirm-handler',
    task.oldHandler,
  ];
  if (execute) {
    if (!previewHash || !PREVIEW_HASH_PATTERN.test(previewHash)) {
      throw new Error(`A fresh preview hash is required for ${task.key}`);
    }
    args.push('--execute', '--confirm-preview', previewHash);
  }
  return args;
}

function assertTaskFiles(task) {
  for (const relativePath of [
    task.migrationRecord,
    task.deploymentRecord,
    task.profileEvidence,
    task.envFile,
    task.runner,
  ]) {
    if (!existsSync(path.resolve(repositoryRoot, relativePath))) {
      throw new Error(`Required ${task.key} withdrawal file is missing: ${relativePath}`);
    }
  }
  const migration = JSON.parse(
    readFileSync(path.resolve(repositoryRoot, task.migrationRecord), 'utf8'),
  );
  const deployment = JSON.parse(
    readFileSync(path.resolve(repositoryRoot, task.deploymentRecord), 'utf8'),
  );
  const profileEvidence = readFileSync(
    path.resolve(repositoryRoot, task.profileEvidence),
    'utf8',
  );
  if (migration.chainId !== task.chainId || deployment.chainId !== task.chainId) {
    throw new Error(`${task.key} migration/deployment chain ID mismatch`);
  }
  if (migration.oldHandler?.address !== task.oldHandler) {
    throw new Error(`${task.key} frozen old Handler mismatch`);
  }
  if (
    migration.newHandler?.address !== task.newHandler
      || deployment.handlerAddress !== task.newHandler
      || !profileEvidence.includes(task.newHandler)
  ) {
    throw new Error(`${task.key} current Handler is not consistently switched to V2`);
  }
  if (migration.frontendSwitch?.status !== 'completed') {
    throw new Error(`${task.key} frontend switch is not complete`);
  }
  const withdrawal = migration.withdrawal;
  const pending = withdrawal?.status === 'pending-user-command'
    && withdrawal.txHash === null;
  const completed = withdrawal?.status === 'completed'
    && PREVIEW_HASH_PATTERN.test(withdrawal.txHash ?? '')
    && /^[1-9][0-9]*$/.test(withdrawal.blockNumber ?? '')
    && /^[1-9][0-9]*$/.test(withdrawal.amountWei ?? '')
    && typeof withdrawal.completedAt === 'string'
    && !Number.isNaN(Date.parse(withdrawal.completedAt));
  if (!pending && !completed) {
    throw new Error(`${task.key} withdrawal migration state is not ready`);
  }
  return migration;
}

function runTask(task, options, spawn = spawnSync) {
  const migration = assertTaskFiles(task);
  console.log(`Network: ${task.network} (${task.chainId})`);
  console.log(`Old Handler: ${task.oldHandler}`);
  console.log(`Asset: ${task.nativeSymbol}`);
  if (migration.withdrawal.status === 'completed') {
    console.log(`Already completed: ${migration.withdrawal.txHash}`);
    return { skipped: true };
  }
  const result = spawn(process.execPath, buildTaskProcessArgs(task, options), {
    cwd: repositoryRoot,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${task.key} withdrawal process exited with code ${result.status}`);
  }
  return { skipped: false };
}

function printStatus(tasks, readiness) {
  console.log(`Prepared native withdrawals: ${readiness.readyCount}/${readiness.requiredCount}`);
  for (const task of tasks) {
    console.log(`${task.key}: ${task.network} (${task.chainId}) ${task.oldHandler}`);
  }
  if (readiness.missing.length > 0) {
    console.log(`Waiting for: ${readiness.missing.join(', ')}`);
  }
  console.log(
    BATCH_EXECUTION_ENABLED
      ? 'Batch execution source lock: enabled'
      : 'Batch execution source lock: disabled; no withdrawal can be broadcast',
  );
}

export function runBatch(
  args = process.argv.slice(2),
  { tasks = READY_WITHDRAWALS, spawn = spawnSync } = {},
) {
  const options = parseBatchArguments(args);
  const readiness = getBatchReadiness(tasks);

  if (options.mode === 'status') {
    printStatus(tasks, readiness);
    return { transactionBroadcast: false, readiness };
  }

  if (options.mode === 'preview-ready') {
    for (const task of tasks) runTask(task, { execute: false }, spawn);
    console.log('Preview complete. No signing or transaction broadcast performed.');
    return { transactionBroadcast: false, readiness };
  }

  if (!BATCH_EXECUTION_ENABLED) {
    throw new Error(
      'Batch execution is source-locked until all seven migrations finish and the user explicitly authorizes execution',
    );
  }
  if (!readiness.ready) {
    throw new Error(`Batch withdrawal is incomplete; waiting for: ${readiness.missing.join(', ')}`);
  }
  const expectedConfirmation = REQUIRED_CHAIN_KEYS.join(',');
  if (options.confirmAllChains !== expectedConfirmation) {
    throw new Error(`--confirm-all-chains must exactly equal ${expectedConfirmation}`);
  }
  const pendingTasks = tasks.filter(
    (task) => assertTaskFiles(task).withdrawal.status !== 'completed',
  );
  if (pendingTasks.length === 0) {
    throw new Error('All seven old Handler native withdrawals are already completed');
  }
  for (const task of pendingTasks) {
    if (!options.previewHashes.has(task.key)) {
      throw new Error(`Missing fresh preview confirmation for ${task.key}`);
    }
  }

  // One user-authorized batch command, but broadcasts remain sequential. Any
  // failure stops the batch before the next chain is touched.
  for (const task of tasks) {
    runTask(task, {
      execute: true,
      previewHash: options.previewHashes.get(task.key),
    }, spawn);
  }
  return { transactionBroadcast: true, readiness };
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  try {
    runBatch();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
