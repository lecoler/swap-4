import { t } from '../../../../../../shared/i18n';
import { getMarketClient, marketSelection } from '../../../../domains/swap-aggregator/market-client';
import type { MarketSelection } from '../../../../domains/swap-aggregator/market-types';
import type { EvmChainSelectionCapability, ChainPoolSelectionPlan } from '../../orchestration/chain-selection-capability';
import type { Address } from 'viem';
import { checkAborted } from '../../../../../../shared/async/abort';
import { warmPoolQuoteConnection } from './pool-sources/connection';
import { QuoteConfigError, assertAdapterConfig, quoteConfigReady, waitForQuoteConfig } from '../../../../domains/swap-aggregator/adapter-config';
import { quoteConfigMessage } from './quote-config-message';

const key = (chainId:number, a:string, b:string) => `${chainId}:${a.toLowerCase()}:${b.toLowerCase()}`;
const tasks = new WeakMap<ChainPoolSelectionPlan, Promise<MarketSelection>>();
export const AGGREGATOR_ORDINARY_SELECTION_CAPABILITY: EvmChainSelectionCapability = {
  failurePolicy: 'block',
  buildPoolSelectionPlan: () => ({ items: [], defaultPoolKinds: {}, detectTokens: [] }),
  resolvePoolSelection: async () => ({ poolKinds: {}, mode: 'swap-aggregator', executionReady: true, recipientPolicy: 'custom' }),
};
const generations = new Map<string, ChainPoolSelectionPlan>();
export function selectedMarkets(chainId:number, a:Address, b:Address):MarketSelection | undefined {
  if (!quoteConfigReady()) return undefined;
  const client = getMarketClient(chainId);
  const input = client?.peek(a), output = client?.peek(b);
  return client && input && output ? marketSelection(client, input, output) : undefined;
}

/** Quotes and selection share the token-level classifier flight, including reverse pairs. */
export async function prepareMarketSelection(chainId:number, a:Address, b:Address, signal?:AbortSignal):Promise<MarketSelection> {
  if (!quoteConfigReady()) await waitForQuoteConfig(chainId);
  assertAdapterConfig(chainId);
  checkAborted(signal);
  const client = getMarketClient(chainId);
  if (!client) throw new Error('MARKET_DEPLOYMENT_UNAVAILABLE');
  warmPoolQuoteConnection();
  const [input, output] = await client.classify([a, b]);
  checkAborted(signal);
  // Details may have refreshed the launch stage while classification was pending.
  const selected = marketSelection(client, client.peek(a) ?? input, client.peek(b) ?? output);
  if (!selected.ready) throw new Error(t('Quote preview is unavailable. Please try again.'));
  return selected;
}
export const AGGREGATOR_SELECTION_CAPABILITY:EvmChainSelectionCapability = {
  failurePolicy: 'block',
  buildPoolSelectionPlan(input) {
    const plan:ChainPoolSelectionPlan = { items: [], defaultPoolKinds: {}, detectTokens: [] };
    if (input.skipPoolDetection) return plan;
    warmPoolQuoteConnection();
    const [a, b] = input.tokens.map((t) => t.address as Address);
    generations.set(key(input.chainId, a, b), plan);
    while (generations.size > 64)generations.delete(generations.keys().next().value!);
    const classify = async () => {
      assertAdapterConfig(input.chainId);
      const client = getMarketClient(input.chainId);
      if (!client) throw new Error('MARKET_DEPLOYMENT_UNAVAILABLE');
      const values = await client.classify([a, b]);
      return marketSelection(client, values[0], values[1]);
    };
    const task = quoteConfigReady() ? classify() : waitForQuoteConfig(input.chainId).then(classify);
    tasks.set(plan, task);void task.catch(() => undefined);
    return plan;
  },
  async resolvePoolSelection(input) {
    const task = tasks.get(input.plan);if (!task) return { poolKinds: {} };
    try {
      const selected = await task;
      if (generations.get(key(input.chainId, selected.input.token, selected.output.token)) !== input.plan) return { poolKinds: {}, executionReady: false };
      return { poolKinds: {}, mode: selected.internal ? 'swap-aggregator-internal' : 'swap-aggregator', executionReady: selected.ready,
        recipientPolicy: selected.supportsRecipient ? 'custom' : 'payer',
        warning: selected.ready ? undefined : t('Quote preview is unavailable. Please try again.') };
    } catch (error) { return { poolKinds: {}, executionReady: false, warning: error instanceof QuoteConfigError ? quoteConfigMessage(error) : t('Quote preview is unavailable. Please try again.') }; }
  },
};
