import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { keccak256, toHex } from 'viem';
import { bscDeployment, DEPLOYMENT, BSC_NAMES } from '../scripts/deployment.mjs';
import { validatePreview } from '../../shared/deploy.mjs';
import { verifyFrontendAbi } from '../../shared/generate-frontend.mjs';
import { json } from '../../robinhood/scripts/validate-chain.mjs';

test('BSC variant preserves frozen router address, immutable dependencies and reviewed bytecode', async () => {
  const plan = JSON.parse(await fs.readFile(new URL('../../shared/deployments/router-v4.json', import.meta.url), 'utf8'));
  const auxiliary = '0x2222222222222222222222222222222222222222', fixture = await bscDeployment({ owner: plan.deployer, auxiliary });
  assert.equal(fixture.rows.length, 24);assert.equal(fixture.rows[0].address, plan.address);
  const payload = { chainId: 56, status: 'ready-for-review', owner: plan.deployer, auxiliary, router: plan.address, routerNonce: 0,
    routerVariant: DEPLOYMENT.routerVariant, sourceHash: fixture.artifacts.SwapExecutor.sourceHash, gasPriceCapWei: '10',
    rows: fixture.rows.map((r) => ({ ...Object.fromEntries(Object.entries(r).filter(([key]) => key !== 'data')), estimatedGas: '100', gasLimit: '120' })) };
  const saved = { ...payload, previewHash: keccak256(toHex(json(payload))) };
  assert.doesNotThrow(() => validatePreview(saved, saved.previewHash, fixture, plan, 56, DEPLOYMENT.routerVariant));
  assert.throws(() => validatePreview(saved, saved.previewHash, fixture, plan, 56), /variant changed/);
  for (const field of ['creationHash', 'runtimeHash', 'constructorArgs', 'nonce']) {
    const changed = { ...fixture, rows: [{ ...fixture.rows[0], [field]: 'changed' }, ...fixture.rows.slice(1)] };
    assert.throws(() => validatePreview(saved, saved.previewHash, changed, plan, 56, DEPLOYMENT.routerVariant), /Reviewed row changed/);
  }
  await verifyFrontendAbi(fixture.artifacts);
  const core = { contracts: {} }, market = { contracts: {} }, contracts = Object.fromEntries(fixture.rows.map((r) => [r.name, r.address]));
  DEPLOYMENT.frontend({ core, market, contracts });
  assert.equal(Object.keys(core.sourceAdapters).length, 8);
  for (const name of BSC_NAMES.filter((n) => n.endsWith('Reader') || n.endsWith('CurveAdapter')))assert.equal(market.contracts[name], contracts[name]);
});
