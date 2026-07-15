import { useEffect, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import type { HoneypotClient } from '../../../domains/risk/honeypot';
import { buildHoneypotRiskCacheKey, getCachedHoneypotRisk, loadCachedHoneypotRisk } from '../../../domains/risk/honeypot-cache';
import { buildRiskCacheKey, getCachedRisk, loadCachedRisk } from '../../../domains/risk/risk-cache';
import type { TokenRiskSourceSummary, TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { nativeTokenRisk } from './swap-token-risk-helpers';

let tokenRiskRuntimePromise: Promise<typeof import('../../../domains/risk/token-risk')> | undefined;

function loadTokenRiskRuntime() {
  tokenRiskRuntimePromise ??= import('../../../domains/risk/token-risk').catch((error) => {
    tokenRiskRuntimePromise = undefined;
    throw error;
  });
  return tokenRiskRuntimePromise;
}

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
      void loadTokenRiskRuntime().then((runtime) => {
        if (ignore) return;
        setRisk(runtime.summarizeTokenRiskSources([
          runtime.summarizeGoPlusRiskSource(cachedRisk),
          runtime.summarizeHoneypotRiskSource(cachedHoneypotRisk),
        ]));
      }).catch(() => undefined);
      return () => {
        ignore = true;
      };
    }
    setLoading(true);
    const loadGoPlus = async (
      runtime: typeof import('../../../domains/risk/token-risk'),
    ): Promise<TokenRiskSourceSummary> => {
      try {
        const payload = cachedRisk !== undefined
          ? cachedRisk
          : await loadCachedRisk(riskKey, async () => {
              const client = await input.getGoPlusClient();
              return client.getTokenSecurity(input.chainId, tokenAddress);
            });
        return runtime.summarizeGoPlusRiskSource(payload);
      } catch (error) {
        return runtime.summarizeGoPlusRiskError(error);
      }
    };
    const loadHoneypot = async (
      runtime: typeof import('../../../domains/risk/token-risk'),
    ): Promise<TokenRiskSourceSummary> => {
      try {
        const payload = cachedHoneypotRisk !== undefined
          ? cachedHoneypotRisk
          : await loadCachedHoneypotRisk(honeypotRiskKey, async () => {
              const client = await input.getHoneypotClient();
              return client.getTokenSecurity(input.chainId, tokenAddress);
            });
        return runtime.summarizeHoneypotRiskSource(payload);
      } catch (error) {
        return runtime.summarizeHoneypotRiskError(error);
      }
    };
    loadTokenRiskRuntime()
      .then(async (runtime) => ({ runtime, sources: await Promise.all([loadGoPlus(runtime), loadHoneypot(runtime)]) }))
      .then(({ runtime, sources }) => {
        if (!ignore) setRisk(runtime.summarizeTokenRiskSources(sources));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [input.chainId, tokenAddress, tokenChainId, input.getGoPlusClient, input.getHoneypotClient]);

  return { risk, loading };
}
