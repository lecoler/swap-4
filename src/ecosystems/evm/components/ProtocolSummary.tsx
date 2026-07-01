import { getPoolAsset } from '../assets/asset-manifest';
import { t } from '../../../shared/i18n';
import type { PreviewQuote } from '../domains/routefi/types';
import type { QuoteResult } from '../domains/quotes/quote-source';

interface ProtocolSummaryProps {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
}

interface DexDisplayItem {
  assetLabel: string;
  label: string;
}

function compactProtocolDisplayLabel(label: string): string {
  return label.replace(/^PancakeSwap\s+/i, '').replace(/^Uniswap\s+/i, '');
}

function buildDexDisplayItems(label: string | undefined, protocols: readonly string[] | undefined): DexDisplayItem[] {
  const sourceLabels = protocols?.length ? protocols : label?.split(' -> ');
  return (sourceLabels ?? []).filter(Boolean).map((sourceLabel) => ({
    assetLabel: sourceLabel,
    label: compactProtocolDisplayLabel(sourceLabel),
  }));
}

export function ProtocolSummary({ preview, quoteResult }: ProtocolSummaryProps) {
  const protocolLabel = preview?.route?.label || preview?.route?.protocols?.join(', ') || quoteResult?.dexType || quoteResult?.routeLabel;
  // RouteFi 多跳需要每跳各自显示图标，底层 routeLabel 保持完整名称用于历史和调试。
  const displayItems = buildDexDisplayItems(protocolLabel, preview?.route?.protocols);
  return (
    <div class="detail-row">
      <span>{t('DEX type')}</span>
      <strong class="detail-value dex-type-value">
        {displayItems.length ? (
          displayItems.map((item, index) => {
            const poolAsset = getPoolAsset(item.assetLabel);
            return (
              <span class="dex-type-segment" key={`${item.assetLabel}-${index}`}>
                {index > 0 ? <span class="dex-type-separator"> -&gt; </span> : null}
                <span class="dex-type-hop">
                  {poolAsset ? <img class="asset-icon dex-type-icon" src={poolAsset.src} alt="" /> : null}
                  <span>{item.label}</span>
                </span>
              </span>
            );
          })
        ) : (
          <span>--</span>
        )}
      </strong>
    </div>
  );
}
