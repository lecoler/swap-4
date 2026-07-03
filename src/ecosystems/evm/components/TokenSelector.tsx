import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { formatBalanceAmount } from '../../../shared/format/number';
import { TokenSelectorDialogView, type TokenImportPreviewView, type TokenSelectorTokenRowView } from '../../../shared/components/swap';
import type { Token } from '../domains/routefi/types';
import { isHexAddress } from '../domains/tokens/address-format';
import { filterTokens, getPopularTokens, tokenKey } from '../domains/tokens/token-selector-model';
import { sortTokensForSelector } from '../domains/tokens/token-sort';
import { resolveTokenMetadata } from '../domains/tokens/token-metadata';
import type { ResolveTokenMetadataOptions } from '../domains/tokens/token-metadata';
import { mergeCommonTokens } from '../domains/tokens/common-tokens';
import { loadTokenBalances, type TokenBalanceInfo } from '../domains/wallet/token-balances';
import { TokenAvatar } from './TokenAvatar';
import { TokenAddressLine } from './TokenAddressLine';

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

  const toTokenView = (token: Token, options: { common?: boolean } = {}): TokenSelectorTokenRowView => {
    const balance = balances[tokenKey(token)];
    const balanceText = formatBalanceAmount(balance?.formatted ?? '0') ?? '0';
    const showBalanceLoading = balancesLoading && !balance;
    const selected = Boolean(props.selectedToken && tokenKey(props.selectedToken) === tokenKey(token));
    return {
      id: tokenKey(token),
      symbol: token.symbol,
      imported: token.imported,
      selected,
      avatar: <TokenAvatar token={token} size={options.common ? 'sm' : 'md'} showChainBadge={!options.common} />,
      addressLine: <TokenAddressLine address={token.address} nativeLabel={nativeLabel} />,
      balance: props.walletAccount ? balanceText : undefined,
      balanceLoading: props.walletAccount ? showBalanceLoading : false,
      onSelect: () => props.onSelect(token),
    };
  };

  const importPreviewView = (): TokenImportPreviewView => {
    if (!canPreviewImport || importPreview.status === 'idle') return { status: 'hidden' };
    if (importPreview.status === 'loading') return { status: 'loading' };
    if (importPreview.status === 'error') return { status: 'error' };
    return {
      status: 'resolved',
      token: toTokenView(importPreview.token),
      onImport: () => selectImportedToken(importPreview.token),
    };
  };

  return (
    <TokenSelectorDialogView
      open={props.open}
      title={props.title}
      query={query}
      searchRef={searchRef}
      commonTokens={commonTokens.map((token) => toTokenView(token, { common: true }))}
      tokens={visibleTokens.map((token) => toTokenView(token))}
      importPreview={importPreviewView()}
      noResults={shouldShowNoResults}
      onQuery={setQuery}
      onClose={props.onClose}
      onManage={props.onManage}
    />
  );
}
