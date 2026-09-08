import { BaseDialog } from '../../../../shared/components/BaseDialog';
import { BrandLoader } from '../../../../shared/components/BrandLoader';
import { Button } from '../../../../shared/components/Button';
import { t } from '../../../../shared/i18n';
import '../../../../styles/dialog-extras.css';
import { getChain } from '../../config/chains';
import type { ApprovalManagementDialogProps } from './approval-management-view-types';
import { ApprovalRecordList, riskFilterLabel } from './ApprovalRecordList';
import { ApprovalRevokeConfirmation } from './ApprovalRevokeConfirmation';
import { PAGE_SIZE, useApprovalManagement } from './use-approval-management';

export function ApprovalManagementDialog(props: ApprovalManagementDialogProps) {
  const chain = getChain(props.chainId);
  const explorerBaseUrl = chain.blockExplorerUrl?.replace(/\/$/, '');
  const {
    query,
    setQuery,
    scope,
    setScope,
    risk,
    setRisk,
    progress,
    records,
    filtered,
    visible,
    pageCount,
    currentPage,
    setPage,
    builtinStatus,
    externalStatus,
    confirmRecord,
    setConfirmRecord,
    revokeLoading,
    revokeMessage,
    setRevokeMessage,
    confirmRevoke,
    refreshApprovals,
  } = useApprovalManagement(props);

  if (confirmRecord?.allowance !== undefined) {
    return <ApprovalRevokeConfirmation open={props.open} chainName={chain.name} account={props.wallet.account} confirmRecord={confirmRecord} revokeLoading={revokeLoading} revokeMessage={revokeMessage} onCancel={() => setConfirmRecord(undefined)} onConfirm={() => void confirmRevoke()} />;
  }

  const totalFailure = builtinStatus === 'failed'
    && (externalStatus === 'failed' || externalStatus === 'unsupported');
  const loading = !records.length && (
    builtinStatus === 'loading'
    || (builtinStatus === 'failed' && externalStatus === 'loading')
  );
  const refreshing = builtinStatus === 'loading' || externalStatus === 'loading';
  const providerAvailable = externalStatus === 'ready';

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
      <ApprovalRecordList visible={visible} explorerBaseUrl={explorerBaseUrl} chain={chain} revokeLoading={revokeLoading} onRevoke={(record) => {
        setRevokeMessage('');
        setConfirmRecord(record);
      }} />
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
