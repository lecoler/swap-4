import { getPoolAsset } from '../assets/asset-manifest';
import { t } from '../i18n';
import type { PreviewQuote } from '../routefi/types';

interface ProtocolSummaryProps {
  preview?: PreviewQuote;
}

export function ProtocolSummary({ preview }: ProtocolSummaryProps) {
  const protocolLabel = preview?.route?.label || preview?.route?.protocols?.join(', ');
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
