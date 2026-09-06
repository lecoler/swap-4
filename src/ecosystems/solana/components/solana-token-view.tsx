import { SOLANA_CHAIN_ICON_SRC } from '../../../config/networks';
import { TokenAvatarView } from '../../../shared/components/TokenAvatarView';
import type { SwapTokenView } from '../../../shared/components/swap/types';
import type { SolanaToken } from '../domains/types';

export function SolanaTokenAvatar(props: { token?: SolanaToken; size?: 'sm' | 'md' }) {
  return <TokenAvatarView symbol={props.token?.symbol ?? ''} logoUrl={props.token?.logoUrl} chainSrc={SOLANA_CHAIN_ICON_SRC} size={props.size} />;
}

export function toSolanaSwapTokenView(token: SolanaToken | undefined): SwapTokenView | undefined {
  if (!token) return undefined;
  return {
    id: token.id,
    symbol: token.symbol,
    decimals: token.decimals,
    name: token.name,
    logoUrl: token.logoUrl,
    avatar: <SolanaTokenAvatar token={token} size="sm" />,
    addressLabel: token.isNative ? 'Native SOL' : token.mint,
    chainBadge: 'SOL',
    imported: token.imported,
  };
}
