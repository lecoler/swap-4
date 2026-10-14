import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { keccak256, toHex } from 'viem';
import { executeRow, validatePreview, verifyRecord } from '../scripts/deploy.mjs';
import { ethereumDeployment } from '../scripts/deployment.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';

test('preview is bound to frozen implementation, roles, constructor arguments, nonce and bytecode', async () => {
  const plan = JSON.parse(await fs.readFile(new URL('../../shared/deployments/router-v4.json', import.meta.url), 'utf8'));
  const auxiliary = '0x2222222222222222222222222222222222222222';
  const fixture = await ethereumDeployment({ owner: plan.deployer, auxiliary });
  const payload = { chainId: 1, status: 'ready-for-review', owner: plan.deployer, auxiliary, router: plan.address, routerNonce: 0,
    sourceHash: fixture.artifacts.SwapExecutor.sourceHash, gasPriceCapWei: '10',
    rows: fixture.rows.map(({ data, ...row }) => ({ ...row, estimatedGas: '100', gasLimit: '120' })) };
  const saved = { ...payload, previewHash: keccak256(toHex(json(payload))) };
  assert.doesNotThrow(() => validatePreview(saved, saved.previewHash, fixture, plan));
  assert.throws(() => validatePreview({ ...saved, auxiliary: plan.deployer }, saved.previewHash, fixture, plan), /changed/);
  assert.throws(() => validatePreview(saved, '0x00', fixture, plan), /changed/);
  for (const field of ['nonce', 'address', 'creationHash', 'runtimeHash', 'constructorArgs', 'valueWei']) {
    const changed = { ...fixture, rows: [{ ...fixture.rows[0], [field]: 'changed' }, ...fixture.rows.slice(1)] };
    assert.throws(() => validatePreview(saved, saved.previewHash, changed, plan), /Reviewed row changed/);
  }
});

function harness(overrides = {}) {
  const events = [], data = '0x6000', signed = '0x12', transactionHash = keccak256(signed);
  const row = { name: 'test', deployer: '0x1111111111111111111111111111111111111111', address: '0x2222222222222222222222222222222222222222',
    nonce: 0, valueWei: '0', creationHash: keccak256(data), runtimeHash: keccak256(data), gasLimit: '120' };
  const client = {
    getChainId: async () => 1, getTransactionCount: async () => 0, getGasPrice: async () => 5n, estimateGas: async () => 100n,
    waitForTransactionReceipt: async () => {},
    getTransactionReceipt: async () => ({ status: 'success', contractAddress: row.address, gasUsed: 100n, blockNumber: 1n, effectiveGasPrice: 6n }),
    getTransaction: async () => ({ from: row.deployer, to: null, nonce: 0, value: 0n, input: data }), getCode: async () => data,
    ...overrides,
  };
  const args = { client, row, data, gasPriceCap: 10n,
    signer: { address: row.deployer, signTransaction: async tx => { events.push(['sign', tx]);return signed; } },
    broadcast: async () => { events.push(['broadcast']);return transactionHash; },
    persist: async record => { events.push(['persist', record.status]); },
  };
  return { args, events, transactionHash };
}
test('chain/nonce/pending/gas failures never sign', async () => {
  for (const overrides of [
    { getChainId: async () => 4663 }, { getTransactionCount: async () => 1 },
    { getTransactionCount: async ({ blockTag }) => blockTag === 'pending' ? 1 : 0 },
    { getGasPrice: async () => 20n }, { estimateGas: async () => 121n },
  ]) {
    const h = harness(overrides);
    await assert.rejects(executeRow(h.args));assert.deepEqual(h.events, []);
  }
});
test('one signature, journal before broadcast, verify before confirmation', async () => {
  const h = harness(), result = await executeRow(h.args);
  assert.deepEqual(h.events.map(e => e[0]), ['sign', 'persist', 'broadcast', 'persist']);
  assert.equal(h.events[1][1], 'signed');assert.equal(h.events[3][1], 'confirmed');
  assert.equal(h.events[0][1].chainId, 1);assert.equal(h.events[0][1].nonce, 0);
  assert.equal(result.transactionHash, h.transactionHash);
});
test('unknown receipt remains journaled without automatic replacement; failed receipt is never accepted', async () => {
  const h = harness({ waitForTransactionReceipt: async () => { throw Error('timeout'); } });
  await assert.rejects(executeRow(h.args), /timeout/);
  assert.deepEqual(h.events.map(e => e[0]), ['sign', 'persist', 'broadcast']);
  const failed = harness({ getTransactionReceipt: async () => ({ status: 'reverted' }) });
  await assert.rejects(verifyRecord(failed.args.client, { ...failed.args.row, transactionHash: failed.transactionHash }), /mismatch/);
});
