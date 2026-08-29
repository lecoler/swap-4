import { formatUnits } from 'viem';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BaseDialog } from '../../../../shared/components/BaseDialog';
import { BrandLoader } from '../../../../shared/components/BrandLoader';
import { Button } from '../../../../shared/components/Button';
import { CopyIconButton } from '../../../../shared/components/CopyIconButton';
import { ExplorerIcon } from '../../../../shared/components/ExplorerIcon';
import { LoadingInline } from '../../../../shared/components/LoadingInline';
import { t } from '../../../../shared/i18n';
import '../../../../styles/dialog-extras.css';
import { TokenAvatar } from '../../components/TokenAvatar';
import { getChain } from '../../config/chains';
import type { TradeRecord } from '../../domains/history/trade-history';
import type { Token } from '../../domains/routefi/types';
import type { ApprovalSpenderDescriptor } from '../../domains/wallet/approval-spender-registry';
import type { GasSpeedOverrides } from '../../domains/wallet/gas-overrides';
import type { WalletState } from '../../domains/wallet/wallet-types';
import { formatCompactDecimalAmount } from './approval-management-format';
import {
  approvalSpenderLabel,
  filterApprovalRecords,
  mergeApprovalRecords,
  type ApprovalDisplayRecord,
  type ApprovalRiskFilter,
  type ApprovalRiskReason,
  type ApprovalScopeFilter,
  type ExternalApprovalCandidate,
  type ExternalApprovalVerification,
} from './approval-management-model';
import type { ApprovalScanResult } from './approval-management-runtime';

interface ApprovalManagementDialogProps {
  open: boolean;
  chainId: number;
  wallet: WalletState;
  gasOverrides?: GasSpeedOverrides;
  onClose: () => void;
  onBack?: () => void;
  onTradeRecorded?: (record: TradeRecord) => void;
}

type LoadStatus = 'loading' | 'ready' | 'failed';
type ExternalLoadStatus = LoadStatus | 'unsupported';

const PAGE_SIZE = 10;
const APPROVAL_CONFIRMATION_MOBILE_HEIGHT = 460;

