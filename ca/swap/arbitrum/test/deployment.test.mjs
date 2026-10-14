import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { URL } from 'node:url';
import { keccak256, toHex } from 'viem';
import { validatePreview, executeRow } from '../../shared/deploy.mjs';
import { verifyFrontendAbi } from '../../shared/generate-frontend.mjs';
import { arbitrumDeployment } from '../scripts/deployment.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';

test('Arbitrum uses the frozen router and ABI with separate auxiliary deployment nonces', async () => {
  const plan = JSON.parse(await fs.readFile(new URL('../../shared/deployments/router-v4.json', import.meta.url), 'utf8'));
  const auxiliary = '0x2222222222222222222222222222222222222222';
  const fixture = await arbitrumDeployment({ owner: plan.deployer, auxiliary, auxiliaryNonce: 8n });
  await verifyFrontendAbi(fixture.artifacts);
  const payload = { chainId: 42161, status: 'ready-for-review', owner: plan.deployer, auxiliary, router: plan.address, routerNonce: 0,
    sourceHash: fixture.artifacts.SwapExecutor.sourceHash, gasPriceCapWei: '10',
    rows: fixture.rows.map((r) => ({ ...r, data: undefined, estimatedGas: '100', gasLimit: '120' })) };
  const saved = { ...payload, previewHash: keccak256(toHex(json(payload))) };
  assert.equal(fixture.rows[0].address, plan.address);
  assert.equal(fixture.rows[1].nonce, 8);
  assert.equal(fixture.rows.length, 11);
  assert.equal(fixture.rows.at(-1).valueWei, '1000000000000000');
  assert.doesNotThrow(() => validatePreview(saved, saved.previewHash, fixture, plan, 42161));
  assert.throws(() => validatePreview(saved, saved.previewHash, fixture, plan, 8453), /changed/);
});

test('Arbitrum stops before signing on nonce or gas-budget mismatch', async () => {
  const data = '0x6000', row = { deployer: '0x1111111111111111111111111111111111111111', creationHash: keccak256(data), nonce: 0, valueWei: '0', gasLimit: '120' };
  let signed = false;
  const client = { getChainId: async () => 42161, getTransactionCount: async () => 0, getGasPrice: async () => 1n, estimateGas: async () => 121n };
  const args = { row, data, chainId: 42161, gasPriceCap: 10n, client,
    signer: { address: row.deployer, signTransaction: async () => { signed = true;throw Error('unexpected'); } } };
  await assert.rejects(executeRow(args), /gas estimate/);
  await assert.rejects(executeRow({ ...args, client: { ...client, getTransactionCount: async () => 1 } }), /Nonce changed/);
  assert.equal(signed, false);
});
