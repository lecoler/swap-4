import { CANDIDATE_DISCOVERY_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidateDiscovery.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAddressFromString, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { encodeFunctionData, decodeFunctionResult, encodeAbiParameters, parseAbiParameters, keccak256, toHex, decodeErrorResult, encodeDeployData } from 'viem';
import { localVM, USER, ZERO, MAX } from '../test/vm.mjs';
import { prepareSearchRequest } from './request-tools.mjs';
import { ROOT, compilerInput, compilerInputHash } from './compile.mjs';
import { rpc, parallelMap, simulationBalanceSlots, simulationAllowanceSlots, tokenAbi } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { robinhoodHookData } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/hooks.ts';
import { CURRENT_DEPLOYMENT_FILE } from './lib/deployment-files.mjs';

export const CHAIN = {
  weth: '0x0bd7d308f8e1639fab988df18a8011f41eacad73', usdg: '0x5fc5360d0400a0fd4f2af552add042d716f1d168',
  factory2: '0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f', factory3: '0x1f7d7550b1b028f7571e69a784071f0205fd2efa',
  quoter3: '0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7', manager: '0x8366a39cc670b4001a1121b8f6a443a643e40951',
  stateView: '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b', router: '0x8876789976decbfcbbbe364623c63652db8c0904',
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3', nvda: '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec',
};
export const NAMES = ['SwapExecutor', 'CandidatePools', 'FixedRouteQuoter', 'PathQuoter', 'UniswapV2Adapter', 'UniswapV3Adapter', 'UniswapV4Adapter'];
export { CURRENT_DEPLOYMENT_FILE };
export const word = (n) => toHex(BigInt(n), { size: 32 });
export const json = (value) => JSON.stringify(value, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const enc = (type, args) => encodeAbiParameters(parseAbiParameters(type), args);
export async function loadArtifacts() {
  const artifacts = Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, JSON.parse(await fs.readFile(path.join(ROOT, 'artifacts', `${n}.json`), 'utf8'))])));
  const current = compilerInputHash(await compilerInput());
  if (Object.values(artifacts).some((a) => a.sourceHash !== current)) throw Error('Stale contract artifacts. Run compile:swap:robinhood before validating.');
  return artifacts;
}
export function deploymentArgs(name, contracts, owner, chain = CHAIN) {
  const e = contracts.SwapExecutor?.address;
  return { SwapExecutor: [owner, chain.weth, chain.usdg], CandidatePools: [], FixedRouteQuoter: [e],
    PathQuoter: [e, contracts.FixedRouteQuoter?.address], UniswapV2Adapter: [e, chain.factory2],
    UniswapV3Adapter: [e, chain.factory3, chain.quoter3], UniswapV4Adapter: [e, chain.manager, chain.router, chain.permit2] }[name];
}
export async function candidateDeployment(artifacts, { sender = USER, nonce = 0n, chainId = 4663, chain = CHAIN } = {}) {
  const v = await localVM(artifacts, { sender, nonce, chainId });
  for (const a of Object.values(chain)) await v.vm.stateManager.putCode(createAddressFromString(a), hexToBytes('0x00'));
  const contracts = {};
  for (const name of NAMES)contracts[name] = await v.deploy(name, deploymentArgs(name, contracts, sender, chain));
  const overrides = {};
  for (const [name, c] of Object.entries(contracts)) {
    const a = createAddressFromString(c.address);
    const stateDiff = {};
    for (let i = 0n;i < 64n;i++) {
      const value = bytesToHex(await v.vm.stateManager.getStorage(a, hexToBytes(word(i))));
      if (value !== '0x')stateDiff[word(i)] = '0x' + value.slice(2).padStart(64, '0');
    }
    if (name === 'SwapExecutor') {
      const layout = artifacts[name].storageLayout;
      const config = layout.storage.find((s) => s.label === 'config');
      const tokens = layout.types[config.type].members.find((s) => s.name === 'tokens' || s.label === 'tokens');
      const slot = BigInt(config.slot) + BigInt(tokens.slot);
      const length = BigInt(bytesToHex(await v.vm.stateManager.getStorage(a, hexToBytes(word(slot)))));
      const base = BigInt(keccak256(word(slot)));
      for (let i = 0n;i < length;i++)stateDiff[word(base + i)] = '0x' + bytesToHex(await v.vm.stateManager.getStorage(a, hexToBytes(word(base + i)))).slice(2).padStart(64, '0');
    }
    overrides[c.address] = { code: bytesToHex(await v.vm.stateManager.getCode(a)), stateDiff };
  }
  return { contracts, overrides };
}
function errorDetails(error, artifacts) {
  const data = error.data;
  let decoded;
  if (typeof data === 'string') try { decoded = decodeErrorResult({ abi: Object.values(artifacts).flatMap((a) => a.abi), data }); } catch { /* Preserve undecodable RPC data below. */ }
  return { message: error.message, data, decoded };
}
export async function chainFixture({ deployed = false, gasLimit = 100_000_000n, live = false, artifacts: suppliedArtifacts } = {}) {
  const artifacts = suppliedArtifacts ?? await loadArtifacts();
  // Historical discovery fixtures explicitly use the last deployed discovery implementation.
  const legacy = JSON.parse(await fs.readFile(path.join(ROOT, 'deployments/robinhood-mainnet-v8.json'), 'utf8'));
  const legacyCandidate = { address: legacy.contracts.CandidatePools, abi: CANDIDATE_DISCOVERY_ABI };
  const manifest = deployed ? JSON.parse(await fs.readFile(path.join(ROOT, CURRENT_DEPLOYMENT_FILE), 'utf8')) : null;
  if(deployed) {
    if(manifest.status!=='complete')throw Error('Deployment manifest is incomplete');
    for(const name of NAMES)if(keccak256(encodeDeployData({abi:artifacts[name].abi,bytecode:artifacts[name].bytecode,args:manifest.deployments[name].constructorArgs}))!==manifest.deployments[name].creationHash)throw Error(`Deployed creation bytes differ: ${name}`);
  }
  const { contracts, overrides } = deployed ? { contracts: Object.fromEntries(NAMES.map((name) => [name, { address: manifest.contracts[name], abi: artifacts[name].abi }])), overrides: {} } : await candidateDeployment(artifacts);
  if (BigInt(await rpc('eth_chainId')) !== 4663n) throw Error('Wrong chain');
  let block = await rpc('eth_blockNumber');
  let header = await rpc('eth_getBlockByNumber', [block, false]);
  async function refreshSnapshot() {
    block = await rpc('eth_blockNumber');
    header = await rpc('eth_getBlockByNumber', [block, false]);
  }
  const dependencyCodes = await parallelMap(Object.entries(CHAIN).filter(([k]) => k !== 'nvda'), async ([name, address]) => ({ name, address, codeHash: keccak256(await rpc('eth_getCode', [address, block])) }));
  if (dependencyCodes.some((d) => d.codeHash === keccak256('0x'))) throw Error('Missing protocol dependency');
  for (const [name, c] of Object.entries(contracts)) {
    const code = await rpc('eth_getCode', [c.address, block]);
    if (deployed ? keccak256(code) !== manifest.deployments[name].runtimeHash : code !== '0x') throw Error(deployed ? 'Deployed runtime mismatch' : 'Simulation address occupied');
  }
  const templatePath = path.resolve(ROOT, '../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/v4-templates.json');
  const templates = JSON.parse(await fs.readFile(templatePath, 'utf8'));
  async function call(c, fn, args, extra = {}, value = 0n) {
    const tx = { from: USER, to: c.address, data: encodeFunctionData({ abi: c.abi, functionName: fn, args }), gas: toHex(gasLimit), value: toHex(value) };
    const data = await rpc('eth_call', [tx, live ? 'latest' : block, { ...overrides, ...extra }]);
    return decodeFunctionResult({ abi: c.abi, functionName: fn, data });
  }
  async function estimate(c, fn, args, extra = {}) {
    return BigInt(await rpc('eth_estimateGas', [{from: USER, to:c.address, data:encodeFunctionData({abi:c.abi,functionName:fn,args}),gas:toHex(gasLimit)},live ? 'latest' : block,{...overrides,...extra}]));
  }
  const fundingCache = new Map();
  async function funding(token) {
    if (token === ZERO) return { [USER]: { balance: toHex(100n * 10n ** 18n) } };
    if (fundingCache.has(token)) return fundingCache.get(token);
    const stateDiff = {};const sentinel = 123456789123456789n;
    for (const [fn, args, slots] of [
      ['balanceOf', [USER], simulationBalanceSlots(USER)],
      ['allowance', [USER, contracts.SwapExecutor.address], simulationAllowanceSlots(USER, contracts.SwapExecutor.address)],
    ]) {
      const c = { address: token, abi: tokenAbi };
      if (fn === 'allowance' && await call(c, fn, args) === MAX) continue;
      let found;
      for (const slot of slots) if (await call(c, fn, args, { [token]: { stateDiff: { [slot]: word(sentinel) } } }) === sentinel) { found = slot;break; }
      if (!found) throw Error(`Cannot verify ${fn} simulation slot for ${token}`);
      stateDiff[found] = word(fn === 'balanceOf' ? 10n ** 32n : MAX);
    }
    const extra = { [USER]: { balance: toHex(100n * 10n ** 18n) }, [token]: { stateDiff } };
    fundingCache.set(token, extra);return extra;
  }
  function discovery(tokenIn, tokenOut, { intermediates = [ZERO, CHAIN.usdg, CHAIN.nvda], maxHops = 2, v2 = true, v3 = true, v4 = true, configuredHooks = false } = {}) {
    return { tokenIn, tokenOut, intermediates, maxHops, wrappedNative: CHAIN.weth,
      v2Sources: v2 ? [{ factory: CHAIN.factory2 }] : [], v3Sources: v3 ? [{ factory: CHAIN.factory3, feeTiers: [100, 500, 3000, 10000] }] : [],
      v4Sources: v4 ? [{ manager: CHAIN.manager, stateView: CHAIN.stateView, templates: configuredHooks ? templates.filter((t) => robinhoodHookData(t.hooks) !== undefined) : templates }] : [] };
  }
  async function nvdaCandidates(token, sell = false) {
    const pool = (key) => ({ protocol: 2, source: CHAIN.manager, reader: CHAIN.stateView, pool: ZERO, key, sourceIndex: 0n });
    const first = pool({ currency0: ZERO, currency1: CHAIN.nvda, fee: 500, tickSpacing: 10, hooks: ZERO });
    const last = pool({ currency0: token, currency1: CHAIN.nvda, fee: 8388608, tickSpacing: 8, hooks: '0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544' });
    const boundary = (p, tokenIn, tokenOut) => ({ enabled: true, internalMarket: false, tokenIn, tokenOut, pool: p, adapter: ZERO, data: '0x' });
    return call(legacyCandidate, 'findCandidatesWithBoundaryPools', [
      discovery(sell ? token : ZERO, sell ? ZERO : token, { intermediates: [], v2: false, v3: false, v4: false }),
      sell ? boundary(last, token, CHAIN.nvda) : boundary(first, ZERO, CHAIN.nvda),
      sell ? boundary(first, CHAIN.nvda, ZERO) : boundary(last, CHAIN.nvda, token)]);
  }
  async function mixedCandidates(sample, reverse = false) {
    const ordinary = { protocol: sample.protocol, source: sample.protocol === 0 ? CHAIN.factory2 : CHAIN.factory3, reader: ZERO, pool: sample.pool,
      key: { currency0: CHAIN.weth, currency1: sample.input, fee: sample.protocol === 0 ? 0 : 10000, tickSpacing: 0, hooks: ZERO }, sourceIndex: 0n };
    const hooked = { protocol: 2, source: CHAIN.manager, reader: CHAIN.stateView, pool: ZERO,
      key: { currency0: ZERO, currency1: sample.token, fee: sample.dynamic ? 8388608 : 0, tickSpacing: sample.dynamic ? 200 : 600,
        hooks: sample.dynamic ? '0x594e8e6281edf2d363a0293a50004cf868e7a080' : '0xc52fc52698479e42f0da9a8a75296ec3871454c0' }, sourceIndex: 0n };
    const boundary = (p, tokenIn, tokenOut) => ({ enabled: true, internalMarket: false, tokenIn, tokenOut, pool: p, adapter: ZERO, data: '0x' });
    return call(legacyCandidate, 'findCandidatesWithBoundaryPools', [
      discovery(reverse ? sample.token : sample.input, reverse ? sample.input : sample.token, { intermediates: [], v2: false, v3: false, v4: false }),
      reverse ? boundary(hooked, sample.token, ZERO) : boundary(ordinary, sample.input, CHAIN.weth),
      reverse ? boundary(ordinary, CHAIN.weth, sample.input) : boundary(hooked, ZERO, sample.token)]);
  }
  function bindings(candidates, { taxToken, taxBps = 0, fundingTaxBps = taxBps, outputTaxBps = taxBps } = {}) {
    const loss = (input, output) => fundingTaxBps || outputTaxBps ? enc('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)', [{ fundingBps: input.toLowerCase() === taxToken?.toLowerCase() ? fundingTaxBps : 0, outputBps: [output.toLowerCase() === taxToken?.toLowerCase() ? outputTaxBps : 0], paymentBps: [0] }]) : '0x';
    return candidates.pools.map((p) => ({ adapter: contracts[['UniswapV2Adapter', 'UniswapV3Adapter', 'UniswapV4Adapter'][p.protocol]].address,
      forwardHookData: '0x', reverseHookData: '0x', forwardContext: loss(p.key.currency0, p.key.currency1), reverseContext: loss(p.key.currency1, p.key.currency0) }));
  }
  const searches = new WeakMap();
  function searchRequest(candidates, amount, options = {}) {
    const req = prepareSearchRequest({ candidates, bindings: bindings(candidates, options), amount,
      context: { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } }, options.topPools ?? 3);
    return req;
  }
  async function search(candidates, amount, eo, options = {}) {
    const req = searchRequest(candidates,amount,options);
    const fn = eo ? 'quoteBestExactOutput' : 'quoteBestExactInput';
    const result = await call(contracts.PathQuoter, fn, [req]);
    searches.set(result, { fn, req });return result;
  }
  async function searchGas(result) {
    const search = searches.get(result);if (!search) throw Error('Unknown search result');
    return BigInt(await rpc('eth_estimateGas', [{ from: USER, to: contracts.PathQuoter.address,
      data: encodeFunctionData({ abi: contracts.PathQuoter.abi, functionName: search.fn, args: [search.req] }), gas: toHex(gasLimit) }, live ? 'latest' : block, overrides]));
  }
  async function execute(q, tokenIn, tokenOut, amount, eo) {
    const limit = eo ? (q.amountIn * 110n + 99n) / 100n : q.amountOut * 99n / 100n;
    const req = { tokenIn, tokenOut, recipient: USER, amount, limit, plan: q.plan };
    const extra = await funding(tokenIn);const fn = eo ? 'swapExactOutput' : 'swapExactInput';
    const value = tokenIn === ZERO ? (eo ? limit : amount) : 0n;
    const result = await call(contracts.SwapExecutor, fn, [req], extra, value);
    const gas = await rpc('eth_estimateGas', [{ from: USER, to: contracts.SwapExecutor.address, data: encodeFunctionData({ abi: contracts.SwapExecutor.abi, functionName: fn, args: [req] }), value: toHex(value) }, live ? 'latest' : block, { ...overrides, ...extra }]);
    return { request: req, result, gas: BigInt(gas) };
  }
  const poolSnapshots = deployed ? manifest.capabilities?.poolSnapshots === true
    : artifacts.CandidatePools.abi.some((entry) => entry.name === 'readV2Snapshots');
  return { artifacts, contracts, legacyCandidate, overrides, poolSnapshots, get block() { return block; }, get header() { return header; }, refreshSnapshot, dependencyCodes, call, estimate, funding, discovery, nvdaCandidates, mixedCandidates, searchRequest, search, searchGas, execute };
}

