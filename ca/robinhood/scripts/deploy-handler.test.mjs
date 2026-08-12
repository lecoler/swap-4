import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, getContractAddress, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import {
  deployRobinhoodHandler,
  parseDeployArguments,
} from './deploy-handler.mjs';
import { parseRobinhoodHandlerMigration } from './handler-migration-config.mjs';

const PRIVATE_KEY = `0x${'11'.repeat(32)}`;
const OWNER = privateKeyToAccount(PRIVATE_KEY).address;
const OLD_HANDLER = getAddress('0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10');
const OLD_CODE = '0x6000';
const NONCE = 7;
const PREDICTED = getContractAddress({
  from: OWNER,
  nonce: BigInt(NONCE),
});
const MIGRATION = parseRobinhoodHandlerMigration({
  schemaVersion: 1,
  migrationId: 'robinhood-handler-price-v2',
  chainId: 4663,
  fixedTaxSampleWei: '100000000000000',
  oldHandler: {
    address: OLD_HANDLER,
    deploymentTxHash: `0x${'22'.repeat(32)}`,
    deploymentBlock: '1',
    owner: OWNER,
    runtimeBytes: 2,
    runtimeHash: keccak256(OLD_CODE),
    balanceWeiAtSnapshot: '100',
    snapshotBlock: '2',
    snapshotAt: '2026-08-12T16:18:58+08:00',
  },
  newHandler: null,
  frontendSwitch: null,
  withdrawal: { status: 'pending-user-command', txHash: null },
});
const ARTIFACT = {
  abi: [],
  creation: '0x6001',
  creationBytes: 2,
  creationHash: keccak256('0x6001'),
  runtimeBytes: 2,
  runtimeHash: keccak256('0x6002'),
  sourceSha256: '11'.repeat(32),
};

test('deployment defaults to preview mode', () => {
  assert.deepEqual(parseDeployArguments([]), {
    execute: false,
    confirmations: {
      chain: null,
      from: null,
      contract: null,
      creation: null,
      preview: null,
    },
  });
});

test('deployment execution requires every exact confirmation', () => {
  assert.throws(
    () => parseDeployArguments(['--execute']),
    /requires chain, from, contract, creation, and preview confirmations/,
  );
});

test('deployment preview never invokes the wallet client', async () => {
  let broadcasts = 0;
  const publicClient = {
    getChainId: async () => 4663,
    getBytecode: async ({ address }) => address === OLD_HANDLER
      ? OLD_CODE
      : undefined,
    readContract: async () => OWNER,
    getBalance: async () => 1_000_000_000_000_000_000n,
    getTransactionCount: async () => NONCE,
    estimateFeesPerGas: async () => ({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    }),
    estimateGas: async () => 100n,
  };
  const result = await deployRobinhoodHandler({
    env: { PRIVATE_KEY },
    args: [],
    migration: MIGRATION,
    publicClient,
    walletClient: {
      deployContract: async () => {
        broadcasts += 1;
      },
    },
    artifact: ARTIFACT,
  });

  assert.equal(result.transactionBroadcast, false);
  assert.equal(result.preview.predictedContract, PREDICTED);
  assert.equal(broadcasts, 0);
  assert.match(result.previewHash, /^0x[0-9a-f]{64}$/);
});
