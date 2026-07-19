import type { ComponentChildren } from 'preact';
import { t } from '../i18n';

interface TokenSelectButtonViewProps {
  symbol?: string;
  label?: string;
  avatar?: ComponentChildren;
  className?: string;
  disabled?: boolean;
  onIntent?: () => void;
  onClick: () => void;
}

export function TokenSelectButtonView(props: TokenSelectButtonViewProps) {
  const label = props.symbol ?? props.label ?? t('Select');
  return (
    <button
      class={`token-button${props.className ? ` ${props.className}` : ''}`}
      type="button"
      aria-label={label}
      disabled={props.disabled}
      onFocus={props.onIntent}
      onPointerDown={props.onIntent}
      onPointerEnter={props.onIntent}
      onClick={() => {
        props.onIntent?.();
        props.onClick();
      }}
    >
      {props.avatar}
      <span class="token-button-symbol">{label}</span>
      <span class="chevron-icon" aria-hidden="true" />
    </button>
  );
}
