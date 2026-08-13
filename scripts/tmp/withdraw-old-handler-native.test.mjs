import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { getHandlerMigrationChain } from '../../ca/shared/handler-migration/chains.mjs';
import { parseHandlerMigration } from '../../ca/shared/handler-migration/migration-config.mjs';
import { withdrawOldHandlerNative } from './withdraw-old-handler-native.mjs';

const config = getHandlerMigrationChain('base');
const privateKey = `0x${'11'.repeat(32)}`;
const owner = privateKeyToAccount(privateKey).address;
const oldHandler = getAddress('0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10');
const oldCode = '0x6000';

function migration({
  frontendSwitch = null,
  status = 'not-ready',
  stabilityWindow = null,
} = {}) {
  return parseHandlerMigration({
    schemaVersion: 1,
    migrationId: 'base-handler-price-v2',
    chainId: 8453,
    fixedTaxSampleWei: '100000000000000',
    oldHandler: {
      address: oldHandler,
      deploymentTxHash: `0x${'22'.repeat(32)}`,
      deploymentBlock: '1',
      owner,
      runtimeBytes: 2,
      runtimeHash: keccak256(oldCode),
      balanceWeiAtSnapshot: '100',
      snapshotBlock: '2',
      snapshotAt: '2026-08-12T17:09:10+08:00',
    },
    newHandler: null,
    frontendSwitch,
    stabilityWindow,
    withdrawal: { status, txHash: null },
  }, config);
}

function publicClient(overrides = {}) {
  return {
    getChainId: async () => config.chainId,
    getBytecode: async () => oldCode,
    readContract: async () => owner,
    getBalance: async () => 100n,
    getTransactionCount: async () => 7,
    estimateFeesPerGas: async () => ({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    }),
    call: async () => ({ data: '0x' }),
    estimateGas: async () => 21_000n,
    ...overrides,
  };
}

test('native withdrawal defaults to preview and never broadcasts', async () => {
  let broadcasts = 0;
  const result = await withdrawOldHandlerNative({
    config,
    env: { PRIVATE_KEY: privateKey },
    args: ['--native', '--confirm-handler', oldHandler],
    migration: migration(),
    publicClient: publicClient(),
    walletClient: {
      sendTransaction: async () => {
        broadcasts += 1;
      },
    },
  });
  assert.equal(result.transactionBroadcast, false);
  assert.equal(result.preview.handler, oldHandler);
  assert.equal(result.preview.gasLimit, '40000');
  assert.equal(broadcasts, 0);
});

test('native withdrawal rejects a buffered estimate above the fixed limit', async () => {
  await assert.rejects(
    withdrawOldHandlerNative({
      config,
      env: { PRIVATE_KEY: privateKey },
      args: ['--native', '--confirm-handler', oldHandler],
      migration: migration(),
      publicClient: publicClient({ estimateGas: async () => 34_000n }),
    }),
    /Buffered withdrawal gas 40800 exceeds the fixed limit 40000/,
  );
});

test('native withdrawal rejects chain, owner, runtime, and empty balance drift', async () => {
  const base = {
    config,
    env: { PRIVATE_KEY: privateKey },
    args: ['--native', '--confirm-handler', oldHandler],
    migration: migration(),
  };
  await assert.rejects(
    withdrawOldHandlerNative({
      ...base,
      publicClient: publicClient({ getChainId: async () => 1 }),
    }),
    /RPC chain mismatch/,
  );
  await assert.rejects(
    withdrawOldHandlerNative({
      ...base,
      publicClient: publicClient({
        readContract: async () => getAddress('0x2Ce636d6240f8955d085a896e12429f8B3c7db26'),
      }),
    }),
    /owner mismatch/,
  );
  await assert.rejects(
    withdrawOldHandlerNative({
      ...base,
      publicClient: publicClient({ getBytecode: async () => '0x6001' }),
    }),
    /runtime hash mismatch/,
  );
  await assert.rejects(
    withdrawOldHandlerNative({
      ...base,
      publicClient: publicClient({ getBalance: async () => 0n }),
    }),
    /has no ETH/,
  );
});

test('execution stays locked before frontend switch and fresh preview confirmation', async () => {
  let broadcasts = 0;
  await assert.rejects(
    withdrawOldHandlerNative({
      config,
      env: { PRIVATE_KEY: privateKey },
      args: [
        '--native',
        '--confirm-handler',
        oldHandler,
        '--execute',
        '--confirm-preview',
        `0x${'33'.repeat(32)}`,
      ],
      migration: migration(),
      publicClient: publicClient(),
      walletClient: {
        sendTransaction: async () => {
          broadcasts += 1;
        },
      },
    }),
    /locked until deployment, funding, validation, and frontend switch/,
  );
  assert.equal(broadcasts, 0);
});

test('execution stays locked while a required stability window is incomplete', async () => {
  let broadcasts = 0;
  await assert.rejects(
    withdrawOldHandlerNative({
      config: { ...config, requiresStabilityGate: true },
      env: { PRIVATE_KEY: privateKey },
      args: [
        '--native',
        '--confirm-handler',
        oldHandler,
        '--execute',
        '--confirm-preview',
        `0x${'33'.repeat(32)}`,
      ],
      migration: migration({
        frontendSwitch: { status: 'completed' },
        status: 'pending-user-command',
        stabilityWindow: {
          status: 'observing',
          minimumHours: 24,
          startedAt: '2026-08-13T10:00:00.000Z',
          completedAt: null,
          evidenceCommit: null,
        },
      }),
      publicClient: publicClient(),
      walletClient: {
        sendTransaction: async () => {
          broadcasts += 1;
        },
      },
    }),
    /stability window is complete/,
  );
  assert.equal(broadcasts, 0);
});
