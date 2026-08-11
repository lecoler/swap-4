import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import { BaseDialog } from '../BaseDialog';

export interface ManagedTokenView {
  id: string;
  symbol: string;
  avatar?: ComponentChildren;
  addressLine?: ComponentChildren;
  onRemove: () => void;
}

interface ManageTokensDialogViewProps {
  open: boolean;
  embedded?: boolean;
  tokens: ManagedTokenView[];
  onClose: () => void;
  onBack?: () => void;
  onClear: () => void;
}

export function ManageTokensDialogView(props: ManageTokensDialogViewProps) {
  const content = (
    <div class="token-list">
      {props.tokens.length ? (
        props.tokens.map((token) => (
          <div class="token-item" key={token.id}>
            <span class="item-main">
              {token.avatar}
              <span class="token-meta">
                <strong>{token.symbol}</strong>
                {token.addressLine}
              </span>
            </span>
            <button
              class="icon-button remove-token-button"
              type="button"
              aria-label={t('Remove')}
              onClick={token.onRemove}
            >
              <span class="trash-icon" aria-hidden="true" />
            </button>
          </div>
        ))
      ) : (
        <div class="empty-state">{t('No custom tokens yet')}</div>
      )}
    </div>
  );

  if (props.embedded) return content;

  return (
    <BaseDialog
      open={props.open}
      title={t('Manage Tokens')}
      closeLabel={t('Close token selector')}
      panelClassName="manage-token-dialog"
      mobileHeight="tall"
      onClose={props.onClose}
      leadingAction={
        props.onBack ? (
          <button class="icon-button" type="button" aria-label={t('Back to token selector')} onClick={props.onBack}>
            <svg class="back-chevron-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M15 6 9 12l6 6" />
            </svg>
          </button>
        ) : null
      }
      headerActions={
        props.tokens.length ? (
          <button class="button ghost dialog-title-action" type="button" onClick={props.onClear}>
            {t('Remove All')}
          </button>
        ) : null
      }
    >
      {content}
    </BaseDialog>
  );
}
