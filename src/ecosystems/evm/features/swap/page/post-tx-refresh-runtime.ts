import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { handlerSupportsInternalAnchorPrice } from '../../../domains/handler/handler-config';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';
import { buildHandlerPriceCacheKey } from '../../../domains/handler/handler-price-cache-key';
import { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import { setCachedPrices } from '../../../domains/market/price-cache';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { runPostTxAggregateRefresh } from '../orchestration/post-tx-refresh';
import { sameTokenAddress } from './swap-address-helpers';
import { buildKnownHandlerPoolKinds } from './swap-tax-token-helpers';
import type { PostTxRefreshSnapshot, SwapPairBalanceResult } from './swap-page-types';

const handlerPriceClient = new HandlerTokenPriceClient();

export function buildPostTxRefreshSnapshot(input: {
  wallet: WalletState;
  tokenIn?: Token;
  tokenOut?: Token;
  quoteResult?: QuoteResult;
  displayQuoteResult?: QuoteResult;
  selectionPoolKinds: Record<string, HandlerPoolKind>;
}): PostTxRefreshSnapshot {
  return {
    wallet: input.wallet,
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    poolKinds: buildKnownHandlerPoolKinds(
      [input.tokenIn, input.tokenOut],
      input.quoteResult ?? input.displayQuoteResult,
      input.selectionPoolKinds,
    ),
    priceQuoteResult: input.quoteResult ?? input.displayQuoteResult,
  };
}

export async function executePostTxRefresh(input: {
  chainId: number;
  walletAccount?: string;
  snapshot: PostTxRefreshSnapshot;
  onBalances: (balances: SwapPairBalanceResult) => void;
  onPrices: (prices: Record<string, number>) => void;
  tokenIn?: Token;
  tokenOut?: Token;
  isCurrent?: () => boolean;
}): Promise<void> {
  const sameSelection =
    input.chainId === input.snapshot.wallet.chainId &&
    sameTokenAddress(input.snapshot.tokenIn?.address, input.tokenIn?.address) &&
    sameTokenAddress(input.snapshot.tokenOut?.address, input.tokenOut?.address) &&
    input.snapshot.wallet.account.toLowerCase() === input.walletAccount?.toLowerCase();

  const refreshed = await runPostTxAggregateRefresh({
    chainId: input.snapshot.wallet.chainId,
    owner: input.snapshot.wallet.account,
    tokenIn: input.snapshot.tokenIn,
    tokenOut: input.snapshot.tokenOut,
    poolKinds: input.snapshot.poolKinds,
  });
  if (!sameSelection || input.isCurrent?.() === false) return;

  input.onBalances({
    payBalance: refreshed.payBalance,
    receiveBalance: refreshed.receiveBalance,
  });
  const snapshotTokens = [input.snapshot.tokenIn, input.snapshot.tokenOut].filter((token): token is Token => Boolean(token));
  const quotedPrices = buildHandlerPriceContextKey(input.chainId, input.snapshot.priceQuoteResult).startsWith('aggregator-price:');
  const snapshotPriceTokens = quotedPrices ? snapshotTokens : snapshotTokens.filter((token) => !isCommonToken(token));
  const nextPrices = (quotedPrices || handlerSupportsInternalAnchorPrice(input.chainId)) && snapshotPriceTokens.length
    ? await handlerPriceClient.getTokenPrices(
        input.chainId,
        snapshotPriceTokens,
        input.snapshot.poolKinds,
        { quoteResult: input.snapshot.priceQuoteResult },
      )
    : refreshed.prices;
  if (snapshotPriceTokens.length && Object.keys(nextPrices).length) {
    if (input.isCurrent?.() === false) return;
    const snapshotPriceKey = buildHandlerPriceCacheKey(
      input.chainId,
      snapshotPriceTokens,
      input.snapshot.poolKinds,
      buildHandlerPriceContextKey(input.chainId, input.snapshot.priceQuoteResult),
    );
    setCachedPrices(input.chainId, snapshotPriceKey, nextPrices);
    input.onPrices(nextPrices);
  }
}
