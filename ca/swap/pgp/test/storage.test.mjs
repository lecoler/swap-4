import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters, parseAbiParameters, toHex, decodeErrorResult } from 'viem';
import { createAddressFromString, hexToBytes } from '@ethereumjs/util';
import { compilePgp } from '../scripts/compile.mjs';
import { localVM, USER, OTHER, ZERO, MAX } from '../../robinhood/test/vm.mjs';

test('Shanghai: EI/EO, failure rollback, callback rejection and session storage cleanup', async () => {
  const { artifacts } = await compilePgp(true);
  const e = await localVM(artifacts, { hardfork: 'shanghai', chainId: 860621 });
  const weth = await e.deploy('MockWrapped'), usd = await e.deploy('MockToken', [0]), token = await e.deploy('MockToken', [0]);
  const main = await e.deploy('SwapExecutor', [USER, weth.address, usd.address]), factory = await e.deploy('MockFactory');
  const adapter = await e.deploy('UniswapV2Adapter', [main.address, factory.address]);
  const fixed = await e.deploy('FixedRouteQuoter', [main.address]), path = await e.deploy('PathQuoter', [main.address, fixed.address]);
  const address = await e.call(factory, 'createPair', [weth.address, token.address]), pool = e.at('MockPair', address);
  for (const t of [weth, token]) await e.call(t, 'mint', [address, 10n ** 24n]);
  await e.call(pool, 'sync');
  const context = { recipient: OTHER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
  const legs = [{ tokenIn: ZERO, tokenOut: weth.address, adapter: ZERO, protocol: 0, data: '0x', context: '0x' },
    { tokenIn: weth.address, tokenOut: token.address, adapter: adapter.address, protocol: 0,
      data: encodeAbiParameters(parseAbiParameters('address'), [address]), context: '0x' }];
  const empty = async (contract, ignored = []) => {
    for (const field of artifacts[contract.name].storageLayout.storage.filter((s) => !ignored.includes(s.label))) {
      const value = await e.vm.stateManager.getStorage(createAddressFromString(contract.address), hexToBytes(toHex(BigInt(field.slot), { size: 32 })));
      assert(value.every((byte) => byte === 0), `${contract.name}.${field.label} not cleared`);
    }
  };
  for (const eo of [false, true, false]) {
    const amount = eo ? 10n ** 15n : 10n ** 16n;
    const routes = { tokenIn: ZERO, tokenOut: token.address, maxHops: 4n, routes: [legs], amount, context };
    const quoted = await e.call(path, eo ? 'quoteRoutesExactOutput' : 'quoteRoutesExactInput', [routes, toHex(0n, { size: 32 }), 4_000_000n]);
    assert.equal(quoted.result.status, 0);assert(quoted.result.quote.feeAmount > 0n);
    const q = quoted.result.quote, limit = eo ? q.amountIn * 2n : 1n, value = eo ? limit : amount;
    const request = { tokenIn: ZERO, tokenOut: token.address, amount, limit, recipient: OTHER, plan: q.plan };
    if (!eo) await assert.rejects(() => e.call(main, 'swapExactInput', [{ ...request, limit: MAX }], { value }));
    const result = await e.call(main, eo ? 'swapExactOutput' : 'swapExactInput', [request], { value });
    assert(result.amountOutReceived >= (eo ? amount : limit));assert(result.amountInSpent <= value);
    if (eo) assert(result.inputRefundReceived > 0n);
    await empty(main, ['owner', 'pendingOwner', 'config']);await empty(adapter);await empty(path);
    await assert.rejects(() => e.call(main, 'payActiveSegment', [1n]), (error) => {
      assert.equal(decodeErrorResult({ abi: main.abi, data: error.data }).errorName, 'InvalidCallback');return true;
    });
  }
  const reader = await e.deploy('CandidatePoolsPgp');
  const [token0, token1] = [weth.address, token.address].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const pairs = [{ token0, token1 }, { token0, token1: usd.address }];
  const [rows, next] = await e.call(reader, 'readV2Pairs', [factory.address, pairs, 0n]);
  assert.equal(next, 2n);assert.equal(rows[0].pool.toLowerCase(), address.toLowerCase());assert.equal(rows[0].snapshot.state, 1);assert.equal(rows[1].snapshot.state, 0);
  const more = Array(150).fill(pairs[0]);
  const [partial, cursor] = await e.call(reader, 'readV2Pairs', [factory.address, more, 0n], { gasLimit: 700_000n });
  assert(cursor > 0n && cursor < 150n);assert.equal(BigInt(partial.length), cursor);
  const [rest, end] = await e.call(reader, 'readV2Pairs', [factory.address, more, cursor]);
  assert.equal(end, 150n);assert.equal(BigInt(rest.length) + cursor, end);
});
