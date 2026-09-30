// Read-only feasibility validation against deployed Uniswap v4 contracts.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseAbi, parseEther, formatUnits, encodeFunctionData, decodeFunctionResult, decodeEventLog, toHex } from 'viem';
import {
  ZERO, USDG, MANAGER, STATEVIEW, QUOTER, ROUTER, CALLER, MULTICALL, RPC,
  rpc, contract, poolId, initAbi, initTopic, initializeLogs, stateAbi, mcAbi, errorInfo,
  parallelMap, quoteRoute, quoteLeg, tokenOverrides, execution, padAddress,
} from './lib/robinhood-v4-validation.mjs';
import { compareLayeredQuotes, routeIdentity } from './lib/robinhood-v4-layered-comparison.mjs';

const json = (value) => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? String(v) : v, 2) + '\n';
const metadataAbi = parseAbi(['function symbol() view returns(string)', 'function decimals() view returns(uint8)']);
const modes = ['buyEI', 'buyEO', 'sellEI', 'sellEO'];

export function routesFor(pools, token, intermediates = [USDG]) {
  // Only explicitly provided intermediates. Never silently add another sample token.
  const direct = pools.filter((p) => [p.key.currency0, p.key.currency1].includes(ZERO) && [p.key.currency0, p.key.currency1].includes(token));
  return [
    ...direct.map((p) => ({ currencies: [ZERO, token], pools: [p] })),
    ...[...new Set(intermediates)].filter((m) => m !== ZERO && m !== token).flatMap((m) => {
      const bridges = pools.filter((p) => [p.key.currency0, p.key.currency1].includes(ZERO) && [p.key.currency0, p.key.currency1].includes(m));
      const tails = pools.filter((p) => [p.key.currency0, p.key.currency1].includes(m) && [p.key.currency0, p.key.currency1].includes(token));
      return bridges.flatMap((b) => tails.map((t) => ({ currencies: [ZERO, m, token], pools: [b, t] })));
    }),
  ];
}

