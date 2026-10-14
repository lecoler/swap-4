import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { keccak256, toHex } from 'viem';
import { validatePreview, executeRow } from '../../shared/deploy.mjs';
import { baseDeployment } from '../scripts/deployment.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';

test('Base preview keeps the frozen router at nonce zero and separates the two deployment roles', async () => {
  const plan = JSON.parse(await fs.readFile(new URL('../../shared/deployments/router-v4.json', import.meta.url), 'utf8'));
  const auxiliary = '0x2222222222222222222222222222222222222222';
  const fixture = await baseDeployment({ owner: plan.deployer, auxiliary, auxiliaryNonce: 8n });
  const payload = { chainId: 8453, status: 'ready-for-review', owner: plan.deployer, auxiliary, router: plan.address, routerNonce: 0,
    sourceHash: fixture.artifacts.SwapExecutor.sourceHash, gasPriceCapWei: '10',
    rows: fixture.rows.map((r) => ({ ...r, data: undefined, estimatedGas: '100', gasLimit: '120', extraFeeCapWei: '10' })) };
  const saved = { ...payload, previewHash: keccak256(toHex(json(payload))) };
  assert.equal(fixture.rows[0].address, plan.address);
  assert.equal(fixture.rows[1].nonce, 8);
  assert.equal(fixture.rows.at(-1).valueWei, '1000000000000000');
  assert.doesNotThrow(() => validatePreview(saved, saved.previewHash, fixture, plan, 8453));
  assert.throws(() => validatePreview(saved, saved.previewHash, fixture, plan, 1), /changed/);
});

test('Base L1/operator fee growth and wrong-chain RPC stop before any signature', async () => {
  const data = '0x6000', row = { deployer: '0x1111111111111111111111111111111111111111', creationHash: keccak256(data),
    nonce: 0, valueWei: '0', gasLimit: '120', extraFeeCapWei: '10' };
  let signed = false;
  const args = { row, data, chainId: 8453, gasPriceCap: 10n, extraFees: async () => 11n,
    signer: { address: row.deployer, signTransaction: async () => { signed = true;throw Error('unexpected'); } },
    client: { getChainId: async () => 8453, getTransactionCount: async () => 0, getGasPrice: async () => 1n, estimateGas: async () => 100n } };
  await assert.rejects(executeRow(args), /L1\/operator/);assert.equal(signed, false);
  await assert.rejects(executeRow({ ...args, client: { ...args.client, getChainId: async () => 1 } }), /chain changed/);
  assert.equal(signed, false);
});
