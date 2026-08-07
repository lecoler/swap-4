import assert from 'node:assert/strict';
import test from 'node:test';

import { parseRobinhoodHandlerDeployment } from './handler-deployment-config.mjs';
import {
  parseWithdrawArguments,
  readWithdrawConfig,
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
          ROBINHOOD_RPC_URL: 'https://rpc.mainnet.chain.robinhood.com',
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
          ROBINHOOD_RPC_URL: 'https://user:secret@example.com',
          PRIVATE_KEY: VALID_PRIVATE_KEY,
        },
        args: ['--native', '--confirm-handler', TEST_HANDLER],
        deployment: DEPLOYMENT,
      }),
    /HTTPS URL without username\/password/,
  );
});
