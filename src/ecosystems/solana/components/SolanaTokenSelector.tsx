import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import {
  TokenSelectorDialogView,
  type TokenImportPreviewView,
  type TokenSelectorTokenRowView,
} from '../../../shared/components/swap';
import { formatBalanceAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { getSolanaTokenIdentityKey, isSolanaPublicKey } from '../domains/address';
import {
  getSolanaCommonTokens,
  getSolanaTokenList,
} from '../domains/token-list';
import { fetchSolanaTokenMetadata, validateSolanaTokenImport } from '../domains/token-import';
import { resolveSolanaTokenSelection } from '../domains/token-selector-model';
import type { SolanaTokenBalanceInfo } from '../domains/token-selection';
import type { SolanaToken } from '../domains/types';
import { solanaAddressLine, SolanaTokenAvatar } from './solana-ui-adapters';
import type { StorageWriteResult } from '../../../shared/storage/local-storage-cache-recovery';

interface SolanaTokenSelectorProps {
  open: boolean;
  embedded?: boolean;
  title: string;
  selectedToken?: SolanaToken;
  importedTokens: SolanaToken[];
  listedTokens?: SolanaToken[];
  resolvedTokens?: SolanaToken[];
  balances?: Record<string, SolanaTokenBalanceInfo>;
  onClose: () => void;
  onSelect: (token: SolanaToken) => void;
  onImportToken: (token: SolanaToken) => StorageWriteResult | void | Promise<StorageWriteResult | void>;
  onManage: () => void;
}

type ImportPreview =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'resolved'; token: SolanaToken }
  | { status: 'error' };

function tokenKey(token: SolanaToken): string {
  return getSolanaTokenIdentityKey(token.mint);
}

export function SolanaTokenSelector(props: SolanaTokenSelectorProps) {
  const [query, setQuery] = useState('');
  const [importPreview, setImportPreview] = useState<ImportPreview>({ status: 'idle' });
  const [importSaving, setImportSaving] = useState(false);
  const [importSaveError, setImportSaveError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const normalizedQuery = query.trim();
  const selectorTokens = useMemo(
    () => getSolanaTokenList(props.importedTokens, props.resolvedTokens ?? [], props.listedTokens ?? []),
    [props.importedTokens, props.listedTokens, props.resolvedTokens],
  );
  const commonTokens = useMemo(() => getSolanaCommonTokens(), []);
  const visibleTokens = useMemo(
    () => resolveSolanaTokenSelection(query, {
      tokens: selectorTokens,
      selectedToken: props.selectedToken,
      balances: props.balances,
    }),
    [query, selectorTokens, props.selectedToken, props.balances],
  );
  const exactMintExists = selectorTokens.some((token) => tokenKey(token) === normalizedQuery);
  const canPreviewImport = isSolanaPublicKey(normalizedQuery) && !exactMintExists;

  useEffect(() => {
    if (!props.open) return;
    setQuery('');
    setImportSaving(false);
    setImportSaveError('');
  }, [props.open]);

  useEffect(() => {
    if (!props.open || !canPreviewImport) {
      setImportPreview({ status: 'idle' });
      return;
    }
    let ignore = false;
    setImportPreview({ status: 'loading' });
    const timeout = window.setTimeout(async () => {
      try {
        const mint = validateSolanaTokenImport(normalizedQuery);
        const token = await fetchSolanaTokenMetadata(mint);
        if (!ignore) setImportPreview({ status: 'resolved', token });
      } catch {
        if (!ignore) setImportPreview({ status: 'error' });
      }
    }, 300);
    return () => {
      ignore = true;
      window.clearTimeout(timeout);
    };
  }, [canPreviewImport, normalizedQuery, props.open]);

  const toTokenView = (token: SolanaToken, options: { common?: boolean } = {}): TokenSelectorTokenRowView => {
    const balance = props.balances?.[tokenKey(token)];
    const selected = Boolean(props.selectedToken && tokenKey(props.selectedToken) === tokenKey(token));
    return {
      id: tokenKey(token),
      symbol: token.symbol,
      imported: token.imported,
      selected,
      avatar: <SolanaTokenAvatar token={token} size={options.common ? 'sm' : 'md'} />,
      addressLine: solanaAddressLine(token),
      balance: balance ? (formatBalanceAmount(balance.formatted) ?? balance.formatted) : undefined,
      onSelect: () => props.onSelect(token),
    };
  };

  const importPreviewView = (): TokenImportPreviewView => {
    if (!canPreviewImport || importPreview.status === 'idle') return { status: 'hidden' };
    if (importPreview.status === 'loading') return { status: 'loading' };
    if (importPreview.status === 'error') return { status: 'error' };
    const selectImportedToken = async () => {
      if (importSaving) return;
      const imported = { ...importPreview.token, imported: true, importedAt: Date.now() };
      setImportSaving(true);
      setImportSaveError('');
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      try {
        const saved = await props.onImportToken(imported);
        if (saved && !saved.ok) {
          setImportSaveError(saved.reason === 'quota'
            ? t('Browser storage is full. Clear some site data and try again.')
            : t('Unable to save this token. Try again.'));
          return;
        }
        props.onSelect(imported);
      } catch {
        setImportSaveError(t('Unable to save this token. Try again.'));
      } finally {
        setImportSaving(false);
      }
    };
    return {
      status: 'resolved',
      token: toTokenView(importPreview.token),
      saving: importSaving,
      errorMessage: importSaveError,
      onImport: () => void selectImportedToken(),
    };
  };

  return (
    <TokenSelectorDialogView
      open={props.open}
      embedded={props.embedded}
      title={props.title}
      query={query}
      searchRef={searchRef}
      commonTokens={commonTokens.map((token) => toTokenView(token, { common: true }))}
      tokens={visibleTokens.map((token) => toTokenView(token))}
      importPreview={importPreviewView()}
      noResults={visibleTokens.length === 0 && !canPreviewImport}
      onQuery={(value) => {
        setQuery(value);
        setImportSaveError('');
      }}
      onClose={props.onClose}
      onManage={props.onManage}
    />
  );
}