async function discover(tokens, write, intermediates = [USDG]) {
  const entries = [];
  for (const token of [...new Set([...tokens, ...intermediates])]) {
    try {
      const response = await fetch('https://api.dexscreener.com/token-pairs/v1/robinhood/' + token, { signal: AbortSignal.timeout(25000) });
      if (!response.ok) throw Error('Discovery HTTP ' + response.status);
      const pairs = await response.json();
      if (!Array.isArray(pairs)) throw Error('Invalid discovery response');
      entries.push({ token, pairs });
      console.log(JSON.stringify({ stage: 'discovery', token, pairs: pairs.length, v4: pairs.filter((p) => p.labels?.includes('v4')).length }));
    } catch (error) { entries.push({ token, pairs: [], error: errorInfo(error) }); }
    write('discovery.json', { entries, keys: [], complete: false });
  }
  const ids = [...new Set(entries.flatMap((e) => e.pairs).filter((p) => p.dexId === 'uniswap' && p.labels?.includes('v4') && /^0x[0-9a-f]{64}$/i.test(p.pairAddress)).map((p) => p.pairAddress.toLowerCase()))];
  const block = await rpc('eth_blockNumber');
  const keys = new Map(), errors = [];
  // Robinhood permits full-history lookups only with a single value per topic.
  for (const id of ids) {
    const requested = [id];
    try {
      const logs = await initializeLogs([initTopic, id], block, true);
      for (const log of logs) {
        const { args } = decodeEventLog({ abi: initAbi, data: log.data, topics: log.topics });
        const key = { currency0: args.currency0.toLowerCase(), currency1: args.currency1.toLowerCase(), fee: args.fee, tickSpacing: args.tickSpacing, hooks: args.hooks.toLowerCase() };
        if (poolId(key) !== args.id.toLowerCase()) throw Error('PoolId mismatch');
        keys.set(args.id.toLowerCase(), { id: args.id.toLowerCase(), key, initializationBlock: log.blockNumber, transactionHash: log.transactionHash });
      }
      for (const id of requested) if (!keys.has(id)) errors.push({ id, message: 'Indexed pool not verified in this PoolManager' });
      console.log(JSON.stringify({ stage: 'verify-initialize', requested: requested.length, logs: logs.length }));
    } catch (error) { errors.push({ ids: requested, ...errorInfo(error) }); }
    write('discovery.json', { block, entries, requestedIds: ids, keys: [...keys.values()], errors, complete: false });
  }
  // An index can omit a live market. Supplement unindexed targets with exact base-pair logs.
  const logCoverage = [];
  for (const entry of entries.filter((e) => tokens.includes(e.token) && !e.pairs.some((p) => p.dexId === 'uniswap' && p.labels?.includes('v4')))) {
    for (const topics of [...new Set([ZERO, ...intermediates])].flatMap((coin) => [[initTopic, null, padAddress(coin), padAddress(entry.token)], [initTopic, null, padAddress(entry.token), padAddress(coin)]])) {
      try {
        const logs = await initializeLogs(topics, block);
        for (const log of logs) {
          const { args } = decodeEventLog({ abi: initAbi, data: log.data, topics: log.topics });
          const key = { currency0: args.currency0.toLowerCase(), currency1: args.currency1.toLowerCase(), fee: args.fee, tickSpacing: args.tickSpacing, hooks: args.hooks.toLowerCase() };
          if (poolId(key) !== args.id.toLowerCase()) throw Error('PoolId mismatch');
          keys.set(args.id.toLowerCase(), { id: args.id.toLowerCase(), key, initializationBlock: log.blockNumber, transactionHash: log.transactionHash });
        }
        logCoverage.push({ token: entry.token, topics, fromBlock: '0x0', toBlock: block, logs: logs.length });
      } catch (error) { errors.push({ token: entry.token, topics, ...errorInfo(error) }); }
    }
  }
  const result = { block, entries, requestedIds: ids, keys: [...keys.values()], logCoverage, errors, complete: errors.length === 0 && !entries.some((entry) => entry.error) };
  write('discovery.json', result);
  return result;
}

export async function probe(token, templates, block, discoveredKeys = [], intermediates = [USDG]) {
  const middles = [...new Set(intermediates)].filter((m) => m !== ZERO && m !== token);
  const pairs = [[ZERO, token], ...middles.flatMap((m) => [[m, token], [ZERO, m]])].map((p) => p.sort());
  const seeded = pairs.flatMap(([currency0, currency1]) => templates.map((t) => {
    const key = { currency0, currency1, fee: t.fee, tickSpacing: t.tickSpacing, hooks: t.hooks };
    return { id: poolId(key), key };
  }));
  // Preserve new PoolKeys for their actual pair; do not multiply an unrelated hook across every pair.
  const pairIds = new Set(pairs.map((p) => p.join('/')));
  const candidates = [...new Map([...seeded, ...discoveredKeys.filter((p) => pairIds.has([p.key.currency0, p.key.currency1].join('/')))].map((p) => [p.id, p])).values()];
  const found = [], failures = [];
  for (let i = 0; i < candidates.length; i += 60) {
    const batch = candidates.slice(i, i + 60);
    const results = await contract(MULTICALL, mcAbi, 'aggregate3', [batch.map((p) => ({ target: STATEVIEW, allowFailure: true, callData: encodeFunctionData({ abi: stateAbi, functionName: 'getSlot0', args: [p.id] }) }))], block);
    results.forEach((r, j) => {
      if (!r.success) { failures.push({ id: batch[j].id, returnData: r.returnData }); return; }
      const slot0 = decodeFunctionResult({ abi: stateAbi, functionName: 'getSlot0', data: r.returnData });
      if (slot0[0] > 0n) found.push({ ...batch[j], slot0 });
    });
  }
  for (let i = 0; i < found.length; i += 60) {
    const batch = found.slice(i, i + 60);
    const results = await contract(MULTICALL, mcAbi, 'aggregate3', [batch.map((p) => ({ target: STATEVIEW, allowFailure: true, callData: encodeFunctionData({ abi: stateAbi, functionName: 'getLiquidity', args: [p.id] }) }))], block);
    results.forEach((r, j) => {
      if (r.success) batch[j].activeLiquidity = decodeFunctionResult({ abi: stateAbi, functionName: 'getLiquidity', data: r.returnData });
      else failures.push({ id: batch[j].id, operation: 'getLiquidity', returnData: r.returnData });
    });
  }
  return { count: candidates.length, found, failures };
}

