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
  assert.equal(fixture.contracts.quoteFacade, '0xa0678E48bFB48FDFc69Dd147924356e0B04A13Fd');
  assert.equal(fixture.contracts.executor, '0x649924bC268F4fDbc75BAC26E6a5BA3e69c1afCC');
  for (const address of [
    ...Object.values(fixture.contracts),
    ...Object.values(fixture.tokens).map((token) => token.address),
  ]) {
    assert.equal(isAddress(address, { strict: true }), true, address);
    assert.equal(getAddress(address), address, address);
  }
});

test('V21 integration validation never falls back to the retired Exact Output lane', async () => {
  const source = await read('scripts/validate-v7-integration.mjs');
  assert.doesNotMatch(source, /EXACT_OUTPUT_COMPAT|exactOutputCompatibility/);
  assert.match(source, /args: \[request, plan, ACCOUNT, plan\.maxAmountIn, ATTEMPT_GAS\]/);
  assert.match(source, /to: EXECUTOR/);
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
  assert.match(sources[1], /function getPairTokenPrices\s*\(/);
  assert.match(sources[1], /struct PairReconciliation\s*\{/);
  assert.match(sources[1], /_validPairRoute\s*\(/);
  assert.match(sources[1], /_derivePairPrice\s*\(/);
  assert.match(sources[1], /uint32, bool\);/);
  assert.match(sources[1], /PRICE_PROBE_USD_X18 = 1e16/);
  assert.match(sources[1], /quoteCachedExactInputV7\.selector/);
  assert.match(
    sources[1],
    /initialQuoteLiquidity;[\s\S]*initialTokenLiquidity;[\s\S]*currentQuoteLiquidity;[\s\S]*currentTokenLiquidity;[\s\S]*remainingForSale;[\s\S]*totalRaised;[\s\S]*lastPrice;/,
  );
  assert.doesNotMatch(sources[1], /uint256 reserveToken;[\s\S]*uint256 reserveQuote;/);
  assert.match(sources[2], /contract UnifiedTaxSimulatorV1/);
  assert.match(sources[2], /function simulatePathTax\s*\(/);
  assert.match(sources[2], /function simulateTransferTax\s*\(/);
  assert.doesNotMatch(sources.join('\n'), /priceSchemaVersion|simulatorSchemaVersion/);
});

test('deployment scripts never inspect the deployer balance or enumerate environment values', async () => {
  const scripts = await Promise.all([
    read('scripts/deploy-helpers.mjs'),
    read('scripts/fund-simulator.mjs'),
    read('scripts/upgrade-price-lens.mjs'),
  ]);
  for (const source of scripts) {
    assert.match(source, /process\.env\.PRIVATE_KEY/);
    assert.doesNotMatch(source, /getBalance\s*\(\s*\{\s*address:\s*account\.address|eth_getBalance|Object\.(keys|entries)\(process\.env\)|console\.[a-z]+\([^\n]*PRIVATE_KEY/);
  }
});
