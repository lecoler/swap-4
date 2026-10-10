// Read-only Robinhood v4 validation primitives. No environment loading, signing or broadcast.
import { encodeFunctionData, decodeFunctionResult, parseAbi, keccak256, toHex, encodeAbiParameters, parseAbiParameters } from 'viem';

export const ZERO = '0x0000000000000000000000000000000000000000';
export const WETH = '0x0bd7d308f8e1639fab988df18a8011f41eacad73';
export const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
export const MANAGER = '0x8366a39cc670b4001a1121b8f6a443a643e40951';
export const STATEVIEW = '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b';
export const QUOTER = '0x8dc178efb8111bb0973dd9d722ebeff267c98f94';
export const ROUTER = '0x8876789976decbfcbbbe364623c63652db8c0904';
export const CALLER = '0x1111111111111111111111111111111111111111';
export const RPC = process.env.SWAP_VALIDATION_RPC ?? 'https://rpc.mainnet.chain.robinhood.com';
const rpcEndpoint = new URL(RPC);
if (rpcEndpoint.protocol !== 'https:' || rpcEndpoint.username || rpcEndpoint.password || rpcEndpoint.search || rpcEndpoint.hash) throw Error('Validation requires a public HTTPS RPC without credentials');
export const ALLOWED = new Set(['eth_chainId', 'eth_blockNumber', 'eth_getBlockByNumber', 'eth_getTransactionReceipt', 'eth_getCode', 'eth_getLogs', 'eth_call', 'eth_estimateGas', 'eth_getStorageAt']);
let seq = 0;
export async function rpc(method, params = [], url = RPC) {
  if (!ALLOWED.has(method)) throw Error('Read-only method guard');
  let r;
  for (let retry = 0;retry < 5;retry++) { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++seq, method, params }), signal: AbortSignal.timeout(25000) });if (r.status !== 429 && r.status < 500) break;await new Promise((resolve) => setTimeout(resolve, 1000 * (retry + 1))); }
  if (!r.ok) throw Error('RPC HTTP ' + r.status);
  const j = await r.json(); if (j.error) throw Object.assign(Error(j.error.message), { data: j.error.data, code: j.error.code });
  return j.result;
}
export async function contract(address, abi, name, args, block, overrides, gasLimit = 30000000n) {
  const params = [{ to: address, from: CALLER, data: encodeFunctionData({ abi, functionName: name, args }), gas: toHex(gasLimit) }, block];
  if (overrides) params.push(overrides);
  return decodeFunctionResult({ abi, functionName: name, data: await rpc('eth_call', params) });
}
export const POOLKEY = '(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)';
export const initAbi = parseAbi(['event Initialize(bytes32 indexed id,address indexed currency0,address indexed currency1,uint24 fee,int24 tickSpacing,address hooks,uint160 sqrtPriceX96,int24 tick)']);
export const initTopic = keccak256(toHex('Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)'));
// Single-topic RPC ranges are limited to ten million blocks. Scan newest first;
// an exact PoolId has only one Initialize event in this manager.
export async function initializeLogs(topics, block, stopAfterMatch = false, request = rpc) {
  const logs = [];
  for (let end = BigInt(block); end >= 0n;) {
    const start = end >= 9_999_999n ? end - 9_999_999n : 0n;
    const found = await request('eth_getLogs', [{ address: MANAGER, fromBlock: toHex(start), toBlock: toHex(end), topics }]);
    logs.push(...found);
    if ((stopAfterMatch && found.length) || start === 0n) break;
    end = start - 1n;
  }
  return logs;
}
export const stateAbi = parseAbi(['function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96,int24 tick,uint24 protocolFee,uint24 lpFee)', 'function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)']);
export const qAbi = parseAbi([`function quoteExactInputSingle((${POOLKEY} poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns(uint256 amountOut,uint256 gasEstimate)`, `function quoteExactOutputSingle((${POOLKEY} poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns(uint256 amountIn,uint256 gasEstimate)`]);
export function poolId(k) { return keccak256(encodeAbiParameters(parseAbiParameters('address,address,uint24,int24,address'), [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks])); }

