// Read-only state-override validation. No wallet, signing or broadcast.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, http, encodeAbiParameters, parseAbiParameters, parseAbi, encodeFunctionData, decodeFunctionResult, keccak256, toHex } from 'viem';
import { CHAIN, RPC, xlayerDeployment } from './deployment.mjs';
const client = createPublicClient({ transport: http(RPC, { retryCount: 0 }) });
const deployed = process.argv.includes('--deployed');
const manifest = deployed ? JSON.parse(await fs.readFile(new URL('../deployments/xlayer-production-v1.json', import.meta.url), 'utf8')) : undefined;
if (deployed) assert.equal(manifest.status, 'complete');
const fixture = await xlayerDeployment(manifest ? { owner: manifest.owner, auxiliary: manifest.auxiliaryDeployer, auxiliaryNonce: BigInt(manifest.preview.rows[1].nonce) } : {});
const c = fixture.contracts, overrides = deployed ? {} : fixture.overrides;
const USER = '0x1111111111111111111111111111111111111111', ZERO = '0x0000000000000000000000000000000000000000', MAX = (1n << 256n) - 1n;
const enc = (types, values) => encodeAbiParameters(parseAbiParameters(types), values);
overrides[USER] = { balance: toHex(10n ** 22n) };
const block = await client.getBlockNumber();
const report = { chainId: 196, deployed, block: Number(block), results: [] };
async function call(name, fn, args, value = 0n) {
  await new Promise((r) => setTimeout(r, 300));
  const contract = c[name];
  const tx = { from: USER, to: contract.address, data: encodeFunctionData({ abi: contract.abi, functionName: fn, args }), value: toHex(value), gas: toHex(45_000_000n) };
  const data = await client.request({ method: 'eth_call', params: [tx, toHex(block), overrides] });
  return decodeFunctionResult({ abi: contract.abi, functionName: fn, data });
}
const wrap = { tokenIn: ZERO, tokenOut: CHAIN.weth, adapter: ZERO, protocol: 0, data: '0x', context: '0x' };
const usdc = '0x74b7f16337b8972027f6196a17a631ac6de26d22', usdt0 = '0x779ded0c9e1022225f8e0630b35a9b54be713736';
const weth = '0x5a77f1443d16ee5761d310e38b62f77f726bc71c';
const edge = (name, pool, tokenIn, tokenOut, fee) => ({ tokenIn, tokenOut, adapter: c[name].address,
  protocol: fee === undefined ? 0 : 1, data: enc(fee === undefined ? 'address' : 'address,uint24', fee === undefined ? [pool] : [pool, fee]), context: '0x' });
