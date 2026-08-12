import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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
    migrationRecord: 'ca/robinhood/migrations/handler-price-v2-mainnet.json',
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
  for (const relativePath of [task.migrationRecord, task.envFile, task.runner]) {
    if (!existsSync(path.resolve(repositoryRoot, relativePath))) {
      throw new Error(`Required ${task.key} withdrawal file is missing: ${relativePath}`);
    }
  }
}

function runTask(task, options, spawn = spawnSync) {
  assertTaskFiles(task);
  console.log(`Network: ${task.network} (${task.chainId})`);
  console.log(`Old Handler: ${task.oldHandler}`);
  console.log(`Asset: ${task.nativeSymbol}`);
  const result = spawn(process.execPath, buildTaskProcessArgs(task, options), {
    cwd: repositoryRoot,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${task.key} withdrawal process exited with code ${result.status}`);
  }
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
  for (const task of tasks) {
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
