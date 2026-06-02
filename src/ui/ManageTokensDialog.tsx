import { t } from '../i18n';
import type { Token } from '../routefi/types';
import { compactAddress } from '../tokens/address-format';
import { BaseDialog } from './BaseDialog';
import { CopyIconButton } from './CopyIconButton';
import { TokenAvatar } from './TokenAvatar';

interface ManageTokensDialogProps {
  open: boolean;
  tokens: Token[];
  onClose: () => void;
  onBack?: () => void;
  onRemove: (token: Token) => void;
  onClear: () => void;
}

export function ManageTokensDialog(props: ManageTokensDialogProps) {
  return (
    <BaseDialog
      open={props.open}
      title={t('tokenSelector.manageTokens')}
      closeLabel={t('tokenSelector.close')}
      panelClassName="manage-token-dialog"
      onClose={props.onClose}
      leadingAction={
        props.onBack ? (
          <button class="icon-button" type="button" aria-label={t('tokenSelector.back')} onClick={props.onBack}>
            ←
          </button>
        ) : null
      }
      headerActions={
        props.tokens.length ? (
          <button class="button ghost dialog-title-action" type="button" onClick={props.onClear}>
            {t('tokenSelector.clearAll')}
          </button>
        ) : null
      }
    >
      <div class="token-list">
        {props.tokens.length ? (
          props.tokens.map((token) => (
            <div class="token-item" key={`${token.chainId}-${token.address}`}>
              <span class="item-main">
                <TokenAvatar token={token} size="md" />
                <span class="token-meta">
                  <strong>{token.symbol}</strong>
                  <span class="token-address-line">
                    <span>{compactAddress(token.address)}</span>
                    <CopyIconButton value={token.address} ariaLabel={t('tokenSelector.copyAddress')} />
                  </span>
                </span>
              </span>
              <button
                class="icon-button remove-token-button"
                type="button"
                aria-label={t('tokenSelector.remove')}
                onClick={() => props.onRemove(token)}
              >
                <span class="trash-icon" aria-hidden="true" />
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