async function verify(label, path, feeNode) {
  const row = { label };
  try {
    if (feeNode === undefined) {
      const coins = [path[0].tokenIn, ...path.map((p) => p.tokenOut)];
      const chargeable = (t) => [ZERO, CHAIN.weth, CHAIN.usdg].includes(t);
      const index = chargeable(coins[0]) && chargeable(coins.at(-1)) ? -1 : coins.findIndex(chargeable);
      feeNode = index < 0 ? MAX : BigInt(index);
    }
    const amount = 10n ** 15n, context = { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
    const ei = await call('FixedRouteQuoter', 'quotePath', [path, feeNode, false, amount, context]);
    const eo = await call('FixedRouteQuoter', 'quotePath', [path, feeNode, true, ei.amountOut / 2n, context]);
    assert(ei.amountOut > 0n && eo.amountIn > 0n);
    for (const [i, q] of [ei, eo].entries()) {
      const result = await call('SwapExecutor', i ? 'swapExactOutput' : 'swapExactInput', [{ tokenIn: path[0].tokenIn, tokenOut: path.at(-1).tokenOut,
        recipient: USER, amount: i ? q.amountOut : amount, limit: i ? amount : q.amountOut * 99n / 100n, plan: q.plan }], path[0].tokenIn === ZERO ? amount : 0n);
      assert(result.amountOutReceived >= (i ? q.amountOut : q.amountOut * 99n / 100n));
      assert(result.amountInSpent <= amount);
    }
    Object.assign(row, { status: 'passed', input: amount, output: ei.amountOut, eoInput: eo.amountIn, fee: ei.feeAmount });
  } catch (e) { Object.assign(row, { status: 'failed', error: e.shortMessage ?? e.message, data: e.cause?.data ?? e.data }); }
  report.results.push(row);console.log(JSON.stringify(row, (_k, v) => typeof v === 'bigint' ? v.toString() : v));
}
try {
  assert.equal(await client.getChainId(), 196);
  const potato = edge('PotatoV2Adapter', '0x8bc3b18232dcea4e10ecbcde6d56f2c68fe1f3c7', CHAIN.weth, usdc);
  await verify('Uniswap V2 EI/EO', [wrap, edge('UniswapV2Adapter', '0x50974759d958dbac777fb9d32a68b6aebcee2ee2', CHAIN.weth, usdc)]);
  await verify('Potato V2 EI/EO', [wrap, potato]);
  await verify('DYOR V2 EI/EO', [wrap, edge('DyorV2Adapter', '0xd9c9daa466b649d3877fffeced24a9aabea2c128', CHAIN.weth, '0x04994c499e4e03e3f424f60206a08dbc93d7533c')]);
  await verify('Uniswap V3 EI/EO', [wrap, edge('UniswapV3Adapter', '0xe3be6a0137f1b0602fc1a4841686f43b340a5082', CHAIN.weth, usdt0, 500)]);
  const algebraPool = '0xac50cd06b1672e9e41e0d5eaaad963ec3e49ea23';
  const algebra = edge('AlgebraV1Adapter', algebraPool, usdc, weth, 0);
  const snapshots = await call('CandidatePools', 'readV3Snapshots', [[algebraPool]]);
  assert.equal(snapshots[0].state, 1);assert(snapshots[0].depth > 0n);
  const page = await call('CandidatePools', 'readPoolPage', [[], [{ protocol: 1, source: CHAIN.algebra, reader: ZERO, id: toHex(BigInt(algebraPool), { size: 32 }) }], 0n, 0n, 0n]);
  assert(page.identities[0].valid);assert.equal(page.identities[0].source.toLowerCase(), CHAIN.algebra);
  report.algebraSnapshot = { ...snapshots[0], fee: Number(snapshots[0].data >> 208n & 0xffffffn), identity: page.identities[0] };
  report.algebraPrice = await call('TokenPriceLens', 'observePool', [{ protocol: 2, factory: CHAIN.algebra, pool: algebraPool, manager: ZERO, stateView: ZERO,
    key: page.identities[0].key, parameters: toHex(0n, { size: 32 }) }, 18]);
  assert(report.algebraPrice.valid && report.algebraPrice.price0.mantissa > 0n);
  await verify('Potato to Algebra EI/EO', [wrap, potato, algebra]);
  const algebraFirst = await client.readContract({ address: CHAIN.algebra, abi: parseAbi(['function poolByPair(address,address) view returns(address)']), functionName: 'poolByPair', args: [CHAIN.weth, usdc] });
  assert.notEqual(algebraFirst, ZERO);
  await verify('Algebra two-hop segment EI/EO', [wrap, edge('AlgebraV1Adapter', algebraFirst, CHAIN.weth, usdc, 0), algebra], 0n);
  // Fund only the simulated caller's WETH mappings. Identify the slots without
  // altering real balances or reading wallet credentials.
  const erc20 = parseAbi(['function balanceOf(address) view returns(uint256)', 'function allowance(address,address) view returns(uint256)']);
  const mapping = {}, amount = 10n ** 22n;
  for (let i = 0n;i < 128n;i++) {
    const ownerKey = keccak256(enc('address,uint256', [USER, i]));
    mapping[ownerKey] = toHex(amount + i, { size: 32 });
    mapping[keccak256(enc('address,bytes32', [c.SwapExecutor.address, ownerKey]))] = toHex(amount + i, { size: 32 });
  }
  const sampled = { ...overrides, [weth]: { stateDiff: mapping } };
  const readMapping = async (functionName, args) => BigInt(await client.request({ method: 'eth_call', params: [{ to: weth, data: encodeFunctionData({ abi: erc20, functionName, args }) }, toHex(block), sampled] }));
  const balanceSlot = await readMapping('balanceOf', [USER]) - amount;
  const allowanceSlot = await readMapping('allowance', [USER, c.SwapExecutor.address]) - amount;
  assert(balanceSlot >= 0n && balanceSlot < 128n && allowanceSlot >= 0n && allowanceSlot < 128n);
  overrides[weth] = { stateDiff: {
    [keccak256(enc('address,uint256', [USER, balanceSlot]))]: toHex(amount, { size: 32 }),
    [keccak256(enc('address,bytes32', [c.SwapExecutor.address, keccak256(enc('address,uint256', [USER, allowanceSlot]))]))]: toHex(amount, { size: 32 }),
  } };
  await verify('Algebra sell with output fee EI/EO', [{ ...algebra, tokenIn: weth, tokenOut: usdc },
    edge('AlgebraV1Adapter', algebraFirst, usdc, CHAIN.weth, 0), { ...wrap, tokenIn: CHAIN.weth, tokenOut: ZERO }]);
  const keyType = '(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)';
  const keys = [ZERO, CHAIN.weth].flatMap((a) => [CHAIN.usdg, usdt0, usdc].flatMap((b) => [[100, 1], [500, 10], [3000, 60], [10000, 200]].map(([fee, tickSpacing]) => {
    const [currency0, currency1] = [a, b].sort();return { currency0, currency1, fee, tickSpacing, hooks: ZERO };
  })));
  const v4 = await call('CandidatePools', 'readV4Snapshots', [CHAIN.manager, keys.map((k) => keccak256(enc(keyType, [k])))]);
  const index = v4.findIndex((s) => s.state === 1 && s.depth > 0n);assert(index >= 0, 'No active V4 sample');
  const key = keys[index], native = key.currency0 === ZERO, input = native ? ZERO : CHAIN.weth;
  const output = key.currency0 === input ? key.currency1 : key.currency0;
  report.v4 = key;
  await verify('Uniswap V4 EI/EO', [...(native ? [] : [wrap]), { tokenIn: input, tokenOut: output, adapter: c.UniswapV4Adapter.address,
    protocol: 2, data: enc(`(${keyType} key,bytes hookData)`, [[key, '0x']]), context: '0x' }]);
  const oracle = await client.readContract({ address: '0x4ff345b18a2bf894f8627f41501fbf30d5c5e7be', abi: parseAbi(['function latestRoundData() view returns(uint80,int256,uint256,uint256,uint80)']), functionName: 'latestRoundData', blockNumber: block });
  report.oracle = { answer: oracle[1], updatedAt: oracle[3] };assert(oracle[1] > 0n);
} catch (e) { report.error = e.shortMessage ?? e.message;console.error(report.error); }
await fs.mkdir(new URL('../../../../.tmp/xlayer-swap/', import.meta.url), { recursive: true });
await fs.writeFile(new URL(`../../../../.tmp/xlayer-swap/adapters${deployed ? '-deployed' : ''}.json`, import.meta.url), JSON.stringify(report, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
if (report.error || report.results.some((r) => r.status !== 'passed')) process.exitCode = 1;
