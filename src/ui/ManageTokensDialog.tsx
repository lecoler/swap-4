import { t } from '../i18n';
import type { Token } from '../routefi/types';
import { BaseDialog } from './BaseDialog';
import { TokenAvatar } from './TokenAvatar';

interface ManageTokensDialogProps {
  open: boolean;
  tokens: Token[];
  onClose: () => void;
  onRemove: (token: Token) => void;
}

export function ManageTokensDialog(props: ManageTokensDialogProps) {
  return (
    <BaseDialog open={props.open} title={t('tokenSelector.manageTokens')} closeLabel={t('tokenSelector.close')} onClose={props.onClose}>
      <div class="token-list">
        {props.tokens.length ? (
          props.tokens.map((token) => (
            <div class="token-item" key={`${token.chainId}-${token.address}`}>
              <span class="item-main">
                <TokenAvatar token={token} size="md" />
                <span>
                  <strong>{token.symbol}</strong>
                  <div class="muted">{token.address}</div>
                </span>
              </span>
              <button class="button ghost" type="button" onClick={() => props.onRemove(token)}>
                {t('tokenSelector.remove')}
              </button>
            </div>
          ))
        ) : (
          <div class="empty-state">{t('tokenSelector.noCustomTokens')}</div>
        )}
      </div>
    </BaseDialog>
  );
}