function shortAddress(address: string): string {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

function formatAllowance(record: ApprovalDisplayRecord): string {
  return record.allowance === undefined
    ? '--'
    : formatCompactDecimalAmount(formatUnits(record.allowance, record.token.decimals));
}

function isUnlimited(allowance: bigint | undefined): boolean {
  return allowance !== undefined && allowance >= ((1n << 256n) - 1n) / 2n;
}

function spenderLabel(spender: ApprovalSpenderDescriptor): string {
  const label = approvalSpenderLabel(spender);
  return label === 'Unknown' ? t('Unknown') : label;
}

function riskLabel(risk: ApprovalDisplayRecord['risk']): string {
  if (risk === 'risky') return t('Risky');
  if (risk === 'clear') return t('Safe');
  return t('Unknown');
}

function riskFilterLabel(risk: ApprovalRiskFilter): string {
  return risk === 'all' ? t('All') : riskLabel(risk);
}

function localizedGoPlusRiskDetail(detail: string | undefined): string {
  switch (detail?.trim().toLowerCase()) {
    case 'honeypot_related_address':
      return t('Honeypot-related address');
    case 'phishing_activities':
      return t('Phishing-related activity');
    case 'blacklist_doubt':
      return t('Suspected blacklist involvement');
    default:
      return detail ?? t('Unknown');
  }
}

function riskReasonLabel(reason: ApprovalRiskReason): string {
  switch (reason.kind) {
    case 'token-malicious-address':
      return t('Token address was flagged as malicious.');
    case 'spender-doubt-list':
      return t('Spender address was flagged as suspicious.');
    case 'token-malicious-behavior':
      return t('Token risk: {{reason}}', {
        reason: localizedGoPlusRiskDetail(reason.detail),
      });
    case 'spender-malicious-behavior':
      return t('Spender risk: {{reason}}', {
        reason: localizedGoPlusRiskDetail(reason.detail),
      });
  }
}

function ApprovalRiskReasons({ record }: { record: ApprovalDisplayRecord }) {
  if (record.risk !== 'risky') return null;
  const reasons = record.riskReasons?.length
    ? record.riskReasons.map(riskReasonLabel)
    : [t('The risk provider marked this approval as risky but did not provide a specific reason.')];
  return (
    <div class="approval-management-risk-reasons">
      <strong>{t('Risk reasons')}</strong>
      <ul>
        {reasons.map((reason) => <li key={reason}>{reason}</li>)}
      </ul>
    </div>
  );
}

const EMPTY_RESULT: ApprovalScanResult = {
  records: [],
  failedCount: 0,
  totalCount: 0,
  invalidSpenderCount: 0,
  spenderValidationFailedCount: 0,
};

export function ApprovalManagementDialog(props: ApprovalManagementDialogProps) {
  const chain = getChain(props.chainId);
  const explorerBaseUrl = chain.blockExplorerUrl?.replace(/\/$/, '');
  const [result, setResult] = useState<ApprovalScanResult>(EMPTY_RESULT);
  const [registry, setRegistry] = useState<{
    tokens: Token[];
    spenders: ApprovalSpenderDescriptor[];
  }>();
  const [builtinStatus, setBuiltinStatus] = useState<LoadStatus>('loading');
  const [externalStatus, setExternalStatus] = useState<ExternalLoadStatus>('loading');
  const [externalCandidates, setExternalCandidates] = useState<ExternalApprovalCandidate[]>([]);
  const [externalVerifications, setExternalVerifications] = useState<Map<string, ExternalApprovalVerification>>(
    new Map(),
  );
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ApprovalScopeFilter>('all');
  const [risk, setRisk] = useState<ApprovalRiskFilter>('all');
  const [page, setPage] = useState(1);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [confirmRecord, setConfirmRecord] = useState<ApprovalDisplayRecord>();
  const [revokeLoading, setRevokeLoading] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState('');
  const requestIdRef = useRef(0);
  const forceExternalRefreshRef = useRef(false);

  useEffect(() => {
    if (!props.open) return;
    const requestId = ++requestIdRef.current;
    const forceExternalRefresh = forceExternalRefreshRef.current;
    forceExternalRefreshRef.current = false;
    let active = true;
    const isActive = () => active && requestIdRef.current === requestId;
    const controller = new AbortController();
    setBuiltinStatus('loading');
    setExternalStatus('loading');
    setExternalCandidates([]);
    setExternalVerifications(new Map());
    setResult(EMPTY_RESULT);
    setRegistry(undefined);
    setProgress({ completed: 0, total: 0 });

    void import('./approval-management-runtime').then(async (runtime) => {
      const loaded = await runtime.loadApprovalManagementRegistry(props.chainId);
      if (!isActive()) return;
      const cachedTokens = await runtime.loadApprovalManagementCachedTokens(props.chainId).catch(() => []);
      if (!isActive()) return;
      let currentTokens = cachedTokens.length
        ? runtime.mergeApprovalTokens(loaded.tokens, cachedTokens).tokens
        : loaded.tokens;
      setRegistry({ ...loaded, tokens: currentTokens });
      const initial = await runtime.scanApprovalAllowances({
        chainId: props.chainId,
        account: props.wallet.account,
        tokens: currentTokens,
        spenders: loaded.spenders,
        isActive,
        onProgress: (completed, total) => {
          if (isActive()) setProgress({ completed, total });
        },
        onPartialResult: (partial) => {
          if (isActive() && partial.records.length >= PAGE_SIZE) setResult(partial);
        },
      });
      if (!isActive()) return;
      setResult(initial);
      setBuiltinStatus('ready');

      try {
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
        await applyTokenRevision(await runtime.refreshApprovalManagementTokens(
          props.chainId,
          controller.signal,
        ));
      } catch {
        // Common/custom/cached token coverage remains usable when remote token refresh fails.
      }
    }).catch(() => {
      if (isActive()) setBuiltinStatus('failed');
    });

    void import('./approval-external-runtime').then((runtime) => runtime.loadExternalApprovalDiscovery({
      chainId: props.chainId,
      account: props.wallet.account,
      signal: controller.signal,
      force: forceExternalRefresh,
      onStaleCache: (data) => {
        if (!isActive()) return;
        setExternalCandidates(data.candidates);
        setExternalStatus('ready');
      },
    })).then((loaded) => {
      if (!isActive()) return;
      if (!loaded) {
        setExternalStatus('unsupported');
        return;
      }
      setExternalCandidates(loaded.data.candidates);
      setExternalStatus('ready');
    }).catch(() => {
      if (isActive() && !controller.signal.aborted) setExternalStatus('failed');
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

  const records = useMemo(() => mergeApprovalRecords(
    result.records,
    externalCandidates,
    externalVerifications,
  ), [externalCandidates, externalVerifications, result.records]);
  const filtered = useMemo(() => filterApprovalRecords(records, {
    query,
    scope,
    risk,
  }), [query, records, risk, scope]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const pendingVisible = visible.filter((record): record is ApprovalDisplayRecord & { source: 'external' } => (
    record.verificationStatus === 'pending' && record.source === 'external'
  ));
  const pendingVerificationKey = pendingVisible.map((record) => record.key).join('|');

  useEffect(() => setPage(1), [query, risk, scope]);
  useEffect(() => {
    if (externalStatus !== 'ready' && risk !== 'all') setRisk('all');
  }, [externalStatus, risk]);

  useEffect(() => {
    if (!props.open || !pendingVisible.length) return;
    const requestId = requestIdRef.current;
    let active = true;
    const isActive = () => active && requestIdRef.current === requestId;
    void import('./approval-management-runtime').then((runtime) => (
      runtime.verifyExternalApprovalCandidates({
        chainId: props.chainId,
        account: props.wallet.account,
        candidates: pendingVisible,
        isActive,
      })
    )).then((verified) => {
      if (!isActive()) return;
      setExternalVerifications((current) => new Map([...current, ...verified]));
    }).catch(() => {
      if (!isActive()) return;
      setExternalVerifications((current) => {
        const next = new Map(current);
        pendingVisible.forEach((record) => next.set(record.key, { status: 'failed' }));
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [pendingVerificationKey, props.chainId, props.open, props.wallet.account]);

  const confirmRevoke = async () => {
    if (confirmRecord?.allowance === undefined) return;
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
        registry: registry?.spenders ?? [],
        allowUnregisteredSpender: confirmRecord.source === 'external',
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
        setExternalVerifications((current) => new Map([...current, [confirmRecord.key, { status: 'zero' }]]));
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
        setExternalVerifications((current) => new Map([
          ...current,
          [confirmRecord.key, { status: 'ready', allowance: outcome.allowance }],
        ]));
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

  if (confirmRecord?.allowance !== undefined) {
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
            <div><dt>{t('Network')}</dt><dd>{chain.name}</dd></div>
            <div><dt>{t('Wallet')}</dt><dd title={props.wallet.account}>{shortAddress(props.wallet.account)}</dd></div>
            <div><dt>{t('Token')}</dt><dd>{confirmRecord.token.symbol} · {shortAddress(confirmRecord.token.address)}</dd></div>
            <div><dt>{t('Spender')}</dt><dd>{spenderLabel(confirmRecord.spender)}</dd></div>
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

  const totalFailure = builtinStatus === 'failed'
    && (externalStatus === 'failed' || externalStatus === 'unsupported');
  const loading = !records.length && (
    builtinStatus === 'loading'
    || (builtinStatus === 'failed' && externalStatus === 'loading')
  );
  const refreshing = builtinStatus === 'loading' || externalStatus === 'loading';
  const providerAvailable = externalStatus === 'ready';
  const refreshApprovals = () => {
    forceExternalRefreshRef.current = true;
    setRefreshRevision((value) => value + 1);
  };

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
        <div class="approval-management-filters">
          <div class="approval-management-filter-row">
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
            <button
              class={`approval-management-refresh icon-button${refreshing ? ' is-loading' : ''}`}
              type="button"
              disabled={refreshing}
              aria-label={refreshing ? t('Refreshing approval data') : t('Refresh approval data')}
              onClick={refreshApprovals}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                <path d="M20 4v7h-7" />
              </svg>
            </button>
          </div>
          {providerAvailable ? (
            <div
              class="token-section-tabs approval-management-risk-tabs"
              role="tablist"
              aria-label={t('Risk filter')}
            >
              {(['all', 'risky', 'clear', 'unknown'] as const).map((value) => (
                <button
                  key={value}
                  class="token-section-tab"
                  type="button"
                  role="tab"
                  aria-selected={risk === value}
                  onClick={() => setRisk(value)}
                >
                  {riskFilterLabel(value)}
                </button>
              ))}
            </div>
          ) : null}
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
          {progress.total ? <span aria-hidden="true">{progress.completed}/{progress.total}</span> : null}
        </div>
      ) : null}
      {totalFailure ? (
        <div class="approval-management-empty" role="alert">
          <p>{t('Data could not be loaded. Please try again later.')}</p>
        </div>
      ) : null}
      {!loading && !totalFailure && !filtered.length ? (
        <div class="approval-management-empty"><p>{t('No active approvals found.')}</p></div>
      ) : null}
      <div class="approval-management-list">
        {visible.map((record) => (
          <article class="approval-management-record" key={record.key}>
            <span class={`approval-management-risk approval-management-risk-badge ${record.risk}`}>
              {riskLabel(record.risk)}
            </span>
            <div class="approval-management-record-main">
              <div class="approval-management-token">
                <TokenAvatar token={record.token} showChainBadge={false} />
                <div class="approval-management-token-copy">
                  <strong>{record.token.symbol}</strong>
                  <div class="approval-management-token-address">
                    <span title={record.token.address}>{shortAddress(record.token.address)}</span>
                    <CopyIconButton value={record.token.address} ariaLabel={t('Copy contract address')} />
                  </div>
                </div>
              </div>
            </div>
            <div class="approval-management-record-side">
              <div class="approval-management-spender" title={record.spender.address}>
                <span class="approval-management-spender-label">{spenderLabel(record.spender)}</span>
                <span class="approval-management-spender-address">{shortAddress(record.spender.address)}</span>
                {record.risk === 'risky' && explorerBaseUrl ? (
                  <a
                    class="approval-management-explorer-link"
                    href={`${explorerBaseUrl}/address/${record.spender.address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('View address on block explorer')}
                  >
                    {chain.blockExplorerIconSrc ? (
                      <img class="explorer-link-icon" src={chain.blockExplorerIconSrc} alt="" />
                    ) : <ExplorerIcon />}
                  </a>
                ) : null}
              </div>
              <div class="approval-management-amount">
                {record.verificationStatus === 'pending'
                  ? <LoadingInline label={t('Checking approval')} />
                  : (
                    <span
                      class={isUnlimited(record.allowance) ? 'unlimited' : ''}
                      title={isUnlimited(record.allowance) ? t('Unlimited') : formatAllowance(record)}
                    >
                      {isUnlimited(record.allowance) ? t('Unlimited') : formatAllowance(record)}
                    </span>
                  )}
                <Button
                  size="sm"
                  variant="danger"
                  disabled={revokeLoading || record.verificationStatus !== 'ready' || record.allowance === undefined}
                  onClick={() => {
                    setRevokeMessage('');
                    setConfirmRecord(record);
                  }}
                >
                  {t('Revoke approval')}
                </Button>
              </div>
            </div>
            <ApprovalRiskReasons record={record} />
          </article>
        ))}
      </div>
      {providerAvailable || filtered.length > PAGE_SIZE ? (
        <div class={`approval-management-footer${providerAvailable ? '' : ' pagination-only'}`}>
          {providerAvailable ? (
            <a
              class="approval-management-provider"
              href="https://console.gopluslabs.io/approval-security-detection"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('Open GoPlus approval security')}
            >
              <img src="/assets/risk/goplus.png" alt="" />
              <span>{t('Security data provided by GoPlus')}</span>
              <span aria-hidden="true">↗</span>
            </a>
          ) : null}
          {filtered.length > PAGE_SIZE ? (
            <nav class="approval-management-pagination" aria-label={t('Approval pagination')}>
              <Button size="sm" disabled={currentPage <= 1} onClick={() => setPage((value) => value - 1)}>{t('Previous')}</Button>
              <span>{currentPage} / {pageCount}</span>
              <Button size="sm" disabled={currentPage >= pageCount} onClick={() => setPage((value) => value + 1)}>{t('Next')}</Button>
            </nav>
          ) : null}
        </div>
      ) : null}
    </BaseDialog>
  );
}
