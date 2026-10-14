import type { SwapMode } from '../orchestration/local-selection';
import type { QuoteSourceId } from '../../../domains/quotes/quote-source';

interface SelectionPolicy {
  displayRate: boolean;
  prepareTaxRoutes: boolean;
  handlerTax: boolean;
  selectionSource?: QuoteSourceId;
  routeBasedPrices?: boolean;
}

// 应用装配元数据；页面消费能力，不维护新增引擎的名称列表。
const POLICIES: Partial<Record<SwapMode, SelectionPolicy>> = {
  routefi: { displayRate: true, prepareTaxRoutes: true, handlerTax: true },
  unified: { displayRate: true, prepareTaxRoutes: false, handlerTax: true },
  'evm-v2-child': { displayRate: false, prepareTaxRoutes: false, handlerTax: true },
  'swap-aggregator': { displayRate: true, prepareTaxRoutes: false, handlerTax: false, selectionSource: 'external:swap-aggregator', routeBasedPrices: true },
  'swap-aggregator-internal': { displayRate: true, prepareTaxRoutes: false, handlerTax: false, selectionSource: 'external:swap-aggregator', routeBasedPrices: true },
};
const NO_SELECTION_TASKS: SelectionPolicy = { displayRate: false, prepareTaxRoutes: false, handlerTax: false };

export function selectionPolicyForMode(mode: SwapMode): SelectionPolicy {
  return POLICIES[mode] ?? NO_SELECTION_TASKS;
}

export function nativeMaxModeForQuoteSource(sourceId: string): SwapMode {
  if (sourceId === 'unified-v7') return 'unified';
  if (sourceId === 'external:swap-aggregator') return 'swap-aggregator';
  return 'routefi';
}