async function verifyToken(token, templates, options, write) {
  const block = await rpc('eth_blockNumber');
  const header = await rpc('eth_getBlockByNumber', [block, false]);
  const row = { token, block, blockNumber: BigInt(block), blockHash: header.hash, timestamp: header.timestamp, at: new Date().toISOString(), hookData: '0x', quotes: {}, execution: {} };
  const persist = () => write(token + '.json', row);
  const meta = await Promise.allSettled([contract(token, metadataAbi, 'symbol', [], block), contract(token, metadataAbi, 'decimals', [], block)]);
  row.symbol = meta[0].status === 'fulfilled' ? meta[0].value : token;
  row.decimals = meta[1].status === 'fulfilled' ? meta[1].value : null;
  row.metadataErrors = meta.filter((x) => x.status === 'rejected').map((x) => errorInfo(x.reason));
  row.probe = await probe(token, templates, block, options.discoveredKeys, options.intermediates);
  const allRoutes = routesFor(row.probe.found, token, options.intermediates);
  // No TVL or active-liquidity hard filter. A route budget is explicit in the report.
  const routes = allRoutes.slice(0, options.maxRoutes);
  row.routeCount = allRoutes.length;
  row.searchedRoutes = routes.length;
  row.budgetExceeded = allRoutes.length > routes.length;
  row.amountETH = options.amount;
  if (options.compareLayered) row.layered = {};
  persist();
  console.log(JSON.stringify({ stage: 'probe', token, symbol: row.symbol, probes: row.probe.count, initialized: row.probe.found.length, routes: routes.length }));
  const getQuotes = async (name, list, amount) => {
    const results = await parallelMap(list, async (route) => {
      try { return { route, ...await quoteRoute(route, name.endsWith('EO') ? 'EO' : 'EI', amount, block, options.quoteGas) }; } catch (error) { return { route, error: errorInfo(error) }; }
    }, 4);
    row.quotes[name] = results;
    persist();
    console.log(JSON.stringify({ stage: 'quote', token, mode: name, successful: results.filter((r) => !r.error && r.amount > 0n).length, total: results.length }));
    if (options.compareLayered) {
      row.layered[name] = await compareLayeredQuotes(list, name.endsWith('EO') ? 'EO' : 'EI', amount, results,
        (route, index, mode, exact) => quoteLeg(route, index, mode, exact, block, options.quoteGas), options.keepCounts);
      persist();
      console.log(JSON.stringify({ stage: 'layered', token, mode: name, variants: row.layered[name].variants.map((v) => ({ keep: v.keep, retained: v.retainedRouteCount, calls: v.estimatedWork.calls, match: v.matchesBaselineAmount, lossBps: v.lossBps, compositionMismatches: v.compositionMismatches })) }));
    }
    return results.filter((r) => !r.error && r.amount > 0n).sort((a, b) => a.amount === b.amount ? 0 : ((a.amount < b.amount) === name.endsWith('EO') ? -1 : 1));
  };
  const buyEI = await getQuotes('buyEI', routes, options.amount);
  if (!buyEI.length && (!options.compareLayered || row.decimals === null)) { row.status = routes.length ? 'no-successful-buy-quote' : 'no-route-in-scope'; persist(); return row; }
  row.tokenAmount = buyEI[0]?.amount ?? 10n ** BigInt(row.decimals);
  row.tokenAmountBasis = buyEI.length ? 'best-successful-buy-EI-quote' : 'independent-one-whole-token-no-buy-EI-quote';
  const reverse = routes.map((r) => ({ currencies: [...r.currencies].reverse(), pools: [...r.pools].reverse() }));
  const ranked = {
    buyEI,
    buyEO: await getQuotes('buyEO', routes, row.tokenAmount),
    sellEI: await getQuotes('sellEI', reverse, row.tokenAmount),
    sellEO: await getQuotes('sellEO', reverse, options.amount),
  };
  const nativeOverrides = { [CALLER]: { balance: toHex(100n * 10n ** 18n) } };
  let sellOverrides;
  try { sellOverrides = await tokenOverrides(token, block); row.sellOverrides = sellOverrides; } catch (error) { row.sellFixtureError = errorInfo(error); }
  for (const name of modes) {
    const eo = name.endsWith('EO');
    const exact = ['buyEI', 'sellEO'].includes(name) ? options.amount : row.tokenAmount;
    const overrides = name.startsWith('buy') ? nativeOverrides : sellOverrides;
    const result = { quoteCount: ranked[name].length, attempts: [], best: null };
    if (!overrides) result.fixtureError = row.sellFixtureError;
    else for (const candidate of ranked[name]) {
      const built = execution(candidate.route, eo, exact, candidate.amount, header.timestamp);
      try {
        const callResult = await rpc('eth_call', [built.tx, block, overrides]);
        const gas = BigInt(await rpc('eth_estimateGas', [built.tx, block, overrides]));
        result.best = { ...candidate, exactAmount: exact, maxIn: built.maxIn, minOut: built.minOut, gas, callResult, tx: built.tx };
        break;
      } catch (error) { result.attempts.push({ poolIds: candidate.route.pools.map((p) => p.id), amount: candidate.amount, error: errorInfo(error) }); }
    }
    row.execution[name] = result;
    persist();
    console.log(JSON.stringify({ stage: 'execute', token, mode: name, success: !!result.best, rejected: result.attempts.length, gas: result.best ? String(result.best.gas) : null }));
    if (options.compareLayered) {
      const validated = new Map();
      if (result.best) validated.set(`${routeIdentity(result.best.route)}/${result.best.amount}`, { success: true, gas: result.best.gas, callResult: result.best.callResult, tx: result.best.tx, source: 'same-payload-as-baseline-execution' });
      for (const variant of row.layered[name].variants) {
        const predicted = variant.predictedBest;
        if (!predicted || !overrides) { variant.execution = { success: false, reason: !predicted ? 'no-predicted-route' : 'simulation-fixture-unavailable' }; continue; }
        const id = `${routeIdentity(predicted.route)}/${predicted.amount}`;
        if (!validated.has(id)) {
          const builtVariant = execution(predicted.route, eo, exact, predicted.amount, header.timestamp);
          try {
            const callResult = await rpc('eth_call', [builtVariant.tx, block, overrides]);
            const gas = BigInt(await rpc('eth_estimateGas', [builtVariant.tx, block, overrides]));
            validated.set(id, { success: true, gas, callResult, tx: builtVariant.tx });
          } catch (error) { validated.set(id, { success: false, error: errorInfo(error), tx: builtVariant.tx }); }
        }
        variant.execution = validated.get(id);
      }
      persist();
    }
  }
  row.status = modes.every((m) => row.execution[m]?.best) ? 'four-modes-simulated' : 'incomplete';
  if (options.compareLayered) {
    const endHeader = await rpc('eth_getBlockByNumber', [block, false]);
    row.snapshotHashVerified = endHeader.hash === header.hash;
    if (!row.snapshotHashVerified) row.status = 'snapshot-changed';
  }
  persist();
  return row;
}

