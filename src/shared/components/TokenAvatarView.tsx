import { DEFAULT_TOKEN_ASSET } from '../assets/asset-manifest';

interface TokenAvatarViewProps {
  symbol?: string;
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
  const fallbackSrc = props.fallbackSrc || DEFAULT_TOKEN_ASSET.src;
  const imageSrc = props.logoUrl || fallbackSrc;
  const label = props.symbol || DEFAULT_TOKEN_ASSET.label;

  return (
    <span class={className}>
      <img
        class="token-avatar-image"
        src={imageSrc}
        alt={label}
        onError={(event) => {
          if (event.currentTarget.src !== fallbackSrc) {
            event.currentTarget.src = fallbackSrc;
          }
        }}
      />
      {props.showChainBadge === false || !props.chainSrc ? null : <img class="token-avatar-chain" src={props.chainSrc} alt="" />}
    </span>
  );
}
