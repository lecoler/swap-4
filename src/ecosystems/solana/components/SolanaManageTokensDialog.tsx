import '../../../styles/dialog-extras.css';
import { ManageTokensDialogView } from '../../../shared/components/swap';
import { getSolanaTokenIdentityKey } from '../domains/address';
import type { SolanaToken } from '../domains/types';
import { solanaAddressLine, SolanaTokenAvatar } from './solana-ui-adapters';

interface SolanaManageTokensDialogProps {
  open: boolean;
  embedded?: boolean;
  tokens: SolanaToken[];
  onClose: () => void;
  onBack?: () => void;
  onRemove: (token: SolanaToken) => void;
  onClear: () => void;
}

export function SolanaManageTokensDialog(props: SolanaManageTokensDialogProps) {
  return (
    <ManageTokensDialogView
      open={props.open}
      embedded={props.embedded}
      onClose={props.onClose}
      onBack={props.onBack}
      onClear={props.onClear}
      tokens={props.tokens.map((token) => ({
        id: getSolanaTokenIdentityKey(token.mint),
        symbol: token.symbol,
        avatar: <SolanaTokenAvatar token={token} size="md" />,
        addressLine: solanaAddressLine(token),
        onRemove: () => props.onRemove(token),
      }))}
    />
  );
}
