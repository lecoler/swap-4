import { BaseDialog } from '../../../../shared/components/BaseDialog';
import { Button } from '../../../../shared/components/Button';
import { formatPercentFromBps } from '../../../../shared/format/percent';
import { t } from '../../../../shared/i18n';
import { TokenAvatar } from '../../components/TokenAvatar';
import { LIMIT_CONTRACT } from '../../domains/limit-orders/client';
import type { Token } from '../../domains/trading/types';

export type ConfirmationStep = 'approve' | 'reset' | 'sign';

interface Props {
  step: ConfirmationStep;
  busy: boolean;
  disabled: boolean;
  mayFill: boolean;
  error: string;
  pay: string;
  receive: string;
  tokenIn: Token;
  tokenOut: Token;
  targetUsd: string;
  targetSymbol: string;
  slippageBps: number;
  days: number;
  recipient: string;
  onClose: () => void;
  onEditPrice: () => void;
  onReset: () => void;
  onConfirm: () => void;
}

export function LimitOrderConfirmation(props: Props) {
  const readyToSign = props.step === 'sign';
  const action = readyToSign ? t('Sign and submit order') : props.step === 'reset' ? t('Reset approval') : t('Approve token');
  return <BaseDialog open title={t('Confirm limit order')} mobileHeight="standard" focusPanelOnOpen
    bodyClassName="limit-review" onClose={props.onClose} closeDisabled={props.busy}
    footer={<div class="limit-review-actions">
      <Button disabled={props.busy} onClick={props.onEditPrice}>{t('Back to edit price')}</Button>
      <Button block variant="primary" className={props.mayFill ? 'swap-cta swap-cta-warning' : undefined}
        disabled={props.disabled || props.busy} loading={props.busy} onClick={props.onConfirm}>
        {props.mayFill ? t('May fill immediately · {{action}}', { action }) : action}
      </Button>
    </div>}>
    <ol class="limit-review-steps">
      <li aria-current={readyToSign ? undefined : 'step'} class={readyToSign ? 'done' : ''}>
        <b aria-hidden="true">{readyToSign ? '✓' : '1'}</b>{readyToSign ? t('Allowance sufficient') : t('Approve token')}
      </li>
      <li aria-current={readyToSign ? 'step' : undefined}><b aria-hidden="true">2</b>{t('Order signature')}</li>
    </ol>
    <dl class="limit-review-amounts">
      <div><dt>{t('Pay')}</dt><dd><TokenAvatar token={props.tokenIn} showChainBadge={false} size="sm" />
        <span>{props.pay} {props.tokenIn.symbol}</span></dd></div>
      <div><dt>{t('Minimum received')}</dt><dd><TokenAvatar token={props.tokenOut} showChainBadge={false} size="sm" />
        <span>{props.receive} {props.tokenOut.symbol}</span></dd></div>
    </dl>
    <dl class="limit-review-terms">
      <div><dt>{t('Target price')}</dt><dd>${props.targetUsd} / {props.targetSymbol}</dd></div>
      <div><dt>{t('Slippage')}</dt><dd>{formatPercentFromBps(props.slippageBps)}</dd></div>
      <div><dt>{t('Expiry')}</dt><dd>{t('{{days}} days', { days: props.days })}</dd></div>
      <div><dt>{t('Recipient')}</dt><dd class="limit-review-address">{props.recipient}</dd></div>
      {!readyToSign && <>
        <div><dt>{t('Spender')}</dt><dd class="limit-review-address">{LIMIT_CONTRACT}</dd></div>
        <div><dt>{t('Approval amount')}</dt><dd>{props.step === 'reset' ? '0' : props.pay} {props.tokenIn.symbol}</dd></div>
      </>}
    </dl>
    {props.error && <p class="limit-review-error" role="alert">{props.error}</p>}
    {props.step === 'approve' && props.error && <button type="button" disabled={props.busy} onClick={props.onReset}>{t('Reset existing allowance first')}</button>}
  </BaseDialog>;
}
