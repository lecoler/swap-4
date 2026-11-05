import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeErrorResult } from 'viem';
import { compileBsc } from '../scripts/compile.mjs';
import { localVM, USER, OTHER, MAX } from '../../robinhood/test/vm.mjs';

const build = compileBsc({ tests: true, transformInput(input) {
  delete input.sources['shared/test/FastPathMocks.sol'];
  input.settings.outputSelection={'*':Object.fromEntries(['MockWrapped','MockToken','OfficialDebitMock','DirectDebitAdapterMock',
    'SwapExecutorBsc','CurveInverseHarness'].map(name=>[name,['abi','evm.bytecode.object','evm.deployedBytecode.object']]))};
  return input;
} });
test('curve EO brackets zero-output units, denomination differences and capacity-reverting probes', async () => {
  const { artifacts } = await build, e = await localVM(artifacts, { chainId: 56 }), curve = await e.deploy('CurveInverseHarness');
  for (const [n, d, cap, target] of [[1n, 2n, 2000n, 999n], [1n, 1000000n, 10n ** 20n, 1n], [10n ** 18n, 1n, 10n ** 20n, 10n ** 30n]]) {
    await e.call(curve, 'configure', [n, d, cap]);const [input, output] = await e.call(curve, 'solve', [target]);
    const minimum = (target * d + n - 1n) / n;
    assert(input >= minimum && input <= cap);assert(output >= target);assert(input - minimum <= minimum / 1000000n + 1n);
  }
  await e.call(curve, 'configure', [1n, 2n, 100n]);await assert.rejects(() => e.call(curve, 'solve', [51n]));
});
async function setup() {
  const { artifacts } = await build, e = await localVM(artifacts, { chainId: 56 });
  const weth = await e.deploy('MockWrapped'), input = await e.deploy('MockToken', [0]), output = await e.deploy('MockToken', [0]);
  const manager = await e.deploy('OfficialDebitMock');
  const main = await e.deploy('SwapExecutorBsc', [USER, weth.address, output.address, manager.address, manager.address]);
  await e.call(main, 'setFeeConfig', [{ recipient: USER, bps: 0n, tokens: [] }]);
  const adapter = await e.deploy('DirectDebitAdapterMock', [main.address, manager.address]);
  await e.call(input, 'mint', [USER, 10000n]); await e.call(input, 'mint', [main.address, 77n]);
  await e.call(output, 'mint', [manager.address, 100000n]);
  await e.call(input, 'approve', [manager.address, MAX]);
  await e.call(adapter, 'configure', [400n, 800n, false, false]);
  const params = { tokens: [input.address, output.address], hopData: ['0x'], recipient: OTHER, context: '0x' };
  const request = { tokenIn: input.address, tokenOut: output.address, recipient: OTHER, amount: 1000n, limit: 700n,
    plan: { segments: [{ segment: { adapter: adapter.address, params }, fundingAmount: 1000n, amountInMax: 1000n, amountOut: 800n }], feeNode: MAX } };
  return { ...e, input, output, main, manager, adapter, request };
}
test('official pulls debit the caller once, preserve inventory, and do not require router allowance', async () => {
  const e = await setup(); const result = await e.call(e.main, 'swapExactInput', [e.request]);
  assert.equal(result.inputDebited, 400n); assert.equal(result.amountInSpent, 400n); assert.equal(result.amountOutReceived, 800n);
  assert.equal(await e.call(e.adapter, 'observedPayer'), USER);
  assert.equal(await e.call(e.input, 'balanceOf', [USER]), 9600n);
  assert.equal(await e.call(e.input, 'balanceOf', [e.main.address]), 77n);
  assert.equal(await e.call(e.input, 'allowance', [USER, e.main.address]), 0n);
  assert.equal(await e.call(e.output, 'balanceOf', [OTHER]), 800n);
});
test('EO measures actual official spend and leaves unspent input with the payer', async () => {
  const e = await setup();e.request.amount = 800n; e.request.limit = 1000n;
  const r = await e.call(e.main, 'swapExactOutput', [e.request]);
  assert.equal(r.inputDebited, 400n); assert.equal(r.inputRefundReceived, 0n); assert.equal(r.amountOutReceived, 800n);
});
test('overbudget debit, false adapter accounting, and insufficient output revert all token movements', async () => {
  for (const [debit, output, lie, expected] of [[1001n, 800n, false, 'InputLimitExceeded'], [400n, 800n, true, 'AdapterResultMismatch'], [400n, 1n, false, 'InsufficientOutput']]) {
    const e = await setup(); await e.call(e.adapter, 'configure', [debit, output, lie, false]);
    await assert.rejects(() => e.call(e.main, 'swapExactInput', [e.request]), (err) => decodeErrorResult({ abi: e.main.abi, data: err.data }).errorName === expected);
    assert.equal(await e.call(e.input, 'balanceOf', [USER]), 10000n);
    assert.equal(await e.call(e.output, 'balanceOf', [OTHER]), 0n);
  }
});
test('official debit adapter cannot ask for a second callback payment or reenter; payer is scoped', async () => {
  const e = await setup();await e.call(e.adapter, 'configure', [400n, 800n, false, true]);
  await assert.rejects(() => e.call(e.main, 'activePayer'));
  await e.call(e.main, 'swapExactInput', [e.request]);
  assert.equal(await e.call(e.adapter, 'callbackRejected'), true);assert.equal(await e.call(e.adapter, 'reentryRejected'), true);
  await assert.rejects(() => e.call(e.main, 'activePayer', [], { from: e.adapter.address }));
});
