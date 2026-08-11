import { formatUnits } from 'viem';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import { BaseDialog } from '../../../../../shared/components/BaseDialog';
import { BrandLoader } from '../../../../../shared/components/BrandLoader';
import { Button } from '../../../../../shared/components/Button';
import '../../../../../styles/dialog-extras.css';
import { TokenAvatar } from '../../../components/TokenAvatar';
import { getChain } from '../../../config/chains';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { Token } from '../../../domains/routefi/types';
import type { ApprovalSpenderDescriptor } from '../../../domains/wallet/approval-spender-registry';
import type { GasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type {
  ApprovalAllowanceRecord,
  ApprovalScanResult,
} from './approval-management-runtime';
import { formatCompactDecimalAmount } from './approval-management-format';

interface ApprovalManagementDialogProps {
  open: boolean;
  chainId: number;
  wallet: WalletState;
  gasOverrides?: GasSpeedOverrides;
  onClose: () => void;
  onBack?: () => void;
  onTradeRecorded?: (record: TradeRecord) => void;
}

const PAGE_SIZE = 20;
const APPROVAL_CONFIRMATION_MOBILE_HEIGHT = 460;

function shortAddress(address: string): string {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

function formatAllowance(record: ApprovalAllowanceRecord): string {
  return formatCompactDecimalAmount(formatUnits(record.allowance, record.token.decimals));
}

function isUnlimited(allowance: bigint): boolean {
  return allowance >= ((1n << 256n) - 1n) / 2n;
}

const EMPTY_RESULT: ApprovalScanResult = {
  records: [],
  failedCount: 0,
  totalCount: 0,
  invalidSpenderCount: 0,
  spenderValidationFailedCount: 0,
};

export function ApprovalManagementDialog(props: ApprovalManagementDialogProps) {
  const [result, setResult] = useState<ApprovalScanResult>(EMPTY_RESULT);
  const [registry, setRegistry] = useState<{
    tokens: Token[];
    spenders: ApprovalSpenderDescriptor[];
  }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'swap' | 'liquidity'>('all');
  const [page, setPage] = useState(1);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [confirmRecord, setConfirmRecord] = useState<ApprovalAllowanceRecord>();
  const [revokeLoading, setRevokeLoading] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState('');
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!props.open) return;
    const requestId = ++requestIdRef.current;
    let active = true;
    const isActive = () => active && requestIdRef.current === requestId;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setResult(EMPTY_RESULT);
    setProgress({ completed: 0, total: 0 });
    void import('./approval-management-runtime').then(async (runtime) => {
      const loaded = await runtime.loadApprovalManagementRegistry(props.chainId);
      if (!isActive()) return;
      setRegistry(loaded);
      const initial = await runtime.scanApprovalAllowances({
        chainId: props.chainId,
        account: props.wallet.account,
        tokens: loaded.tokens,
        spenders: loaded.spenders,
        isActive,
        onProgress: (completed, total) => {
          if (isActive()) setProgress({ completed, total });
        },
      });
      if (!isActive()) return;
      setResult(initial);
      setLoading(false);

      try {
        let currentTokens = loaded.tokens;
        const applyTokenRevision = async (nextTokens: Token[]) => {
          const reconciled = runtime.mergeApprovalTokens(currentTokens, nextTokens);
          currentTokens = reconciled.tokens;
          const validKeys = new Set(reconciled.tokens.map((token) => (
            `${token.chainId}:${token.address.toLowerCase()}`
          )));
          const tokenByKey = new Map(reconciled.tokens.map((token) => [
            `${token.chainId}:${token.address.toLowerCase()}`,
            token,
          ]));
          setRegistry({ ...loaded, tokens: reconciled.tokens });
          setResult((current) => ({
            ...current,
            records: current.records.flatMap((record) => {
              const key = `${record.token.chainId}:${record.token.address.toLowerCase()}`;
              if (!validKeys.has(key)) return [];
              return [{ ...record, token: tokenByKey.get(key) ?? record.token }];
            }),
          }));
          if (!reconciled.added.length) return;
          const incremental = await runtime.scanApprovalAllowances({
            chainId: props.chainId,
            account: props.wallet.account,
            tokens: reconciled.added,
            spenders: loaded.spenders,
            isActive,
          });
          if (!isActive()) return;
          setResult((current) => ({
            records: [...current.records, ...incremental.records],
            failedCount: current.failedCount + incremental.failedCount,
            totalCount: current.totalCount + incremental.totalCount,
            invalidSpenderCount: Math.max(current.invalidSpenderCount, incremental.invalidSpenderCount),
            spenderValidationFailedCount: Math.max(
              current.spenderValidationFailedCount,
              incremental.spenderValidationFailedCount,
            ),
          }));
        };
        await applyTokenRevision(await runtime.loadApprovalManagementCachedTokens(props.chainId));
        if (!isActive()) return;
        await applyTokenRevision(await runtime.refreshApprovalManagementTokens(
          props.chainId,
          controller.signal,
        ));
      } catch {
        // Token selector semantics: keep common/custom/cached registry when remote refresh fails.
      }
    }).catch(() => {
      if (!isActive()) return;
      setLoading(false);
      setError(t('Failed to load approvals. Please retry.'));
    });
    void import('./approval-revoke-runtime')
      .then((runtime) => runtime.restorePendingApprovalRevocations({
        wallet: props.wallet,
        onSettled: () => {
          if (isActive()) setRefreshRevision((value) => value + 1);
        },
      }))
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [props.chainId, props.open, props.wallet.account, refreshRevision]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return result.records.filter((record) => {
      const matchesScope = scope === 'all'
        || record.spender.roles.some((role) => role.scope === scope);
      if (!matchesScope) return false;
      if (!normalized) return true;
      return [
        record.token.symbol,
        record.token.name,
        record.token.address,
        record.spender.address,
        ...record.spender.roles.map((role) => role.label),
      ].some((value) => value?.toLowerCase().includes(normalized));
    });
  }, [query, result.records, scope]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((Math.min(page, pageCount) - 1) * PAGE_SIZE, Math.min(page, pageCount) * PAGE_SIZE);

  useEffect(() => setPage(1), [query, scope]);

  const confirmRevoke = async () => {
    if (!confirmRecord || !registry) return;
    setRevokeLoading(true);
    setRevokeMessage('');
    try {
      const runtime = await import('./approval-revoke-runtime');
      const outcome = await runtime.revokeApproval({
        wallet: props.wallet,
        chainId: props.chainId,
        token: confirmRecord.token.address,
        spender: confirmRecord.spender.address,
        expectedAllowance: confirmRecord.allowance,
        registry: registry.spenders,
        gasOverrides: props.gasOverrides,
        onTradeRecorded: props.onTradeRecorded,
      });
      if (outcome.status === 'changed') {
        setConfirmRecord({ ...confirmRecord, allowance: outcome.allowance });
        setRevokeMessage(t('Allowance changed. Review the new amount and confirm again.'));
        return;
      }
      if (outcome.status === 'already-revoked' || (outcome.status === 'confirmed' && outcome.allowance === 0n)) {
        setResult((current) => ({
          ...current,
          records: current.records.filter((record) => record.key !== confirmRecord.key),
        }));
        setConfirmRecord(undefined);
        return;
      }
      if (outcome.status === 'confirmed') {
        setResult((current) => ({
          ...current,
          records: current.records.map((record) => (
            record.key === confirmRecord.key ? { ...record, allowance: outcome.allowance } : record
          )),
        }));
        setRevokeMessage(t('The revoke transaction was confirmed, but the on-chain allowance is still non-zero.'));
        return;
      }
      setRevokeMessage(outcome.status === 'reverted'
        ? t('The revoke transaction reverted.')
        : t('The revoke transaction was submitted. Its final status is pending.'));
    } catch {
      setRevokeMessage(t('Failed to revoke approval. Please retry.'));
    } finally {
      setRevokeLoading(false);
    }
  };

  if (confirmRecord) {
    return (
      <BaseDialog
        open={props.open}
        title={t('Confirm revoke approval')}
        closeDisabled={revokeLoading}
        mobileHeight={APPROVAL_CONFIRMATION_MOBILE_HEIGHT}
        onClose={() => setConfirmRecord(undefined)}
      >
        <div class="approval-confirmation">
          <dl>
            <div><dt>{t('Network')}</dt><dd>{getChain(props.chainId).name}</dd></div>
            <div><dt>{t('Wallet')}</dt><dd title={props.wallet.account}>{shortAddress(props.wallet.account)}</dd></div>
            <div><dt>{t('Token')}</dt><dd>{confirmRecord.token.symbol} · {shortAddress(confirmRecord.token.address)}</dd></div>
            <div><dt>{t('Spender')}</dt><dd>{confirmRecord.spender.roles.map((role) => role.label).join(', ')}</dd></div>
            <div>
              <dt>{t('Spender address')}</dt>
              <dd title={confirmRecord.spender.address}>{shortAddress(confirmRecord.spender.address)}</dd>
            </div>
            <div>
              <dt>{t('Current allowance')}</dt>
              <dd>{isUnlimited(confirmRecord.allowance) ? t('Unlimited') : formatAllowance(confirmRecord)}</dd>
            </div>
          </dl>
          <p>{t('This opens your wallet to request approval revocation and requires network gas.')}</p>
          {revokeMessage ? <p class="approval-management-warning" role="status">{revokeMessage}</p> : null}
          <div class="approval-management-actions">
            <Button disabled={revokeLoading} onClick={() => setConfirmRecord(undefined)}>{t('Cancel')}</Button>
            <Button variant="danger" loading={revokeLoading} onClick={() => void confirmRevoke()}>
              {t('Confirm revoke')}
            </Button>
          </div>
        </div>
      </BaseDialog>
    );
  }

  return (
    <BaseDialog
      open={props.open}
      title={t('Approval management')}
      panelClassName="approval-management-dialog"
      mobileHeight="tall"
      leadingAction={props.onBack ? (
        <button class="icon-button" type="button" aria-label={t('Back to settings')} onClick={props.onBack}>
          <svg class="back-chevron-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M15 6 9 12l6 6" />
          </svg>
        </button>
      ) : null}
      onClose={props.onClose}
    >
      <div class="approval-management-toolbar">
        <input
          type="search"
          autoComplete="off"
          value={query}
          placeholder={t('Search token or spender')}
          aria-label={t('Search token or spender')}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <div role="group" aria-label={t('Approval scope')}>
          {(['all', 'swap', 'liquidity'] as const).map((value) => (
            <button
              class={`button secondary${scope === value ? ' active' : ''}`}
              type="button"
              aria-pressed={scope === value}
              onClick={() => setScope(value)}
            >
              {value === 'all' ? t('All') : value === 'swap' ? 'Swap' : t('Liquidity')}
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <div class="approval-management-loading">
          <BrandLoader
            size={72}
            ariaLabel={
              progress.total
                ? t('Checking approvals: {{completed}}/{{total}}', progress)
                : t('Loading approvals…')
            }
          />
          {progress.total ? (
            <span aria-hidden="true">{progress.completed}/{progress.total}</span>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <div class="approval-management-empty" role="alert">
          <p>{error}</p>
          <Button onClick={() => setRefreshRevision((value) => value + 1)}>{t('Retry')}</Button>
        </div>
      ) : null}
      {!loading && !error && (result.failedCount || result.spenderValidationFailedCount) ? (
        <div class="approval-management-warning" role="status">
          <span>{t('{{count}} approval checks failed.', {
            count: result.failedCount + result.spenderValidationFailedCount,
          })}</span>
          <Button size="sm" onClick={() => setRefreshRevision((value) => value + 1)}>{t('Retry')}</Button>
        </div>
      ) : null}
      {!loading && !error && !filtered.length ? (
        <div class="approval-management-empty">
          <p>{t('No active approvals found.')}</p>
        </div>
      ) : null}
      <div class="approval-management-list">
        {visible.map((record) => (
          <article class="approval-management-record" key={record.key}>
            <div class="approval-management-record-main">
              <div class="approval-management-token">
                <TokenAvatar token={record.token} showChainBadge={false} />
                <div class="approval-management-token-copy">
                  <strong>{record.token.symbol}</strong>
                  <span title={record.token.address}>{shortAddress(record.token.address)}</span>
                </div>
              </div>
            </div>
            <div class="approval-management-record-side">
              <span class="approval-management-spender" title={record.spender.address}>
                {record.spender.roles.map((role) => role.label).join(', ')}
                （{shortAddress(record.spender.address)}）
              </span>
              <div class="approval-management-amount">
                <span class={isUnlimited(record.allowance) ? 'unlimited' : ''}>
                  {isUnlimited(record.allowance) ? t('Unlimited') : formatAllowance(record)}
                </span>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={revokeLoading}
                  onClick={() => {
                    setRevokeMessage('');
                    setConfirmRecord(record);
                  }}
                >
                  {t('Revoke approval')}
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {filtered.length > PAGE_SIZE ? (
        <nav class="approval-management-pagination" aria-label={t('Approval pagination')}>
          <Button size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>{t('Previous')}</Button>
          <span>{Math.min(page, pageCount)} / {pageCount}</span>
          <Button size="sm" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>{t('Next')}</Button>
        </nav>
      ) : null}
    </BaseDialog>
  );
}
