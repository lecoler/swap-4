import { useEffect, useRef, useState } from 'preact/hooks';
import type { Token } from '../../domains/trading/types';
import { tokenKey } from '../../domains/tokens/token-selector-model';
import { loadTokenBalances } from '../../domains/wallet/token-balances';
import type { WalletState } from '../../domains/wallet/wallet-types';

interface UseLiquidityTokenBalancesOptions {
  wallet?: WalletState;
  tokenA?: Token;
  tokenB?: Token;
  loadBalances?: typeof loadTokenBalances;
}

export interface LiquidityTokenBalances {
  tokenABalance?: string;
  tokenBBalance?: string;
  loading: boolean;
  reloadBalances: () => void;
}

export function useLiquidityTokenBalances(options: UseLiquidityTokenBalancesOptions): LiquidityTokenBalances {
  const { wallet, tokenA, tokenB, loadBalances = loadTokenBalances } = options;
  const [tokenABalance, setTokenABalance] = useState<string>();
  const [tokenBBalance, setTokenBBalance] = useState<string>();
  const [loading, setLoading] = useState(false);
  const forceRefreshRef = useRef(false);
  // 手动刷新 nonce 用于链上交易成功后重新读取当前两侧代币余额。
  const [refreshNonce, setRefreshNonce] = useState(0);
  const account = wallet?.account;
  const reloadBalances = () => {
    forceRefreshRef.current = true;
    setRefreshNonce((value) => value + 1);
  };

  useEffect(() => {
    let ignore = false;
    const tokens = [tokenA, tokenB].filter((token): token is Token => Boolean(token));

    setTokenABalance(undefined);
    setTokenBBalance(undefined);
    setLoading(false);

    if (!account || !tokens.length) {
      return () => {
        ignore = true;
      };
    }

    const loadSelectedBalances = async () => {
      setLoading(true);
      const force = forceRefreshRef.current;
      forceRefreshRef.current = false;
      try {
        const balances = force
          ? await loadBalances(account, tokens, { force: true })
          : await loadBalances(account, tokens);
        if (ignore) return;
        setTokenABalance(tokenA ? balances[tokenKey(tokenA)]?.formatted : undefined);
        setTokenBBalance(tokenB ? balances[tokenKey(tokenB)]?.formatted : undefined);
      } catch {
        if (ignore) return;
        setTokenABalance(undefined);
        setTokenBBalance(undefined);
      } finally {
        // 组件快速切换代币或钱包时，只允许最后一次请求落地，避免过期余额覆盖新选择。
        if (!ignore) setLoading(false);
      }
    };

    void loadSelectedBalances();
    return () => {
      ignore = true;
    };
  }, [account, loadBalances, refreshNonce, tokenA, tokenB]);

  return { tokenABalance, tokenBBalance, loading, reloadBalances };
}
