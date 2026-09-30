import type { InternalQuoteDetails } from '../../quote-source';
import type { MarketDetailsBinding, MarketDetailsSnapshot, TradeTaxPolicy } from '../../../trading/market-details';
import type { Token } from '../../../trading/types';
import { parseInternalTaxRateBps } from '../internal-trade-tax';
import type { InternalPoolMatch } from '../internal-pool-types';
import type { BscInternalAggregatorIntent } from './bsc-internal-aggregator-types';

export function bscMarketRevision(intent: BscInternalAggregatorIntent): string {
  return [intent.configVersion, intent.capabilityRevision, intent.adapterAddress, intent.actualRaisedTokenAddress].join(':');
}

export function mapBscMarketDetails(details: InternalQuoteDetails, input: {
  tokenIn: Token; tokenOut: Token; revision: string;
}): MarketDetailsSnapshot {
  const main = details.availableTokenAddress ?? input.tokenOut.address;
  const sell = main.toLowerCase() === input.tokenIn.address.toLowerCase();
  const fallback = details.buyTaxBps === undefined && details.sellTaxBps === undefined ? parseInternalTaxRateBps(details.taxRateText) : undefined;
  const buyTaxBps = details.buyTaxBps === undefined && !sell ? fallback : details.buyTaxBps ?? undefined;
  const sellTaxBps = details.sellTaxBps === undefined && sell ? fallback : details.sellTaxBps ?? undefined;
  const progress = details.progressRate;
  // Flap 是比例；FourMeme/OpenFour/Cheese 的旧详情是百分比。
  const progressRate = progress !== undefined && Number.isFinite(progress)
    ? Math.max(0, Math.min(1, details.kind === 'flap' ? progress : progress / 100)) : undefined;
  const taxPolicy: TradeTaxPolicy = { id: `bsc:${input.revision}`, showPathTax: false, probeTransferTax: false,
    tokens: { [main.toLowerCase()]: { source: 'official', buyTaxBps, sellTaxBps,
      // 只把当前方向基准绑定到该方向，换向不能复用另一侧的 autoSlippageTaxBps。
      buyBasisBps: !sell ? details.autoSlippageTaxBps : undefined,
      sellBasisBps: sell ? details.autoSlippageTaxBps : undefined } } };
  return { chainId: 56, tokenAddresses: [input.tokenIn.address, input.tokenOut.address], sourceId: 'unified-v7', revision: input.revision, updatedAt: Date.now(), status: 'ready', taxPolicy,
    details: [{ tokenAddress: main, progressRate, availableAmount: details.availableAmount,
      availableTokenAddress: details.availableTokenAddress, raisedAmount: details.raisedAmount,
      raisedTokenAddress: details.raisedTokenAddress, saleRaisedAmount: details.saleRaisedAmount }] };
}

export function createBscMarketDetailsBinding(input: {
  tokenIn: Token; tokenOut: Token; match: InternalPoolMatch; intent: BscInternalAggregatorIntent;
  initialReads?: Readonly<Record<string, unknown>>;
}): MarketDetailsBinding {
  const { intent, match } = input;
  if (input.tokenIn.chainId !== 56 || input.tokenOut.chainId !== 56 || intent.chainId !== 56) throw new Error('BSC_MARKET_CHAIN_MISMATCH');
  let initialReads = input.initialReads ? Object.fromEntries(
    ['fourmeme.tokenInfo', 'flap.getTokenV8Safe', 'openfour.tokens', 'openfour.snapshot', 'cheese.pool']
      .filter((key) => input.initialReads![key] !== undefined).map((key) => [key, input.initialReads![key]]),
  ) : undefined;
  const revision = bscMarketRevision(intent);
  const id = `bsc:${intent.kind}:${intent.mainTokenAddress.toLowerCase()}:${revision}`;
  return { id, chainId: 56, sourceId: 'unified-v7', revision,
    tokenAddresses: [input.tokenIn.address, input.tokenOut.address],
    initial: { ...mapBscMarketDetails({ kind: intent.kind, availableTokenAddress: intent.mainTokenAddress }, { ...input, revision }), status: 'unavailable' },
    async load(context, signal) {
      const { loadBscInternalAggregatorDetails } = await import('./bsc-internal-aggregator-details');
      signal.throwIfAborted();
      const isSell = context.tokenIn.address.toLowerCase() === intent.mainTokenAddress.toLowerCase();
      const seed = initialReads;
      initialReads = undefined;
      try {
        const details = await loadBscInternalAggregatorDetails({ initialReads: seed, context: {
          chainId: context.chainId, inputToken: context.tokenIn, outputToken: context.tokenOut,
        }, match: { ...match, isSell }, intent: { ...intent, direction: isSell ? 'sell' : 'buy' } });
        signal.throwIfAborted();
        return mapBscMarketDetails(details, { ...context, revision });
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'BSC_INTERNAL_AGGREGATOR_CAPABILITY_CHANGED') throw error;
        const snapshot = mapBscMarketDetails({ kind: intent.kind, availableTokenAddress: intent.mainTokenAddress }, { ...context, revision });
        return { ...snapshot, status: 'unavailable', details: [],
          taxPolicy: { ...snapshot.taxPolicy!, id: `bsc:${revision}:unavailable` } };
      }
    } };
}
