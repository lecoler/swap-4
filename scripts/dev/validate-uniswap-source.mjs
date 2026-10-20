// Read-only Uniswap source audit. No wallet, environment-file reads, signing or chain RPC.
// Authentication: pipe an authorized key through stdin, or let Node load
// UNISWAP_SOURCE_TEST_API_KEY. Never pass the key as a command-line argument.
// node scripts/dev/validate-uniswap-source.mjs --chains 56,1,8453,42161,196,4663
// Optional: --protocols V2,V3,V4 --sample common|ordinary|native --token ADDRESS
// --types EI|EI,EO --report NAME --offline REPORT.json (relative to report directory).
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.join(root, '.tmp/backend-source-compatibility');
const arg = (name, fallback) => { const i = process.argv.indexOf(name);return i < 0 ? fallback : process.argv[i + 1]; };
const endpoint = 'https://entry-gateway.backend-prod.api.uniswap.org/quote';
const ZERO = '0x0000000000000000000000000000000000000000';
const SWAPPER = '0x489988D19a52A5a2f450F057F4ADEc9028a70edA';
const names = { 56: 'BSC', 1: 'Ethereum', 8453: 'Base', 42161: 'Arbitrum', 196: 'X Layer', 4663: 'Robinhood' };
const ordinary = { 56: '0x8d4a7d874cf7d1ec3f209364b7ed073fe889c931', 1: '0x6982508145454ce325ddbe47a25d4ec3d2311933', 8453: '0x4ed4e862860bed51a9570b96d89af5e1b0efefed', 42161: '0x912ce59144191c1204e64559fe8253a0e49e6548', 196: '0x41c8044fb5ba79d3032afa660868dfdfa3f17777', 4663: '0x5d102d1e69e77591d486aa4f663b3645151bbdf6' };
const chains = arg('--chains', '56,1,8453,42161,196,4663').split(',').map(Number);
const protocols = arg('--protocols', 'V2,V3,V4').split(',');
const types = arg('--types', 'EI,EO').split(',');
const sample = arg('--sample', 'common'), override = arg('--token', ''), offline = arg('--offline', '');
const reportName = arg('--report', `uniswap-${sample}`);
if (chains.some((c) => !names[c]) || protocols.some((p) => !['V2', 'V3', 'V4', 'ALL'].includes(p)) || !types.includes('EI') || types.some((t) => !['EI', 'EO'].includes(t)) || !['common', 'ordinary', 'native'].includes(sample) ||
  (override && !/^0x[0-9a-f]{40}$/i.test(override)) || !/^[a-z0-9_-]+$/i.test(reportName) || offline && !/^[a-z0-9_.-]+\.json$/i.test(offline)) throw Error('INVALID_AUDIT_ARGUMENTS');
await fs.mkdir(out, { recursive: true });
// Reuse the current chain configuration and identity/route validation without changing business code.
const require = createRequire(import.meta.url), backendRequire = createRequire(path.join(root, 'backend/candidate-service/package.json')), build = createRequire(require.resolve('vite'))('esbuild').build;
const moduleFile = path.join(out, 'uniswap-project-bindings.mjs');
await build({ stdin: { contents: `export {candidateChain} from './backend/candidate-service/chains';
export {PoolState} from './backend/candidate-service/pool-state';
export {upstreamGroups} from './backend/candidate-service/upstream-routes';
export {EMPTY_BOUNDARY} from './src/ecosystems/evm/domains/swap-aggregator/candidate-request';
export {computeV4PoolId,orderedTokens} from './src/ecosystems/evm/domains/swap-aggregator/pool-address';`, resolveDir: root },
 bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: moduleFile, logLevel: 'silent', plugins: [{ name: 'backend-dependencies', setup(b) {
  b.onResolve({ filter: /^(mysql2|redis)(\/|$)/ }, (args) => ({ path: pathToFileURL(backendRequire.resolve(args.path)).href, external: true }));
 } }] });
