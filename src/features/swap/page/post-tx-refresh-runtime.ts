import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { setCachedPrices } from '../../../domains/market/price-cache';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { buildTokenPricePollingCacheKey } from '../../../hooks/useTokenPricePolling';
import { runPostTxAggregateRefresh } from '../orchestration/post-tx-refresh';
import { sameTokenAddress } from './swap-address-helpers';
import { buildKnownHandlerPoolKinds } from './swap-tax-token-helpers';
import type { PostTxRefreshSnapshot, SwapPairBalanceResult } from './swap-page-types';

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
}): Promise<void> {
  const sameSelection =
    sameTokenAddress(input.snapshot.tokenIn?.address, input.tokenIn?.address) &&
    sameTokenAddress(input.snapshot.tokenOut?.address, input.tokenOut?.address) &&
    input.snapshot.wallet.account.toLowerCase() === input.walletAccount?.toLowerCase();

  const refreshed = await runPostTxAggregateRefresh({
    chainId: input.chainId,
    owner: input.snapshot.wallet.account,
    tokenIn: input.snapshot.tokenIn,
    tokenOut: input.snapshot.tokenOut,
    poolKinds: input.snapshot.poolKinds,
  });
  if (!sameSelection) return;

  input.onBalances({
    payBalance: refreshed.payBalance,
    receiveBalance: refreshed.receiveBalance,
  });
  const snapshotTokens = [input.snapshot.tokenIn, input.snapshot.tokenOut].filter((token): token is Token => Boolean(token));
  const snapshotPriceTokens = snapshotTokens.filter((token) => !isCommonToken(token));
  if (snapshotPriceTokens.length && Object.keys(refreshed.prices).length) {
    const snapshotPriceKey = buildTokenPricePollingCacheKey(input.chainId, snapshotPriceTokens, input.snapshot.poolKinds);
    setCachedPrices(snapshotPriceKey, refreshed.prices);
    input.onPrices(refreshed.prices);
  }
}
