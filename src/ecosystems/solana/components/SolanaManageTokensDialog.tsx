import { ManageTokensDialogView } from '../../../shared/components/swap';
import { normalizeSolanaMintForApi } from '../domains/address';
import type { SolanaToken } from '../domains/types';
import { solanaAddressLine, SolanaTokenAvatar } from './solana-ui-adapters';

interface SolanaManageTokensDialogProps {
  open: boolean;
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
      onClose={props.onClose}
      onBack={props.onBack}
      onClear={props.onClear}
      tokens={props.tokens.map((token) => ({
        id: normalizeSolanaMintForApi(token.mint),
        symbol: token.symbol,
        avatar: <SolanaTokenAvatar token={token} size="md" />,
        addressLine: solanaAddressLine(token),
        onRemove: () => props.onRemove(token),
      }))}
    />
  );
}
