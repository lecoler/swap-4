import { getPoolAsset } from '../assets/asset-manifest';
import type { PreviewQuote, Token } from '../routefi/types';
import { RoutePath } from './RoutePath';

interface ProtocolSummaryProps {
  preview?: PreviewQuote;
  tokenIn?: Token;
  tokenOut?: Token;
}

export function ProtocolSummary({ preview, tokenIn, tokenOut }: ProtocolSummaryProps) {
  const protocolLabel = preview?.route?.label || preview?.route?.protocols?.join(', ');
  const poolAsset = getPoolAsset(protocolLabel);
  return (
    <div class="detail-list">
      <div class="detail-row">
        <span>DEX 类型</span>
        <strong class="detail-value">
          {poolAsset ? <img class="asset-icon" src={poolAsset.src} alt="" /> : null}
          <span>{protocolLabel || '--'}</span>
        </strong>
      </div>
      <div class="detail-row">
        <span>路由</span>
        <strong>
          <RoutePath path={preview?.route?.path} tokenIn={tokenIn} tokenOut={tokenOut} />
        </strong>
      </div>
    </div>
  );
}
