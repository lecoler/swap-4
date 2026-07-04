import { useEffect, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import type { HoneypotClient } from '../../../domains/risk/honeypot';
import { buildHoneypotRiskCacheKey, getCachedHoneypotRisk, loadCachedHoneypotRisk } from '../../../domains/risk/honeypot-cache';
import { buildRiskCacheKey, getCachedRisk, loadCachedRisk } from '../../../domains/risk/risk-cache';
import {
  summarizeGoPlusRiskError,
  summarizeGoPlusRiskSource,
  summarizeHoneypotRiskError,
  summarizeHoneypotRiskSource,
  summarizeTokenRiskSources,
  type TokenRiskSourceSummary,
  type TokenRiskSummary,
} from '../../../domains/risk/token-risk';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { nativeTokenRisk } from './swap-token-risk-helpers';

export function useTokenRisk(input: {
  chainId: number;
  token?: Token;
  getGoPlusClient: () => Promise<GoPlusClient>;
  getHoneypotClient: () => Promise<HoneypotClient>;
}): {
  risk: TokenRiskSummary | undefined;
  loading: boolean;
} {
  const [risk, setRisk] = useState<TokenRiskSummary>();
  const [loading, setLoading] = useState(false);
  const tokenAddress = input.token?.address.toLowerCase();
  const tokenChainId = input.token?.chainId;

  useEffect(() => {
    let ignore = false;
    setRisk(undefined);
    setLoading(false);
    if (!input.token || !tokenAddress) return;
    const token = input.token;
    if (isCommonToken(token)) return;
    if (tokenAddress === ZERO_ADDRESS) {
      setRisk(nativeTokenRisk());
      return;
    }
    const riskKey = buildRiskCacheKey(input.chainId, tokenAddress);
    const honeypotRiskKey = buildHoneypotRiskCacheKey(input.chainId, tokenAddress);
    const cachedRisk = getCachedRisk(riskKey);
    const cachedHoneypotRisk = getCachedHoneypotRisk(honeypotRiskKey);
    if (cachedRisk !== undefined && cachedHoneypotRisk !== undefined) {
      setRisk(summarizeTokenRiskSources([
        summarizeGoPlusRiskSource(cachedRisk),
        summarizeHoneypotRiskSource(cachedHoneypotRisk),
      ]));
      return;
    }
    setLoading(true);
    const loadGoPlus = async (): Promise<TokenRiskSourceSummary> => {
      try {
        const payload = cachedRisk !== undefined
          ? cachedRisk
          : await loadCachedRisk(riskKey, async () => {
              const client = await input.getGoPlusClient();
              return client.getTokenSecurity(input.chainId, tokenAddress);
            });
        return summarizeGoPlusRiskSource(payload);
      } catch (error) {
        return summarizeGoPlusRiskError(error);
      }
    };
    const loadHoneypot = async (): Promise<TokenRiskSourceSummary> => {
      try {
        const payload = cachedHoneypotRisk !== undefined
          ? cachedHoneypotRisk
          : await loadCachedHoneypotRisk(honeypotRiskKey, async () => {
              const client = await input.getHoneypotClient();
              return client.getTokenSecurity(input.chainId, tokenAddress);
            });
        return summarizeHoneypotRiskSource(payload);
      } catch (error) {
        return summarizeHoneypotRiskError(error);
      }
    };
    Promise.all([loadGoPlus(), loadHoneypot()])
      .then((sources) => {
        if (!ignore) setRisk(summarizeTokenRiskSources(sources));
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [input.chainId, tokenAddress, tokenChainId, input.getGoPlusClient, input.getHoneypotClient]);

  return { risk, loading };
}
