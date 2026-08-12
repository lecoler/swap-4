import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import {
  fundRobinhoodHandler,
  parseFundArguments,
} from './fund-handler.mjs';
import { parseRobinhoodHandlerMigration } from './handler-migration-config.mjs';

const PRIVATE_KEY = `0x${'11'.repeat(32)}`;
const OWNER = privateKeyToAccount(PRIVATE_KEY).address;
const OLD_HANDLER = getAddress('0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10');
const NEW_HANDLER = getAddress('0x2Ce636d6240f8955d085a896e12429f8B3c7db26');
const OLD_CODE = '0x6000';
const NEW_CODE = '0x6002';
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
  newHandler: {
    address: NEW_HANDLER,
    deploymentTxHash: `0x${'33'.repeat(32)}`,
    deploymentBlock: '3',
    owner: OWNER,
    creationHash: keccak256('0x6001'),
    runtimeHash: keccak256(NEW_CODE),
    runtimeBytes: 2,
    sourceSha256: '11'.repeat(32),
    fundingTxHash: null,
    fundedAmountWei: null,
  },
  frontendSwitch: null,
  withdrawal: { status: 'pending-user-command', txHash: null },
});

test('funding defaults to preview mode', () => {
  assert.equal(parseFundArguments([]).execute, false);
});

test('funding execution requires every exact confirmation', () => {
  assert.throws(
    () => parseFundArguments(['--execute']),
    /requires chain, from, handler, amount, and preview confirmations/,
  );
});

test('funding preview never invokes the wallet client', async () => {
  let broadcasts = 0;
  const publicClient = {
    getChainId: async () => 4663,
    getBytecode: async () => NEW_CODE,
    readContract: async () => OWNER,
    getBalance: async ({ address }) => address === NEW_HANDLER
      ? 0n
      : 1_000_000_000_000_000_000n,
    getTransactionCount: async () => 8,
    estimateFeesPerGas: async () => ({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    }),
    estimateGas: async () => 21_000n,
  };
  const result = await fundRobinhoodHandler({
    env: { PRIVATE_KEY },
    args: [],
    migration: MIGRATION,
    publicClient,
    walletClient: {
      sendTransaction: async () => {
        broadcasts += 1;
      },
    },
  });

  assert.equal(result.transactionBroadcast, false);
  assert.equal(broadcasts, 0);
  assert.equal(result.preview.amountWei, '100000000000000');
  assert.match(result.previewHash, /^0x[0-9a-f]{64}$/);
});
