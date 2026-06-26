import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatBalanceAmount } from '../shared/format/number';
import { t } from '../shared/i18n';
import type { Token } from '../domains/routefi/types';
import { isHexAddress } from '../domains/tokens/address-format';
import { filterTokens, getPopularTokens, tokenKey } from '../domains/tokens/token-selector-model';
import { sortTokensForSelector } from '../domains/tokens/token-sort';
import { resolveTokenMetadata } from '../domains/tokens/token-metadata';
import type { ResolveTokenMetadataOptions } from '../domains/tokens/token-metadata';
import { mergeCommonTokens } from '../domains/tokens/common-tokens';
import { loadTokenBalances, type TokenBalanceInfo } from '../domains/wallet/token-balances';
import { BaseDialog } from './BaseDialog';
import { LoadingInline } from './LoadingInline';
import { TokenAvatar } from './TokenAvatar';
import { TokenAddressLine } from './TokenAddressLine';
import { SettingsIcon } from './SettingsIcon';

interface TokenSelectorProps {
  title: string;
  chainId: number;
  walletAccount?: `0x${string}`;
  selectedToken?: Token;
  tokens: Token[];
  open: boolean;
  onClose: () => void;
  onSelect: (token: Token) => void;
  onImportToken: (token: Token) => void;
  onManage: () => void;
  resolveImportToken?: (chainId: number, address: `0x${string}`, options?: ResolveTokenMetadataOptions) => Promise<Token>;
  loadBalances?: typeof loadTokenBalances;
}

type ImportPreview =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'resolved'; token: Token }
  | { status: 'error' };

function pinSelectedToken(tokens: Token[], selectedToken: Token | undefined): Token[] {
  if (!selectedToken) return tokens;
  const selectedKey = tokenKey(selectedToken);
  const selected = tokens.find((token) => tokenKey(token) === selectedKey);
  if (!selected) return tokens;
  // 已选代币置顶，但不复制一份，避免列表里出现重复项。
  return [selected, ...tokens.filter((token) => tokenKey(token) !== selectedKey)];
}

