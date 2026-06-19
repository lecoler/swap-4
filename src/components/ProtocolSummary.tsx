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
  // 多跳 label 可能同时包含多个 DEX 名称，图标按第一跳协议匹配，避免把 Pancake V2 -> Uniswap V4 误判成 Pancake V4。
  const poolAsset = getPoolAsset(preview?.route?.protocols?.[0] ?? protocolLabel);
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
