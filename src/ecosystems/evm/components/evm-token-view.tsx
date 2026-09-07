import type { Token } from '../domains/trading/types';
import type { TokenRiskSummary } from '../domains/risk/token-risk-model';
import type { SwapTokenView, SwapRiskView } from '../../../shared/components/swap/types';
import { t } from '../../../shared/i18n';
import { TokenAvatar } from './TokenAvatar';

export function toSwapTokenView(token: Token | undefined): SwapTokenView | undefined {
  if (!token) return undefined;
  return {
    id: `${token.chainId}:${token.address.toLowerCase()}`,
    symbol: token.symbol,
    decimals: token.decimals,
    name: token.name,
    logoUrl: token.logoUrl,
    imported: token.imported,
    avatar: <TokenAvatar token={token} size="sm" />,
  };
}

export function toSwapRiskView(risk: TokenRiskSummary | undefined, loading?: boolean): SwapRiskView | undefined {
  if (!risk && !loading) return undefined;
  const severity = loading ? 'loading' : (risk?.severity ?? 'unknown');
  return {
    level: severity === 'critical' ? 'high' : severity,
    label: t('Risk Check'),
    loading,
  };
}
