import { useEffect, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import type { HoneypotClient } from '../../../domains/risk/honeypot';
import { buildHoneypotRiskCacheKey, getCachedHoneypotRisk, loadCachedHoneypotRisk } from '../../../domains/risk/honeypot-cache';
import { isHoneypotRiskSupported } from '../../../domains/risk/risk-provider-support';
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
  enabled?: boolean;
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
  const honeypotSupported = isHoneypotRiskSupported(input.chainId);

  useEffect(() => {
    let ignore = false;
    setRisk(undefined);
    setLoading(false);
    if (input.enabled === false) return;
    if (!input.token || !tokenAddress) return;
    const token = input.token;
    if (isCommonToken(token)) return;
    if (tokenAddress === ZERO_ADDRESS) {
      setRisk(nativeTokenRisk());
      return;
    }
    const riskKey = buildRiskCacheKey(input.chainId, tokenAddress);
    const honeypotRiskKey = honeypotSupported
      ? buildHoneypotRiskCacheKey(input.chainId, tokenAddress)
      : undefined;
    const cachedRisk = getCachedRisk(riskKey);
    const cachedHoneypotRisk = honeypotRiskKey
      ? getCachedHoneypotRisk(honeypotRiskKey)
      : undefined;
    if (cachedRisk !== undefined && (!honeypotSupported || cachedHoneypotRisk !== undefined)) {
      void loadTokenRiskRuntime().then((runtime) => {
        if (ignore) return;
        const sources = [runtime.summarizeGoPlusRiskSource(cachedRisk)];
        if (honeypotSupported) {
          sources.push(runtime.summarizeHoneypotRiskSource(cachedHoneypotRisk ?? null));
        }
        setRisk(runtime.summarizeTokenRiskSources(sources));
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
      honeypotRiskKey: string,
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
      .then(async (runtime) => ({
        runtime,
        sources: await Promise.all([
          loadGoPlus(runtime),
          ...(honeypotRiskKey ? [loadHoneypot(runtime, honeypotRiskKey)] : []),
        ]),
      }))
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
  }, [
    input.chainId,
    input.enabled,
    tokenAddress,
    tokenChainId,
    honeypotSupported,
    input.getGoPlusClient,
    input.getHoneypotClient,
  ]);

  return { risk, loading };
}
