import type { TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import { t } from '../../../../../shared/i18n';

export function nativeTokenRisk(): TokenRiskSummary {
  return {
    severity: 'low',
    flags: [t('Native token, no ERC20 contract risk.')],
    trusted: true,
    raw: null,
    items: [],
  };
}
