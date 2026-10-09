import { encodeAbiParameters, formatUnits, keccak256, parseAbiParameters, toHex } from 'viem';
import type { Address, Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import type { MarketDetailsSnapshot, TokenTaxPolicy } from '../trading/market-details';
import type { Token } from '../trading/types';
import { EMPTY_BOUNDARY } from './candidate-request';
import { AGGREGATOR_SOURCE_ID, type Boundary, type Pool } from './types';
import { hasMarketField, MarketField, type Classification, type MarketDeployment, type MarketInfo } from './market-types';
import { computeV3PoolAddress, orderedTokens } from './pool-address';

export interface MarketPoolSources {
  v3Sources: readonly { factory: Address; feeTiers: readonly number[] }[];
  initCodeHashes: Readonly<Record<string, Hex>>;
}

export function marketDiscoveryTokens(values: readonly Classification[]): Address[] {
  return [...new Set(values.filter((c) => c.readStatus === 1 && hasMarketField(c, MarketField.market)
    && c.executionProtocol >= 1 && c.executionProtocol <= 4
    && c.token.toLowerCase() !== c.quoteToken.toLowerCase())
    .map((c) => c.quoteToken.toLowerCase() as Address))];
}

export const MARKET_BRANDS = Object.fromEntries([
  ['pons-v1', 'Pons V1', '/assets/pools/pons-v1.webp'], ['pons-v2', 'Pons V2', '/assets/pools/pons-v2.webp'], ['flap', 'Flap（Robinhood）', '/assets/pools/flap-robinhood.webp'],
  ['flap-tax', 'Flap Tax', '/assets/pools/flap-tax.webp'], ['long-xyz', 'Long.xyz', '/assets/pools/long-xyz.webp'], ['bankr', 'Bankr', '/assets/pools/bankr.webp'],
].map(([id, label, icon]) => [keccak256(toHex(id)), { id, label, icon }])) as Record<string, { id: string;label: string;icon: string }>;
export function marketPool(c:Classification, sources?:MarketPoolSources):Pool | undefined {
  if (c.readStatus !== 1 || !hasMarketField(c, MarketField.market) || c.executionProtocol < 1 || c.executionProtocol > 3) return undefined;
  const p = c.pool;
  // Reader PoolKey describes V4. V2/V3 identify markets by address; build their
  // graph currencies locally and resolve V3 fee against that verified address.
  const [currency0, currency1] = orderedTokens(c.token, c.quoteToken);
  let fee = 0;
  if (c.executionProtocol === 2) {
    const source = sources?.v3Sources.find((s) => s.factory.toLowerCase() === p.factory.toLowerCase());
    const hash = sources?.initCodeHashes[p.factory.toLowerCase()];
    const resolved = source && hash ? source.feeTiers.find((f) => computeV3PoolAddress(p.factory, currency0, currency1, f, hash).toLowerCase() === p.pool.toLowerCase()) : undefined;
    if (resolved === undefined) throw new Error('MARKET_V3_FEE_UNCONFIGURED');
    fee = resolved;
  }
  return { protocol: (c.executionProtocol - 1) as Pool['protocol'], source: c.executionProtocol === 3 ? p.manager : p.factory,
    reader: c.executionProtocol === 3 ? p.stateView : ZERO_ADDRESS, pool: p.pool,
    key: c.executionProtocol === 3 ? p.key : { currency0, currency1, fee, tickSpacing: 0, hooks: ZERO_ADDRESS }, sourceIndex: 0n };
}
export function marketBoundary(c:Classification, sell:boolean, deployment:MarketDeployment, sources?:MarketPoolSources):Boundary | undefined {
  if (c.readStatus !== 1 || c.launchStage !== 1) return undefined;
  const tokenIn = sell ? c.token : c.quoteToken, tokenOut = sell ? c.quoteToken : c.token;
  const pool = marketPool(c, sources);
  if (pool) return { ...EMPTY_BOUNDARY, enabled: true, tokenIn, tokenOut, pool };
  if (c.executionProtocol !== 4) throw new Error('MARKET_PROTOCOL_UNSUPPORTED');
  const brand = MARKET_BRANDS[c.platformId]?.id;
  const pons = brand === 'pons-v2';
  if (!pons && brand !== 'flap' && brand !== 'flap-tax') throw new Error('MARKET_ADAPTER_UNAVAILABLE');
  const data = pons ? encodeAbiParameters(parseAbiParameters('(uint8,address,address,address,address)'), [[1, c.marketRef.source.registry, c.marketRef.market, c.token, c.quoteToken]])
    : encodeAbiParameters(parseAbiParameters('(uint8,address,address,address,bytes)'), [[1, c.marketRef.source.registry, c.token, c.quoteToken, '0x']]);
  return { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn, tokenOut,
    adapter: pons ? deployment.contracts.PonsV2CurveAdapter : deployment.contracts.FlapCurveAdapter, data };
}
export function marketPairTokens(values:readonly Classification[], tokens:readonly Token[]):readonly Token[] {
  const known = new Map(tokens.map((token) => [token.address.toLowerCase(), token]));
  const pairs = new Map<string, Token>();
  for (const c of values) {
    if (c.readStatus !== 1 || c.launchStage !== 1 || !hasMarketField(c, MarketField.identity | MarketField.market)) continue;
    const main = known.get(c.token.toLowerCase()), raised = known.get(c.quoteToken.toLowerCase());
    if (!main || !raised) continue;
    for (const token of [main, raised]) pairs.set(token.address.toLowerCase(), token);
  }
  return [...pairs.values()];
}
export function mapMarketDetails(info:readonly MarketInfo[], tokens:readonly Token[], revision:string, decimals:ReadonlyMap<string, number>):MarketDetailsSnapshot {
  const policies:Record<string, TokenTaxPolicy> = {};
  const details = info.filter((v) => v.classification.readStatus === 1).flatMap((v) => {
    const c = v.classification, has = (field:bigint) => hasMarketField(c, field);
    const amount = (value:bigint, asset:Address) => { const d = decimals.get(asset.toLowerCase());return d === undefined ? undefined : formatUnits(value, d); };
    const bps = (field:bigint, value:bigint) => has(field) && value <= 10000n ? Number(value) : undefined;
    const buy = bps(MarketField.buyTax, v.buyTaxBps), sell = bps(MarketField.sellTax, v.sellTaxBps);
    if (buy !== undefined || sell !== undefined || has(MarketField.transferTax))policies[c.token.toLowerCase()] = { source: 'official', buyTaxBps: buy, sellTaxBps: sell,
      transferTaxBps: bps(MarketField.transferTax, v.transferTaxBps), buyBasisBps: c.executionProtocol === 4 ? buy : undefined, sellBasisBps: c.executionProtocol === 4 ? sell : undefined,
      ...(v.feeScope ? { routeScope: v.feeScope, buyExactOutBasisBps: v.feeExactOutBasisBps, sellExactOutBasisBps: v.feeExactOutBasisBps } : {}) };
    // Readers may retain historical progress after graduation. Only Raising supplies
    // the fundraising card; official taxes remain independent of that lifecycle.
    if (c.launchStage !== 1) return [];
    return [{ tokenAddress: c.token, progressRate: has(MarketField.progress) ? Number(v.progressBps) / 10000 : undefined,
      availableAmount: has(MarketField.available) ? amount(v.availableAmount, v.availableToken) : undefined, availableTokenAddress: has(MarketField.available) ? v.availableToken : undefined,
      raisedAmount: has(MarketField.raised) ? amount(v.raisedAmount, c.quoteToken) : undefined,
      raisedTokenAddress: has(MarketField.raised) || has(MarketField.target) ? c.quoteToken : undefined,
      saleRaisedAmount: has(MarketField.target) ? amount(v.targetRaisedAmount, c.quoteToken) : undefined }];
  });
  return { chainId: tokens[0].chainId, tokenAddresses: tokens.map((t) => t.address), sourceId: AGGREGATOR_SOURCE_ID, revision, updatedAt: Date.now(), status: 'ready', details,
    taxPolicy: { id: revision, showPathTax: true, probeTransferTax: true, tokens: policies } };
}
