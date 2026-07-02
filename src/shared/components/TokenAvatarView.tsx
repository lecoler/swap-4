interface TokenAvatarViewProps {
  symbol: string;
  logoUrl?: string;
  fallbackSrc?: string;
  chainSrc?: string;
  size?: 'sm' | 'md' | 'lg';
  showChainBadge?: boolean;
  className?: string;
}

export function TokenAvatarView(props: TokenAvatarViewProps) {
  const size = props.size ?? 'md';
  const className = ['token-avatar', size, props.className].filter(Boolean).join(' ');
  const imageSrc = props.logoUrl || props.fallbackSrc;

  return (
    <span class={className}>
      {imageSrc ? (
        <img
          class="token-avatar-image"
          src={imageSrc}
          alt={props.symbol}
          onError={(event) => {
            if (props.fallbackSrc && event.currentTarget.src !== props.fallbackSrc) {
              event.currentTarget.src = props.fallbackSrc;
            }
          }}
        />
      ) : (
        <span class="token-placeholder-icon" aria-hidden="true" />
      )}
      {props.showChainBadge === false || !props.chainSrc ? null : <img class="token-avatar-chain" src={props.chainSrc} alt="" />}
    </span>
  );
}
