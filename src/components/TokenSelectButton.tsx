import { t } from '../shared/i18n';
import type { Token } from '../domains/routefi/types';
import { TokenAvatar } from './TokenAvatar';

interface TokenSelectButtonProps {
  token?: Token;
  label?: string;
  className?: string;
  disabled?: boolean;
  onClick: () => void;
}

export function TokenSelectButton(props: TokenSelectButtonProps) {
  const label = props.token?.symbol ?? props.label ?? t('swap.selectToken');
  return (
    <button
      class={`token-button${props.className ? ` ${props.className}` : ''}`}
      type="button"
      aria-label={label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.token ? <TokenAvatar token={props.token} size="sm" /> : null}
      <span class="token-button-symbol">{label}</span>
      <span class="chevron-icon" aria-hidden="true" />
    </button>
  );
}
