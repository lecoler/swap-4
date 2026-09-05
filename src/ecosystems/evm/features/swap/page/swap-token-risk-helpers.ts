import type { TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import { t } from '../../../../../shared/i18n';

export const NATIVE_TOKEN_RISK: TokenRiskSummary = {
  severity: 'low',
  flags: [t('Native token, no ERC20 contract risk.')],
  trusted: true,
  raw: null,
  items: [],
};
