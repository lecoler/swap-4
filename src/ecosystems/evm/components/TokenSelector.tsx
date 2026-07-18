import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { formatBalanceAmount } from '../../../shared/format/number';
import { TokenSelectorDialogView, type TokenImportPreviewView, type TokenSelectorTokenRowView } from '../../../shared/components/swap';
import type { Token } from '../domains/routefi/types';
import { isHexAddress } from '../domains/tokens/address-format';
import { filterTokens, getPopularTokens, tokenKey } from '../domains/tokens/token-selector-model';
import { sortTokensForSelector } from '../domains/tokens/token-sort';
import type { ResolveTokenMetadataOptions } from '../domains/tokens/token-metadata';
import {
  probeCustomTokenImport,
  type CustomTokenImportProbeOptions,
  type CustomTokenImportProbeResult,
} from '../domains/tokens/custom-token-import-probe';
import { mergeCommonTokens } from '../domains/tokens/common-tokens';
import {
  getTokenBalanceSnapshot,
  subscribeTokenBalanceCache,
} from '../domains/wallet/token-balances';
import { TokenAvatar } from './TokenAvatar';
import { TokenAddressLine } from './TokenAddressLine';

export interface TokenSelectorProps {
  title: string;
  chainId: number;
  walletAccount?: `0x${string}`;
  selectedToken?: Token;
  tokens: Token[];
  open: boolean;
  onClose: () => void;
  onSelect: (token: Token, balance?: string) => void;
  onImportToken: (token: Token) => void;
  onManage: () => void;
  resolveImportToken?: (chainId: number, address: `0x${string}`, options?: ResolveTokenMetadataOptions) => Promise<Token>;
  resolveImportProbe?: (
    chainId: number,
    address: `0x${string}`,
    options?: CustomTokenImportProbeOptions,
  ) => Promise<CustomTokenImportProbeResult>;
}

type ImportPreview =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'resolved'; result: CustomTokenImportProbeResult }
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
  const [balanceRevision, setBalanceRevision] = useState(0);
  const [importPreview, setImportPreview] = useState<ImportPreview>({ status: 'idle' });
  const searchRef = useRef<HTMLInputElement>(null);
  const normalizedQuery = query.trim();
  const selectorTokens = useMemo(() => mergeCommonTokens(props.chainId, props.tokens), [props.chainId, props.tokens]);
  const importPreviewToken = importPreview.status === 'resolved' ? importPreview.result.token : undefined;
  const balanceTokens = useMemo(
    () => importPreviewToken
      ? [...selectorTokens, importPreviewToken].filter(
          (token, index, tokens) => tokens.findIndex((candidate) => tokenKey(candidate) === tokenKey(token)) === index,
        )
      : selectorTokens,
    [importPreviewToken, selectorTokens],
  );
  const balanceSnapshot = useMemo(
    () => props.walletAccount
      ? getTokenBalanceSnapshot(props.walletAccount, balanceTokens)
      : { balances: {}, states: {} },
    [balanceRevision, props.walletAccount, balanceTokens],
  );
  const nativeLabel = 'Native Token';
  const filteredTokens = useMemo(() => filterTokens(selectorTokens, query), [query, selectorTokens]);
  const commonTokens = useMemo(() => getPopularTokens(selectorTokens, props.chainId), [props.chainId, selectorTokens]);
  const sortedTokens = useMemo(
    () => sortTokensForSelector(filteredTokens, balanceSnapshot.balances),
    [balanceSnapshot.balances, filteredTokens],
  );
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

  useEffect(() => subscribeTokenBalanceCache(() => setBalanceRevision((value) => value + 1)), []);

  useEffect(() => {
    if (!props.open || !canPreviewImport) {
      setImportPreview({ status: 'idle' });
      return;
    }
    let ignore = false;
    setImportPreview({ status: 'loading' });
    const timeout = window.setTimeout(async () => {
      try {
        const result = props.resolveImportProbe
          ? await props.resolveImportProbe(props.chainId, normalizedQuery as `0x${string}`, {
              knownTokens: selectorTokens,
              owner: props.walletAccount,
            })
          : props.resolveImportToken
            ? {
                token: await props.resolveImportToken(props.chainId, normalizedQuery as `0x${string}`, {
                  knownTokens: selectorTokens,
                }),
                probedAt: Date.now(),
              }
            : await probeCustomTokenImport(props.chainId, normalizedQuery as `0x${string}`, {
                knownTokens: selectorTokens,
                owner: props.walletAccount,
              });
        if (!ignore) setImportPreview({ status: 'resolved', result });
      } catch {
        if (!ignore) setImportPreview({ status: 'error' });
      }
    }, 300);
    return () => {
      ignore = true;
      window.clearTimeout(timeout);
    };
  }, [
    canPreviewImport,
    normalizedQuery,
    props.chainId,
    props.open,
    props.resolveImportProbe,
    props.resolveImportToken,
    props.walletAccount,
    selectorTokens,
  ]);

  const selectImportedToken = (result: CustomTokenImportProbeResult) => {
    const balance = props.walletAccount
      ? (balanceSnapshot.balances[tokenKey(result.token)] ?? result.balance)?.formatted
      : undefined;
    props.onImportToken(result.token);
    props.onSelect({ ...result.token, imported: true, importedAt: Date.now() }, balance);
  };

  const toTokenView = (
    token: Token,
    options: { common?: boolean; balance?: CustomTokenImportProbeResult['balance'] } = {},
  ): TokenSelectorTokenRowView => {
    const key = tokenKey(token);
    const balance = balanceSnapshot.balances[key] ?? options.balance;
    const balanceText = balance ? (formatBalanceAmount(balance.formatted) ?? '0') : undefined;
    const balanceState = balanceSnapshot.states[key];
    const showBalanceLoading = !balance && (balanceState === 'loading' || balanceState === 'missing');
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
      onSelect: () => props.onSelect(token, balance?.formatted),
    };
  };

  const importPreviewView = (): TokenImportPreviewView => {
    if (!canPreviewImport || importPreview.status === 'idle') return { status: 'hidden' };
    if (importPreview.status === 'loading') return { status: 'loading' };
    if (importPreview.status === 'error') return { status: 'error' };
    return {
      status: 'resolved',
      token: toTokenView(importPreview.result.token, { balance: importPreview.result.balance }),
      onImport: () => selectImportedToken(importPreview.result),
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
