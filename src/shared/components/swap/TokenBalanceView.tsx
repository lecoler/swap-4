import { t } from '../../i18n';
import type { TokenBalanceActionView } from './types';

interface TokenBalanceViewProps {
  balance: string;
  action?: TokenBalanceActionView;
}

export function TokenBalanceView(props: TokenBalanceViewProps) {
  const action = props.action;
  return (
    <span class="amount-balance-tools">
      {action ? (
        <button
          class={`amount-wallet-action${action.busy ? ' busy' : ''}`}
          type="button"
          aria-label={action.label}
          aria-busy={action.busy || undefined}
          title={action.label}
          disabled={action.disabled || action.busy}
          onPointerDown={action.onIntent}
          onPointerEnter={action.onIntent}
          onFocus={action.onIntent}
          onClick={action.onClick}
        >
          <img src={action.iconSrc} alt="" />
          {action.busy ? <span class="amount-wallet-action-spinner" aria-hidden="true" /> : null}
        </button>
      ) : null}
      <span class="muted amount-balance" aria-label={t('Balance {{balance}}', { balance: props.balance })}>
        <span class="balance-icon" aria-hidden="true" />
        <span class="amount-balance-value">{props.balance}</span>
      </span>
      {action?.feedback ? (
        <span
          class={`amount-wallet-feedback amount-wallet-feedback-${action.feedback.tone}`}
          role="status"
        >
          {action.feedback.message}
        </span>
      ) : null}
    </span>
  );
}
