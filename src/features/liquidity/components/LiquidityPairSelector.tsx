import { TokenSelectButton } from '../../../components/TokenSelectButton';
import type { Token } from '../../../domains/routefi/types';

interface LiquidityPairSelectorProps {
  tokenPairLabel: string;
  selectTokenLabel: string;
  tokenA?: Token;
  tokenB?: Token;
  disabled?: boolean;
  onSelectTokenA: () => void;
  onSelectTokenB: () => void;
}

export function LiquidityPairSelector(props: LiquidityPairSelectorProps) {
  return (
    <div class="liquidity-token-placeholder w-field">
      <span class="w-label">{props.tokenPairLabel}</span>
      <div class="liquidity-token-actions w-row">
        <TokenSelectButton token={props.tokenA} label={props.selectTokenLabel} disabled={props.disabled} onClick={props.onSelectTokenA} />
        {/* 保留原有加号结构，避免抽组件后影响当前流动性页面布局。 */}
        <span class="liquidity-pair-plus" aria-hidden="true" />
        <TokenSelectButton token={props.tokenB} label={props.selectTokenLabel} disabled={props.disabled} onClick={props.onSelectTokenB} />
      </div>
    </div>
  );
}
