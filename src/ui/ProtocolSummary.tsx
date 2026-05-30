import type { PreviewQuote, Token } from '../routefi/types';
import { RoutePath } from './RoutePath';

interface ProtocolSummaryProps {
  preview?: PreviewQuote;
  tokenIn?: Token;
  tokenOut?: Token;
}

export function ProtocolSummary({ preview, tokenIn, tokenOut }: ProtocolSummaryProps) {
  return (
    <div class="detail-list">
      <div class="detail-row">
        <span>DEX 类型</span>
        <strong>{preview?.route?.label || preview?.route?.protocols?.join(', ') || '--'}</strong>
      </div>
      <div class="detail-row">
        <span>路由</span>
        <strong>
          <RoutePath path={preview?.route?.path} tokenIn={tokenIn} tokenOut={tokenOut} />
        </strong>
      </div>
      <div class="detail-row">
        <span>报价来源</span>
        <strong>{preview?.source ?? '--'}</strong>
      </div>
      <div class="detail-row">
        <span>缓存状态</span>
        <strong>{preview?.cacheStatus ?? '--'}</strong>
      </div>
    </div>
  );
}
