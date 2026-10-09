import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { ROOT } from '../compile.mjs';
import { encodeAbiParameters, encodeFunctionData, keccak256, parseAbiParameters, toHex } from 'viem';
import { helperArtifacts, helperCandidate, CURRENT_MARKET_MANIFEST } from './market-helpers.mjs';
import { robinhoodMarketSources } from '../../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/markets.ts';
import { contract, rpc, ZERO, WETH, MANAGER, STATEVIEW } from '../../../../../scripts/lib/robinhood-v4-validation.mjs';

export async function validateMarketHelpers(report,{deployed=false}={}) {
  const artifacts = await helperArtifacts();
  const manifest=deployed?JSON.parse(await fs.readFile(`${ROOT}/${CURRENT_MARKET_MANIFEST}`,'utf8')):undefined;
  if(deployed)assert.ok(manifest.status==='complete'&&manifest.sourceHash===artifacts.MarketLens.sourceHash,'Market deployment source mismatch');
  const { contracts, overrides } = deployed?{contracts:Object.fromEntries(Object.keys(artifacts).map(name=>[name,{address:manifest.contracts[name]}])),overrides:{}}:await helperCandidate(artifacts);
  for (const [name,c] of Object.entries(contracts)) {
    const code=await rpc('eth_getCode',[c.address,report.block]);
    if(deployed)assert.equal(keccak256(code),manifest.deployments[name].runtimeHash,'Deployed helper mismatch');
    else assert.equal(code,'0x','Occupied simulation address');
  }
  const sources = robinhoodMarketSources(Object.fromEntries(Object.entries(contracts).map(([n, c]) => [n, c.address])));
  const call = (name, fn, args) => contract(contracts[name].address, artifacts[name].abi, fn, args, report.block, overrides, 50000000n);
  const requests = report.rows.map(row => ({ token: row.token, hints: [] }));
  const classification = await call('PoolClassifier', 'classifyTokens', [requests, sources]);
  const details = await call('MarketLens', 'inspectTokens', [requests, ZERO, sources]);
  const emptyKey = { currency0: ZERO, currency1: ZERO, fee: 0, tickSpacing: 0, hooks: ZERO };
  const pool = (protocol, address = ZERO, key = emptyKey, factory = ZERO) => ({ protocol, factory, pool: address, manager: protocol === 3 ? MANAGER : ZERO, stateView: protocol === 3 ? STATEVIEW : ZERO, key });
  const sourceAbi = parseAbiParameters('(address reader,uint16 version,address registry,bytes config)[]');
  const revision = keccak256(encodeAbiParameters(sourceAbi, [sources]));
  const pricesRequests = report.rows.map((row, i) => ({ token: row.token,
    snapshot: { provided: true, chainId: 4663n, lens: contracts.MarketLens.address, sourcesRevision: revision, classification: classification[i] },
    path: row.platform === 'pools-instant' && row.key ? [pool(3, ZERO, row.key)] : [],
  }));
  const anchorsPath = (report.priceValidation?.anchors ?? []).map(a => a.selected.protocol === 'V3'
    ? pool(2, a.selected.pool, emptyKey, '0x1f7d7550b1b028f7571e69a784071f0205fd2efa') : pool(3, ZERO, a.selected.key));
  const priceSources = { markets: sources, wrappedNative: WETH, nativeDecimals: 18,
    anchors: [{ token: WETH, oracle: '0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9', maxAge: 86400n }], anchorsPath };
  const prices = await call('TokenPriceLens', 'getTokenPrices', [pricesRequests, priceSources]);
  const gas = {};
  for (const [name, fn, args] of [
    ['PoolClassifier','classifyTokens',[requests,sources]],
    ['MarketLens','inspectTokens',[requests,ZERO,sources]],
    ['TokenPriceLens','getTokenPrices',[pricesRequests,priceSources]],
  ]) gas[name] = BigInt(await rpc('eth_estimateGas', [{to:contracts[name].address,data:encodeFunctionData({abi:artifacts[name].abi,functionName:fn,args}),gas:toHex(50000000n)},report.block,overrides]));
  const rows = report.rows.map((row, i) => {
    const expected = row.platform === 'pools-instant' ? 0 : 1;
    const actual = classification[i];
    const expectedPrice = report.priceValidation?.results[i];
    let priceMatches;
    if (expectedPrice?.ok && prices[i].usdValid) {
      const value = Number(prices[i].usdPrice.mantissa) * 10 ** prices[i].usdPrice.exponent10;
      priceMatches = Math.abs(value / expectedPrice.displayUsd - 1) < 1e-12;
    }
    const ok = actual.readStatus === expected && details[i].classification.readStatus === expected
      && (!expectedPrice?.ok || priceMatches === true);
    console.log(`${row.platform} ${row.token}: classification=${actual.readStatus}, price=${prices[i].status}, match=${priceMatches ?? 'n/a'} ${ok ? 'PASS' : 'FAIL'}`);
    return { platform: row.platform, token: row.token, ok, classification: actual, details: details[i], price: prices[i], priceMatches };
  });
  return { sourceHash: artifacts.MarketLens.sourceHash, method: deployed?'deployed helpers; no code or state overrides':'production helper bytecode eth_call override; real protocol state', gas, rows, ok: rows.every(r => r.ok) };
}