export async function validate({ names = [], outputPath, configuredHooks = false, probeActiveOnly = false, probeTopPools = 0, bothDirections = false, deployed = false } = {}) {
  if (probeActiveOnly || probeTopPools > 0) throw Error('Retired diagnostic flags: candidate filtering and mode top-three selection are now always applied.');
  const f = await chainFixture({ deployed });
  const cases = [
    // Snapshot-specific validation evidence, not a permanent frontend token tax table.
    { name: 'v2', token: '0x5d102d1e69e77591d486aa4f663b3645151bbdf6', fundingTaxBps: 200, outputTaxBps: 0, v3: false, v4: false },
    { name: 'v2-tax', token: '0x862cdccb67c8a22fdb247d09a08b1dad09447777', taxBps: 500, v3: false, v4: false },
    { name: 'v3', token: '0x0e0d2c89a5a019fe1cf762e5e33187631dacc21b', v2: false, v4: false },
    { name: 'v4', token: '0x2a4a33a2163d005d8e7f1d9ac08d14c98db288d5', v2: false, v3: false },
    { name: 'v4-hook', token: '0x2e8c31162b855a2ffa90f6f8634643ad6f111e18', v2: false, v3: false },
    { name: 'v4-nvda', token: '0x2e8c31162b855a2ffa90f6f8634643ad6f111e18', fixedNvda: true },
    ...[false, true].flatMap((dynamic) => [
      { name: `v2-v4-${dynamic ? 'dynamic' : 'hook'}`, protocol: 0, input: '0x862cdccb67c8a22fdb247d09a08b1dad09447777',
        pool: '0x55aed1a1406ad8821b3cd0b3a189757acf007447', taxBps: 500 },
      { name: `v3-v4-${dynamic ? 'dynamic' : 'hook'}`, protocol: 1, input: '0x0e0d2c89a5a019fe1cf762e5e33187631dacc21b',
        pool: '0x714442e9a611f8561a7df108d6d925132937cfb8' },
    ].map((c) => ({ ...c, token: '0x2e8c31162b855a2ffa90f6f8634643ad6f111e18', mixed: true, dynamic }))),
  ].filter((c) => names.length === 0 || names.includes(c.name)).flatMap((c) => bothDirections ? [c, { ...c, sell: true }] : [c]);
  const report = { chainId: 4663, block: f.block, blockHash: f.header.hash, sourceHash: f.artifacts.SwapExecutor.sourceHash, configuredHooks, probeActiveOnly, probeTopPools, bothDirections, deployed,
    conditionalFunding: deployed ? 'Only verified user balance/allowance slots are overridden; deployed aggregator and protocol code/state are unchanged.' : 'Only candidate contracts and verified user balance/allowance slots are overridden; real protocol code, pools, hooks and reserves are unchanged.',
    dependencies: f.dependencyCodes, results: [] };
  const output = outputPath ? path.resolve(outputPath) : path.resolve(ROOT, '../../../.tmp/swap-aggregator-chain-validation.json');
  await fs.mkdir(path.dirname(output), { recursive: true });
  for (const c of cases) {
    const row = { name: c.name + (c.sell ? '-sell' : ''), token: c.token };report.results.push(row);
    try {
      await f.refreshSnapshot(); row.block = f.block;
      const input = c.input ?? ZERO, tokenIn = c.sell ? c.token : input, tokenOut = c.sell ? input : c.token;
      row.tokenIn = tokenIn;row.tokenOut = tokenOut;
      let candidates = c.mixed ? await f.mixedCandidates(c, c.sell) : c.fixedNvda ? await f.nvdaCandidates(c.token, c.sell) : await f.call(f.legacyCandidate, 'findCandidates', [f.discovery(tokenIn, tokenOut, { ...c, configuredHooks })]);
      row.candidates = candidates;console.log(`${row.name}: ${candidates.pools.length} candidates, connected=${candidates.hasRoute}`);
      for (const mode of ['ei', 'eo']) {
        const eo = mode === 'eo';
        const bought = report.results.find((r) => r.name === c.name)?.ei?.quote?.amountOut;
        const amount = eo ? (row.ei?.status === 0 ? row.ei.quote.amountOut / 2n : 10n ** 12n) : c.sell ? (bought ? bought / 2n : 10n ** 15n) : c.mixed ? 10n ** 18n : 10n ** 13n;
        try {
          row[mode] = await f.search(candidates, amount, eo, { taxToken: c.mixed ? c.input : c.token, taxBps: c.taxBps, fundingTaxBps: c.fundingTaxBps, outputTaxBps: c.outputTaxBps });
          if (row[mode].status !== 0) throw Error(`${mode.toUpperCase()} quote status ${row[mode].status}`);
          row[`${mode}SearchGas`] = await f.searchGas(row[mode]);
          row[`${mode}Execution`] = await f.execute(row[mode].quote, tokenIn, tokenOut, amount, eo);
          const quote = row[mode].quote, execution = row[`${mode}Execution`].result;
          row[`${mode}Difference`] = { input: execution.amountInSpent - quote.amountIn, output: execution.amountOutReceived - quote.amountOut, fee: execution.feeReceived - quote.feeAmount };
          // EO promises a net minimum. V2 spends the minimum integer input and
          // can deliver slightly more output because the input rounds upward.
          if (c.mixed && (row[`${mode}Difference`].input !== 0n || (eo ? row[`${mode}Difference`].output < 0n : row[`${mode}Difference`].output !== 0n) || row[`${mode}Difference`].fee !== 0n))
            throw Error('Fixed mixed-route quote differs from execution at the same snapshot; inspect the recorded amounts.');
          console.log(`${row.name} ${mode}: searchGas=${row[`${mode}SearchGas`]}, liquidityFiltered=${row[mode].liquidityFiltered}, depthFiltered=${row[mode].depthFiltered}, call + gas passed`);
        } catch (error) { row[`${mode}Error`] = errorDetails(error, f.artifacts);console.log(`${row.name} ${mode}: ${json(row[`${mode}Error`])}`); }
        await fs.writeFile(output, json(report));
      }
      row.success = Boolean(row.eiExecution && row.eoExecution && !row.eiError && !row.eoError);
    } catch (error) { row.error = errorDetails(error, f.artifacts);row.success = false;console.log(`${c.name}: ${json(row.error)}`); }
    await fs.writeFile(output, json(report));
  }
  console.log(`Read-only report: ${output}`);
  return report;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);const outIndex = args.indexOf('--out');
  if(args.includes('--tax-only')){
    const {validateTaxSimulator}=await import('./lib/validate-tax-simulator.mjs');
    const report=await validateTaxSimulator({deployed:args.includes('--deployed'),outputPath:outIndex<0?undefined:args[outIndex+1],chain:CHAIN});
    if(report.results.some(r=>!r.success))process.exitCode=1;
  } else {
  const outputPath = outIndex < 0 ? undefined : args[outIndex + 1];
  if (outIndex >= 0) { if (!outputPath) throw Error('--out requires a report path');args.splice(outIndex, 2); }
  const hookIndex = args.indexOf('--configured-hooks');const configuredHooks = hookIndex >= 0;
  if (configuredHooks)args.splice(hookIndex, 1);
  const activeIndex = args.indexOf('--probe-active-only');const probeActiveOnly = activeIndex >= 0;
  if (probeActiveOnly)args.splice(activeIndex, 1);
  const topIndex = args.indexOf('--probe-top-pools');const probeTopPools = topIndex >= 0 ? Number(args[topIndex + 1]) : 0;
  if (topIndex >= 0) { if (!Number.isSafeInteger(probeTopPools) || probeTopPools <= 0) throw Error('--probe-top-pools requires a positive integer');args.splice(topIndex, 2); }
  const directionIndex = args.indexOf('--both-directions');const bothDirections = directionIndex >= 0;
  if (bothDirections)args.splice(directionIndex, 1);
  const deployedIndex = args.indexOf('--deployed');const deployed = deployedIndex >= 0;
  if (deployed)args.splice(deployedIndex, 1);
  const report = await validate({ names: args, outputPath, configuredHooks, probeActiveOnly, probeTopPools, bothDirections, deployed });
  if (report.results.some((r) => !r.success))process.exitCode = 1;
  }
}