export function report(result) {
  const lines = ['# Robinhood V4 批量验证', '', `时间：${result.startedAt}。链 ID：4663。基础及中间币：${(result.bases ?? [ZERO, USDG]).join('、')}。`, '',
    '目标为已部署的 Uniswap v4 PoolManager / Quoter / Universal Router。本工具不经过聚合主入口，不包含其平台费用；不能替代聚合执行验收。', '',
    `买入 EI 为 ${formatUnits(BigInt(result.amount), 18)} ETH；买入 EO 与卖出 EI 使用该币最优成功 EI 报价的代币数量；卖出 EO 的目标为同等 ETH 数量。每个模式为独立状态模拟。`, '',
    '报价在指定中间币、模板和至多两跳的范围内比较输出最大或输入最小，不拆单、不按 Gas 成本调整排名，也不保证全链最优。单条报价 Gas 与路线数量均有预算；失败不等同协议不支持。', '',
    '只覆盖虚拟调用者的原生币余额、卖出代币余额和授权/Permit2 授权。未改池、Hook、合约代码或市场状态。买入使用原生币付款，不伪造池资金；未签名或广播。', '',
    '| 代币 | 地址 | 候选池（含桥接） | 路线 | EI 买 Gas | EO 买 Gas | EI 卖 Gas | EO 卖 Gas |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const row of result.entries) lines.push(`| ${String(row.symbol ?? '?').replaceAll('|', '/')} | ${row.token} | ${row.probe?.found.length ?? '-'} | ${row.routeCount ?? '-'} | ${modes.map((m) => row.execution?.[m]?.best?.gas ?? '未通过').join(' | ')} |`);
  for (const row of result.entries) {
    lines.push('', `## ${row.symbol ?? row.token}`, '', `地址：${row.token}；区块：${row.blockNumber ?? '-'}；状态：${row.status ?? 'error'}。`);
    if (row.error) lines.push('', '错误：' + JSON.stringify(row.error));
    if (row.budgetExceeded) lines.push('', '**路线预算已耗尽，搜索不完整。**');
    for (const name of modes) {
      const group = row.execution?.[name], best = group?.best;
      lines.push('', `### ${name}`, '');
      if (!best) { lines.push(`未通过；成功报价 ${group?.quoteCount ?? 0} 条。详见该代币 JSON 原始错误。`); continue; }
      lines.push(`精确数量：${best.exactAmount}；报价数量：${best.amount}；Gas：${best.gas}；在找到可执行路线前失败 ${group.attempts.length} 条。`, '', `路线：${best.route.currencies.join(' → ')}`, '', '| PoolId | fee | tickSpacing | Hook | hookData |', '| --- | ---: | ---: | --- | --- |');
      for (const p of best.route.pools) lines.push(`| ${p.id} | ${p.key.fee} | ${p.key.tickSpacing} | ${p.key.hooks} | 0x |`);
    }
  }
  lines.push('', 'PoolId 是 bytes32 池标识，不是独立合约地址；池统一归属 PoolManager。所有载荷、完整报价、失败返回值和覆盖条件保留在同目录 JSON。', '');
  return lines.join('\n');
}

export function comparisonReport(result) {
  const lines = ['# Robinhood V4 分层报价对照', '',
    `时间：${result.startedAt}；测试金额：${formatUnits(BigInt(result.amount), 18)} ETH；K：${result.keepCounts.join(', ')}。`, '',
    '仅使用明确的 PoolKey 模板、当前链上状态和官方 Quoter。算法不读取市价、美元 TVL 或预言机，不将 USDG 假定为一美元。每个代币四种模式及两种算法使用同一区块、调用者、空 hookData 和金额；不同代币可处于不同区块。', '',
    '这是对金额分层剪枝的本地实验，包含 Hook 池，不表示这些 Hook 已获得安全剪枝证明。全量基准只指已声明模板、候选及两跳范围内的成功报价；失败和路线截断必须单独查看。', '',
    '基准调用数为整条路线 Quoter 调用，分层调用数包含全部第一层试算、保留分支的第二层及直连。两者不是等成本调用。Quoter 返回的 Gas 只覆盖成功调用中的内部模拟，失败消耗未知，不作为总报价合约 Gas、节省比例或上限证明。表中交易 Gas 才是获选官方 Router 载荷的 eth_estimateGas。', '',
    '本工具不经过聚合主入口及适配器，不含平台费用、税后净到账验证或主入口调度。官方整条路线报价与独立单腿拼接同时对照，结果不能代替主入口调用上下文测试。', '',
    '| 代币 | 模式 | 基准路线/成功 | K | 保留路线 | 分层调用/失败 | 与基准同额 | 差额 bps | 拼接不一致 | 交易 Gas |',
    '| --- | --- | --- | ---: | ---: | --- | --- | ---: | ---: | ---: |'];
  for (const row of result.entries) {
    if (!row.layered) { lines.push(`| ${row.symbol ?? row.token} | 未完成 | - | - | - | - | - | - | - | - |`); continue; }
    for (const name of modes) for (const v of row.layered[name]?.variants ?? []) {
      const stats = row.layered[name].baselineStats;
      lines.push(`| ${String(row.symbol).replaceAll('|', '/')} | ${name} | ${stats.calls}/${stats.successful} | ${v.keep} | ${v.retainedRouteCount} | ${v.estimatedWork.calls}/${v.estimatedWork.failures} | ${v.matchesBaselineAmount === null ? '无可比结果' : v.matchesBaselineAmount ? '是' : '否'} | ${v.lossBps ?? '-'} | ${v.compositionMismatches} | ${v.execution?.success ? v.execution.gas : '未通过'} |`);
    }
    if (row.budgetExceeded || row.probe?.failures.length || !row.snapshotHashVerified) lines.push('', `注意 ${row.symbol}：路线截断=${row.budgetExceeded}，候选读取失败=${row.probe?.failures.length}，区块哈希复核=${row.snapshotHashVerified}。`, '');
  }
  return lines.join('\n') + '\n';
}

export async function main() {
  const { values } = parseArgs({ options: {
    'tokens-file': { type: 'string' }, out: { type: 'string' }, 'amount-eth': { type: 'string', default: '0.001' },
    'intermediates-file': { type: 'string' },
    'quote-gas': { type: 'string', default: '2000000' }, 'max-routes': { type: 'string', default: '250' },
    templates: { type: 'string' }, discovery: { type: 'string' }, 'discover-only': { type: 'boolean' }, help: { type: 'boolean' },
    'compare-layered': { type: 'boolean' }, 'keep-branches': { type: 'string', default: '1,2,3' },
  } });
  if (values.help) { console.log('node scripts/validate-robinhood-v4.mjs --tokens-file <JSON address array> --out <new .tmp directory> [--intermediates-file <JSON address array; default USDG>] [--amount-eth 0.001] [--quote-gas 2000000] [--max-routes 250] [--templates <JSON>] [--discovery <verified discovery JSON>] [--discover-only] [--compare-layered --keep-branches 1,2,3]'); return; }
  if (!values['tokens-file'] || !values.out) throw Error('--tokens-file and --out are required');
  const input = JSON.parse(fs.readFileSync(values['tokens-file'], 'utf8'));
  if (!Array.isArray(input) || !input.length || !input.every((t) => typeof t === 'string' && /^0x[0-9a-f]{40}$/i.test(t))) throw Error('Expected a nonempty JSON array of token addresses');
  const tokens = [...new Set(input.map((t) => t.toLowerCase()))];
  const middleInput = values['intermediates-file'] ? JSON.parse(fs.readFileSync(values['intermediates-file'], 'utf8')) : [USDG];
  if (!Array.isArray(middleInput) || !middleInput.every((t) => typeof t === 'string' && /^0x[0-9a-f]{40}$/i.test(t))) throw Error('Expected a JSON array of intermediate token addresses');
  const intermediates = [...new Set(middleInput.map((t) => t.toLowerCase()))].filter((t) => t !== ZERO);
  if (tokens.includes(ZERO) || tokens.some((t) => intermediates.includes(t))) throw Error('Target tokens must differ from the route base assets');
  const options = { amount: parseEther(values['amount-eth']), quoteGas: BigInt(values['quote-gas']), maxRoutes: Number(values['max-routes']), compareLayered: !!values['compare-layered'], keepCounts: [...new Set(values['keep-branches'].split(',').map(Number))] };
  options.intermediates = intermediates;
  if (options.amount <= 0n || options.quoteGas <= 0n || !Number.isSafeInteger(options.maxRoutes) || options.maxRoutes < 1) throw Error('Invalid amount or budget');
  if (!options.keepCounts.length || options.keepCounts.some((k) => !Number.isSafeInteger(k) || k < 1)) throw Error('Invalid keep-branches');
  const out = path.resolve(values.out), temporary = path.resolve('.tmp');
  if (!out.startsWith(temporary + path.sep)) throw Error('Output must be a child directory of .tmp');
  if (fs.existsSync(out)) throw Error('Output already exists; use another directory to preserve evidence');
  if (BigInt(await rpc('eth_chainId')) !== 4663n) throw Error('Wrong chain');
  for (const address of [MANAGER, STATEVIEW, QUOTER, ROUTER]) if (await rpc('eth_getCode', [address, 'latest']) === '0x') throw Error('Missing deployed validation contract: ' + address);
  fs.mkdirSync(out, { recursive: true });
  const write = (name, value) => fs.writeFileSync(path.join(out, name), json(value));
  const startedAt = new Date().toISOString();
  const discovered = values.discovery ? JSON.parse(fs.readFileSync(values.discovery, 'utf8')) : await discover(tokens, write, intermediates);
  if (values.discovery) {
    if (!discovered.complete || discovered.keys.some((p) => poolId(p.key) !== p.id)) throw Error('Invalid verified discovery input');
    write('discovery.json', discovered);
  }
  if (values['discover-only']) return;
  const seed = JSON.parse(fs.readFileSync(values.templates ?? new URL('./fixtures/robinhood-v4-templates.json', import.meta.url), 'utf8'));
  const templates = [...new Map(seed.templates.map((t) => [`${t.fee}/${t.tickSpacing}/${t.hooks}`, { fee: t.fee, tickSpacing: t.tickSpacing, hooks: t.hooks }])).values()];
  options.discoveredKeys = discovered.keys;
  const result = { startedAt, chainId: 4663, rpc: RPC, contracts: { MANAGER, STATEVIEW, QUOTER, ROUTER }, bases: [ZERO, ...intermediates], templates, amount: options.amount, quoteGas: options.quoteGas, maxRoutes: options.maxRoutes, compareLayered: options.compareLayered, keepCounts: options.keepCounts, externalPriceDataUsed: false, entries: [] };
  write('result.json', result);
  for (const token of tokens) {
    try { result.entries.push(await verifyToken(token, templates, options, write)); } catch (error) { result.entries.push({ token, status: 'error', error: errorInfo(error) }); console.log(JSON.stringify({ stage: 'token-error', token, ...errorInfo(error) })); }
    write('result.json', result);
    fs.writeFileSync(path.join(out, 'report.md'), report(result));
    if (options.compareLayered) fs.writeFileSync(path.join(out, 'comparison.md'), comparisonReport(result));
  }
  result.finishedAt = new Date().toISOString();
  write('result.json', result);
  console.log(JSON.stringify({ output: out, complete: result.entries.filter((r) => r.status === 'four-modes-simulated').length, total: tokens.length }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
