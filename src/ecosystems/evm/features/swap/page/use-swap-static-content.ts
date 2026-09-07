import { useBannerContent } from '../../../../../shared/components/swap/use-banner-content';
export { loadSwapBanner } from '../../../../../shared/components/swap/use-banner-content';
import { useTokenRankingContent } from '../../../../../shared/token-ranking/use-token-ranking-content';
export { loadTokenRankingPanel } from '../../../../../shared/token-ranking/use-token-ranking-content';
import { useMemo } from 'preact/hooks';
import type { Token } from '../../../domains/trading/types';
import { useFirstScreenIdleReady } from '../../../../../shared/hooks/use-first-screen-idle-ready';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../../../../shared/scheduler/idle-timing';
export function useSwapStaticContent(
  chainId: number,
  tokens: Token[],
  primaryStaticContentReady: boolean,
  quoteCriticalWindowActive: boolean,
  rankingVisible: boolean,
) {
  const bannerAutoLoadReady = useFirstScreenIdleReady(
    primaryStaticContentReady,
    ANNOUNCEMENT_IDLE_MIN_DELAY_MS,
  );
  const [activeBanners, bannerLoading, bannerError, retryBanner] = useBannerContent(chainId, true, bannerAutoLoadReady);

  const rankingTokenKey = useMemo(
    () => tokens
      .filter((token) => token.chainId === chainId)
      .map((token) => token.address.toLowerCase())
      .sort()
      .join('|'),
    [chainId, tokens],
  );

  const [rankingItems, rankingLoading, rankingError, retryRanking, tokenRankingRuntimeReady] = useTokenRankingContent(
    chainId, rankingTokenKey, rankingVisible, primaryStaticContentReady, quoteCriticalWindowActive,
  );

  return [
    activeBanners,
    bannerLoading,
    bannerError,
    retryBanner,
    rankingItems,
    rankingLoading,
    rankingError,
    retryRanking,
    tokenRankingRuntimeReady,
  ] as const;
}
