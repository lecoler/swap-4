import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, getContractAddress, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { deployHandlerCandidate } from './deploy-handler.mjs';
import { fundHandlerCandidate } from './fund-handler.mjs';
import { getHandlerMigrationChain } from './chains.mjs';
import { parseHandlerMigration } from './migration-config.mjs';

const config = getHandlerMigrationChain('base');
const privateKey = `0x${'11'.repeat(32)}`;
const owner = privateKeyToAccount(privateKey).address;
const oldHandler = getAddress('0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10');
const newHandler = getAddress('0x2Ce636d6240f8955d085a896e12429f8B3c7db26');
const oldCode = '0x6000';
const newCode = '0x6002';

function migration(newHandlerRecord = null) {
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
    newHandler: newHandlerRecord,
    frontendSwitch: null,
    withdrawal: { status: 'not-ready', txHash: null },
  }, config);
}

test('deployment preview cannot call the wallet client', async () => {
  let broadcasts = 0;
  const nonce = 7;
  const artifact = {
    abi: [],
    creation: '0x6001',
    creationBytes: 2,
    creationHash: keccak256('0x6001'),
    runtimeBytes: 2,
    runtimeHash: keccak256(newCode),
    sourceSha256: '11'.repeat(32),
    compiler: config.compiler,
  };
  const publicClient = {
    getChainId: async () => config.chainId,
    getBytecode: async ({ address }) => address === oldHandler ? oldCode : undefined,
    readContract: async () => owner,
    getBalance: async () => 1_000_000_000_000_000_000n,
    getTransactionCount: async () => nonce,
    estimateFeesPerGas: async () => ({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    }),
    estimateGas: async () => 100n,
  };
  const result = await deployHandlerCandidate({
    config,
    env: { PRIVATE_KEY: privateKey },
    migration: migration(),
    publicClient,
    walletClient: {
      deployContract: async () => {
        broadcasts += 1;
      },
    },
    artifact,
  });
  assert.equal(result.transactionBroadcast, false);
  assert.equal(broadcasts, 0);
  assert.equal(
    result.preview.predictedContract,
    getContractAddress({ from: owner, nonce: BigInt(nonce) }),
  );
});

test('deployment execution rejects missing exact confirmations', async () => {
  await assert.rejects(
    deployHandlerCandidate({
      config,
      env: { PRIVATE_KEY: privateKey },
      args: ['--execute'],
      migration: migration(),
    }),
    /requires chain, from, contract, creation, and preview confirmations/,
  );
});

test('funding preview cannot call the wallet client', async () => {
  let broadcasts = 0;
  const currentMigration = migration({
    address: newHandler,
    deploymentTxHash: `0x${'33'.repeat(32)}`,
    deploymentBlock: '3',
    owner,
    creationHash: keccak256('0x6001'),
    runtimeHash: keccak256(newCode),
    runtimeBytes: 2,
    sourceSha256: '11'.repeat(32),
    fundingTxHash: null,
    fundedAmountWei: null,
  });
  const publicClient = {
    getChainId: async () => config.chainId,
    getBytecode: async () => newCode,
    readContract: async () => owner,
    getBalance: async ({ address }) => address === newHandler
      ? 0n
      : 1_000_000_000_000_000_000n,
    getTransactionCount: async () => 8,
    estimateFeesPerGas: async () => ({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    }),
    estimateGas: async () => 21_000n,
  };
  const result = await fundHandlerCandidate({
    config,
    env: { PRIVATE_KEY: privateKey },
    migration: currentMigration,
    publicClient,
    walletClient: {
      sendTransaction: async () => {
        broadcasts += 1;
      },
    },
  });
  assert.equal(result.transactionBroadcast, false);
  assert.equal(result.preview.amountWei, '100000000000000');
  assert.equal(broadcasts, 0);
});

test('funding execution rejects missing exact confirmations', async () => {
  const currentMigration = migration({
    address: newHandler,
    deploymentTxHash: `0x${'33'.repeat(32)}`,
    deploymentBlock: '3',
    owner,
    creationHash: keccak256('0x6001'),
    runtimeHash: keccak256(newCode),
    runtimeBytes: 2,
    sourceSha256: '11'.repeat(32),
    fundingTxHash: null,
    fundedAmountWei: null,
  });
  await assert.rejects(
    fundHandlerCandidate({
      config,
      env: { PRIVATE_KEY: privateKey },
      args: ['--execute'],
      migration: currentMigration,
    }),
    /requires chain, from, handler, amount, and preview confirmations/,
  );
});
