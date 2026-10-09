import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak256, toHex } from 'viem';
import { reviewedUpgradeGas } from '../scripts/lib/deployment-preview.mjs';

const payload = { chainId: 4663, row: { estimatedGas: '1000', gasLimit: '1200' } };
const previewHash = keccak256(toHex(JSON.stringify(payload, null, 2) + '\n'));
const saved = { ...payload, previewHash };
test('deployment retries retain reviewed gas and reject increased ceilings or changed previews', () => {
  for (const estimate of [999n, 1001n, 1200n]) assert.deepEqual(reviewedUpgradeGas(saved, previewHash, estimate), { gas: 1200n, originalEstimate: 1000n });
  assert.throws(() => reviewedUpgradeGas(saved, previewHash, 1201n));
  assert.throws(() => reviewedUpgradeGas(saved, previewHash, 0n));
  assert.throws(() => reviewedUpgradeGas({ ...saved, row: { ...saved.row, gasLimit: '1300' } }, previewHash, 1001n));
  assert.throws(() => reviewedUpgradeGas({ ...saved, chainId: 1 }, previewHash, 1001n));
  assert.throws(() => reviewedUpgradeGas(saved, '0x00', 1001n));
  assert.throws(() => reviewedUpgradeGas(undefined, previewHash, 1001n));
});
