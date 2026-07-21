interface WalletActionButtonProps {
  label: string;
  mobileLabel?: string;
  iconSrc?: string;
  presentation?: 'header' | 'swap';
  warning?: boolean;
  onClick: () => void;
}

export function ConnectWalletButton(props: WalletActionButtonProps) {
  if (props.presentation === 'swap') {
    return (
      <button
        class={`button primary app-button app-button-primary app-button-lg app-button-block swap-cta${props.warning ? ' swap-cta-warning' : ''}`}
        type="button"
        aria-label={props.label}
        onClick={props.onClick}
      >
        {props.label}
      </button>
    );
  }
  return (
    <button
      class="button primary wallet-action"
      type="button"
      aria-label={props.label}
      onClick={props.onClick}
    >
      {props.iconSrc ? <img class="wallet-action-icon" src={props.iconSrc} alt="" /> : null}
      <span class="wallet-action-label wallet-action-label-full">{props.label}</span>
      {props.mobileLabel ? <span class="wallet-action-label wallet-action-label-mobile">{props.mobileLabel}</span> : null}
    </button>
  );
}

export function WalletAccountButton(props: WalletActionButtonProps) {
  return (
    <button
      class="button primary wallet-action connected"
      type="button"
      aria-label={props.label}
      onClick={props.onClick}
    >
      {props.iconSrc ? <img class="wallet-action-icon" src={props.iconSrc} alt="" /> : null}
      <span class="wallet-action-label wallet-action-label-full">{props.label}</span>
      {props.mobileLabel ? <span class="wallet-action-label wallet-action-label-mobile">{props.mobileLabel}</span> : null}
    </button>
  );
}
