// Read-only audit of the API used by GoPlusClient; no credentials or broadcasts.
import fs from 'node:fs/promises';
import { encodeFunctionData, decodeFunctionResult, parseAbi, parseUnits, toHex } from 'viem';
import { rpc, MULTICALL, mcAbi } from '../lib/robinhood-v4-validation.mjs';

const option = (name) => { const index=process.argv.indexOf(name);return index<0?undefined:process.argv[index+1]; };
const inputPath=option('--api-report');
const input=inputPath?JSON.parse(await fs.readFile(inputPath,'utf8')):undefined;
const samples = input ? input.samples.filter(s=>Array.isArray(s.rows)).map(s=>[s.name,s.token]) : [
  ['V2', '0x5d102d1e69e77591d486aa4f663b3645151bbdf6'],
  ['VIRTUAL-pair', '0x8ff92566f2e81bdd68edfaa8cde73942a723796b'],
  ['reported-pool-1', '0xfb40d181d64247ece9f5815360609964ff988275', '0xdc35d8e765e2ebea29f491c79fac81bb3cf44fcb'],
  ['reported-pool-2', '0x45e685b324ef6726099a738d3a5a98f2ccbe29bb', '0x1f51cdee2aa7b4bf004789b98d1b98da220f8aa9'],
  ['V3', '0x7fe995a80075df3dc8ae11a9b82c7fe4202cd87f'],
  ['TSM', '0x58ffe4a942d3885baa22d7520691f611ef09e7aa'],
  ['META', '0xc0d6457c16cc70d6790dd43521c899c87ce02f35'],
  ['AI', '0x2e8c31162b855a2ffa90f6f8634643ad6f111e18'],
];
const abi = parseAbi([
  'function token0() view returns(address)', 'function token1() view returns(address)',
  'function factory() view returns(address)', 'function fee() view returns(uint24)',
  'function tickSpacing() view returns(int24)', 'function liquidity() view returns(uint128)',
  'function getReserves() view returns(uint112,uint112,uint32)',
  'function getPair(address,address) view returns(address)',
  'function getPool(address,address,uint24) view returns(address)',
]);
const report = { checkedAt: new Date().toISOString(), chainId: 4663, samples: [], pools: [] };
const output = option('--out') ?? '.tmp/goplus-v2-v3-pool-audit.json';
const save = () => fs.writeFile(output, JSON.stringify(report, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n');
for (const [label, token, expected] of samples) {
  if(input){
    const sample=input.samples.find(s=>s.token===token);
    report.samples.push({label,token,dex:sample.rows.filter(p=>['UniV2','UniV3'].includes(p.liquidity_type)),
      apiCheckedAt:input.checkedAt});
    continue;
  }
  const started = Date.now();
  try {
    const response = await fetch(`https://api.gopluslabs.io/api/v1/token_security/4663?contract_addresses=${token}`, { signal: AbortSignal.timeout(20000) });
    const data = await response.json();
    const value = data.result?.[token];
    const dex = Array.isArray(value?.dex) ? value.dex : [];
    const row = { label, token, expected, http: response.status, code: data.code, message: data.message, ms: Date.now() - started,
      symbol: value?.token_symbol, present: !!value, dex, counts: Object.fromEntries([...new Set(dex.map(p => p.liquidity_type))].map(type => [type, dex.filter(p => p.liquidity_type === type).length])),
      ...(expected ? { expectedListed: dex.some(p => p.pair?.toLowerCase() === expected) } : {}) };
    report.samples.push(row);
    console.log(JSON.stringify({ label, http: row.http, code: row.code, ms: row.ms, counts: row.counts, expectedListed: row.expectedListed, dexFields: [...new Set(dex.flatMap(p => Object.keys(p)))] }));
  } catch (error) { report.samples.push({ label, token, error: error.message }); console.log(JSON.stringify({ label, error: error.message })); }
  await save();
  await new Promise(resolve => setTimeout(resolve, Math.max(0, 2100 - (Date.now() - started))));
}
const unique = new Map();
for (const row of report.samples) for (const p of row.dex ?? []) {
  if (!['UniV2', 'UniV3'].includes(p.liquidity_type) || !/^0x[0-9a-fA-F]{40}$/.test(p.pair)) continue;
  const key = p.pair.toLowerCase();
  if (!unique.has(key)) unique.set(key, { address: key, claims: [] });
  unique.get(key).claims.push({ token: row.token, label: row.label, ...p });
}
// User-provided reference pools are independently checked even if omitted by GoPlus.
for (const [label, token, address] of samples.filter(s => s[2])) {
  if (!unique.has(address)) unique.set(address, { address, claims: [], reference: { label, token } });
}
report.pools = [...unique.values()];
report.block = await rpc('eth_blockNumber');
const calls = [];
for (const p of report.pools) {
  const type = p.claims[0]?.liquidity_type;
  const methods = ['token0', 'token1', 'factory', ...(!type || type === 'UniV3' ? ['fee', 'tickSpacing', 'liquidity'] : []), ...(!type || type === 'UniV2' ? ['getReserves'] : [])];
  for (const method of methods) calls.push({ pool: p, target: p.address, method, args: [] });
}
async function batchRead(jobs) {
  for (let i = 0; i < jobs.length; i += 160) {
    const part = jobs.slice(i, i + 160);
    const data = encodeFunctionData({ abi: mcAbi, functionName: 'aggregate3', args: [part.map(job => ({ target: job.target, allowFailure: true, callData: encodeFunctionData({ abi, functionName: job.method, args: job.args }) }))] });
    const raw = await rpc('eth_call', [{ to: MULTICALL, data, gas: toHex(30000000n) }, report.block]);
    const result = decodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', data: raw });
    result.forEach((r, index) => {
      const job = part[index]; job.pool.onchain ??= {};
      try { job.pool.onchain[job.method] = r.success ? decodeFunctionResult({ abi, functionName: job.method, data: r.returnData }) : null; }
      catch { job.pool.onchain[job.method] = null; }
    });
  }
}
await batchRead(calls);
const factoryCalls = [];
for (const p of report.pools) {
  const c = p.onchain;
  const type = c?.fee != null && c?.tickSpacing != null ? 'UniV3' : c?.getReserves != null ? 'UniV2' : undefined;
  p.detectedType = type;
  if (type && c.factory && c.token0 && c.token1) factoryCalls.push({ pool: p, target: c.factory,
    method: type === 'UniV2' ? 'getPair' : 'getPool', args: type === 'UniV2' ? [c.token0, c.token1] : [c.token0, c.token1, c.fee] });
  p.supportedFactory = c?.factory?.toLowerCase() === (type === 'UniV2' ? '0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f' : '0x1f7d7550b1b028f7571e69a784071f0205fd2efa');
  p.claimChecks = p.claims.map(q => ({ label: q.label, pairContainsToken: [c?.token0?.toLowerCase(), c?.token1?.toLowerCase()].includes(q.token), typeMatches: type === q.liquidity_type,
    ...(type === 'UniV3' && q.pool_fee != null ? { feeMatches: parseUnits(q.pool_fee, 6) === BigInt(c.fee) } : {}) }));
}
await batchRead(factoryCalls);
for (const p of report.pools) {
  p.factoryVerified = (p.onchain.getPair ?? p.onchain.getPool)?.toLowerCase() === p.address;
  p.activeLiquidity = p.detectedType === 'UniV3' ? BigInt(p.onchain.liquidity ?? 0) > 0n : (p.onchain.getReserves ?? []).slice(0, 2).every(v => v > 0n) && p.onchain.getReserves != null;
}
await save();
console.log(JSON.stringify({ samples: report.samples.length, uniqueV2V3OrReferences: report.pools.length,
  types: report.pools.reduce((r, p) => (r[p.detectedType ?? 'unknown'] = (r[p.detectedType ?? 'unknown'] ?? 0) + 1, r), {}),
  factoryVerified: report.pools.filter(p => p.factoryVerified).length, configuredFactory: report.pools.filter(p => p.supportedFactory).length,
  inactive: report.pools.filter(p => !p.activeLiquidity).length, mismatches: report.pools.filter(p => !p.factoryVerified || p.claimChecks.some(c => !c.pairContainsToken || !c.typeMatches || c.feeMatches === false)), output }));
