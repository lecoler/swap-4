import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getChainAsset } from '../assets/asset-manifest';
import { getChain, SUPPORTED_CHAINS } from '../config/chains';
import type { Token } from '../routefi/types';
import { buildTokenSelectorRows, filterTokens, getPopularTokens } from '../tokens/token-selector-model';
import { TokenAvatar } from './TokenAvatar';

interface TokenSelectorProps {
  title: string;
  chainId: number;
  selectedToken?: Token;
  tokens: Token[];
  open: boolean;
  onClose: () => void;
  onSelect: (token: Token) => void;
  onImport: () => void;
  onManage: () => void;
}

function compactAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function TokenSelector(props: TokenSelectorProps) {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const currentChain = getChain(props.chainId);
  const filteredTokens = useMemo(() => filterTokens(props.tokens, query), [props.tokens, query]);
  const popularTokens = useMemo(() => getPopularTokens(props.tokens, props.chainId), [props.tokens, props.chainId]);
  const popularRows = useMemo(
    () => buildTokenSelectorRows(popularTokens, props.selectedToken, popularTokens),
    [popularTokens, props.selectedToken],
  );
  const allRows = useMemo(() => {
    const rows = buildTokenSelectorRows(filteredTokens, props.selectedToken, popularTokens);
    if (query.trim()) return rows;
    return rows.filter((row) => !row.popular);
  }, [filteredTokens, popularTokens, props.selectedToken, query]);
  const showImportHint = query.trim().toLowerCase().startsWith('0x') && filteredTokens.length === 0;

  useEffect(() => {
    if (!props.open) return;
    setQuery('');
    window.setTimeout(() => searchRef.current?.focus(), 0);
  }, [props.open]);

  useEffect(() => {
    if (!props.open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props.open, props.onClose]);

  if (!props.open) return null;

  const renderTokenRow = (row: ReturnType<typeof buildTokenSelectorRows>[number]) => (
    <button
      class={`token-row${row.selected ? ' selected' : ''}`}
      key={`${row.token.chainId}-${row.token.address}`}
      type="button"
      onClick={() => props.onSelect(row.token)}
    >
      <TokenAvatar token={row.token} size="md" />
      <span class="token-meta">
        <span class="token-symbol-line">
          <strong>{row.token.symbol}</strong>
          {row.token.name ? <span class="token-name">{row.token.name}</span> : null}
          {row.token.imported ? <span class="token-badge">自定义</span> : null}
        </span>
        <span class="muted">{currentChain.name}</span>
      </span>
      <span class="token-row-side">
        {row.selected ? <span class="token-selected">已选择</span> : null}
        {row.token.imported ? <span class="muted token-address">{compactAddress(row.token.address)}</span> : null}
      </span>
    </button>
  );

  return (
    <div class="dialog-backdrop" role="dialog" aria-label={props.title} aria-modal="true">
      <div class="dialog token-dialog">
        <div class="dialog-header token-dialog-header">
          <h2>{props.title}</h2>
          <button class="icon-button" type="button" aria-label="关闭选择代币" onClick={props.onClose}>
            ×
          </button>
        </div>
        <label class="token-search">
          <span class="search-icon">⌕</span>
          <input
            ref={searchRef}
            value={query}
            placeholder="搜索名称或合约地址"
            aria-label="搜索名称或合约地址"
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          {query ? (
            <button class="token-search-clear" type="button" aria-label="清空搜索" onClick={() => setQuery('')}>
              ×
            </button>
          ) : null}
        </label>
        <div class="token-network-strip">
          <span class="muted">Network: {currentChain.name}</span>
          <div class="chain-chip-row" aria-label="支持网络">
            {SUPPORTED_CHAINS.slice(0, 4).map((chain) => {
              const asset = getChainAsset(chain.id);
              return (
                <span class={`chain-chip${chain.id === props.chainId ? ' active' : ''}`} key={chain.id} title={chain.name}>
                  <img src={asset.src} alt="" />
                </span>
              );
            })}
          </div>
        </div>
        {!query.trim() && popularRows.length ? (
          <section class="token-section">
            <h3>热门代币</h3>
            <div class="token-list">{popularRows.map(renderTokenRow)}</div>
          </section>
        ) : null}
        <section class="token-section">
          <h3>{query.trim() ? '搜索结果' : '全部代币'}</h3>
          <div class="token-list">
            {allRows.length ? allRows.map(renderTokenRow) : <div class="empty-state">未找到代币</div>}
          </div>
          {showImportHint ? (
            <button class="token-import-hint" type="button" onClick={props.onImport}>
              导入 {compactAddress(query.trim())}
            </button>
          ) : null}
        </section>
        <div class="token-dialog-footer">
          <button type="button" onClick={props.onImport}>
            导入代币
          </button>
          <button type="button" onClick={props.onManage}>
            管理代币
          </button>
        </div>
      </div>
    </div>
  );
}
