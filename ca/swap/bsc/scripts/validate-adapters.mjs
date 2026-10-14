import fs from 'node:fs/promises';
import { createPublicClient, http, encodeFunctionData, decodeFunctionResult, encodeAbiParameters, parseAbiParameters, parseAbi, keccak256, toHex, getCreate2Address, encodePacked } from 'viem';
import { bscDeployment, CHAIN, RPC } from './deployment.mjs';

// Read-only eth_call using locally constructed runtimes; never signs or sends.
const client = createPublicClient({ transport: http(RPC, { retryCount: 0, timeout: 30000 }) });
if (await client.getChainId() !== 56) throw Error('Wrong chain');
// A comparison fixture must not confuse intervening market trades with adapter errors.
const validationBlock = await client.getBlockNumber() - 5n;
const deployed = process.argv.includes('--deployed');
const manifest = deployed ? JSON.parse(await fs.readFile(new URL('../deployments/bsc-production-v1.json', import.meta.url), 'utf8')) : undefined;
if (deployed && manifest.status !== 'complete') throw Error('Verified BSC deployment required');
const fixture = await bscDeployment(manifest ? { owner: manifest.owner, auxiliary: manifest.auxiliaryDeployer, auxiliaryNonce: BigInt(manifest.preview.rows[1].nonce) } : {});
const { contracts: c } = fixture, ZERO = '0x0000000000000000000000000000000000000000';
const USER = '0x1111111111111111111111111111111111111111', MAX = (1n << 256n) - 1n;
const overrides = { ...(deployed ? {} : fixture.overrides), [USER]: { balance: toHex(10n ** 20n) } };
const enc = (types, values) => encodeAbiParameters(parseAbiParameters(types), values);
async function call(name, fn, args, value = 0n) {
  const a = c[name];
  const result = await client.request({ method: 'eth_call', params: [{ from: USER, to: a.address,
    data: encodeFunctionData({ abi: a.abi, functionName: fn, args }), value: toHex(value), gas: toHex(45_000_000n) }, toHex(validationBlock), overrides] });
  return decodeFunctionResult({ abi: a.abi, functionName: fn, data: result });
}
const samples = [
  { name: 'four', token: '0xc51e7ffeea54a40c46fdff5cb50d08b499d5ffff', adapter: 'FourMemeCurveAdapter', reader: 'FourMemeReader', registry: CHAIN.fourHelper,
    config: enc('(address,address)', [[CHAIN.fourV1, CHAIN.fourV2]]), hop: (token, quote) => enc('(uint8,address,address)', [[1, token, quote]]) },
  { name: 'openfour', token: '0xdab2eed4f4fd5eba93de7823d00b1369011352dc', adapter: 'OpenFourCurveAdapter', reader: 'OpenFourReader', registry: CHAIN.openFour,
    config: enc('(address,address)', [[CHAIN.openFourTools, CHAIN.weth]]), hop: (token, quote) => enc('(uint8,address,address,uint256,bytes)', [[1, token, quote, 0n, '0x']]) },
  { name: 'flap', token: '0xe3e95e6b59648624009471a5395c7c8fad107777', adapter: 'FlapCurveAdapter', reader: 'FlapReader', registry: CHAIN.flap,
    config: enc('(uint8,address,address)', [[8, CHAIN.pancakeFactory2, CHAIN.weth]]), hop: (token, quote) => enc('(uint8,address,address,address,bytes)', [[1, CHAIN.flap, token, quote, '0x']]) },
  { name: 'cheese', token: '0xd012eb2c6bae391df55cce8fdd3d642311d66666', adapter: 'CheeseCurveAdapter', reader: 'CheeseReader', registry: CHAIN.cheese,
    config: '0x', hop: (token, quote, market) => enc('(uint8,address,address,address)', [[1, token, quote, market]]) },
];
const report = { chainId: 56, deployed, block: Number(validationBlock), cases: [] };
const sources = samples.map((sample) => ({ reader: c[sample.reader].address, version: 1, registry: sample.registry, config: sample.config }));
report.ordinary = await call('PoolClassifier', 'classifyTokens', [[CHAIN.weth, CHAIN.usdg].map((token) => ({ token, hints: [] })), sources]);
if (report.ordinary.some((c) => c.readStatus !== 0)) {
  report.ordinaryReaders = [];
  for (const source of sources) for (const token of [CHAIN.weth, CHAIN.usdg]) {
    const name = samples.find((s) => c[s.reader].address === source.reader).reader;
    try { report.ordinaryReaders.push({ name, token, result: await call(name, 'probe', [token, source]) }); } catch (e) { report.ordinaryReaders.push({ name, token, error: e.shortMessage ?? e.message, data: e.cause?.data ?? e.data }); }
  }
  console.log(JSON.stringify({ ordinary: report.ordinary.map((c) => c.readStatus), failedReaders: report.ordinaryReaders.filter((c) => c.error) }));
}
const roundtrip = JSON.parse(await fs.readFile(new URL('../artifacts/LiveRoundtrip.json', import.meta.url), 'utf8'));
const selected = process.argv.includes('--case') ? process.argv[process.argv.indexOf('--case') + 1] : undefined;
async function verifyRoute(name, path, feeNode, input) {
  const context = { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
  const result = { name, quotes: [], executions: [] };
  try {
    const ei = await call('FixedRouteQuoter', 'quotePath', [path, feeNode, false, input, context]);
    const eo = await call('FixedRouteQuoter', 'quotePath', [path, feeNode, true, ei.amountOut / 2n, context]);
    result.quotes = [ei, eo];
    if (path[0].tokenIn === ZERO) for (const [i, q] of [ei, eo].entries()) {
      result.executions.push(await call('SwapExecutor', i ? 'swapExactOutput' : 'swapExactInput', [{
        tokenIn: ZERO, tokenOut: path.at(-1).tokenOut, recipient: USER, amount: i ? q.amountOut : input,
        limit: i ? input : ei.amountOut * 99n / 100n, plan: q.plan }], input));
    }
    result.status = 'passed';
  } catch (e) { result.status = 'failed';result.error = e.shortMessage ?? e.message;result.data = e.cause?.data ?? e.data; }
  report.cases.push(result);console.log(JSON.stringify({ name, status: result.status, error: result.error }));
}
if (!selected || selected === 'ordinary') {
  const abi = parseAbi(['function getPair(address,address) view returns(address)', 'function getPool(address,address,uint24) view returns(address)']);
  for (const [name, factory, protocol, fee] of [['UniswapV2Adapter', CHAIN.factory2, 0, 0], ['PancakeV2Adapter', CHAIN.pancakeFactory2, 0, 0],
    ['UniswapV3Adapter', CHAIN.factory3, 1, 500], ['PancakeV3Adapter', CHAIN.pancakeFactory3, 1, 500]]) {
    const pool = await client.readContract({ address: factory, abi, functionName: protocol ? 'getPool' : 'getPair', args: protocol ? [CHAIN.weth, CHAIN.usdg, fee] : [CHAIN.weth, CHAIN.usdg] });
    if (pool === ZERO) { report.cases.push({ name, status: 'failed', error: 'Sample pool missing' });continue; }
    const path = [{ tokenIn: ZERO, tokenOut: CHAIN.weth, adapter: ZERO, protocol: 0, data: '0x', context: '0x' },
      { tokenIn: CHAIN.weth, tokenOut: CHAIN.usdg, adapter: c[name].address, protocol, data: enc(protocol ? 'address,uint24' : 'address', protocol ? [pool, fee] : [pool]), context: '0x' }];
    await verifyRoute(name, path, MAX, 10n ** 14n);
  }
}
if (!selected || selected === 'v4') {
  const keys = [ZERO, CHAIN.weth].flatMap((input) => [100, 500, 3000, 10000].map((fee) => ({ currency0: input, currency1: CHAIN.usdg,
    fee, tickSpacing: { 100: 1, 500: 10, 3000: 60, 10000: 200 }[fee], hooks: ZERO }))).map((k) => k.currency0.toLowerCase() < k.currency1.toLowerCase() ? k : { ...k, currency0: k.currency1, currency1: k.currency0 });
  const keyType = '(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)';
  const ids = keys.map((k) => keccak256(enc(keyType, [k])));
  const snap = await call('CandidatePools', 'readV4Snapshots', [CHAIN.manager, ids]);
  const index = snap.findIndex((s) => s.state === 1 && s.depth > 0n);
  if (index < 0) throw Error('No native/stable Uni V4 validation pool');
  const key = keys[index], input = key.currency0 === CHAIN.usdg ? key.currency1 : key.currency0;
  const path = [{ tokenIn: input, tokenOut: CHAIN.usdg, adapter: c.UniswapV4Adapter.address, protocol: 2, data: enc(`(${keyType} key,bytes hookData)`, [[key, '0x']]), context: '0x' }];
  if (input !== ZERO)path.unshift({ tokenIn: ZERO, tokenOut: CHAIN.weth, adapter: ZERO, protocol: 0, data: '0x', context: '0x' });
  await verifyRoute('UniswapV4Adapter', path, MAX, 10n ** 14n);
}
if (!selected || selected === 'fst') {
  const fist = '0xc9882def23bc42d53895b8361d0b1edc7570bc6a', router = '0x1b6c9c20693afde803b27f8782156c0f892abc2d';
  const abi = parseAbi(['function getPair(address,address) view returns(address)', 'function INIT_CODE_PAIR_HASH() view returns(bytes32)',
    'function factory() view returns(address)', 'function getAmountsOut(uint256,address[]) view returns(uint256[])']);
  const pair = await client.readContract({ address: CHAIN.fstFactory, abi, functionName: 'getPair', args: [CHAIN.usdg, fist] });
  const hash = await client.readContract({ address: CHAIN.fstFactory, abi, functionName: 'INIT_CODE_PAIR_HASH' });
  const expected = '0xa09f7ad489ebacc50d67f97c0fe03a38d38ddbbbb56d1cf44cd44317f5d59fdb';
  const computed = getCreate2Address({ from: CHAIN.fstFactory, salt: keccak256(encodePacked(['address', 'address'], [CHAIN.usdg, fist].sort())), bytecodeHash: expected });
  if (hash !== expected || pair.toLowerCase() !== computed.toLowerCase() || pair === ZERO) throw Error('FstSwap factory/hash mismatch');
  if ((await client.readContract({ address: router, abi, functionName: 'factory' })).toLowerCase() !== CHAIN.fstFactory) throw Error('FstSwap router mismatch');
  const params = { tokens: [CHAIN.usdg, fist], hopData: [enc('address', [pair])], recipient: USER, context: '0x' };
  const quote = await call('FstSwapV2Adapter', 'quoteExactInput', [params, 10n ** 18n]);
  const official = await client.readContract({ address: router, abi, functionName: 'getAmountsOut', args: [10n ** 18n, params.tokens], blockNumber: validationBlock });
  if (quote.amountOutReceived !== official[1]) throw Error('FstSwap fee formula mismatch');
  const bridge = await client.readContract({ address: CHAIN.pancakeFactory2, abi, functionName: 'getPair', args: [CHAIN.weth, CHAIN.usdg] });
  const path = [{ tokenIn: ZERO, tokenOut: CHAIN.weth, adapter: ZERO, protocol: 0, data: '0x', context: '0x' },
    { tokenIn: CHAIN.weth, tokenOut: CHAIN.usdg, adapter: c.PancakeV2Adapter.address, protocol: 0, data: enc('address', [bridge]), context: '0x' },
    { tokenIn: CHAIN.usdg, tokenOut: fist, adapter: c.FstSwapV2Adapter.address, protocol: 0, data: enc('address', [pair]), context: '0x' }];
  await verifyRoute('FstSwapV2Adapter', path, 0n, 10n ** 14n);
  const result = report.cases.at(-1);result.factory = CHAIN.fstFactory;result.pair = pair;result.initCodeHash = hash;result.officialOutput = official[1];
  result.roundtrip = [];
  for (const eo of [false, true]) {
    try {
    const data = await client.request({ method: 'eth_call', params: [{ from: USER, to: USER, gas: toHex(45000000n), data: encodeFunctionData({ abi: roundtrip.abi, functionName: 'route', args: [c.SwapExecutor.address, c.FixedRouteQuoter.address, path, 10n ** 14n, eo] }) }, toHex(validationBlock),
      { ...overrides, [USER]: { balance: toHex(10n ** 20n), code: roundtrip.runtime } }] });
    result.roundtrip.push(decodeFunctionResult({ abi: roundtrip.abi, functionName: 'route', data }));
    } catch (e) { result.status = 'failed';result.error = e.shortMessage ?? e.message;result.data = e.cause?.data ?? e.data; }
  }
  console.log(JSON.stringify({ name: 'FstSwap-roundtrip', pair, status: result.status, error: result.error, data: result.data }));
}
if (!selected || selected === 'infinity') {
  const abi = parseAbi(['function poolIdToPoolKey(bytes32) view returns(address currency0,address currency1,address hooks,address poolManager,uint24 fee,bytes32 parameters)']);
  const keyType = '(address currency0,address currency1,address hooks,address poolManager,uint24 fee,bytes32 parameters)';
  for (const [name, manager] of [['InfinityCLAdapter', CHAIN.infinityCL], ['InfinityBinAdapter', CHAIN.infinityBin]]) {
    const block = validationBlock;
    const ids = name === 'InfinityCLAdapter' ? ['0x737a7d974a19bafb34c8d74d898188c9b59689b91f291fa6ade69f71fa0f5afa'] :
      [...new Set((await client.getLogs({ address: manager, fromBlock: block - 1000n, toBlock: block })).flatMap((l) => l.topics[1] ? [l.topics[1]] : []))].slice(0, 8);
    let found = false;
    for (const id of ids) {
      const key = await client.readContract({ address: manager, abi, functionName: 'poolIdToPoolKey', args: [id] });
      if (key[3].toLowerCase() !== manager || keccak256(enc(keyType, [key])) !== id) continue;
      const data = enc(`(${keyType} key,bytes hookData)`, [[key, '0x']]);
      const protocol = name === 'InfinityCLAdapter' ? 4 : 5;
      const page = await call('CandidatePools', 'readInfinityPage', [[{ protocol, manager, id }], 0n]);
      if (!page.values[0]?.valid || page.next !== 1n) throw Error('Infinity candidate identity failed');
      const snapshots = await call('CandidatePools', 'readSnapshotPage', [[{ protocol, source: manager, ids: [id] }], 0n, 0n]);
      if (!snapshots.done || snapshots.values[0].state !== page.values[0].snapshot.state || snapshots.values[0].depth !== page.values[0].snapshot.depth) throw Error('Infinity snapshot mismatch');
      const price = await call('TokenPriceLens', 'observePool', [{ protocol: protocol + 1, factory: ZERO, pool: ZERO, manager, stateView: ZERO,
        key: { currency0: key[0], currency1: key[1], hooks: key[2], fee: key[4], tickSpacing: Number(BigInt(key[5]) >> 16n & 0xffffffn) }, parameters: key[5] }, 18]);
      if (!price.valid || price.price0.mantissa === 0n) throw Error('Infinity price failed');
      const feeToken = (a) => [ZERO, CHAIN.weth, CHAIN.usdg].includes(a.toLowerCase());
      const path = [{ tokenIn: key[0], tokenOut: key[1], adapter: c[name].address, protocol, data, context: '0x' }];
      if (key[0] !== ZERO) {
        if (key[0].toLowerCase() !== CHAIN.weth) {
          const pool = await client.readContract({ address: CHAIN.pancakeFactory2, abi: parseAbi(['function getPair(address,address) view returns(address)']), functionName: 'getPair', args: [CHAIN.weth, key[0]] });
          if (pool === ZERO) continue;
          path.unshift({ tokenIn: CHAIN.weth, tokenOut: key[0], adapter: c.PancakeV2Adapter.address, protocol: 0, data: enc('address', [pool]), context: '0x' });
        }
        path.unshift({ tokenIn: ZERO, tokenOut: CHAIN.weth, adapter: ZERO, protocol: 0, data: '0x', context: '0x' });
      }
      const feeNode = feeToken(key[1]) ? MAX : 0n;
      await verifyRoute(name, path, feeNode, 10n ** 14n);
      found = true;break;
    }
    if (!found)report.cases.push({ name, status: 'failed', error: 'No recent pool found for validation' });
  }
}
for (const sample of samples.filter((s) => !selected || s.name === selected)) {
  const result = { name: sample.name, token: sample.token };
  try {
    const source = { reader: c[sample.reader].address, version: 1, registry: sample.registry, config: sample.config };
    result.classification = await call(sample.reader, 'probe', [sample.token, source]);
    result.details = await call(sample.reader, 'inspect', [sample.token, USER, source]);
    result.price = await call(sample.reader, 'price', [sample.token, source]);
    const cls = result.classification;
    if (cls.launchStage !== 1 || cls.quoteToken.toLowerCase() !== ZERO) { result.status = 'sample-not-native-curve'; report.cases.push(result);continue; }
    const segment = { adapter: c[sample.adapter].address, params: { tokens: [ZERO, sample.token], hopData: [sample.hop(sample.token, ZERO, cls.marketRef.market)], recipient: USER, context: '0x' } };
    const amount = 10n ** 14n;
    result.buyEI = await call(sample.adapter, 'quoteExactInput', [segment.params, amount]);
    result.buyEO = await call(sample.adapter, 'quoteExactOutput', [segment.params, result.buyEI.amountOutReceived / 2n]);
    const sell = { ...segment.params, tokens: [sample.token, ZERO] };
    result.sellEI = await call(sample.adapter, 'quoteExactInput', [sell, result.buyEI.amountOutReceived]);
    result.sellEO = await call(sample.adapter, 'quoteExactOutput', [sell, result.sellEI.amountOutReceived / 2n]);
    const makeRequest = (eo) => ({ tokenIn: ZERO, tokenOut: sample.token, recipient: USER,
      amount: eo ? result.buyEO.amountOutReceived : amount, limit: eo ? amount : result.buyEI.amountOutReceived * 98n / 100n,
      plan: { feeNode: 0n, segments: [{ segment, fundingAmount: amount * 992n / 1000n, amountInMax: amount * 992n / 1000n, amountOut: eo ? result.buyEO.amountOutReceived : 0n }] } });
    result.executeBuyEI = await call('SwapExecutor', 'swapExactInput', [makeRequest(false)], amount);
    result.executeBuyEO = await call('SwapExecutor', 'swapExactOutput', [makeRequest(true)], amount);
    result.roundtrip = [];
    for (const eo of [false, true]) {
      const data = await client.request({ method: 'eth_call', params: [{ from: USER, to: USER, gas: toHex(45_000_000n),
        data: encodeFunctionData({ abi: roundtrip.abi, functionName: 'run', args: [c.SwapExecutor.address, c.FixedRouteQuoter.address, c[sample.adapter].address, sample.token,
          sample.name === 'four' ? cls.marketRef.market : c.SwapExecutor.address, segment.params.hopData[0], amount, eo] }) }, toHex(validationBlock),
        { ...overrides, [USER]: { balance: toHex(10n ** 20n), code: roundtrip.runtime } }] });
      result.roundtrip.push(decodeFunctionResult({ abi: roundtrip.abi, functionName: 'run', data }));
    }
    result.status = 'passed';
  } catch (e) { result.status = 'failed'; result.error = e.shortMessage ?? e.message; result.data = e.cause?.data ?? e.data; }
  report.cases.push(result); console.log(JSON.stringify({ name: result.name, status: result.status, error: result.error }));
}
await fs.mkdir('.tmp/bsc-swap', { recursive: true });
await fs.writeFile(`.tmp/bsc-swap/adapters${deployed ? '-deployed' : ''}${selected ? '-' + selected : ''}.json`, JSON.stringify(report, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2));
if (report.cases.some((c) => c.status === 'failed') || report.ordinary.some((c) => c.readStatus !== 0)) process.exitCode = 1;
