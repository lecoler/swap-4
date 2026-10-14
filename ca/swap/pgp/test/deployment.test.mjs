import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { keccak256, toHex } from 'viem';
import { validatePreview, executeRow, verifyRecord } from '../../shared/deploy.mjs';
import { verifyFrontendAbi } from '../../shared/generate-frontend.mjs';
import { pgpDeployment, DEPLOYMENT } from '../scripts/deployment.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';
import { estimateWithOverrides } from '../scripts/estimate-gas.mjs';

test('PGP Shanghai variant preserves CREATE address, ABI and deployment wallet separation', async () => {
  const plan = JSON.parse(await fs.readFile(new URL('../../shared/deployments/router-v4.json', import.meta.url), 'utf8'));
  const auxiliary = '0x2222222222222222222222222222222222222222';
  const fixture = await pgpDeployment({ owner: plan.deployer, auxiliary, auxiliaryNonce: 14n });
  await verifyFrontendAbi(fixture.artifacts);
  assert.equal(fixture.rows[0].address, plan.address);assert.equal(fixture.rows.length, 9);
  assert.equal(fixture.rows[1].nonce, 14);assert.equal(fixture.artifacts.SwapExecutor.compiler.evmVersion, 'shanghai');
  assert.equal(fixture.rows.find((r) => r.name === 'TaxSimulator').valueWei, '1000000000000000');
  assert(!fixture.rows.some((r) => /V3Adapter|V4Adapter/.test(r.name)));
  const payload = { chainId: 860621, status: 'ready-for-review', owner: plan.deployer, auxiliary, router: plan.address, routerNonce: 0,
    routerVariant: DEPLOYMENT.routerVariant, sourceHash: fixture.artifacts.SwapExecutor.sourceHash, gasPriceCapWei: '10',
    rows: fixture.rows.map((r) => ({ ...r, data: undefined, estimatedGas: '100', gasLimit: '120' })) };
  const saved = { ...payload, previewHash: keccak256(toHex(json(payload))) };
  assert.doesNotThrow(() => validatePreview(saved, saved.previewHash, fixture, plan, 860621, DEPLOYMENT.routerVariant));
  assert.throws(() => validatePreview(saved, saved.previewHash, fixture, plan, 860621), /variant changed/);
  let signed = false;
  const row = fixture.rows[0];
  await assert.rejects(executeRow({ row, data: row.data, chainId: 860621, gasPriceCap: 10n,
    client: { getChainId: async () => 860621, getTransactionCount: async () => 1, getGasPrice: async () => 1n },
    signer: { address: row.deployer, signTransaction: async () => { signed = true; } } }), /Nonce changed/);
  assert.equal(signed, false);
});
test('PGP gas fallback returns a successful bound and does not swallow transport failures', async () => {
  const threshold = 4_285_009n;
  const request = async ({ params }) => { if (BigInt(params[0].gas) < threshold) throw { details: 'out of gas' };return '0x00'; };
  const result = await estimateWithOverrides({ request }, {}, {});
  assert(result >= threshold && result - threshold <= 10_000n);
  await assert.rejects(estimateWithOverrides({ request: async () => { throw Error('network unavailable'); } }, {}, {}), /network/);
});

test('PGP legacy receipt uses transaction gas price without guessing dynamic fees', async () => {
  const address = '0x1111111111111111111111111111111111111111', deployer = '0x2222222222222222222222222222222222222222';
  const row = { name: 'SwapExecutor', address, deployer, nonce: 0, valueWei: '0', creationHash: keccak256('0x00'), runtimeHash: keccak256('0x01') };
  const tx = { from: deployer, to: null, nonce: 0, value: 0n, input: '0x00', gasPrice: 30n };
  const receipt = { status: 'success', contractAddress: address, blockNumber: 1n, gasUsed: 100n, effectiveGasPrice: null };
  const client = { getTransactionReceipt: async () => receipt, getTransaction: async () => tx, getCode: async () => '0x01' };
  assert.equal((await verifyRecord(client, row)).effectiveGasPrice, '30');
  tx.maxFeePerGas = 50n;
  await assert.rejects(verifyRecord(client, row), /Gas price missing/);
  receipt.effectiveGasPrice = 32n;
  assert.equal((await verifyRecord(client, row)).effectiveGasPrice, '32');
});
