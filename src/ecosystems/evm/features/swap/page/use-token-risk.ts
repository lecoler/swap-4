import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { useEffect, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import type { HoneypotClient } from '../../../domains/risk/honeypot';
import { buildHoneypotRiskCacheKey, getCachedHoneypotRisk, loadCachedHoneypotRisk } from '../../../domains/risk/honeypot-cache';
import { isHoneypotRiskSupported } from '../../../domains/risk/risk-provider-support';
import { buildRiskCacheKey, getCachedRisk, loadCachedRisk } from '../../../domains/risk/risk-cache';
import type { TokenRiskSourceSummary, TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import type { Token } from '../../../domains/trading/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { NATIVE_TOKEN_RISK } from './swap-token-risk-helpers';

const loadTokenRiskRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('../../../domains/risk/token-risk'));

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
  const [state, setState] = useState<{ key?: string; risk?: TokenRiskSummary; loading: boolean }>({ loading: false });
  const token = input.token;
  const tokenAddress = token?.address.toLowerCase();
  const riskKey = tokenAddress ? buildRiskCacheKey(input.chainId, tokenAddress) : undefined;
  const enabled = input.enabled !== false && Boolean(token && !isCommonToken(token));
  const honeypotSupported = isHoneypotRiskSupported(input.chainId);

  useEffect(() => {
    let ignore = false;
    setState({ key: riskKey, loading: false });
    if (!enabled || !tokenAddress || !riskKey) return;
    if (tokenAddress === ZERO_ADDRESS) {
      setState({ key: riskKey, risk: NATIVE_TOKEN_RISK, loading: false });
      return;
    }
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
        setState({ key: riskKey, risk: runtime.summarizeTokenRiskSources(sources), loading: false });
      }).catch(() => undefined);
      return () => {
        ignore = true;
      };
    }
    setState({ key: riskKey, loading: true });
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
        if (!ignore) setState({ key: riskKey, risk: runtime.summarizeTokenRiskSources(sources), loading: false });
      })
      .catch(() => {
        if (!ignore) setState({ key: riskKey, loading: false });
      });
    return () => {
      ignore = true;
    };
  }, [
    input.chainId,
    enabled,
    riskKey,
    tokenAddress,
    honeypotSupported,
    input.getGoPlusClient,
    input.getHoneypotClient,
  ]);

  // 选币后的首帧先于 effect 清理执行。出口必须同步校验身份，避免旧币风险被新币的展示/滑点缓存接收。
  const current = enabled && state.key === riskKey ? state : undefined;
  return { risk: current?.risk, loading: current?.loading ?? false };
}
