import assert from 'node:assert/strict';
import test from 'node:test';
import { keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { parseRobinhoodHandlerDeployment } from './handler-deployment-config.mjs';
import { parseRobinhoodHandlerMigration } from './handler-migration-config.mjs';
import {
  parseWithdrawArguments,
  readWithdrawConfig,
  withdrawHandlerAssets,
} from './withdraw-handler-assets.mjs';

const VALID_PRIVATE_KEY = `0x${'11'.repeat(32)}`;
const TEST_HANDLER = '0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10';
const TEST_TOKEN = '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73';
const DEPLOYMENT = {
  schemaVersion: 1,
  chainId: 4663,
  handlerAddress: TEST_HANDLER,
  deploymentTxHash: `0x${'22'.repeat(32)}`,
};
const TEST_OWNER = privateKeyToAccount(VALID_PRIVATE_KEY).address;
const TEST_CODE = '0x6000';
const MIGRATION = parseRobinhoodHandlerMigration({
  schemaVersion: 1,
  migrationId: 'robinhood-handler-price-v2',
  chainId: 4663,
  fixedTaxSampleWei: '100000000000000',
  oldHandler: {
    address: TEST_HANDLER,
    deploymentTxHash: `0x${'22'.repeat(32)}`,
    deploymentBlock: '1',
    owner: TEST_OWNER,
    runtimeBytes: 2,
    runtimeHash: keccak256(TEST_CODE),
    balanceWeiAtSnapshot: '100',
    snapshotBlock: '2',
    snapshotAt: '2026-08-12T16:18:58+08:00',
  },
  newHandler: null,
  frontendSwitch: null,
  withdrawal: {
    status: 'pending-user-command',
    txHash: null,
  },
});

test('preserves the optional funding transaction hash', () => {
  const fundingTxHash = `0x${'33'.repeat(32)}`;
  assert.deepEqual(
    parseRobinhoodHandlerDeployment({
      ...DEPLOYMENT,
      fundingTxHash,
    }),
    {
      ...DEPLOYMENT,
      fundingTxHash,
      funding: null,
    },
  );
});

test('preserves completed withdrawal receipt audit fields', () => {
  const completed = parseRobinhoodHandlerMigration({
    schemaVersion: 1,
    migrationId: 'robinhood-handler-price-v2',
    chainId: 4663,
    fixedTaxSampleWei: '100000000000000',
    oldHandler: {
      address: TEST_HANDLER,
      deploymentTxHash: `0x${'22'.repeat(32)}`,
      deploymentBlock: '1',
      owner: TEST_OWNER,
      runtimeBytes: 2,
      runtimeHash: keccak256(TEST_CODE),
      balanceWeiAtSnapshot: '100',
      snapshotBlock: '2',
      snapshotAt: '2026-08-12T16:18:58+08:00',
    },
    newHandler: null,
    frontendSwitch: null,
    withdrawal: {
      status: 'completed',
      txHash: `0x${'55'.repeat(32)}`,
      blockNumber: '3',
      amountWei: '100',
      completedAt: '2026-08-13T09:30:00.000Z',
    },
  });

  assert.deepEqual(completed.withdrawal, {
    status: 'completed',
    txHash: `0x${'55'.repeat(32)}`,
    blockNumber: '3',
    amountWei: '100',
    completedAt: '2026-08-13T09:30:00.000Z',
  });
});

test('preserves verified RouteFi exact-output funding metadata', () => {
  const fundingTxHash = `0x${'44'.repeat(32)}`;
  const funding = {
    kind: 'routefi-exact-output',
    initiator: '0x489988D19a52A5a2f450F057F4ADEc9028a70edA',
    requestedAmountWei: '300000000000000',
    receivedAmountWei: '300000173103631',
  };
  assert.deepEqual(
    parseRobinhoodHandlerDeployment({
      ...DEPLOYMENT,
      fundingTxHash,
      funding,
    }),
    {
      ...DEPLOYMENT,
      fundingTxHash,
      funding,
    },
  );
});

test('rejects unsafe RouteFi funding metadata', () => {
  const fundingTxHash = `0x${'44'.repeat(32)}`;
  assert.throws(
    () =>
      parseRobinhoodHandlerDeployment({
        ...DEPLOYMENT,
        fundingTxHash,
        funding: {
          kind: 'routefi-exact-output',
          initiator: '0x489988d19a52a5a2f450f057f4adec9028a70eda',
          requestedAmountWei: '300000000000000',
          receivedAmountWei: '300000173103631',
        },
      }),
    /funding\.initiator must use its exact EIP-55 checksum/,
  );
  assert.throws(
    () =>
      parseRobinhoodHandlerDeployment({
        ...DEPLOYMENT,
        fundingTxHash,
        funding: {
          kind: 'routefi-exact-output',
          initiator: '0x489988D19a52A5a2f450F057F4ADEc9028a70edA',
          requestedAmountWei: '300000000000000',
          receivedAmountWei: '299999999999999',
        },
      }),
    /receivedAmountWei must cover requestedAmountWei/,
  );
});

test('keeps an undeployed Handler explicit as null', () => {
  assert.deepEqual(
    parseRobinhoodHandlerDeployment({
      schemaVersion: 1,
      chainId: 4663,
      handlerAddress: null,
    }),
    {
      schemaVersion: 1,
      chainId: 4663,
      handlerAddress: null,
      deploymentTxHash: null,
      fundingTxHash: null,
      funding: null,
    },
  );
});

test('requires a deployment transaction hash for a deployed Handler', () => {
  assert.throws(
    () =>
      parseRobinhoodHandlerDeployment({
        schemaVersion: 1,
        chainId: 4663,
        handlerAddress: TEST_HANDLER,
      }),
    /deploymentTxHash must be a 32-byte transaction hash/,
  );
});

test('rejects a non-checksummed external Handler address', () => {
  assert.throws(
    () =>
      parseRobinhoodHandlerDeployment({
        schemaVersion: 1,
        chainId: 4663,
        handlerAddress: TEST_HANDLER.toLowerCase(),
      }),
    /exact EIP-55 checksum/,
  );
});

test('reads only RPC and private key from env for native withdrawal', () => {
  const config = readWithdrawConfig({
    env: {
      ROBINHOOD_RPC_URL: 'https://rpc.mainnet.chain.robinhood.com',
      PRIVATE_KEY: VALID_PRIVATE_KEY,
      HANDLER_ADDRESS: 'ignored',
    },
    args: ['--native', '--confirm-handler', TEST_HANDLER],
    migration: MIGRATION,
  });

  assert.equal(config.handlerAddress, TEST_HANDLER);
  assert.equal(config.withdrawal.mode, 'native');
});

test('requires exact independent confirmation for token withdrawal', () => {
  assert.deepEqual(
    parseWithdrawArguments([
      '--token',
      TEST_TOKEN,
      '--confirm-token',
      TEST_TOKEN,
      '--confirm-handler',
      TEST_HANDLER,
    ]),
    {
      mode: 'token',
      token: TEST_TOKEN,
      confirmHandler: TEST_HANDLER,
      execute: false,
      confirmPreview: null,
    },
  );
});

test('rejects missing or mismatched confirmations', () => {
  assert.throws(
    () => parseWithdrawArguments(['--native']),
    /--confirm-handler/,
  );
  assert.throws(
    () =>
      readWithdrawConfig({
        env: {
          ROBINHOOD_RPC_URL: 'https://rpc.mainnet.chain.robinhood.com',
          PRIVATE_KEY: VALID_PRIVATE_KEY,
        },
        args: ['--native', '--confirm-handler', TEST_TOKEN],
        migration: MIGRATION,
      }),
    /must exactly match/,
  );
});

test('requires a fresh preview hash before execution', () => {
  assert.throws(
    () => parseWithdrawArguments([
      '--native',
      '--confirm-handler',
      TEST_HANDLER,
      '--execute',
    ]),
    /--confirm-preview/,
  );
});

test('defaults to a read-only preview without creating a wallet client', async () => {
  let walletWrites = 0;
  const publicClient = {
    getChainId: async () => 4663,
    getBytecode: async () => TEST_CODE,
    readContract: async () => TEST_OWNER,
    getBalance: async () => 100n,
    simulateContract: async (request) => ({ request }),
    estimateContractGas: async () => 100n,
    estimateFeesPerGas: async () => ({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    }),
    getTransactionCount: async () => 7,
  };
  const result = await withdrawHandlerAssets({
    privateKey: VALID_PRIVATE_KEY,
    rpcUrl: 'https://rpc.mainnet.chain.robinhood.com',
    handlerAddress: TEST_HANDLER,
    expectedOwner: TEST_OWNER,
    expectedRuntimeHash: keccak256(TEST_CODE),
    withdrawal: {
      mode: 'native',
      confirmHandler: TEST_HANDLER,
      execute: false,
      confirmPreview: null,
    },
  }, {
    publicClient,
    walletClient: {
      writeContract: async () => {
        walletWrites += 1;
      },
    },
  });

  assert.equal(result.transactionBroadcast, false);
  assert.equal(result.preview.gasLimit, '40000');
  assert.equal(walletWrites, 0);
  assert.match(result.previewHash, /^0x[0-9a-f]{64}$/);
});

test('rejects RPC URLs with username/password credentials', () => {
  assert.throws(
    () =>
      readWithdrawConfig({
        env: {
          ROBINHOOD_RPC_URL: 'https://user:secret@example.com',
          PRIVATE_KEY: VALID_PRIVATE_KEY,
        },
        args: ['--native', '--confirm-handler', TEST_HANDLER],
        migration: MIGRATION,
      }),
    /HTTPS URL without username\/password/,
  );
});
