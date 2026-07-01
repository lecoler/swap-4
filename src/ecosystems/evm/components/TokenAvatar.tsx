import { getChainAsset, getTokenAsset } from '../assets/asset-manifest';
import type { Token } from '../domains/routefi/types';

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
  const imageSrc = props.token.logoUrl || tokenAsset.src;

  return (
    <span class={className}>
      <img
        class="token-avatar-image"
        src={imageSrc}
        alt={props.token.symbol}
        onError={(event) => {
          // 远程头像失败时回退本地默认图，避免破图影响代币选择和交易输入框。
          event.currentTarget.src = tokenAsset.src;
        }}
      />
      {
        // 代币头像和链徽标必须在一个组件里叠加，避免各个列表行重复实现导致尺寸不一致。
        props.showChainBadge === false ? null : <img class="token-avatar-chain" src={chainAsset.src} alt="" />
      }
    </span>
  );
}
