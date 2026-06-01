import { getTokenAsset } from '../assets/asset-manifest';
import type { Token } from '../routefi/types';

interface TokenSelectorProps {
  title: string;
  tokens: Token[];
  open: boolean;
  onClose: () => void;
  onSelect: (token: Token) => void;
  onImport: () => void;
  onManage: () => void;
}

export function TokenSelector(props: TokenSelectorProps) {
  if (!props.open) return null;
  return (
    <div class="dialog-backdrop" role="dialog" aria-label={props.title}>
      <div class="dialog">
        <div class="dialog-header">
          <h2>{props.title}</h2>
          <button class="icon-button" type="button" onClick={props.onClose}>
            x
          </button>
        </div>
        <div class="quick-row">
          <button type="button" onClick={props.onImport}>
            导入代币
          </button>
          <button type="button" onClick={props.onManage}>
            管理代币
          </button>
        </div>
        <div class="token-list" style={{ marginTop: '12px' }}>
          {props.tokens.map((token) => (
            <button
              class="token-item"
              key={`${token.chainId}-${token.address}`}
              type="button"
              onClick={() => props.onSelect(token)}
            >
              <span class="item-main">
                <img class="asset-icon" src={getTokenAsset(token.chainId, token.address, token.symbol).src} alt="" />
                <span>
                  <strong>{token.symbol}</strong>
                  <div class="muted">{token.name}</div>
                </span>
              </span>
              {token.imported ? <span class="muted">自定义</span> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
