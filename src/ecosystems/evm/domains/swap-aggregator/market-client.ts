import { decodeFunctionResult, encodeAbiParameters, encodeFunctionData, keccak256, parseAbiParameters, type Abi, type Address } from 'viem';
import { createPublicReadClient } from '../rpc/public-read-client';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { POOL_CLASSIFIER_ABI } from './abi/PoolClassifier';
import { MARKET_LENS_ABI } from './abi/MarketLens';
import { TOKEN_PRICE_LENS_ABI } from './abi/TokenPriceLens';
import { stableHash } from './client';
import type { AggregatorRpc } from './client';
import type { Classification, MarketConfig, MarketInfo, MarketSelection, PricePool, TokenPriceResult } from './market-types';
import { hasMarketField, MarketField } from './market-types';
import { getMarketConfig } from './market-config';
import { readMulticall } from '../rpc/read-multicall';
import { applyMarketFees, marketFeeRead } from './market-fees';
import { ordinaryClassification } from './ordinary-classification';
import { marketAbi, extendedPricePool } from './market-abi';

const TTL = 15_000;
const REF = parseAbiParameters('(uint256 chainId,address token,(address reader,uint16 version,address registry,bytes config) source,bytes32 sourceRevision,bytes32 marketId,uint8 stage,uint8 protocol,address market)');
const refKey = (value:Classification['marketRef']) => keccak256(encodeAbiParameters(REF, [value]));
export class MarketClient {
  private readonly cache = new Map<string, { at: number; value: Classification }>();
  private readonly pending = new Map<string, Promise<Classification>>();
  private readonly details = new Map<string, { at: number; value: MarketInfo }>();
  private readonly pendingDetails = new Map<string, Promise<readonly MarketInfo[]>>();
  readonly revision: string;
  readonly sourcesRevision: `0x${string}`;
  constructor(readonly config: MarketConfig, private readonly rpc: AggregatorRpc = createPublicReadClient(config.deployment.chainId)) {
    this.revision = stableHash([config.deployment, config.sources, 'pool-fees-v1']);
    this.sourcesRevision = keccak256(encodeAbiParameters(parseAbiParameters('(address reader,uint16 version,address registry,bytes config)[]'), [config.sources]));
  }
  private async call<T>(to:Address, abi:Abi, fn:string, args:readonly unknown[]):Promise<T> {
    abi = marketAbi(abi, this.config.deployment.poolParameters);
    const value = await this.rpc.call({ to, data: encodeFunctionData({ abi, functionName: fn, args }), gas: 12_000_000n, blockTag: 'latest', batch: false,
      ...(fn === 'getTokenPrices' ? { account: ZERO_ADDRESS } : {}) });
    if (!value.data) throw new Error('MARKET_EMPTY_RESPONSE');
    return decodeFunctionResult({ abi, functionName: fn, data: value.data }) as T;
  }
  peek(token:Address):Classification | undefined {
    if (!this.config.sources.length) return ordinaryClassification(token);
    const value = this.cache.get(token.toLowerCase());
    return value && Date.now() >= value.at && Date.now() - value.at < TTL ? value.value : undefined;
  }
  /** Identity only: expiry requests a refresh, it is not a change of market.
   * classify/peek still enforce TTL before preparing any new quote. */
  routingRevision(a:Address, b:Address):string | undefined {
    const read = (token:Address) => !this.config.sources.length ? ordinaryClassification(token) : this.cache.get(token.toLowerCase())?.value;
    const input = read(a), output = read(b);
    return input && output ? marketSelection(this, input, output).revision : undefined;
  }
  invalidate(token:Address):void {
    this.cache.delete(token.toLowerCase());
    for (const [key, value] of this.details) if (value.value.classification.token.toLowerCase() === token.toLowerCase()) this.details.delete(key);
  }
  async classify(tokens:readonly Address[]):Promise<readonly Classification[]> {
    if (!this.config.sources.length) return tokens.map(ordinaryClassification);
    const unique = [...new Set(tokens.map((t) => t.toLowerCase() as Address))];
    const ready = new Map(unique.map((t) => [t, this.peek(t)]));
    const missing = unique.filter((t) => !ready.get(t) && !this.pending.has(t));
    if (missing.length) {
      const task = this.call<readonly Classification[]>(this.config.deployment.contracts.PoolClassifier, POOL_CLASSIFIER_ABI, 'classifyTokens', [missing.map((token) => ({ token, hints: [] })), this.config.sources])
        .then((values) => {
          if (values.length !== missing.length || values.some((v, i) => v.schemaVersion !== 1 || v.token.toLowerCase() !== missing[i])) throw new Error('MARKET_INVALID_RESPONSE');
          values.forEach((value, i) => { if (value.readStatus === 0 || value.readStatus === 1) this.cache.set(missing[i], { at: Date.now(), value }); });
          while (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
          return values;
        });
      missing.forEach((token, i) => {
        const item = task.then((values) => values[i]);this.pending.set(token, item);
        void item.finally(() => { if (this.pending.get(token) === item) this.pending.delete(token); }).catch(() => undefined);
      });
    }
    return Promise.all(tokens.map((token) => this.pending.get(token.toLowerCase()) ?? Promise.resolve(ready.get(token.toLowerCase() as Address)!)));
  }
  async inspect(values:readonly Classification[], account:Address = ZERO_ADDRESS):Promise<readonly MarketInfo[]> {
    const matches = values.filter((c) => c.readStatus === 1);
    if (!matches.length) return [];
    const key = stableHash([matches.map((c) => refKey(c.marketRef)), account.toLowerCase()]);
    const cached = account === ZERO_ADDRESS ? matches.map((c) => this.details.get(refKey(c.marketRef))) : [];
    if (cached.length === matches.length && cached.every((c) => c && Date.now() >= c.at && Date.now() - c.at < TTL)) return cached.map((c) => c!.value);
    const active = this.pendingDetails.get(key);if (active) return active;
    const args = [matches.map((c) => c.marketRef), account] as const;
    const fees = matches.map(marketFeeRead);
    const read = async ():Promise<readonly MarketInfo[]> => {
      if (!fees.some(Boolean)) return this.call(this.config.deployment.contracts.MarketLens, MARKET_LENS_ABI, 'refreshMarkets', args);
      const result = await readMulticall({ chainId: this.config.deployment.chainId,
        client: { call: (input) => this.rpc.call({ ...input, gas: 12_000_000n, batch: false }) },
        calls: [{ target: this.config.deployment.contracts.MarketLens, allowFailure: false,
          callData: encodeFunctionData({ abi: marketAbi(MARKET_LENS_ABI, this.config.deployment.poolParameters), functionName: 'refreshMarkets', args }) }, ...fees.flatMap((f) => f ? [f] : [])] });
      const info = decodeFunctionResult({ abi: marketAbi(MARKET_LENS_ABI, this.config.deployment.poolParameters), functionName: 'refreshMarkets', data: result[0].returnData }) as readonly MarketInfo[];
      let cursor = 1;
      return info.map((v, i) => fees[i] ? applyMarketFees(v, matches[i], result[cursor++]) : v);
    };
    const task = read()
      .then((info) => {
        if (info.length !== matches.length || info.some((v, i) => v.classification.token.toLowerCase() !== matches[i].token.toLowerCase())) throw new Error('MARKET_INVALID_DETAILS');
        info.forEach((v) => this.cache.set(v.classification.token.toLowerCase(), { at: Date.now(), value: v.classification }));
        if (account === ZERO_ADDRESS)info.forEach((v) => this.details.set(refKey(v.classification.marketRef), { at: Date.now(), value: v }));
        while (this.details.size > 128) this.details.delete(this.details.keys().next().value!);
        return info;
      });
    this.pendingDetails.set(key, task);void task.finally(() => this.pendingDetails.delete(key)).catch(() => undefined);return task;
  }
  async prices(tokens:readonly Address[], paths:ReadonlyMap<string, readonly PricePool[]> = new Map()):Promise<readonly TokenPriceResult[]> {
    const classified = await this.classify(tokens);
    const extended = this.config.deployment.poolParameters;
    const pool = (p:PricePool) => extended ? extendedPricePool(p) : p;
    const pricePath = (path:readonly PricePool[]) => !this.config.deployment.metricPrices && path.some(p => p.protocol === 7) ? [] : path.map(pool);
    return this.call(this.config.deployment.contracts.TokenPriceLens, TOKEN_PRICE_LENS_ABI, 'getTokenPrices', [tokens.map((token, i) => ({ token,
      snapshot: { provided: true, chainId: BigInt(this.config.deployment.chainId), lens: this.config.deployment.contracts.MarketLens, sourcesRevision: this.sourcesRevision,
        classification: { ...classified[i], pool: pool(classified[i].pool) } },
      path: pricePath(paths.get(token.toLowerCase()) ?? []),
    })), { ...this.config.priceSources, anchorsPath: this.config.priceSources.anchorsPath.filter(p => this.config.deployment.metricPrices || p.protocol !== 7).map(pool) }]);
  }
}
const clients = new Map<string, MarketClient>();
export function getMarketClient(chainId:number):MarketClient | undefined {
  const config = getMarketConfig(chainId);if (!config) return undefined;
  const key = stableHash(config);let client = clients.get(key);if (!client) { client = new MarketClient(config);clients.set(key, client); } return client;
}
export function marketSelection(client:MarketClient, input:Classification, output:Classification):MarketSelection {
  const usable = (c:Classification, sell:boolean) => c.readStatus === 0 && hasMarketField(c, MarketField.identity)
    || c.readStatus === 1 && hasMarketField(c, MarketField.identity | MarketField.capabilities) && [1, 3, 4].includes(c.launchStage) && (sell ? c.canSell : c.canBuy);
  const values = [input, output];
  // Detail availability (progress/tax/price bits) does not change the market to trade.
  // Keep the actual boundary, pool and execution capabilities in the quote identity.
  const routing = values.map((c) => [c.marketRef, c.readStatus,
    c.validFields & (MarketField.identity | MarketField.market | MarketField.capabilities),
    c.platformId, c.launchStage, c.executionProtocol, c.quoteToken, c.pool, c.canBuy, c.canSell, c.supportsRecipient]);
  return { chainId: client.config.deployment.chainId, revision: stableHash([client.revision, routing]), input, output,
    ready: usable(input, true) && usable(output, false), internal: values.some((c) => c.readStatus === 1 && c.launchStage === 1),
    supportsRecipient: values.every((c) => c.readStatus !== 1 || c.executionProtocol !== 4 || c.supportsRecipient),
  };
}
