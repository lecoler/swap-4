import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, getContractAddress, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { deployHandlerCandidate } from './deploy-handler.mjs';
import { fundHandlerCandidate } from './fund-handler.mjs';
import { getHandlerMigrationChain } from './chains.mjs';
import { parseHandlerMigration } from './migration-config.mjs';
import { verifyHandlerDeployment } from './verify-handler-deployment.mjs';

const config = getHandlerMigrationChain('base');
const verificationTestConfig = { ...config, priceProbe: undefined };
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
  let estimationGasCeiling;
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
    request: async ({ method, params }) => {
      assert.equal(method, 'eth_estimateGas');
      estimationGasCeiling = BigInt(params[0].gas);
      return '0x64';
    },
  };
  const boundedConfig = { ...config, deploymentGasCeiling: 500n };
  const result = await deployHandlerCandidate({
    config: boundedConfig,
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
  assert.equal(estimationGasCeiling, 500n);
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

test('funding preview uses a fixed gas limit after validating the buffered estimate', async () => {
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
    config: { ...config, fundingGasLimit: 30_000n },
    env: { PRIVATE_KEY: privateKey },
    migration: currentMigration,
    publicClient,
  });
  assert.equal(result.preview.gasLimit, '30000');
});

test('funding preview rejects an estimate above its fixed gas limit', async () => {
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
    estimateGas: async () => 26_000n,
  };
  await assert.rejects(
    fundHandlerCandidate({
      config: { ...config, fundingGasLimit: 30_000n },
      env: { PRIVATE_KEY: privateKey },
      migration: currentMigration,
      publicClient,
    }),
    /buffered funding gas 31200 exceeds the fixed limit 30000/,
  );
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

test('completed withdrawal records preserve the public receipt audit fields', () => {
  const value = migration();
  const txHash = `0x${'55'.repeat(32)}`;
  const completed = parseHandlerMigration({
    ...value,
    withdrawal: {
      status: 'completed',
      txHash,
      blockNumber: '10',
      amountWei: '100',
      completedAt: '2026-08-13T09:20:56.000Z',
    },
  }, config);
  assert.deepEqual(completed.withdrawal, {
    status: 'completed',
    txHash,
    blockNumber: '10',
    amountWei: '100',
    completedAt: '2026-08-13T09:20:56.000Z',
  });
});

function deploymentVerificationFixture({ proxySlot = '0x0' } = {}) {
  const artifact = {
    abi: [{
      type: 'function',
      name: 'withdrawAllNative',
      stateMutability: 'nonpayable',
      inputs: [],
      outputs: [],
    }],
    creation: '0x6001',
    creationHash: keccak256('0x6001'),
    runtimeBytes: 2,
    runtimeHash: keccak256(newCode),
    sourceSha256: '11'.repeat(32),
  };
  const transactionHash = `0x${'44'.repeat(32)}`;
  const publicClient = {
    getChainId: async () => config.chainId,
    getTransaction: async () => ({
      from: owner,
      to: null,
      value: 0n,
      input: artifact.creation,
    }),
    getTransactionReceipt: async () => ({
      status: 'success',
      contractAddress: newHandler,
      blockNumber: 4n,
    }),
    getBytecode: async () => newCode,
    readContract: async () => owner,
    getBalance: async () => 0n,
    getStorageAt: async () => proxySlot,
    call: async () => {
      throw new Error('expected revert');
    },
  };
  return { artifact, transactionHash, publicClient };
}

test('deployment verification checks direct creation, runtime, proxy slots and withdrawals', async () => {
  const fixture = deploymentVerificationFixture();
  const result = await verifyHandlerDeployment({
    config: verificationTestConfig,
    handler: newHandler,
    transactionHash: fixture.transactionHash,
    migration: migration(),
    publicClient: fixture.publicClient,
    artifact: fixture.artifact,
  });
  assert.equal(result.handler, newHandler);
  assert.equal(result.balanceWei, '0');
  assert.equal(result.proxySlotsZero, true);
  assert.equal(result.withdrawalGuardsVerified, true);
});

test('deployment verification rejects a non-zero EIP-1967 proxy slot', async () => {
  const fixture = deploymentVerificationFixture({ proxySlot: '0x1' });
  await assert.rejects(
    verifyHandlerDeployment({
      config: verificationTestConfig,
      handler: newHandler,
      transactionHash: fixture.transactionHash,
      migration: migration(),
      publicClient: fixture.publicClient,
      artifact: fixture.artifact,
    }),
    /non-zero EIP-1967 proxy slot/,
  );
});