export const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
export const mcAbi = parseAbi(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns((bool success,bytes returnData)[] returnData)']);
export const errorInfo = (e) => ({ message: e.message, data: e.data ?? null });
export const padAddress = (a) => '0x' + a.slice(2).padStart(64, '0');
export const PATHKEY = '(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)';
export const multiQAbi = parseAbi([`function quoteExactInput((address exactCurrency,${PATHKEY}[] path,uint128 exactAmount) params) returns(uint256 amountOut,uint256 gasEstimate)`, `function quoteExactOutput((address exactCurrency,${PATHKEY}[] path,uint128 exactAmount) params) returns(uint256 amountIn,uint256 gasEstimate)`]);
export function makePath(route, eo) { return route.pools.map((p, i) => ({ intermediateCurrency: route.currencies[i + (eo ? 0 : 1)], fee: p.key.fee, tickSpacing: p.key.tickSpacing, hooks: p.key.hooks, hookData: '0x' })); }
export async function quoteRoute(route, mode, amount, block, gasLimit = 30000000n) { const eo = mode === 'EO';const fn = eo ? 'quoteExactOutput' : 'quoteExactInput';const [quoted, gas] = await contract(QUOTER, multiQAbi, fn, [{ exactCurrency: eo ? route.currencies.at(-1) : route.currencies[0], path: makePath(route, eo), exactAmount: amount }], block, undefined, gasLimit);return { amount: quoted, gas }; }
export async function quoteLeg(route, index, mode, amount, block, gasLimit = 30000000n) {
  const fn = mode === 'EO' ? 'quoteExactOutputSingle' : 'quoteExactInputSingle';
  const pool = route.pools[index];
  const [quoted, gas] = await contract(QUOTER, qAbi, fn, [{ poolKey: pool.key, zeroForOne: route.currencies[index].toLowerCase() === pool.key.currency0.toLowerCase(), exactAmount: amount, hookData: '0x' }], block, undefined, gasLimit);
  return { amount: quoted, gas };
}
export async function parallelMap(items, fn, width = 4) { const result = new Array(items.length);let ix = 0;await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => { while (ix < items.length) { const i = ix++;result[i] = await fn(items[i], i); } }));return result; }
export const PERMIT2 = '0x000000000022d473030f116ddee9f6b43ac78ba3';
export const tokenAbi = parseAbi(['function balanceOf(address owner) view returns(uint256)', 'function allowance(address owner,address spender) view returns(uint256)']);
export const permitAbi = parseAbi(['function allowance(address owner,address token,address spender) view returns(uint160 amount,uint48 expiration,uint48 nonce)']);
export const routerAbi = parseAbi(['function execute(bytes commands,bytes[] inputs,uint256 deadline) payable']);
const encode = (types, values) => encodeAbiParameters(parseAbiParameters(types), values);
const word = (n) => toHex(BigInt(n), { size: 32 });
function mappingSlot(address, slot) { return keccak256(encode('address,uint256', [address, BigInt(slot)])); }
export function simulationBalanceSlots(owner) {
  const erc7201 = BigInt(keccak256(encode('uint256', [BigInt(keccak256(toHex('openzeppelin.storage.ERC20'))) - 1n]))) & ~255n;
  // Solady ERC20 uses a packed owner/seed slot. Every candidate is checked via balanceOf.
  return [keccak256(owner + '000000000000000087a211a2'), ...Array.from({ length: 40 }, (_, i) => mappingSlot(owner, i)), mappingSlot(owner, 51), mappingSlot(owner, erc7201)];
}
export function simulationAllowanceSlots(owner, spender) {
  const erc7201 = BigInt(keccak256(encode('uint256', [BigInt(keccak256(toHex('openzeppelin.storage.ERC20'))) - 1n]))) & ~255n;
  return [keccak256(owner + '00000000000000007f5e9f20' + spender.slice(2)), ...Array.from({ length: 40 }, (_, i) => mappingSlot(spender, mappingSlot(owner, i))), mappingSlot(spender, mappingSlot(owner, 52)), mappingSlot(spender, mappingSlot(owner, erc7201 + 1n))];
}
export async function tokenOverrides(token, block) {
  const sentinel = 123456789123456789123456789123456789n;let balanceSlot, allowanceSlot, permitSlot;
  for (const slot of simulationBalanceSlots(CALLER)) { const overrides = { [token]: { stateDiff: { [slot]: word(sentinel) } } };if (await contract(token, tokenAbi, 'balanceOf', [CALLER], block, overrides) === sentinel) { balanceSlot = slot;break; } }
  const currentAllowance = await contract(token, tokenAbi, 'allowance', [CALLER, PERMIT2], block);
  const allowanceAlreadyUnlimited = currentAllowance === (1n << 256n) - 1n;
  if (!allowanceAlreadyUnlimited) for (const slot of simulationAllowanceSlots(CALLER, PERMIT2)) { const overrides = { [token]: { stateDiff: { [slot]: word(sentinel) } } };if (await contract(token, tokenAbi, 'allowance', [CALLER, PERMIT2], block, overrides) === sentinel) { allowanceSlot = slot;break; } }
  const packed = (1n << 208n) - 1n;
  for (let i = 0;i < 4;i++) { const slot = mappingSlot(ROUTER, mappingSlot(token, mappingSlot(CALLER, i)));const result = await contract(PERMIT2, permitAbi, 'allowance', [CALLER, token, ROUTER], block, { [PERMIT2]: { stateDiff: { [slot]: word(packed) } } });if (BigInt(result[0]) === (1n << 160n) - 1n && BigInt(result[1]) === (1n << 48n) - 1n) { permitSlot = slot;break; } }
  if (!balanceSlot || (!allowanceSlot && !allowanceAlreadyUnlimited) || !permitSlot) throw Error('Unable to validate simulation slots ' + JSON.stringify({ token, balance: !!balanceSlot, allowance: !!allowanceSlot || allowanceAlreadyUnlimited, permit2: !!permitSlot }));
  return { [CALLER]: { balance: toHex(100n * 10n ** 18n) }, [token]: { stateDiff: { [balanceSlot]: word(10n ** 35n), ...(allowanceSlot ? { [allowanceSlot]: word((1n << 256n) - 1n) } : {}) } }, [PERMIT2]: { stateDiff: { [permitSlot]: word(packed) } } };
}
export function execution(route, eo, exactAmount, quoteAmount, blockTimestamp) {
  const input = route.currencies[0], output = route.currencies.at(-1);const buy = [ZERO, WETH].includes(input);
  const maxIn = eo ? (quoteAmount * 101n + 99n) / 100n : exactAmount;
  const minOut = eo ? exactAmount : quoteAmount * 99n / 100n;
  let commands = '0x';const inputs = [];
  if (input === WETH) { commands += '0b';inputs.push(encode('address,uint256', ['0x0000000000000000000000000000000000000002', maxIn])); }
  const swapParams = eo ? { currencyOut: output, path: makePath(route, true), minHopPriceX36: [], amountOut: exactAmount, amountInMaximum: maxIn } : { currencyIn: input, path: makePath(route, false), minHopPriceX36: [], amountIn: exactAmount, amountOutMinimum: minOut };
  const swapType = eo ? `(address currencyOut,${PATHKEY}[] path,uint256[] minHopPriceX36,uint128 amountOut,uint128 amountInMaximum)` : `(address currencyIn,${PATHKEY}[] path,uint256[] minHopPriceX36,uint128 amountIn,uint128 amountOutMinimum)`;
  const params = [encode(swapType, [swapParams]), encode('address,uint256,bool', [input, 0n, !buy])];
  let actions = eo ? '0x090b' : '0x070b';
  if (output === WETH) { actions += '0e';params.push(encode('address,address,uint256', [output, '0x0000000000000000000000000000000000000002', 0n])); } else { actions += '0f';params.push(encode('address,uint256', [output, minOut])); }
  commands += '10';inputs.push(encode('bytes,bytes[]', [actions, params]));
  if (input === WETH || output === WETH) { commands += '0c';inputs.push(encode('address,uint256', [CALLER, output === WETH ? minOut : 0n])); }
  if (buy) { commands += '04';inputs.push(encode('address,address,uint256', [ZERO, CALLER, 0n])); }
  const data = encodeFunctionData({ abi: routerAbi, functionName: 'execute', args: [commands, inputs, BigInt(blockTimestamp) + 3600n] });
  return { tx: { from: CALLER, to: ROUTER, data, value: toHex(buy ? maxIn : 0n), gas: '0x1c9c380' }, maxIn, minOut, commands, actions };
}
