import assert from 'node:assert/strict';
import test from 'node:test';
import { nonceReport } from '../../shared/production-router.mjs';

const state = (latest, pending = latest) => ({ latest, pending, vacant: true });
test('matching CA nonces can deploy without filler transactions', () => {
  assert.ok(nonceReport([state(0), state(0)], 0).every(s => !s.blocked && s.fillTransactions === 0));
});
test('nonce mismatch stops and reports manual fill counts', () => {
  const report = nonceReport([state(0), state(3), state(1)], 3);
  assert.deepEqual(report.map(s => s.fillTransactions), [3, 0, 2]);
  assert.deepEqual(report.map(s => s.blocked), [true, false, true]);
});
test('pending or failed creation cannot be treated as unused nonce', () => {
  assert.equal(nonceReport([state(0, 1)], 0)[0].fillTransactions, null);
  const failed = nonceReport([state(1)], 0)[0];
  assert.equal(failed.blocked, true);
  assert.equal(failed.fillTransactions, null);
  assert.match(failed.reason, /重新规划/);
});
test('only verified completed chains are excluded on resume', () => {
  const report = nonceReport([{ ...state(8), completed: true, vacant: false }, state(0)], 0);
  assert.ok(report.every(s => !s.blocked));
  assert.equal(report[1].fillTarget, 0);
  assert.equal(nonceReport([{ ...state(1), completed: true, error: 'receipt mismatch' }], 0)[0].blocked, true);
});
test('occupied CREATE address and unavailable RPC stop deployment', () => {
  assert.equal(nonceReport([{ ...state(0), vacant: false }], 0)[0].blocked, true);
  assert.equal(nonceReport([{ error: 'RPC unavailable' }], 0)[0].blocked, true);
});
