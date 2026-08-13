import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BATCH_EXECUTION_ENABLED,
  buildTaskProcessArgs,
  getBatchReadiness,
  parseBatchArguments,
  READY_WITHDRAWALS,
  runBatch,
} from './withdraw-old-handler-native-batch.mjs';

const ROBINHOOD_OLD_HANDLER = '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17';
const BSC_OLD_HANDLER = '0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8';

test('freezes all seven full checksummed old Handler addresses', () => {
  assert.equal(READY_WITHDRAWALS.length, 7);
  assert.deepEqual(READY_WITHDRAWALS.map((task) => task.key), [
    'bsc',
    'base',
    'ethereum',
    'arbitrum',
    'pgp',
    'xlayer',
    'robinhood',
  ]);
  assert.equal(READY_WITHDRAWALS[0].oldHandler, BSC_OLD_HANDLER);
  assert.equal(READY_WITHDRAWALS[6].oldHandler, ROBINHOOD_OLD_HANDLER);
  assert.equal(READY_WITHDRAWALS.every((task) => task.oldHandler.length === 42), true);
});

test('reports all seven chain migrations ready', () => {
  assert.deepEqual(getBatchReadiness(), {
    ready: true,
    readyCount: 7,
    requiredCount: 7,
    missing: [],
  });
});

test('defaults to status and keeps execution confirmations scoped', () => {
  assert.deepEqual(parseBatchArguments([]), {
    mode: 'status',
    confirmAllChains: null,
    previewHashes: new Map(),
  });
  assert.throws(
    () => parseBatchArguments(['--status', '--confirm-all-chains', 'anything']),
    /only valid with --execute-all/,
  );
});

test('builds a native-only preview command without execution flags', () => {
  const args = buildTaskProcessArgs(READY_WITHDRAWALS[0]);
  assert.equal(args.includes('--native'), true);
  assert.equal(args.includes('--token'), false);
  assert.equal(args.includes('--execute'), false);
  assert.equal(args.includes('--chain'), true);
  assert.equal(args.includes('bsc'), true);
  assert.equal(args.at(-1), BSC_OLD_HANDLER);
});

test('requires a fresh per-chain preview hash for executable child arguments', () => {
  assert.throws(
    () => buildTaskProcessArgs(READY_WITHDRAWALS[0], { execute: true }),
    /fresh preview hash/,
  );
});

test('source-locks all batch execution before any child process starts', () => {
  let childProcesses = 0;
  assert.equal(BATCH_EXECUTION_ENABLED, false);
  assert.throws(
    () => runBatch(['--execute-all'], {
      spawn: () => {
        childProcesses += 1;
        return { status: 0 };
      },
    }),
    /source-locked/,
  );
  assert.equal(childProcesses, 0);
});
