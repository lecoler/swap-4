import { getChainAsset, getTokenAsset } from '../assets/asset-manifest';
import type { Token } from '../routefi/types';

interface TokenAvatarProps {
  token: Token;
  size?: 'sm' | 'md' | 'lg';
  showChainBadge?: boolean;
  className?: string;
}

export function TokenAvatar(props: TokenAvatarProps) {
  const size = props.size ?? 'md';
  const tokenAsset = getTokenAsset(props.token.chainId, props.token.address, props.token.symbol);
  const chainAsset = getChainAsset(props.token.chainId);
  const className = ['token-avatar', size, props.className].filter(Boolean).join(' ');

  return (
    <span class={className}>
      <img class="token-avatar-image" src={tokenAsset.src} alt={props.token.symbol} />
      {
        // 代币头像和链徽标必须在一个组件里叠加，避免各个列表行重复实现导致尺寸不一致。
        props.showChainBadge === false ? null : <img class="token-avatar-chain" src={chainAsset.src} alt="" />
      }
    </span>
  );
}
