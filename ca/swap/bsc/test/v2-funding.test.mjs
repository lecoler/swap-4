import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAbiParameters, decodeErrorResult, encodeAbiParameters, parseAbiParameters } from 'viem';
import { compileBsc } from '../scripts/compile.mjs';
import { localVM, USER, OTHER, MAX } from '../../robinhood/test/vm.mjs';
import { createAccount, createAddressFromString, hexToBytes } from '@ethereumjs/util';

export const v2FundingBuild = compileBsc({ tests: true, transformInput(input) {
  // FastPathMocks belongs to its standalone compiler/source root, not this adapter fixture.
  delete input.sources['shared/test/FastPathMocks.sol'];
  input.settings.outputSelection = { '*': Object.fromEntries(['MockWrapped', 'MockToken', 'MockFactory', 'MockPair',
    'SwapExecutor', 'PancakeV2Adapter', 'V2ReserveMovingToken', 'FixedRouteQuoter', 'LayeredPathQuoter', 'LegProbeQuoter'].map(name => [name,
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
  return { ...e, artifacts, main, wrapped, adapter, input, output, quoter, factory, pool, pair, path };
}

for (const eo of [false,true]) for(const middle of [false,true]) test(`batch execution overlay ${eo?'EO':'EI'} ${middle?'middle':'first'} leg skips a formula winner and rolls back every item`,async()=>{
  const e=await setup();await e.call(e.input,'configure',[e.pool.address,0n,0]);
  await e.call(e.main,'setFeeConfig',[{recipient:OTHER,bps:80n,tokens:[e.input.address]}]);
  await e.call(e.output,'mint',[e.pool.address,reserve]);await e.call(e.pool,'sync');
  await e.call(e.output,'setRestrictedSender',[e.pool.address]);
  const factory=await e.deploy('MockFactory'),adapter=await e.deploy('PancakeV2Adapter',[e.main.address,factory.address]);
  const alternative=e.at('MockPair',await e.call(factory,'createPair',[e.input.address,e.output.address]));
  for(const token of [e.input,e.output])await e.call(token,'mint',[alternative.address,reserve]);
  await e.call(alternative,'setFeeBps',[25]);await e.call(alternative,'sync');
  const fundingPool=await e.pair(e.wrapped,e.input);
  const layered=await e.deploy('LayeredPathQuoter');
  const bad=e.path[0],good={...bad,adapter:adapter.address,data:encode('address',[alternative.address])};
  const request={tokenIn:bad.tokenIn,tokenOut:bad.tokenOut,maxHops:4n,legs:[bad,good],
    groups:[{currencies:[bad.tokenIn,bad.tokenOut],roots:[0n,1n],nodes:[{leg:0n,next:[]},{leg:1n,next:[]}]}],
    amount:eo?amount/10n:amount,context};
  if(middle){
    await e.call(e.wrapped,'mint',[USER,1000n*amount]);await e.call(e.wrapped,'approve',[e.main.address,MAX]);
    request.tokenIn=e.wrapped.address;
    request.legs.push({...bad,tokenIn:e.wrapped.address,tokenOut:e.input.address,data:encode('address',[fundingPool.address])});
    request.groups=[{currencies:[e.wrapped.address,bad.tokenIn,bad.tokenOut],
      roots:eo?[0n,1n]:[0n],nodes:eo?[{leg:0n,next:[2n]},{leg:1n,next:[2n]},{leg:2n,next:[]}]:
        [{leg:2n,next:[1n,2n]},{leg:0n,next:[]},{leg:1n,next:[]}]}];
  }
  const ordinary=await e.call(layered,'quote',[request,e.quoter.address,e.main.address,4000000n,eo,0n,'0x']);
  assert.equal(ordinary.status,0);assert.equal(ordinary.quote.plan.segments[0].segment.adapter,e.adapter.address);
  const wrappedLeg={tokenIn:'0x0000000000000000000000000000000000000000',tokenOut:e.wrapped.address,adapter:'0x0000000000000000000000000000000000000000',protocol:0,data:'0x',context:'0x'};
  const funding=encode('(address token,(address tokenIn,address tokenOut,address adapter,bytes data,bytes context,uint8 protocol)[] path)[]',
    [[{token:e.input.address,path:[wrappedLeg,{...bad,tokenIn:e.wrapped.address,tokenOut:e.input.address,data:encode('address',[fundingPool.address])}]}]]);
  const before=await Promise.all([e.pool,alternative,fundingPool].map(p=>e.call(p,'getReserves')));
  const payerBefore=await e.call(e.input,'balanceOf',[USER]),recipientBefore=await e.call(e.output,'balanceOf',[OTHER]);
  const mainAddress=createAddressFromString(e.main.address),account=await e.vm.stateManager.getAccount(mainAddress);
  account.balance=10n**24n;await e.vm.stateManager.putAccount(mainAddress,account);
  await e.vm.stateManager.putCode(mainAddress,hexToBytes(e.artifacts.LegProbeQuoter.runtime));
  const overlay=e.at('LegProbeQuoter',e.main.address);
  const checked=await e.call(overlay,'quote',[request,e.quoter.address,layered.address,e.wrapped.address,4000000n,eo,0n,'0x',funding]);
  assert.equal(checked.status,0);assert.equal(checked.evaluationComplete,true);assert.ok(checked.failures>0n);
  assert.equal(checked.quote.plan.segments.at(-1).segment.adapter,adapter.address);
  assert.equal(checked.blockNumber,ordinary.blockNumber);
  if(!middle){
    const arbSys=createAddressFromString('0x0000000000000000000000000000000000000064');
    await e.vm.stateManager.putAccount(arbSys,createAccount({}));
    // Native RPC height is 12345, while NUMBER remains the fixture's parent height.
    await e.vm.stateManager.putCode(arbSys,hexToBytes('0x61303960005260206000f3'));
    const native=await e.call(overlay,'quote',[request,e.quoter.address,layered.address,e.wrapped.address,4000000n,eo,0n,checked.memo,funding]);
    assert.equal(native.blockNumber,12345n);
    assert.equal(decodeAbiParameters(parseAbiParameters('uint256,bytes32[],uint256[],bool[]'),native.memo)[0],ordinary.blockNumber);
    assert.equal(native.quote.amountIn,checked.quote.amountIn);assert.equal(native.quote.amountOut,checked.quote.amountOut);
    await e.vm.stateManager.putCode(arbSys,hexToBytes('0x'));
  }
  assert.deepEqual(await Promise.all([e.pool,alternative,fundingPool].map(p=>e.call(p,'getReserves'))),before);
  assert.equal(await e.call(e.input,'balanceOf',[USER]),payerBefore);
  assert.equal(await e.call(e.output,'balanceOf',[OTHER]),recipientBefore);
  assert.equal(await e.call(e.input,'balanceOf',[e.main.address]),0n);
  // A different request cannot inherit the prior failure memo.
  await e.call(e.output,'setRestrictedSender',['0x0000000000000000000000000000000000000000']);
  const next=await e.call(overlay,'quote',[request,e.quoter.address,layered.address,e.wrapped.address,4000000n,eo,0n,'0x',funding]);
  assert.equal(next.quote.plan.segments[0].segment.adapter,e.adapter.address);
  await e.call(e.output,'setRestrictedSender',[e.pool.address]);
  const unknown=await e.call(overlay,'quote',[request,e.quoter.address,layered.address,e.wrapped.address,4000000n,eo,0n,'0x',
    encode('(address token,(address tokenIn,address tokenOut,address adapter,bytes data,bytes context,uint8 protocol)[] path)[]',[[]])],{from:OTHER});
  assert.equal(unknown.quote.plan.segments[0].segment.adapter,e.adapter.address);
  await assert.rejects(()=>e.call(overlay,'run',[bad,amount,eo,amount,OTHER,funding]));
});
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
