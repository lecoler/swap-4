import type { ValuationResult } from '../../../domains/market/usd-valuation';
import type { SwapActionInput } from '../tx/swap-action-model';
import { PriceImpactRiskCard } from './PriceImpactRiskCard';
import type { SwapPanelProps } from './SwapPanel';
import { ModeTradeButton } from '../modes/ModeTradeButton';
import './swap-actions.css';

type SwapActionsProps =
  | { panelProps: SwapPanelProps }
  | { valuation?: ValuationResult };

export default function SwapActions(props: SwapActionsProps) {
  if (!('panelProps' in props)) {
    return <PriceImpactRiskCard valuation={props.valuation} />;
  }

  const panelProps = props.panelProps;
  const input: Omit<SwapActionInput, 'text'> & { submitText?: string } = {
    quote: panelProps.quoteAction,
    tokenIn: panelProps.tokenIn,
    tokenOut: panelProps.tokenOut,
    payAmount: panelProps.payAmount,
    invalidInput: panelProps.invalidInput,
    payBalance: panelProps.payBalance,
    walletConnected: panelProps.walletConnected,
    balanceReady: panelProps.balanceReady,
    allowanceReady: panelProps.allowanceReady,
    gasPriceReady: panelProps.gasPriceReady,
    capabilityReady: panelProps.capabilityReady,
    recipientReady: panelProps.recipientReady,
    protectionBlocked: panelProps.protectionBlocked,
    submitAttemptPhase: panelProps.submitAttemptPhase ?? 'idle',
    submitText: panelProps.submitText,
    warning: panelProps.submitWarning,
  };

  return (
    <ModeTradeButton
      sourceId={panelProps.sourceId}
      modeKey={panelProps.modeKey}
      input={input}
      priceImpactBps={panelProps.valuation?.estimatedImpactBps}
      preserveSubmitTextOnWarning={panelProps.preserveSubmitTextOnWarning}
      onSubmit={panelProps.onSubmit}
      approval={panelProps.approvalState ?? { kind: 'not-applicable' }}
      allowanceFlowEnabled={panelProps.allowanceFlowEnabled !== false}
      gasSavingEnabled={Boolean(panelProps.gasSavingEnabled)}
      submitIntent={panelProps.submitIntent}
      tokenSymbol={panelProps.tokenIn?.symbol ?? ''}
      onResetApproval={panelProps.onResetApproval ?? panelProps.onSubmit}
      onApprove={panelProps.onApprove ?? panelProps.onSubmit}
    />
  );
}
