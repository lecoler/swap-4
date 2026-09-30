import { t } from '../../../../../../shared/i18n';
import { getMarketClient, marketSelection } from '../../../../domains/swap-aggregator/market-client';
import type { MarketSelection } from '../../../../domains/swap-aggregator/market-types';
import type { EvmChainSelectionCapability, ChainPoolSelectionPlan } from '../../orchestration/chain-selection-capability';
import type { Address } from 'viem';

const selections = new Map<string, MarketSelection>();
const key = (chainId:number, a:string, b:string) => `${chainId}:${a.toLowerCase()}:${b.toLowerCase()}`;
const tasks = new WeakMap<ChainPoolSelectionPlan, Promise<MarketSelection>>();
const generations = new Map<string, ChainPoolSelectionPlan>();
export function selectedMarkets(chainId:number, a:Address, b:Address):MarketSelection | undefined {
  const selected = selections.get(key(chainId, a, b));
  const client = getMarketClient(chainId);
  return selected && client ? marketSelection(client, client.peek(a) ?? selected.input, client.peek(b) ?? selected.output) : selected;
}
export const AGGREGATOR_SELECTION_CAPABILITY:EvmChainSelectionCapability = {
  failurePolicy: 'block',
  buildPoolSelectionPlan(input) {
    const plan:ChainPoolSelectionPlan = { items: [], defaultPoolKinds: {}, detectTokens: [] };
    if (input.skipPoolDetection) return plan;
    const client = getMarketClient(input.chainId);
    if (!client) throw new Error('MARKET_DEPLOYMENT_UNAVAILABLE');
    const [a, b] = input.tokens.map((t) => t.address as Address);
    selections.delete(key(input.chainId, a, b));
    generations.set(key(input.chainId, a, b), plan);
    while (generations.size > 64)generations.delete(generations.keys().next().value!);
    const task = client.classify([a, b]).then((values) => marketSelection(client, values[0], values[1]));
    tasks.set(plan, task);void task.catch(() => undefined);
    return plan;
  },
  async resolvePoolSelection(input) {
    const task = tasks.get(input.plan);if (!task) return { poolKinds: {} };
    try {
      const selected = await task;
      if (generations.get(key(input.chainId, selected.input.token, selected.output.token)) !== input.plan) return { poolKinds: {}, executionReady: false };
      selections.set(key(input.chainId, selected.input.token, selected.output.token), selected);
      while (selections.size > 64)selections.delete(selections.keys().next().value!);
      return { poolKinds: {}, mode: selected.internal ? 'swap-aggregator-internal' : 'swap-aggregator', executionReady: selected.ready,
        recipientPolicy: selected.supportsRecipient ? 'custom' : 'payer',
        warning: selected.ready ? undefined : t('Quote preview is unavailable. Please try again.') };
    } catch { return { poolKinds: {}, executionReady: false, warning: t('Quote preview is unavailable. Please try again.') }; }
  },
};
