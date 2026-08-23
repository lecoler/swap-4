import { getAddress, isAddress } from 'viem';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { formatBalanceAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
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
import type { StorageWriteResult } from '../../../shared/storage/local-storage-cache-recovery';
import {
  getBscUnifiedHotTokens,
  isBscUnifiedHotToken,
  shouldUseDefaultBscUnifiedHotTokenAvatar,
} from '../domains/unified/chains/bsc/hot-tokens';

export interface TokenSelectorProps {
  title: string;
  embedded?: boolean;
  chainId: number;
  walletAccount?: `0x${string}`;
  selectedToken?: Token;
  pairTokens?: readonly Token[];
  tokens: Token[];
  open: boolean;
  onClose: () => void;
  onSelect: (token: Token, balance?: string) => void;
  onImportToken: (token: Token) => StorageWriteResult | void | Promise<StorageWriteResult | void>;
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

type TokenSectionFilter = 'pair' | 'all' | 'custom';

function hasInvalidMixedCaseChecksum(value: string): boolean {
  if (!isHexAddress(value)) return false;
  const addressBody = value.slice(2);
  const hasLowercaseLetters = /[a-f]/.test(addressBody);
  const hasUppercaseLetters = /[A-F]/.test(addressBody);
  return hasLowercaseLetters && hasUppercaseLetters && !isAddress(value, { strict: true });
}

function withChecksumAddress(token: Token): Token {
  const address = getAddress(token.address);
  return address === token.address ? token : { ...token, address };
}

function pinSelectedToken(tokens: readonly Token[], selectedToken?: Token): Token[] {
  if (!selectedToken) return [...tokens];
  const selectedKey = tokenKey(selectedToken);
  const selectedIndex = tokens.findIndex((token) => tokenKey(token) === selectedKey);
  if (selectedIndex <= 0) return [...tokens];
  return [tokens[selectedIndex]!, ...tokens.slice(0, selectedIndex), ...tokens.slice(selectedIndex + 1)];
}

export function TokenSelector(props: TokenSelectorProps) {
  const [query, setQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState<TokenSectionFilter>('all');
  const [quickFilter, setQuickFilter] = useState<'common' | 'hot'>('common');
  const [balanceRevision, setBalanceRevision] = useState(0);
  const [importPreview, setImportPreview] = useState<ImportPreview>({ status: 'idle' });
  const [importSaving, setImportSaving] = useState(false);
  const [importSaveError, setImportSaveError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const sectionSelectionTouchedRef = useRef(false);
  const normalizedQuery = query.trim();
  const hotTokens = useMemo(() => getBscUnifiedHotTokens(props.chainId), [props.chainId]);
  const selectorTokens = useMemo(() => {
    const merged = mergeCommonTokens(props.chainId, [...props.tokens, ...hotTokens]);
    return merged.filter((token, index) => merged.findIndex((candidate) => tokenKey(candidate) === tokenKey(token)) === index);
  }, [hotTokens, props.chainId, props.tokens]);
  const pairTokens = useMemo(() => {
    if (!props.pairTokens?.length) return [];
    const available = new Map(selectorTokens.map((token) => [tokenKey(token), token]));
    const seen = new Set<string>();
    const resolved: Token[] = [];
    for (const token of props.pairTokens) {
      if (token.chainId !== props.chainId) continue;
      const key = tokenKey(token);
      if (seen.has(key)) continue;
      resolved.push(available.get(key) ?? token);
      seen.add(key);
    }
    return resolved;
  }, [props.chainId, props.pairTokens, selectorTokens]);
  const hasPairSection = pairTokens.length > 0;
  const importPreviewToken = importPreview.status === 'resolved' ? importPreview.result.token : undefined;
  const balanceTokens = useMemo(
    () => {
      const tokens = [...selectorTokens, ...pairTokens];
      if (importPreviewToken) tokens.push(importPreviewToken);
      return tokens.filter(
          (token, index, tokens) => tokens.findIndex((candidate) => tokenKey(candidate) === tokenKey(token)) === index,
        );
    },
    [importPreviewToken, pairTokens, selectorTokens],
  );
  const balanceSnapshot = useMemo(
    () => props.walletAccount
      ? getTokenBalanceSnapshot(props.walletAccount, balanceTokens)
      : { balances: {}, states: {} },
    [balanceRevision, props.walletAccount, balanceTokens],
  );
  const nativeLabel = 'Native Token';
  const sectionTokens = useMemo(() => {
    if (sectionFilter === 'pair') return pairTokens;
    if (sectionFilter === 'custom' && !normalizedQuery) {
      return selectorTokens.filter((token) => token.imported);
    }
    return selectorTokens;
  }, [normalizedQuery, pairTokens, sectionFilter, selectorTokens]);
  const filteredTokens = useMemo(() => filterTokens(sectionTokens, query), [query, sectionTokens]);
  const commonTokens = useMemo(
    () => getPopularTokens(selectorTokens, props.chainId).filter((token) => (
      props.chainId !== 56 || !isBscUnifiedHotToken(token.address)
    )),
    [props.chainId, selectorTokens],
  );
  const quickTokens = quickFilter === 'hot' && hotTokens.length ? hotTokens : commonTokens;
  const sortedTokens = useMemo(() => {
    const sectionSorted = sectionFilter === 'pair'
      ? filteredTokens
      : sortTokensForSelector(filteredTokens, balanceSnapshot.balances);
    return pinSelectedToken(sectionSorted, props.selectedToken);
  }, [balanceSnapshot.balances, filteredTokens, props.selectedToken, sectionFilter]);
  const exactAddressExists = useMemo(
    () => selectorTokens.some((token) => token.address.toLowerCase() === normalizedQuery.toLowerCase()),
    [selectorTokens, normalizedQuery],
  );
  const invalidImportChecksum = !exactAddressExists && hasInvalidMixedCaseChecksum(normalizedQuery);
  const importAddress = !exactAddressExists && !invalidImportChecksum && isHexAddress(normalizedQuery)
    ? getAddress(normalizedQuery)
    : undefined;
  const canPreviewImport = sectionFilter !== 'pair' && Boolean(importAddress);
  const shouldShowNoResults = sortedTokens.length === 0 && !canPreviewImport && !invalidImportChecksum;

  useEffect(() => {
    const opened = props.open && !wasOpenRef.current;
    wasOpenRef.current = props.open;
    if (!props.open) return;
    if (opened) {
      sectionSelectionTouchedRef.current = false;
      setQuery('');
      setSectionFilter(hasPairSection ? 'pair' : 'all');
      setQuickFilter('common');
      setImportSaving(false);
      setImportSaveError('');
      return;
    }
    if (!hasPairSection) {
      setSectionFilter((current) => current === 'pair' ? 'all' : current);
    } else if (!sectionSelectionTouchedRef.current) {
      setSectionFilter('pair');
    }
  }, [hasPairSection, props.open]);

  useEffect(() => subscribeTokenBalanceCache(() => setBalanceRevision((value) => value + 1)), []);

  useEffect(() => {
    if (!props.open || !canPreviewImport || !importAddress) {
      setImportPreview({ status: 'idle' });
      return;
    }
    let ignore = false;
    setImportPreview({ status: 'loading' });
    const timeout = window.setTimeout(async () => {
      try {
        const result = props.resolveImportProbe
          ? await props.resolveImportProbe(props.chainId, importAddress, {
              knownTokens: selectorTokens,
              owner: props.walletAccount,
            })
          : props.resolveImportToken
            ? {
                token: await props.resolveImportToken(props.chainId, importAddress, {
                  knownTokens: selectorTokens,
                }),
                probedAt: Date.now(),
              }
            : await probeCustomTokenImport(props.chainId, importAddress, {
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
    importAddress,
    props.chainId,
    props.open,
    props.resolveImportProbe,
    props.resolveImportToken,
    props.walletAccount,
    selectorTokens,
  ]);

  const selectImportedToken = async (result: CustomTokenImportProbeResult) => {
    if (importSaving) return;
    const token = withChecksumAddress(result.token);
    const balance = props.walletAccount
      ? (balanceSnapshot.balances[tokenKey(token)] ?? result.balance)?.formatted
      : undefined;
    setImportSaving(true);
    setImportSaveError('');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    try {
      const saved = await props.onImportToken(token);
      if (saved && !saved.ok) {
        setImportSaveError(saved.reason === 'quota'
          ? t('Browser storage is full. Clear some site data and try again.')
          : t('Unable to save this token. Try again.'));
        return;
      }
      props.onSelect({ ...token, imported: true, importedAt: Date.now() }, balance);
    } catch {
      setImportSaveError(t('Unable to save this token. Try again.'));
    } finally {
      setImportSaving(false);
    }
  };

  const toTokenView = (
    token: Token,
    options: { common?: boolean; forceDefault?: boolean; balance?: CustomTokenImportProbeResult['balance'] } = {},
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
      internalListing: token.internalListing,
      selected,
      avatar: <TokenAvatar
        token={token}
        size={options.common ? 'sm' : 'md'}
        showChainBadge={!options.common}
        forceDefault={options.forceDefault}
      />,
      addressLine: <TokenAddressLine address={token.address} nativeLabel={nativeLabel} />,
      balance: props.walletAccount ? balanceText : undefined,
      balanceLoading: props.walletAccount ? showBalanceLoading : false,
      onSelect: () => props.onSelect(token, balance?.formatted),
    };
  };

  const importPreviewView = (): TokenImportPreviewView => {
    if (invalidImportChecksum) {
      return { status: 'error', message: t('Address checksum is invalid.') };
    }
    if (!canPreviewImport || importPreview.status === 'idle') return { status: 'hidden' };
    if (importPreview.status === 'loading') return { status: 'loading' };
    if (importPreview.status === 'error') return { status: 'error' };
    return {
      status: 'resolved',
      token: toTokenView(importPreview.result.token, { balance: importPreview.result.balance }),
      saving: importSaving,
      errorMessage: importSaveError,
      onImport: () => void selectImportedToken(importPreview.result),
    };
  };

  return (
    <TokenSelectorDialogView
      open={props.open}
      embedded={props.embedded}
      title={props.title}
      query={query}
      searchRef={searchRef}
      commonTokens={quickTokens.map((token) => toTokenView(token, {
        common: true,
        forceDefault: shouldUseDefaultBscUnifiedHotTokenAvatar(token.address),
      }))}
      quickTabs={hotTokens.length ? {
        activeId: quickFilter,
        items: [
          { id: 'common', label: t('Common Tokens') },
          { id: 'hot', label: t('Hot Tokens') },
        ],
        onSelect: (id) => setQuickFilter(id === 'hot' ? 'hot' : 'common'),
      } : undefined}
      tokens={sortedTokens.map((token) => toTokenView(token))}
      importPreview={importPreviewView()}
      sectionTabs={{
        activeId: sectionFilter,
        items: [
          { id: 'all', label: t('All Tokens') },
          { id: 'custom', label: t('Custom') },
          ...(hasPairSection ? [{ id: 'pair', label: t('Pair') }] : []),
        ],
        onSelect: (id) => {
          sectionSelectionTouchedRef.current = true;
          setSectionFilter(
            id === 'pair' && hasPairSection
              ? 'pair'
              : id === 'custom'
                ? 'custom'
                : 'all',
          );
        },
      }}
      noResults={shouldShowNoResults}
      noResultsMessage={!normalizedQuery && sectionFilter === 'custom' ? t('No custom tokens yet') : undefined}
      onQuery={(value) => {
        if (value.trim() && sectionFilter === 'pair') {
          sectionSelectionTouchedRef.current = true;
          setSectionFilter('all');
        }
        setQuery(value);
        setImportSaveError('');
      }}
      onClose={props.onClose}
      onManage={props.onManage}
    />
  );
}
