import { getPoolAsset } from '../assets/asset-manifest';
import { t } from '../i18n';
import type { PreviewQuote } from '../routefi/types';
import type { QuoteResult } from '../quotes/quote-source';

interface ProtocolSummaryProps {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
}

function compactProtocolDisplayLabel(label: string): string {
  return label.replace(/^PancakeSwap\s+/i, '').replace(/^Uniswap\s+/i, '');
}

function compactDexDisplayLabel(label: string | undefined, protocols: readonly string[] | undefined): string | undefined {
  if (protocols?.length) return protocols.map(compactProtocolDisplayLabel).join(' -> ');
  if (!label) return undefined;
  // RouteFi 多跳 label 使用同一个分隔符，显示层只压缩品牌名前缀，不改底层 routeLabel。
  return label.split(' -> ').map(compactProtocolDisplayLabel).join(' -> ');
}

export function ProtocolSummary({ preview, quoteResult }: ProtocolSummaryProps) {
  const protocolLabel = preview?.route?.label || preview?.route?.protocols?.join(', ') || quoteResult?.dexType || quoteResult?.routeLabel;
  const displayLabel = compactDexDisplayLabel(protocolLabel, preview?.route?.protocols);
  // 多跳 label 可能同时包含多个 DEX 名称，图标按第一跳协议匹配，避免把 Pancake V2 -> Uniswap V4 误判成 Pancake V4。
  const poolAsset = getPoolAsset(preview?.route?.protocols?.[0] ?? protocolLabel);
  return (
    <div class="detail-row">
      <span>{t('swap.dexType')}</span>
      <strong class="detail-value">
        {poolAsset ? <img class="asset-icon dex-type-icon" src={poolAsset.src} alt="" /> : null}
        <span>{displayLabel || '--'}</span>
      </strong>
    </div>
  );
}
