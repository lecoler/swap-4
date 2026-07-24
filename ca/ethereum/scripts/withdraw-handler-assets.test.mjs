import assert from 'node:assert/strict';
import test from 'node:test';

import { parseEthereumHandlerDeployment } from './handler-deployment-config.mjs';
import {
  parseWithdrawArguments,
  readWithdrawConfig,
} from './withdraw-handler-assets.mjs';

const VALID_PRIVATE_KEY = `0x${'11'.repeat(32)}`;
const TEST_HANDLER = '0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10';
const TEST_TOKEN = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const DEPLOYMENT = {
  schemaVersion: 1,
  chainId: 1,
  handlerAddress: TEST_HANDLER,
  deploymentTxHash: `0x${'22'.repeat(32)}`,
};

test('preserves the optional funding transaction hash', () => {
  const fundingTxHash = `0x${'33'.repeat(32)}`;
  assert.deepEqual(
    parseEthereumHandlerDeployment({
      ...DEPLOYMENT,
      fundingTxHash,
    }),
    {
      ...DEPLOYMENT,
      fundingTxHash,
    },
  );
});

test('keeps an undeployed Handler explicit as null', () => {
  assert.deepEqual(
    parseEthereumHandlerDeployment({
      schemaVersion: 1,
      chainId: 1,
      handlerAddress: null,
    }),
    {
      schemaVersion: 1,
      chainId: 1,
      handlerAddress: null,
      deploymentTxHash: null,
      fundingTxHash: null,
    },
  );
});

test('requires a deployment transaction hash for a deployed Handler', () => {
  assert.throws(
    () =>
      parseEthereumHandlerDeployment({
        schemaVersion: 1,
        chainId: 1,
        handlerAddress: TEST_HANDLER,
      }),
    /deploymentTxHash must be a 32-byte transaction hash/,
  );
});

test('rejects a non-checksummed external Handler address', () => {
  assert.throws(
    () =>
      parseEthereumHandlerDeployment({
        schemaVersion: 1,
        chainId: 1,
        handlerAddress: TEST_HANDLER.toLowerCase(),
      }),
    /exact EIP-55 checksum/,
  );
});

test('reads only RPC and private key from env for native withdrawal', () => {
  const config = readWithdrawConfig({
    env: {
      ETHEREUM_RPC_URL: 'https://ethereum-rpc.publicnode.com',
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
          ETHEREUM_RPC_URL: 'https://ethereum-rpc.publicnode.com',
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
          ETHEREUM_RPC_URL: 'https://user:secret@example.com',
          PRIVATE_KEY: VALID_PRIVATE_KEY,
        },
        args: ['--native', '--confirm-handler', TEST_HANDLER],
        deployment: DEPLOYMENT,
      }),
    /HTTPS URL without username\/password/,
  );
});
