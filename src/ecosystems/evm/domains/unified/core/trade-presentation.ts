import type { TradePresentation } from '../../trading/trade-adapter';
import type { UnifiedV7RawQuote } from './types';
import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';

const loadTaxClient = /* @__PURE__ */ createLazyModuleLoader(() => import('../chains/bsc/tax-simulator-client'));

export function describeUnifiedTrade(raw: UnifiedV7RawQuote): TradePresentation {
  return {
    executionKind: 'onchain',
    market: raw.mode === 'internal' ? 'internal' : 'ordinary',
    revision: [raw.profileRevision, raw.abiAdapterRevision, raw.quoteFacade, raw.executor, raw.mode].join(':'),
    approvalSpender: raw.approvalSpender,
    probeTransferTax: raw.mode === 'internal' ? undefined : async (token, account) => {
      const { simulateBscUnifiedTransferTax } = await loadTaxClient();
      const evidence = await simulateBscUnifiedTransferTax({ raw, token, recipient: account, account });
      return evidence?.transferTaxBps;
    },
  };
}
