// Reusable diagnostic: current adapters, existing mock protocols, no RPC or signing.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { encodeAbiParameters, parseAbiParameters, encodeFunctionData, decodeFunctionResult, bytesToHex } from 'viem';
import { compile } from './compile.mjs';
import { localVM, USER, OTHER, ZERO, MAX } from '../test/vm.mjs';

if (!process.argv[2]) throw Error('Provide a new .tmp/report.json path');
const output = path.resolve(process.argv[2]);
if (!output.includes(`${path.sep}.tmp${path.sep}`)) throw Error('Reports must be in .tmp');
try { await fs.access(output); throw Error('Preserve existing report'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const encode = (type, values) => encodeAbiParameters(parseAbiParameters(type), values);
console.log('Compiling current contracts and existing mocks');
const { artifacts } = await compile({ tests: true });
const report = { sourceHash: artifacts.UniswapV3Adapter.sourceHash, compiler: artifacts.UniswapV3Adapter.compiler,
  note: 'Local Cancun VM and existing mock protocols. Adapter SSTORE gas is gross opcode cost before refunds; not transaction receipt gas or a predicted saving. Each measured call starts with cleared warm-access, original-storage and transient caches. V4 mock verifies path encoding and returns quote deltas; it does not simulate actual swaps or sentinel callbacks. No RPC, wallet, signing, deployment or broadcast.', rows: [] };

async function measured(e, adapter, c, functionName, args, labels) {
  e.vm.evm.journal.cleanup();
  e.vm.stateManager.originalStorageCache.clear();
  e.vm.evm.transientStorage.clear();
  const operations = {};
  const trace = (s) => {
    if (s.address.toString().toLowerCase() !== adapter.address.toLowerCase()) return;
    if (!['SSTORE', 'SLOAD', 'TSTORE', 'TLOAD'].includes(s.opcode.name)) return;
    const op = operations[s.opcode.name] ??= { count: 0, grossGas: 0n };
    op.count++; op.grossGas += s.opcode.dynamicFee ?? BigInt(s.opcode.fee);
  };
  e.vm.evm.events.on('step', trace);
  let raw;
  try { raw = await e.raw({ to: c.address, data: encodeFunctionData({ abi: c.abi, functionName, args }) }); }
  finally { e.vm.evm.events.removeListener('step', trace); }
  const result = decodeFunctionResult({ abi: c.abi, functionName, data: bytesToHex(raw.execResult.returnValue) });
  assert(result.amountInSpent > 0n && result.amountOutReceived > 0n);
  const row = { ...labels, functionName, executionGas: raw.execResult.executionGasUsed,
    wholeCallRefundCounter: raw.execResult.gasRefund, adapterOperations: operations };
  report.rows.push(row);
  console.log(JSON.stringify(row, (_k, v) => typeof v === 'bigint' ? v.toString() : v));
  return result;
}

for (const hops of [1, 2, 3, 4]) for (const protocol of [2, 3, 4]) for (const eo of [false, true]) {
  const e = await localVM(artifacts);
  const usd = await e.deploy('MockToken', [0]), weth = await e.deploy('MockWrapped');
  const main = await e.deploy('SwapExecutor', [USER, weth.address, usd.address]);
  const tokens = [usd];
  for (let i = 1; i < hops; i++) tokens.push(await e.deploy('MockToken', [0]));
  tokens.push(weth);
  const factory = await e.deploy(protocol === 3 ? 'MockV3Factory' : 'MockFactory');
  let adapter, router;
  if (protocol === 2) adapter = await e.deploy('UniswapV2Adapter', [main.address, factory.address]);
  if (protocol === 3) {
    const quoter = await e.deploy('MockV3Quoter');
    adapter = await e.deploy('UniswapV3Adapter', [main.address, factory.address, quoter.address]);
  }
  if (protocol === 4) {
    const state = await e.deploy('MockV4State'); router = await e.deploy('MockV4PathRouter');
    adapter = await e.deploy('UniswapV4Adapter', [main.address, state.address, router.address, factory.address]);
  }
  const hopData = [];
  for (let i = 0; i < hops; i++) {
    const a = tokens[i], b = tokens[i + 1];
    if (protocol === 4) {
      const [currency0, currency1] = [a.address, b.address].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
      const key = { currency0, currency1, fee: 3000, tickSpacing: 60, hooks: ZERO };
      await e.call(router, 'setPool', [key]);
      hopData.push(encode('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)', [{ key, hookData: '0x' }]));
    } else {
      const pool = await e.call(factory, protocol === 2 ? 'createPair' : 'createPool', protocol === 2 ? [a.address, b.address] : [a.address, b.address, 3000]);
      await e.call(a, 'mint', [pool, 10n ** 24n]); await e.call(b, 'mint', [pool, 10n ** 24n]);
      if (protocol === 2) await e.call(e.at('MockPair', pool), 'sync');
      hopData.push(protocol === 2 ? encode('address', [pool]) : encode('(address pool,uint24 fee)', [{ pool, fee: 3000 }]));
    }
  }
  const params = { tokens: tokens.map(t => t.address), hopData, recipient: OTHER, context: '0x' };
  const amount = 10n ** 16n, labels = { protocol: `V${protocol}`, hops, mode: eo ? 'EO' : 'EI' };
  const q = await measured(e, adapter, adapter, eo ? 'quoteExactOutput' : 'quoteExactInput', [params, amount], { ...labels, phase: 'quote' });
  if (protocol === 4) continue; // Existing V4 mock is quote-only; do not fabricate execution evidence.
  await e.call(usd, 'mint', [USER, amount * 100n]); await e.call(usd, 'approve', [main.address, MAX]);
  const segment = { adapter: adapter.address, params };
  const req = { tokenIn: usd.address, tokenOut: weth.address, recipient: OTHER, amount,
    limit: eo ? q.amountInSpent * 2n : q.amountOutReceived,
    plan: { segments: [{ segment, fundingAmount: q.amountInSpent, amountInMax: q.amountInSpent,
      amountOut: q.amountOutReceived }], feeNode: MAX } };
  const result = await measured(e, adapter, main, eo ? 'swapExactOutput' : 'swapExactInput', [req], { ...labels, phase: 'execute' });
  assert.equal(result.amountOutReceived, q.amountOutReceived);
  assert.equal(result.amountInSpent, q.amountInSpent);
}
await fs.writeFile(output, JSON.stringify(report, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n', { flag: 'wx' });
console.log('Saved', output);
