import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { URL } from 'node:url';

import { getAddress, isAddress } from 'viem';

const ROOT = new URL('../', import.meta.url);

async function read(relative) {
  return readFile(new URL(relative, ROOT), 'utf8');
}

test('fixture addresses are exact EIP-55 and the sample is 0.001 BNB', async () => {
  const fixture = JSON.parse(await read('test/fixtures/bsc-mainnet.json'));
  assert.equal(fixture.chainId, 56);
  assert.equal(fixture.nativeSampleWei, '1000000000000000');
  assert.equal(fixture.contracts.quoteFacade, '0x58cf283adB14B4cB489674D22163c279b3043524');
  assert.equal(fixture.contracts.executor, '0x6bb474e4BCBCE51cC10B0be2F1D37B40AF43331b');
  for (const address of [
    ...Object.values(fixture.contracts),
    ...Object.values(fixture.tokens).map((token) => token.address),
  ]) {
    assert.equal(isAddress(address, { strict: true }), true, address);
    assert.equal(getAddress(address), address, address);
  }
});

test('exactly three deployable helper contracts expose the frozen entrypoints', async () => {
  const sources = await Promise.all([
    read('PoolClassifierV1.sol'),
    read('TokenPriceLensV1.sol'),
    read('UnifiedTaxSimulatorV1.sol'),
  ]);
  assert.match(sources[0], /contract PoolClassifierV1/);
  assert.match(sources[0], /function classifyTokens\s*\(/);
  assert.match(sources[1], /contract TokenPriceLensV1/);
  assert.match(sources[1], /function getTokenPrices\s*\(/);
  assert.match(sources[2], /contract UnifiedTaxSimulatorV1/);
  assert.match(sources[2], /function simulatePathTax\s*\(/);
  assert.match(sources[2], /function simulateTransferTax\s*\(/);
  assert.doesNotMatch(sources.join('\n'), /priceSchemaVersion|simulatorSchemaVersion/);
});

test('deployment scripts never inspect the deployer balance or enumerate environment values', async () => {
  const scripts = await Promise.all([
    read('scripts/deploy-helpers.mjs'),
    read('scripts/fund-simulator.mjs'),
  ]);
  for (const source of scripts) {
    assert.match(source, /process\.env\.PRIVATE_KEY/);
    assert.doesNotMatch(source, /getBalance\s*\(\s*\{\s*address:\s*account\.address|eth_getBalance|Object\.(keys|entries)\(process\.env\)|console\.[a-z]+\([^\n]*PRIVATE_KEY/);
  }
});
