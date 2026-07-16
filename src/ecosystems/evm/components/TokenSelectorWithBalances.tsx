import { useEffect, useMemo } from 'preact/hooks';
import { mergeCommonTokens } from '../domains/tokens/common-tokens';
import { loadTokenBalances } from '../domains/wallet/token-balances';
import { TokenSelector, type TokenSelectorProps } from './TokenSelector';

export function TokenSelectorWithBalances(props: TokenSelectorProps) {
  const selectorTokens = useMemo(
    () => mergeCommonTokens(props.chainId, props.tokens),
    [props.chainId, props.tokens],
  );

  useEffect(() => {
    if (!props.open || !props.walletAccount) return;
    void loadTokenBalances(props.walletAccount, selectorTokens);
  }, [props.open, props.walletAccount, selectorTokens]);

  return <TokenSelector {...props} />;
}
