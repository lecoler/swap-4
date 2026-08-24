import { useEffect, useMemo } from 'preact/hooks';
import { mergeCommonTokens } from '../domains/tokens/common-tokens';
import type { Token } from '../domains/routefi/types';
import { tokenKey } from '../domains/tokens/token-selector-model';
import { getBscUnifiedHotTokens } from '../domains/unified/chains/bsc/hot-tokens';
import { loadTokenBalances } from '../domains/wallet/token-balances';
import { TokenSelector, type TokenSelectorProps } from './TokenSelector';

export function getTokenSelectorBalanceTokens(chainId: number, tokens: Token[]): Token[] {
  // 热门币是弹层首屏可见的资产；必须排在完整远程列表之前读取，不能被前面
  // 某个慢速 multicall chunk 阻塞，从而长期显示“余额加载中”。仅 BSC 会追加该集合。
  const merged = mergeCommonTokens(chainId, [...getBscUnifiedHotTokens(chainId), ...tokens]);
  return merged.filter((token, index) => (
    merged.findIndex((candidate) => tokenKey(candidate) === tokenKey(token)) === index
  ));
}

export function TokenSelectorWithBalances(props: TokenSelectorProps) {
  const selectorTokens = useMemo(
    () => getTokenSelectorBalanceTokens(props.chainId, props.tokens),
    [props.chainId, props.tokens],
  );

  useEffect(() => {
    if (!props.open || !props.walletAccount) return;
    void loadTokenBalances(props.walletAccount, selectorTokens);
  }, [props.open, props.walletAccount, selectorTokens]);

  return <TokenSelector {...props} />;
}