const { candidateChain, PoolState, upstreamGroups, EMPTY_BOUNDARY, computeV4PoolId, orderedTokens } = await import(pathToFileURL(moduleFile).href);
let key = process.env.UNISWAP_SOURCE_TEST_API_KEY ?? process.env.CANDIDATE_UNISWAP_API_KEY ?? '';
if (!offline && !key) { process.stdin.setEncoding('utf8');for await (const chunk of process.stdin)key += chunk;key = key.trim();if (!key) throw Error('AUTH_INPUT_REQUIRED'); }
const redact = (s) => key ? s.replaceAll(key, '[REDACTED]') : s;
const report = offline ? JSON.parse(await fs.readFile(path.join(out, offline), 'utf8')) : { at: new Date().toISOString(), endpoint, sample, additionalRpc: 0, rows: [] };
let nextRequestAt = 0;
const save = async () => fs.writeFile(path.join(out, `${reportName}.json`), redact(JSON.stringify(report, null, 2)));
const writeSummary = async () => {
 const lines = ['# Uniswap 多链池与路径来源验证', '', `验证起点：${report.at}`, '',
  '仅 HTTP 报价与本地身份/路线规则核验；未调用链上 RPC、未签名、未部署。EI 为输入最小单位；EO 为前一笔 EI 的目标输出，非同区块价格比较。耗时仅代表本地该次 API 请求。',
  '上游拆单比例和报价数量不作为本项目执行结果；每条合法分支仅提供候选路线，须用完整金额重新报价。', '',
  '| 链 | 协议限定 | 方向 | 输入币 | 输出币 | 请求量（最小单位） | HTTP | 耗时 ms | 返回腿 / 身份通过 | 通过当前结构规则的分支 | 结果 |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
 for (const r of report.rows)lines.push(`| ${r.chain} | ${r.protocol} | ${r.type} | ${r.tokenIn} | ${r.tokenOut} | ${r.amount} | ${r.status ?? '-'} | ${r.ms} | ${r.validation ? `${r.validation.legCount}/${r.validation.identifiedPools}` : '-'} | ${r.validation?.currentRuleGroups ?? '-'} | ${r.errorCode ?? r.error ?? '成功'} |`);
 lines.push('', '## 逐次路线', '');
 for (const [i, r] of report.rows.entries()) if (r.quote?.route) {
 lines.push(`### ${i + 1}. ${r.chain} ${r.protocol} ${r.type}`, '', `区块：${r.quote.blockNumber ?? '未提供'}；价格影响：${r.quote.priceImpact ?? '未提供'}%；拆单：${r.validation?.split ? '是' : '否'}。`, '');
  for (const branch of r.quote.route)lines.push(`- ${branch.map((p) => `${p.tokenIn.symbol}(${p.tokenIn.address}) → ${p.tokenOut.symbol}(${p.tokenOut.address}) [${p.type}, ${p.address ?? p.poolId}]`).join('；')}`);
  lines.push('');
 }
 await fs.writeFile(path.join(out, `${reportName}.md`), redact(lines.join('\n')));
};
function inspect(row) {
 if (row.status !== 200 || row.routing !== 'CLASSIC' || !Array.isArray(row.quote?.route)) return;
 const chain = candidateChain(row.chainId), state = new PoolState(chain, { call: async () => { throw Error('RPC_FORBIDDEN'); } });
 const request = { version: 1, requestId: 'uniswap-source-audit', chainId: row.chainId, tokenIn: row.tokenIn, tokenOut: row.tokenOut, amount: row.amount, exactOutput: row.type === 'EO', maxHops: 4,
   context: { recipient: SWAPPER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 }, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, knownPools: [], children: [], tokenDecimals: chain.source.tokenDecimals };
 const routes = [], poolDetails = [], issues = [];
 for (const branch of row.quote.route) {
  const hints = [], factories = [], tokens = [];
  let valid = true;
  for (const p of branch) {
   const protocol = { 'v2-pool': 0, 'v3-pool': 1, 'v4-pool': 2 }[p.type];
   let a = p.tokenIn?.address?.toLowerCase(), b = p.tokenOut?.address?.toLowerCase();
   const detail = { type: p.type, id: p.address ?? p.poolId, fields: Object.keys(p), tokenIn: a, tokenOut: b };
   if (Number(p.tokenIn?.chainId) !== row.chainId || Number(p.tokenOut?.chainId) !== row.chainId) { issues.push('TOKEN_CHAIN_MISMATCH');valid = false;poolDetails.push(detail);continue; }
   if (protocol === undefined || !a || !b) { issues.push('POOL_IDENTITY_FIELDS_MISSING');poolDetails.push(detail);valid = false;continue; }
   // Native input at API boundary must not replace the actual ERC20 currencies of V2/V3 pools.
   if (protocol < 2) { if (a === ZERO)a = chain.profile.wrappedNative.toLowerCase();if (b === ZERO)b = chain.profile.wrappedNative.toLowerCase(); }
   const [currency0, currency1] = orderedTokens(a, b), hint = { id: p.address ?? p.poolId, protocol, token0: currency0, token1: currency1, fee: p.fee === undefined ? undefined : Number(p.fee), observations: [], sources: [], queriedTokens: [] };
   if (protocol === 2) {
    if (p.fee === undefined || p.tickSpacing === undefined || typeof p.hooks !== 'string') { issues.push('V4_POOL_KEY_MISSING');valid = false;poolDetails.push(detail);continue; }
    hint.key = { currency0, currency1, fee: Number(p.fee), tickSpacing: Number(p.tickSpacing), hooks: p.hooks.toLowerCase() };
    hint.manager = p.poolManager?.toLowerCase() ?? chain.profile.sources.v4Sources[0]?.manager;
    const computed = computeV4PoolId(hint.key);detail.computedPoolId = computed;detail.poolIdMatches = hint.id?.toLowerCase() === computed;
    if (!hint.id) { hint.id = computed;detail.idDerived = true; }
   }
   const pools = state.identify([hint]);detail.identityMatches = pools.length === 1;
   if (!pools.length) { issues.push('IDENTITY_OR_ADAPTER_MISMATCH');valid = false; } else { factories.push(pools[0].source);detail.factoryOrManager = pools[0].source;hints.push(hint); }
   if (tokens.length && tokens.at(-1) !== a) { issues.push('INTERMEDIATE_NATIVE_CONVERSION');valid = false; }
   if (!tokens.length)tokens.push(a);tokens.push(b);poolDetails.push(detail);
  }
  if (valid)routes.push({ pools: hints, factories, tokens });
 }
 const result = upstreamGroups(request, routes, state);
 row.validation = { branches: row.quote.route.length, split: row.quote.route.length > 1, legCount: poolDetails.length, identifiedPools: poolDetails.filter((p) => p.identityMatches).length,
  completeIdentityBranches: routes.length, currentRuleGroups: result.groups.length, issues: [...new Set(issues)], pools: poolDetails };
}
async function probe(chainId, protocol, type, tokenIn, tokenOut, amount) {
 const row = { chainId, chain: names[chainId], protocol, type, tokenIn, tokenOut, amount, at: new Date().toISOString() };
 const body = { amount, generatePermitAsTransaction: false, swapper: SWAPPER, tokenIn, tokenInChainId: chainId, tokenOut, tokenOutChainId: chainId, type: type === 'EI' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
  urgency: 'urgent', protocols: protocol === 'ALL' ? ['V2', 'V3', 'V4'] : [protocol], hooksOptions: 'V4_HOOKS_INCLUSIVE', autoSlippage: 'DEFAULT' };
 const wait = nextRequestAt - performance.now();if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
 const start = performance.now();nextRequestAt = start + 500;
 try {
  const r = await fetch(endpoint, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', 'x-api-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const raw = await r.text();let data;try { data = JSON.parse(raw); } catch { /* Preserve HTTP status for non-JSON upstream errors. */ }
  Object.assign(row, { status: r.status, ms: Math.round(performance.now() - start), bytes: Buffer.byteLength(raw), errorCode: data?.errorCode, detail: data?.detail, routing: data?.routing, retryAfter: r.headers.get('retry-after') });
  if (data?.quote) { const q = data.quote;row.quote = { fields: Object.keys(q), input: q.input, output: q.output, route: q.route, routeString: q.routeString, blockNumber: q.blockNumber, priceImpact: q.priceImpact }; }
  inspect(row);
 } catch (e) { row.ms = Math.round(performance.now() - start);row.error = e.name;row.code = e.cause?.code ?? e.code; }
 report.rows.push(row);await save();
 console.log(redact(JSON.stringify({ chain: row.chain, protocol, type, status: row.status ?? row.error, ms: row.ms, errorCode: row.errorCode, validation: row.validation && { legs: row.validation.legCount, identified: row.validation.identifiedPools, groups: row.validation.currentRuleGroups, split: row.validation.split, issues: row.validation.issues } })));
 if (row.status === 401 || row.status === 403 || row.status === 429) throw Error(`SOURCE_STOP_HTTP_${row.status}`);
 return row;
}
if (offline) { for (const row of report.rows)inspect(row);await save();console.log(JSON.stringify({ report: reportName, rows: report.rows.length, mode: 'offline' })); } else for (const chainId of chains) {
 const c = candidateChain(chainId), stable = (chainId === 56 ? '0x55d398326f99059ff775485246999027b3197955' : c.source.common[2]).toLowerCase(), decimals = c.source.tokenDecimals[stable];
 if (decimals === undefined) throw Error('SAMPLE_DECIMALS_MISSING');
 const tokenIn = sample === 'native' ? ZERO : stable, tokenOut = override || (sample === 'ordinary' ? ordinary[chainId] : sample === 'native' ? stable : c.profile.wrappedNative.toLowerCase());
 const amount = sample === 'native' ? '10000000000000000' : (50n * 10n ** BigInt(decimals)).toString();
 for (const protocol of protocols) {
  const ei = await probe(chainId, protocol, 'EI', tokenIn, tokenOut, amount);
  if (types.includes('EO') && ei.status === 200 && ei.quote?.output?.amount) await probe(chainId, protocol, 'EO', tokenIn, tokenOut, ei.quote.output.amount);
 }
}
await writeSummary();
key = '';
console.log(`Report: .tmp/backend-source-compatibility/${reportName}.json`);
