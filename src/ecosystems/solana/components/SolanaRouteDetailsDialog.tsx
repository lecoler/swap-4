import '../../../styles/dialog-extras.css';
import { BaseDialog } from '../../../shared/components/BaseDialog';
import { CopyIconButton } from '../../../shared/components/CopyIconButton';
import { t } from '../../../shared/i18n';
import { formatTokenSymbol } from '../../../shared/format/token-symbol';
import type { SolanaQuoteRoutePlanStep, SolanaToken } from '../domains/types';
import { SolanaRouteArrowIcon } from './SolanaRouteArrowIcon';
import {
  formatSolanaRouteAmount,
  routePlanLabel,
  solanaTokenByMint,
  solanaTokenSymbol,
} from './solana-trade-display';

interface SolanaRouteDetailsDialogProps {
  open: boolean;
  routePlan?: SolanaQuoteRoutePlanStep[];
  tokens?: SolanaToken[];
  onClose: () => void;
}

function shortAddress(value: string): string {
  return value.length <= 14 ? value : `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function CopyValue({ label, value }: { label: string; value: string }) {
  return (
    <span class="routefi-route-copy-value">
      <code title={value}>{shortAddress(value)}</code>
      <CopyIconButton value={value} ariaLabel={t('Copy {{label}}', { label })} />
    </span>
  );
}

function Field({ label, value, copy }: { label: string; value?: string | number; copy?: boolean }) {
  if (value === undefined || value === '') return null;
  return (
    <div class="routefi-route-field">
      <span>{label}</span>
      {copy && typeof value === 'string' ? <CopyValue label={label} value={value} /> : <strong>{String(value)}</strong>}
    </div>
  );
}

function RouteLeg({ step, index, tokens }: { step: SolanaQuoteRoutePlanStep; index: number; tokens?: SolanaToken[] }) {
  const inputToken = solanaTokenByMint(tokens ?? [], step.swapInfo?.inputMint);
  const outputToken = solanaTokenByMint(tokens ?? [], step.swapInfo?.outputMint);
  const feeToken = solanaTokenByMint(tokens ?? [], step.swapInfo?.feeMint);
  const inputSymbol = solanaTokenSymbol(tokens, step.swapInfo?.inputMint);
  const outputSymbol = solanaTokenSymbol(tokens, step.swapInfo?.outputMint);
  const feeAmount = formatSolanaRouteAmount(step.swapInfo?.feeAmount, feeToken);

  return (
    <li class="routefi-route-leg solana-route-leg">
      <div class="routefi-route-leg-header solana-route-leg-header">
        <span>{t('#{{index}}', { index: index + 1 })}</span>
        <strong>{step.swapInfo?.label ?? t('Best route')}</strong>
        {typeof step.percent === 'number' ? <em>{step.percent}%</em> : null}
      </div>
      {inputSymbol && outputSymbol ? (
        <div class="solana-route-flow">
          <span class="solana-route-token solana-route-flow-token" title={inputSymbol}>{formatTokenSymbol(inputSymbol)}</span>
          <span class="solana-route-hop" aria-hidden="true">
            <SolanaRouteArrowIcon />
          </span>
          <span class="solana-route-token solana-route-flow-token" title={outputSymbol}>{formatTokenSymbol(outputSymbol)}</span>
        </div>
      ) : null}
      <div class="routefi-route-field-grid">
        <Field label={t('Pay')} value={formatSolanaRouteAmount(step.swapInfo?.inAmount, inputToken)} />
        <Field label={t('Receive')} value={formatSolanaRouteAmount(step.swapInfo?.outAmount, outputToken)} />
        <Field label={t('Fee')} value={feeAmount} />
        <Field label={t('Fee token')} value={!feeAmount && feeToken ? formatTokenSymbol(feeToken.symbol) : undefined} />
        <Field label={t('Route share')} value={typeof step.percent === 'number' ? `${step.percent}%` : undefined} />
        <Field label={t('AMM')} value={step.swapInfo?.ammKey} copy />
      </div>
    </li>
  );
}

export function SolanaRouteDetailsDialog(props: SolanaRouteDetailsDialogProps) {
  return (
    <BaseDialog
      open={props.open}
      title={t('Advanced Route Details')}
      closeLabel={t('Close')}
      panelClassName="route-details-dialog routefi-advanced-route-dialog solana-route-details-dialog"
      mobileHeight="standard"
      onClose={props.onClose}
    >
      {props.routePlan?.length ? (
        <>
          <div class="routefi-route-summary">
            <Field label={t('Best route')} value={routePlanLabel(props.routePlan) || t('Best route')} />
            <Field label={t('Pool hops')} value={props.routePlan.length} />
          </div>
          <ol class="routefi-route-leg-list">
            {props.routePlan.map((step, index) => (
              <RouteLeg step={step} index={index} key={`${step.swapInfo?.ammKey ?? index}`} tokens={props.tokens} />
            ))}
          </ol>
        </>
      ) : (
        <div class="empty-state">{t('No route details')}</div>
      )}
    </BaseDialog>
  );
}