export function TokenSelector(props: TokenSelectorProps) {
  const [query, setQuery] = useState('');
  const [balances, setBalances] = useState<Record<string, TokenBalanceInfo>>({});
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview>({ status: 'idle' });
  const searchRef = useRef<HTMLInputElement>(null);
  const resolveImportToken = props.resolveImportToken ?? resolveTokenMetadata;
  const loadBalances = props.loadBalances ?? loadTokenBalances;
  const normalizedQuery = query.trim();
  const selectorTokens = useMemo(() => mergeCommonTokens(props.chainId, props.tokens), [props.chainId, props.tokens]);
  const nativeLabel = 'Native Token';
  const filteredTokens = useMemo(() => filterTokens(selectorTokens, query), [query, selectorTokens]);
  const commonTokens = useMemo(() => getPopularTokens(selectorTokens, props.chainId), [props.chainId, selectorTokens]);
  const sortedTokens = useMemo(() => sortTokensForSelector(filteredTokens, balances), [filteredTokens, balances]);
  const visibleTokens = useMemo(() => {
    return pinSelectedToken(sortedTokens, props.selectedToken);
  }, [props.selectedToken, sortedTokens]);
  const exactAddressExists = useMemo(
    () => selectorTokens.some((token) => token.address.toLowerCase() === normalizedQuery.toLowerCase()),
    [selectorTokens, normalizedQuery],
  );
  const canPreviewImport = isHexAddress(normalizedQuery) && !exactAddressExists;
  const shouldShowNoResults = visibleTokens.length === 0 && !canPreviewImport;

  useEffect(() => {
    if (props.open) setQuery('');
  }, [props.open]);

  useEffect(() => {
    if (!props.open || !props.walletAccount) {
      setBalances({});
      setBalancesLoading(false);
      return;
    }
    let ignore = false;
    setBalancesLoading(true);
    loadBalances(props.walletAccount, selectorTokens)
      .then((next) => {
        if (!ignore) setBalances(next);
      })
      .catch(() => {
        if (!ignore) setBalances({});
      })
      .finally(() => {
        if (!ignore) setBalancesLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [loadBalances, props.open, props.walletAccount, selectorTokens]);

  useEffect(() => {
    if (!props.open || !canPreviewImport) {
      setImportPreview({ status: 'idle' });
      return;
    }
    let ignore = false;
    setImportPreview({ status: 'loading' });
    const timeout = window.setTimeout(async () => {
      try {
        const token = await resolveImportToken(props.chainId, normalizedQuery as `0x${string}`, {
          knownTokens: selectorTokens,
        });
        if (!ignore) setImportPreview({ status: 'resolved', token });
      } catch {
        if (!ignore) setImportPreview({ status: 'error' });
      }
    }, 300);
    return () => {
      ignore = true;
      window.clearTimeout(timeout);
    };
  }, [canPreviewImport, normalizedQuery, props.chainId, props.open, resolveImportToken, selectorTokens]);

  const selectImportedToken = (token: Token) => {
    props.onImportToken(token);
    props.onSelect({ ...token, imported: true, importedAt: Date.now() });
  };

  const renderTokenRow = (token: Token) => {
    const balance = balances[tokenKey(token)];
    const balanceText = formatBalanceAmount(balance?.formatted ?? '0') ?? '0';
    const showBalanceLoading = balancesLoading && !balance;
    return (
      <button
        class={`token-row${props.selectedToken && tokenKey(props.selectedToken) === tokenKey(token) ? ' selected' : ''}`}
        key={`${token.chainId}-${token.address}`}
        type="button"
        onClick={() => props.onSelect(token)}
      >
        <TokenAvatar token={token} size="md" />
        <span class="token-meta">
          <span class="token-symbol-line">
            <strong>{token.symbol}</strong>
            {token.imported ? <span class="token-badge">{t('tokenSelector.imported')}</span> : null}
          </span>
          <TokenAddressLine address={token.address} nativeLabel={nativeLabel} />
        </span>
        <span class="token-row-side">
          {props.selectedToken && tokenKey(props.selectedToken) === tokenKey(token) ? (
            <span class="token-selected">{t('tokenSelector.selected')}</span>
          ) : null}
          {props.walletAccount ? (
            <span class="token-balance">
              {showBalanceLoading ? <LoadingInline label={t('tokenSelector.balanceLoading')} /> : balanceText}
            </span>
          ) : null}
        </span>
      </button>
    );
  };

  const renderImportPreview = () => {
    if (!canPreviewImport || importPreview.status === 'idle') return null;
    if (importPreview.status === 'loading') {
      return (
        <div class="token-import-row import-loading">
          <LoadingInline label={t('tokenSelector.importingAddress')} />
          <span>{t('tokenSelector.importingAddress')}</span>
        </div>
      );
    }
    if (importPreview.status === 'error') return <div class="empty-state import-empty">{t('tokenSelector.noImportToken')}</div>;
    return (
      <div class="token-import-row">
        <TokenAvatar token={importPreview.token} size="md" />
        <span class="token-meta">
          <strong>{importPreview.token.symbol}</strong>
          <TokenAddressLine address={importPreview.token.address} nativeLabel={nativeLabel} />
        </span>
        <button class="button primary token-row-action" type="button" onClick={() => selectImportedToken(importPreview.token)}>
          {t('tokenSelector.import')}
        </button>
      </div>
    );
  };

  return (
    <BaseDialog
      open={props.open}
      title={props.title}
      closeLabel={t('tokenSelector.close')}
      panelClassName="token-dialog"
      initialFocusRef={searchRef}
      onClose={props.onClose}
      headerActions={
        <button class="icon-button" type="button" aria-label={t('tokenSelector.manageTokens')} onClick={props.onManage}>
          <SettingsIcon />
        </button>
      }
    >
      <label class="token-search">
        <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.4 15.4 21 21" />
        </svg>
        <input
          ref={searchRef}
          value={query}
          placeholder={t('tokenSelector.search')}
          aria-label={t('tokenSelector.search')}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        {query ? (
          <button class="token-search-clear" type="button" aria-label={t('tokenSelector.clearSearch')} onClick={() => setQuery('')}>
            <span class="close-icon" aria-hidden="true" />
          </button>
        ) : null}
      </label>
      {!normalizedQuery && commonTokens.length ? (
        <section class="token-section">
          <h3>{t('tokenSelector.common')}</h3>
          <div class="common-token-row">
            {commonTokens.map((token) => (
              <button class="common-token-chip" key={tokenKey(token)} type="button" onClick={() => props.onSelect(token)}>
                <TokenAvatar token={token} size="sm" showChainBadge={false} />
                <strong>{token.symbol}</strong>
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <section class="token-section">
        <h3>{normalizedQuery ? t('tokenSelector.results') : t('tokenSelector.all')}</h3>
        <div class="token-list">
          {visibleTokens.map(renderTokenRow)}
          {shouldShowNoResults ? <div class="empty-state">{t('tokenSelector.noResults')}</div> : null}
          {renderImportPreview()}
        </div>
      </section>
    </BaseDialog>
  );
}
