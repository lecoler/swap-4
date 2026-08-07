import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { TokenBalanceActionView } from '../../../../shared/components/swap/types';
import { t } from '../../../../shared/i18n';
import { getWalletAsset } from '../../assets/asset-manifest';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import type { Token } from '../routefi/types';
import type {
  WalletWatchAssetErrorReason,
  WalletWatchAssetResult,
} from './watch-asset-runtime';
import type { WalletState } from './wallet-types';

type WatchAssetRuntime = typeof import('./watch-asset-runtime');

let watchAssetRuntimePromise: Promise<WatchAssetRuntime> | undefined;

export function preloadWalletWatchAssetRuntime(): Promise<WatchAssetRuntime> {
  watchAssetRuntimePromise ??= import('./watch-asset-runtime').catch((error) => {
    watchAssetRuntimePromise = undefined;
    throw error;
  });
  return watchAssetRuntimePromise;
}

interface WalletWatchAssetFeedback {
  tokenKey: string;
  message: string;
  tone: 'success' | 'error' | 'neutral';
}

function tokenKey(token: Token): string {
  return `${token.chainId}:${token.address.toLowerCase()}`;
}

function hasStructurallyValidTokenMetadata(token: Token): boolean {
  const symbol = token.symbol.trim();
  return (
    /^0x[0-9a-fA-F]{40}$/.test(token.address)
    && symbol === token.symbol
    && Array.from(symbol).length > 0
    && Array.from(symbol).length <= 11
    && Number.isInteger(token.decimals)
    && token.decimals >= 0
    && token.decimals <= 36
  );
}

function outcomeFeedback(
  outcome: WalletWatchAssetResult,
  token: Token,
  walletLabel: string,
): Omit<WalletWatchAssetFeedback, 'tokenKey'> {
  if (outcome.status === 'added') {
    return {
      message: t('{{symbol}} was added to {{wallet}}.', {
        symbol: token.symbol,
        wallet: walletLabel,
      }),
      tone: 'success',
    };
  }
  if (outcome.status === 'declined') {
    return {
      message: t('{{wallet}} did not add {{symbol}}.', {
        symbol: token.symbol,
        wallet: walletLabel,
      }),
      tone: 'neutral',
    };
  }

  const messages: Record<WalletWatchAssetErrorReason, string> = {
    'wrong-network': t('Switch the wallet to {{network}} before adding this token.', {
      network: getChain(token.chainId).name,
    }),
    'invalid-token': t('Token information is invalid and cannot be added.'),
    'missing-contract': t('No token contract code was found on the current network.'),
    cancelled: t('Wallet request cancelled.'),
    unsupported: t('This wallet does not support adding tokens automatically.'),
    'invalid-params': t('The wallet rejected this token information.'),
    'pending-request': t('A wallet request is already pending. Complete it before trying again.'),
    'rpc-unavailable': t('Unable to verify the token contract. Please try again.'),
    unknown: t('Unable to add this token to the wallet. Please try again.'),
  };
  return {
    message: messages[outcome.reason],
    tone: outcome.reason === 'cancelled' ? 'neutral' : 'error',
  };
}

export function useWalletWatchAsset(input: {
  chainId: number;
  wallet?: WalletState;
}): {
  actionFor: (token: Token | undefined) => TokenBalanceActionView | undefined;
} {
  const { chainId, wallet } = input;
  const [pendingTokenKey, setPendingTokenKey] = useState<string>();
  const [feedback, setFeedback] = useState<WalletWatchAssetFeedback>();
  const pendingRef = useRef<string>();
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const mountedRef = useRef(true);
  const contextKey = wallet
    ? `${chainId}:${wallet.chainId}:${wallet.account.toLowerCase()}:${wallet.walletId}`
    : `${chainId}:disconnected`;
  const contextKeyRef = useRef(contextKey);
  contextKeyRef.current = contextKey;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (feedbackTimerRef.current !== undefined) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (feedbackTimerRef.current !== undefined) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = undefined;
    }
    setFeedback(undefined);
  }, [contextKey]);

  const publishFeedback = useCallback((next: WalletWatchAssetFeedback) => {
    if (feedbackTimerRef.current !== undefined) clearTimeout(feedbackTimerRef.current);
    setFeedback(next);
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback((current) => current?.tokenKey === next.tokenKey ? undefined : current);
      feedbackTimerRef.current = undefined;
    }, 3_500);
  }, []);

  const request = useCallback(async (token: Token) => {
    if (!wallet || pendingRef.current) return;
    const key = tokenKey(token);
    const requestContextKey = contextKey;
    pendingRef.current = key;
    setPendingTokenKey(key);
    setFeedback(undefined);
    try {
      const runtime = await preloadWalletWatchAssetRuntime();
      const outcome = await runtime.requestWalletWatchAsset({
        chainId,
        wallet,
        token,
        origin: typeof window === 'undefined' ? undefined : window.location.origin,
      });
      if (!mountedRef.current || contextKeyRef.current !== requestContextKey) return;
      const walletAsset = getWalletAsset(wallet.walletId);
      publishFeedback({
        tokenKey: key,
        ...outcomeFeedback(outcome, token, walletAsset.label),
      });
    } catch {
      if (!mountedRef.current || contextKeyRef.current !== requestContextKey) return;
      publishFeedback({
        tokenKey: key,
        message: t('Unable to add this token to the wallet. Please try again.'),
        tone: 'error',
      });
    } finally {
      if (pendingRef.current === key) pendingRef.current = undefined;
      if (mountedRef.current) setPendingTokenKey((current) => current === key ? undefined : current);
    }
  }, [chainId, contextKey, publishFeedback, wallet]);

  const actionFor = useCallback((token: Token | undefined): TokenBalanceActionView | undefined => {
    if (!wallet || !token || token.address.toLowerCase() === ZERO_ADDRESS) return undefined;
    const key = tokenKey(token);
    const walletAsset = getWalletAsset(wallet.walletId);
    const wrongNetwork = wallet.chainId !== chainId || token.chainId !== chainId;
    const invalidToken = !hasStructurallyValidTokenMetadata(token);
    const label = invalidToken
      ? t('Token information is invalid and cannot be added.')
      : wrongNetwork
        ? t('Switch the wallet to {{network}} before adding this token.', {
            network: getChain(chainId).name,
          })
        : t('Add {{symbol}} to {{wallet}}', {
            symbol: token.symbol,
            wallet: walletAsset.label,
          });
    return {
      iconSrc: walletAsset.src,
      label,
      disabled: Boolean(pendingTokenKey) || wrongNetwork || invalidToken,
      busy: pendingTokenKey === key,
      feedback: feedback?.tokenKey === key
        ? { message: feedback.message, tone: feedback.tone }
        : undefined,
      onClick: () => {
        void request(token);
      },
      onIntent: () => {
        void preloadWalletWatchAssetRuntime().catch(() => undefined);
      },
    };
  }, [chainId, feedback, pendingTokenKey, request, wallet]);

  return { actionFor };
}
