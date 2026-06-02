import type { Token } from '../routefi/types';
import { TokenAvatar } from './TokenAvatar';

interface ManageTokensDialogProps {
  open: boolean;
  tokens: Token[];
  onClose: () => void;
  onRemove: (token: Token) => void;
}

export function ManageTokensDialog(props: ManageTokensDialogProps) {
  if (!props.open) return null;
  return (
    <div class="dialog-backdrop" role="dialog" aria-label="管理代币">
      <div class="dialog">
        <div class="dialog-header">
          <h2>管理代币</h2>
          <button class="icon-button" type="button" onClick={props.onClose}>
            x
          </button>
        </div>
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
                  移除
                </button>
              </div>
            ))
          ) : (
            <div class="muted">暂无自定义代币</div>
          )}
        </div>
      </div>
    </div>
  );
}
