import { AmountBox } from '../../../components/AmountBox';

import type { Token } from '../../../domains/trading/types';
import type { TokenBalanceActionView } from '../../../../../shared/components/swap/types';

export interface LiquidityDepositFieldsProps {
  tokenA?: Token;
  tokenB?: Token;
  amountA: string;
  tokenABalance?: string;
  tokenABalanceAction?: TokenBalanceActionView;
  amountAUsd?: number;
  tokenSelectionDisabled?: boolean;
  onAmountA: (value: string) => void;
  onAmountAInputIssue?: (invalid: boolean) => void;
  onSelectTokenA: () => void;
  onQuickTokenA: (percent: number) => void;
  amountB: string;
  tokenBBalance?: string;
  tokenBBalanceAction?: TokenBalanceActionView;
  amountBUsd?: number;
  onAmountB: (value: string) => void;
  onAmountBInputIssue?: (invalid: boolean) => void;
  onSelectTokenB: () => void;
  onQuickTokenB: (percent: number) => void;
}

export function LiquidityDepositFields(props: LiquidityDepositFieldsProps) {
  return props.tokenA && props.tokenB ? (
    <div class="liquidity-amount-stack w-stack">
      <AmountBox
        label={props.tokenA.symbol}
        name="liquidity-token-a-amount"
        amount={props.amountA}
        token={props.tokenA}
        balance={props.tokenABalance}
        balanceAction={props.tokenABalanceAction}
        usd={props.amountAUsd}
        tokenSelectionDisabled={props.tokenSelectionDisabled}
        onAmount={props.onAmountA}
        onIssue={props.onAmountAInputIssue}
        onToken={props.onSelectTokenA}
        onQuick={props.onQuickTokenA}
      />
      <AmountBox
        label={props.tokenB.symbol}
        name="liquidity-token-b-amount"
        amount={props.amountB}
        token={props.tokenB}
        balance={props.tokenBBalance}
        balanceAction={props.tokenBBalanceAction}
        usd={props.amountBUsd}
        tokenSelectionDisabled={props.tokenSelectionDisabled}
        onAmount={props.onAmountB}
        onIssue={props.onAmountBInputIssue}
        onToken={props.onSelectTokenB}
        onQuick={props.onQuickTokenB}
      />
    </div>
  ) : null;
}
