import assert from 'node:assert/strict';
import test from 'node:test';

import { readWithdrawConfig } from './withdraw-handler-bnb.mjs';

const VALID_PRIVATE_KEY = `0x${'11'.repeat(32)}`;
const HANDLER_ADDRESS = '0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10';

test('accepts an explicitly confirmed checksummed Handler address', () => {
  const config = readWithdrawConfig({
    PRIVATE_KEY: VALID_PRIVATE_KEY,
    HANDLER_ADDRESS,
    CONFIRM_WITHDRAW: HANDLER_ADDRESS,
  });

  assert.equal(config.privateKey, VALID_PRIVATE_KEY);
  assert.equal(config.handlerAddress, HANDLER_ADDRESS);
  assert.equal(config.rpcUrl, 'https://bsc-dataseed.binance.org');
});

test('rejects an invalid private key without echoing it', () => {
  assert.throws(
    () =>
      readWithdrawConfig({
        PRIVATE_KEY: 'secret',
        HANDLER_ADDRESS,
        CONFIRM_WITHDRAW: HANDLER_ADDRESS,
      }),
    /PRIVATE_KEY must be 0x followed by 64 hex characters/,
  );
});

test('requires the exact Handler address as explicit confirmation', () => {
  assert.throws(
    () =>
      readWithdrawConfig({
        PRIVATE_KEY: VALID_PRIVATE_KEY,
        HANDLER_ADDRESS,
        CONFIRM_WITHDRAW: 'YES',
      }),
    /CONFIRM_WITHDRAW must exactly match HANDLER_ADDRESS/,
  );
});

test('rejects a non-checksummed Handler address', () => {
  const lowerCaseAddress = HANDLER_ADDRESS.toLowerCase();
  assert.throws(
    () =>
      readWithdrawConfig({
        PRIVATE_KEY: VALID_PRIVATE_KEY,
        HANDLER_ADDRESS: lowerCaseAddress,
        CONFIRM_WITHDRAW: lowerCaseAddress,
      }),
    /HANDLER_ADDRESS must use its exact EIP-55 checksum/,
  );
});
