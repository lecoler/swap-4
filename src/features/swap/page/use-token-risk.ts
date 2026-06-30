import { useEffect, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import { buildRiskCacheKey, getCachedRisk, setCachedRisk } from '../../../domains/risk/risk-cache';
import { summarizeTokenRisk, type TokenRiskSummary } from '../../../domains/risk/token-risk';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { nativeTokenRisk } from './swap-token-risk-helpers';

export function useTokenRisk(input: {
  chainId: number;
  token?: Token;
  getClient: () => Promise<GoPlusClient>;
}): {
  risk: TokenRiskSummary | undefined;
  loading: boolean;
} {
  const [risk, setRisk] = useState<TokenRiskSummary>();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let ignore = false;
    setRisk(undefined);
    setLoading(false);
    if (!input.token) return;
    const token = input.token;
    if (isCommonToken(token)) return;
    if (token.address.toLowerCase() === ZERO_ADDRESS) {
      setRisk(nativeTokenRisk());
      return;
    }
    const riskKey = buildRiskCacheKey(input.chainId, token.address);
    const cachedRisk = getCachedRisk(riskKey);
    if (cachedRisk !== undefined) {
      setRisk(summarizeTokenRisk(cachedRisk));
      return;
    }
    setLoading(true);
    input
      .getClient()
      .then((client) => client.getTokenSecurity(input.chainId, token.address))
      .then((payload) => {
        setCachedRisk(riskKey, payload);
        if (!ignore) setRisk(summarizeTokenRisk(payload));
      })
      .catch(() => {
        if (!ignore) setRisk(summarizeTokenRisk(null));
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [input.chainId, input.token, input.getClient]);

  return { risk, loading };
}
