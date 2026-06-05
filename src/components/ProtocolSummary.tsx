import { getPoolAsset } from '../assets/asset-manifest';
import { t } from '../i18n';
import type { PreviewQuote } from '../routefi/types';
import type { QuoteResult } from '../quotes/quote-source';

interface ProtocolSummaryProps {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
}

export function ProtocolSummary({ preview, quoteResult }: ProtocolSummaryProps) {
  const protocolLabel = preview?.route?.label || preview?.route?.protocols?.join(', ') || quoteResult?.dexType || quoteResult?.routeLabel;
  const poolAsset = getPoolAsset(protocolLabel);
  return (
    <div class="detail-row">
      <span>{t('swap.dexType')}</span>
      <strong class="detail-value">
        {poolAsset ? <img class="asset-icon" src={poolAsset.src} alt="" /> : null}
        <span>{protocolLabel || '--'}</span>
      </strong>
    </div>
  );
}
