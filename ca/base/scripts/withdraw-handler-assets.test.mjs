import assert from 'node:assert/strict';
import test from 'node:test';

import { parseBaseHandlerDeployment } from './handler-deployment-config.mjs';
import {
  parseWithdrawArguments,
  readWithdrawConfig,
} from './withdraw-handler-assets.mjs';

const VALID_PRIVATE_KEY = `0x${'11'.repeat(32)}`;
const TEST_HANDLER = '0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10';
const TEST_TOKEN = '0x4200000000000000000000000000000000000006';
const DEPLOYMENT = {
  schemaVersion: 1,
  chainId: 8453,
  handlerAddress: TEST_HANDLER,
};

test('preserves deployment and funding transaction hashes', () => {
  const deploymentTxHash = `0x${'22'.repeat(32)}`;
  const fundingTxHash = `0x${'33'.repeat(32)}`;
  assert.deepEqual(
    parseBaseHandlerDeployment({
      ...DEPLOYMENT,
      deploymentTxHash,
      fundingTxHash,
    }),
    {
      ...DEPLOYMENT,
      deploymentTxHash,
      fundingTxHash,
    },
  );
});

test('keeps an undeployed Handler explicit as null', () => {
  assert.deepEqual(
    parseBaseHandlerDeployment({
      schemaVersion: 1,
      chainId: 8453,
      handlerAddress: null,
      deploymentTxHash: null,
      fundingTxHash: null,
    }),
    {
      schemaVersion: 1,
      chainId: 8453,
      handlerAddress: null,
      deploymentTxHash: null,
      fundingTxHash: null,
    },
  );
});

test('rejects a non-checksummed external Handler address', () => {
  assert.throws(
    () =>
      parseBaseHandlerDeployment({
        schemaVersion: 1,
        chainId: 8453,
        handlerAddress: TEST_HANDLER.toLowerCase(),
      }),
    /exact EIP-55 checksum/,
  );
});

test('reads only RPC and private key from env for native withdrawal', () => {
  const config = readWithdrawConfig({
    env: {
      BASE_RPC_URL: 'https://mainnet.base.org',
      PRIVATE_KEY: VALID_PRIVATE_KEY,
      HANDLER_ADDRESS: 'ignored',
    },
    args: ['--native', '--confirm-handler', TEST_HANDLER],
    deployment: DEPLOYMENT,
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
          BASE_RPC_URL: 'https://mainnet.base.org',
          PRIVATE_KEY: VALID_PRIVATE_KEY,
        },
        args: ['--native', '--confirm-handler', TEST_TOKEN],
        deployment: DEPLOYMENT,
      }),
    /must exactly match/,
  );
});

test('rejects RPC URLs with username/password credentials', () => {
  assert.throws(
    () =>
      readWithdrawConfig({
        env: {
          BASE_RPC_URL: 'https://user:secret@example.com',
          PRIVATE_KEY: VALID_PRIVATE_KEY,
        },
        args: ['--native', '--confirm-handler', TEST_HANDLER],
        deployment: DEPLOYMENT,
      }),
    /HTTPS URL without username\/password/,
  );
});
