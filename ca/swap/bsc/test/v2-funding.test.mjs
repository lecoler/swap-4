import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeErrorResult, encodeAbiParameters, parseAbiParameters } from 'viem';
import { compileBsc } from '../scripts/compile.mjs';
import { localVM, USER, OTHER, MAX } from '../../robinhood/test/vm.mjs';

export const v2FundingBuild = compileBsc({ tests: true, transformInput(input) {
  // FastPathMocks belongs to its standalone compiler/source root, not this adapter fixture.
  delete input.sources['shared/test/FastPathMocks.sol'];
  input.settings.outputSelection = { '*': Object.fromEntries(['MockWrapped', 'MockToken', 'MockFactory', 'MockPair',
    'SwapExecutor', 'PancakeV2Adapter', 'V2ReserveMovingToken', 'FixedRouteQuoter'].map(name => [name,
    ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'storageLayout']])) };
  return input;
} });
const amount = 10n * 10n ** 18n, reserve = 100_000n * 10n ** 18n, increase = 8_000n * 10n ** 18n;
const encode = (types, values) => encodeAbiParameters(parseAbiParameters(types), values);
const context = { recipient: OTHER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
const out = (x, a, b) => x * 9975n * b / (a * 10000n + x * 9975n);
async function setup() {
  const { artifacts } = await v2FundingBuild, e = await localVM(artifacts, { chainId: 56 });
  const wrapped = await e.deploy('MockWrapped'), feeToken = await e.deploy('MockToken', [0]);
  const main = await e.deploy('SwapExecutor', [USER, wrapped.address, feeToken.address]);
  const factory = await e.deploy('MockFactory'), adapter = await e.deploy('PancakeV2Adapter', [main.address, factory.address]);
  const input = await e.deploy('V2ReserveMovingToken'), output = await e.deploy('MockToken', [0]);
  const quoter = await e.deploy('FixedRouteQuoter', [main.address]);
  async function pair(a, b) {
    const address = await e.call(factory, 'createPair', [a.address, b.address]), pool = e.at('MockPair', address);
    for (const token of [a, b]) await e.call(token, 'mint', [address, reserve]);
    await e.call(pool, 'sync');await e.call(pool, 'setFeeBps', [25]);return pool;
  }
  const pool = await pair(input, output);
  await e.call(input, 'mint', [USER, 1000n * amount]);await e.call(input, 'approve', [main.address, MAX]);
  await e.call(input, 'configure', [pool.address, increase, 400]);
  const path = [{ tokenIn: input.address, tokenOut: output.address, adapter: adapter.address, protocol: 0,
    data: encode('address', [pool.address]), context: '0x' }];
  return { ...e, artifacts, main, adapter, input, output, quoter, factory, pool, pair, path };
}
const request = (e, quote, eo = false, limit = 1n) => ({ tokenIn: e.path[0].tokenIn, tokenOut: e.path.at(-1).tokenOut,
  recipient: OTHER, amount: eo ? quote.amountOut : amount, limit, plan: quote.plan });

test('BSC V2 uses post-swapback input rather than the inflated funding balance delta', async () => {
  const e = await setup(), quote = await e.call(e.quoter, 'quotePath', [e.path, MAX, false, amount, context]);
  const before = await e.call(e.output, 'balanceOf', [OTHER]);
  const actual = await e.call(e.main, 'swapExactInput', [request(e, quote)]);
  assert.equal(actual.amountOutReceived, out(amount * 96n / 100n, reserve + increase, reserve));
  assert.equal(actual.inputDebited, amount);assert.equal(actual.amountInSpent, amount);
  assert.equal(await e.call(e.output, 'balanceOf', [OTHER]) - before, actual.amountOutReceived);
  assert.equal(await e.call(e.input, 'balanceOf', [e.main.address]), 0n);
});

test('BSC V2 never consumes a preexisting pair surplus and retains the signed minimum', async () => {
  const e = await setup();await e.call(e.input, 'configure', [e.pool.address, 0n, 0]);
  await e.call(e.input, 'mint', [e.pool.address, increase]);
  const quote = await e.call(e.quoter, 'quotePath', [e.path, MAX, false, amount, context]);
  const actual = await e.call(e.main, 'swapExactInput', [request(e, quote, false, quote.amountOut)]);
  assert.equal(actual.amountOutReceived, quote.amountOut);
  const moved = await setup(), movedQuote = await moved.call(moved.quoter, 'quotePath', [moved.path, MAX, false, amount, context]);
  const balance = await moved.call(moved.input, 'balanceOf', [USER]);
  await assert.rejects(() => moved.call(moved.main, 'swapExactInput', [request(moved, movedQuote, false, movedQuote.amountOut)]));
  assert.equal(await moved.call(moved.input, 'balanceOf', [USER]), balance);
});

test('BSC V2 exposes real EO input deduction and never increases the user ceiling', async () => {
  const e = await setup(), target = amount / 10n;
  const quote = await e.call(e.quoter, 'quotePath', [e.path, MAX, true, target, context]);
  await assert.rejects(() => e.call(e.main, 'swapExactOutput', [request(e, quote, true, quote.amountIn * 2n)]), (error) => {
    const decoded = decodeErrorResult({ abi: e.adapter.abi, data: error.data });
    assert.equal(decoded.errorName, 'TransferAmountMismatch');
    assert.ok(decoded.args[5] > decoded.args[6]);return true;
  });
  await e.call(e.input, 'configure', [e.pool.address, 0n, 0]);
  const clean = await e.call(e.quoter, 'quotePath', [e.path, MAX, true, target, context]);
  await assert.rejects(() => e.call(e.main, 'swapExactOutput', [request(e, clean, true, clean.amountIn - 1n)]));
  const actual = await e.call(e.main, 'swapExactOutput', [request(e, clean, true, clean.amountIn)]);
  assert.ok(actual.amountOutReceived >= target);assert.equal(actual.inputDebited, clean.amountIn);
});

test('BSC V2 refreshes a downstream pair after the previous pool transfer triggers reserve movement', async () => {
  const e = await setup(), start = await e.deploy('MockToken', [0]), first = await e.pair(start, e.input);
  await e.call(start, 'mint', [USER, 1000n * amount]);await e.call(start, 'approve', [e.main.address, MAX]);
  e.path.unshift({ tokenIn: start.address, tokenOut: e.input.address, adapter: e.adapter.address, protocol: 0,
    data: encode('address', [first.address]), context: '0x' });
  const quote = await e.call(e.quoter, 'quotePath', [e.path, MAX, false, amount, context]);
  const actual = await e.call(e.main, 'swapExactInput', [request(e, quote)]);
  const intermediate = out(amount, reserve, reserve) * 96n / 100n;
  assert.equal(actual.amountOutReceived, out(intermediate, reserve + increase, reserve));
  assert.equal(actual.inputDebited, amount);
});

test('BSC V2 reports the EO intermediate loss after reserve refresh instead of accepting inflated balance growth', async () => {
  const e = await setup(), start = await e.deploy('MockToken', [0]), first = await e.pair(start, e.input);
  await e.call(start, 'mint', [USER, 1000n * amount]);await e.call(start, 'approve', [e.main.address, MAX]);
  e.path.unshift({ tokenIn: start.address, tokenOut: e.input.address, adapter: e.adapter.address, protocol: 0,
    data: encode('address', [first.address]), context: '0x' });
  const quote = await e.call(e.quoter, 'quotePath', [e.path, MAX, true, amount / 10n, context]);
  await assert.rejects(() => e.call(e.main, 'swapExactOutput', [request(e, quote, true, quote.amountIn * 2n)]), (error) => {
    const decoded = decodeErrorResult({ abi: e.adapter.abi, data: error.data });
    assert.equal(decoded.errorName, 'TransferAmountMismatch');assert.equal(decoded.args[2], 1);assert.equal(decoded.args[3], 0n);
    assert.equal(decoded.args[4].toLowerCase(), e.input.address.toLowerCase());
    assert.ok(decoded.args[5] > decoded.args[6]);return true;
  });
});

test('BSC V2 cannot use another payer allowance after reserve movement handling', async () => {
  const e = await setup(), quote = await e.call(e.quoter, 'quotePath', [e.path, MAX, false, amount, context]);
  const balance = await e.call(e.input, 'balanceOf', [USER]);
  await assert.rejects(() => e.call(e.main, 'swapExactInput', [request(e, quote)], { from: OTHER }));
  assert.equal(await e.call(e.input, 'balanceOf', [USER]), balance);
  await assert.rejects(() => e.call(e.adapter, 'executeExactInput', [quote.plan.segments[0].segment.params, amount, 1n,
    { sourceDebit: amount, received: amount, targetBaseline: 0n }]));
});

for (const eo of [false, true]) for (const failedHop of [0, 1]) {
  test(`V2 ${eo ? 'EO' : 'EI'} identifies failed hop ${failedHop} and rolls back the entire payment`, async () => {
    const e = await setup(), start = await e.deploy('MockToken', [0]), first = await e.pair(start, e.input);
    await e.call(e.input, 'configure', [first.address, 0n, 0]);
    await e.call(start, 'mint', [USER, 1000n * amount]);await e.call(start, 'approve', [e.main.address, MAX]);
    e.path.unshift({ tokenIn: start.address, tokenOut: e.input.address, adapter: e.adapter.address, protocol: 0,
      data: encode('address', [first.address]), context: '0x' });
    const quote = await e.call(e.quoter, 'quotePath', [e.path, MAX, eo, eo ? amount / 10n : amount, context]);
    const pool = failedHop === 0 ? first : e.pool, token = failedHop === 0 ? e.input : e.output;
    await e.call(token, 'setRestrictedSender', [pool.address]);
    const payerBefore = await e.call(start, 'balanceOf', [USER]), recipientBefore = await e.call(e.output, 'balanceOf', [OTHER]);
    const reservesBefore = await e.call(first, 'getReserves');
    await assert.rejects(() => e.call(e.main, eo ? 'swapExactOutput' : 'swapExactInput', [request(e, quote, eo, eo ? quote.amountIn : 1n)]), error => {
      const decoded = decodeErrorResult({ abi: e.adapter.abi, data: error.data });
      assert.equal(decoded.errorName, 'LegExecutionFailed');
      assert.deepEqual(decoded.args.slice(0, 4).map(a => a.toLowerCase()), [
        e.adapter.address, pool.address, e.path[failedHop].tokenIn, e.path[failedHop].tokenOut,
      ].map(a => a.toLowerCase()));
      const original = decodeErrorResult({ abi: [], data: decoded.args[4] });
      assert.equal(original.errorName, 'Error');assert.equal(original.args[0], 'restricted');return true;
    });
    assert.equal(await e.call(start, 'balanceOf', [USER]), payerBefore);
    assert.equal(await e.call(e.output, 'balanceOf', [OTHER]), recipientBefore);
    assert.deepEqual(await e.call(first, 'getReserves'), reservesBefore);
  });
}
