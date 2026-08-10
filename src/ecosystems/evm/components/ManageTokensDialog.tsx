import type { Token } from '../domains/routefi/types';
import '../../../styles/dialog-extras.css';
import { ManageTokensDialogView } from '../../../shared/components/swap';
import { tokenKey } from '../domains/tokens/token-selector-model';
import { TokenAvatar } from './TokenAvatar';
import { TokenAddressLine } from './TokenAddressLine';

interface ManageTokensDialogProps {
  open: boolean;
  embedded?: boolean;
  tokens: Token[];
  onClose: () => void;
  onBack?: () => void;
  onRemove: (token: Token) => void;
  onClear: () => void;
}

export function ManageTokensDialog(props: ManageTokensDialogProps) {
  return (
    <ManageTokensDialogView
      open={props.open}
      embedded={props.embedded}
      onClose={props.onClose}
      onBack={props.onBack}
      onClear={props.onClear}
      tokens={props.tokens.map((token) => ({
        id: tokenKey(token),
        symbol: token.symbol,
        avatar: <TokenAvatar token={token} size="md" />,
        addressLine: <TokenAddressLine address={token.address} />,
        onRemove: () => props.onRemove(token),
      }))}
    />
  );
}
