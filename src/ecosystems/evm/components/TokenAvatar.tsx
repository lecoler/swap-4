import { getChainAsset } from '../assets/asset-manifest';
import { getTokenAsset } from '../assets/token-asset-manifest';
import type { Token } from '../domains/routefi/types';
import { TokenAvatarView } from '../../../shared/components/TokenAvatarView';

interface TokenAvatarProps {
  token: Token;
  size?: 'sm' | 'md' | 'lg';
  showChainBadge?: boolean;
  className?: string;
}

export function TokenAvatar(props: TokenAvatarProps) {
  const tokenAsset = getTokenAsset(props.token.chainId, props.token.address, props.token.symbol);
  const chainAsset = getChainAsset(props.token.chainId);

  return (
    <TokenAvatarView
      symbol={props.token.symbol}
      logoUrl={props.token.logoUrl}
      fallbackSrc={tokenAsset.src}
      chainSrc={chainAsset.src}
      size={props.size}
      showChainBadge={props.showChainBadge}
      className={props.className}
    />
  );
}
