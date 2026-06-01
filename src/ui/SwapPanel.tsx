import type { Token } from '../routefi/types';
import type { ValuationResult } from '../market/usd-valuation';
import type { SwapStatus } from '../swap/swap-machine';
import { AmountBox } from './AmountBox';
import { ErrorBanner } from './ErrorBanner';
import { TxProgress } from './TxProgress';

interface SwapPanelProps {
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  receiveAmount: string;
  payBalance?: string;
  receiveBalance?: string;
  payLoading?: boolean;
  receiveLoading?: boolean;
  payEstimated?: boolean;
  receiveEstimated?: boolean;
  status: SwapStatus;
  error?: string;
  valuation?: ValuationResult;
  txStatus?: string;
  txHash?: string;
  onPayAmount: (value: string) => void;
  onReceiveAmount: (value: string) => void;
  onSelectPayToken: () => void;
  onSelectReceiveToken: () => void;
  onSwitchTokens: () => void;
  onSettings: () => void;
  onQuickAmount: (percent: number) => void;
  onSubmit: () => void;
}

function buttonText(status: SwapStatus): string {
  if (status === 'previewLoading') return '获取报价中';
  if (status === 'finalLoading') return '准备交易中';
  if (status === 'needApprove') return '授权并交易';
  if (status === 'readyToSwap') return '确认交易';
  return 'Swap';
}

export function SwapPanel(props: SwapPanelProps) {
  return (
    <section class="swap-panel">
      <div class="panel-header">
        <button class="tab" type="button">
          Swap
        </button>
        <button class="icon-button" type="button" aria-label="设置" onClick={props.onSettings}>
          ⚙
        </button>
      </div>
      <AmountBox
        label="支付"
        amount={props.payAmount}
        token={props.tokenIn}
        balance={props.payBalance}
        usd={props.valuation?.amountInUsd}
        loading={props.payLoading}
        estimated={props.payEstimated}
        onAmount={props.onPayAmount}
        onToken={props.onSelectPayToken}
        onQuick={props.onQuickAmount}
      />
      <div class="switch-row">
        <button class="icon-button" type="button" aria-label="切换代币" onClick={props.onSwitchTokens}>
          ↓
        </button>
      </div>
      <AmountBox
        label="期望接收"
        amount={props.receiveAmount}
        token={props.tokenOut}
        balance={props.receiveBalance}
        usd={props.valuation?.amountOutUsd}
        loading={props.receiveLoading}
        estimated={props.receiveEstimated}
        onAmount={props.onReceiveAmount}
        onToken={props.onSelectReceiveToken}
      />
      <button
        class="swap-cta"
        type="button"
        aria-label="提交交易"
        disabled={props.status === 'previewLoading' || props.status === 'finalLoading'}
        onClick={props.onSubmit}
      >
        {buttonText(props.status)}
      </button>
      <ErrorBanner message={props.error} />
      <TxProgress status={props.txStatus} hash={props.txHash} />
    </section>
  );
}
