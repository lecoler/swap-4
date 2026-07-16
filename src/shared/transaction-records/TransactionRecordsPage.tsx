import { useEffect, useState } from 'preact/hooks';
import { Button } from '../components/Button';
import { t } from '../i18n';
import { getDefaultTransactionRecordsClient, TRANSACTION_RECORDS_PAGE_SIZE } from './client';
import {
  formatRecordAmount,
  formatRecordPoints,
  formatRecordRank,
  maxTransactionRecordPage,
  toTransactionRecordRows,
} from './model';
import type {
  TransactionRecordPageResult,
  TransactionRecordStatistics,
  TransactionRecordsClient,
} from './types';
import './transaction-records.css';

export interface TransactionRecordsPageProps {
  chainId: number;
  walletAddress?: string;
  onConnectWallet: () => void;
  client?: TransactionRecordsClient;
}

interface ConnectedTransactionRecordsPageProps {
  chainId: number;
  walletAddress: string;
  client: TransactionRecordsClient;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && error.name === 'AbortError';
}

function StatisticsPanel(props: {
  statistics?: TransactionRecordStatistics;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  if (props.loading) {
    return (
      <div class="transaction-records-overview w-panel" role="status" aria-label={t('Loading statistics')}>
        <div class="transaction-records-metric">
          <span>{t('Accumulated points')}</span>
          <span class="transaction-records-metric-skeleton" aria-hidden="true" />
        </div>
        <div class="transaction-records-metric">
          <span>{t('Current ranking')}</span>
          <span class="transaction-records-metric-skeleton" aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (props.error) {
    return (
      <div class="transaction-records-overview transaction-records-state transaction-records-error w-panel" role="status">
        <p>{t('Failed to load points and ranking.')}</p>
        <Button size="sm" ariaLabel={t('Retry statistics')} onClick={props.onRetry}>
          {t('Retry')}
        </Button>
      </div>
    );
  }

  return (
    <dl class="transaction-records-overview w-panel">
      <div class="transaction-records-metric">
        <dt>{t('Accumulated points')}</dt>
        <dd>{formatRecordPoints(props.statistics?.quantity ?? '')}</dd>
      </div>
      <div class="transaction-records-metric">
        <dt>{t('Current ranking')}</dt>
        <dd>{formatRecordRank(props.statistics?.rank ?? '')}</dd>
      </div>
    </dl>
  );
}

function RecordsPanel(props: {
  result?: TransactionRecordPageResult;
  page: number;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
}) {
  const maxPage = maxTransactionRecordPage(props.result?.total ?? 0);
  const rows = toTransactionRecordRows(props.result?.rows ?? []);

  return (
    <div class="transaction-records-table-panel w-panel">
      {props.loading ? (
        <div
          class="transaction-records-table-skeleton"
          role="status"
          aria-label={t('Loading transaction records')}
        >
          {Array.from({ length: TRANSACTION_RECORDS_PAGE_SIZE }, (_, index) => (
            <div class="transaction-records-skeleton-row" aria-hidden="true" key={index}>
              <span />
              <span />
            </div>
          ))}
        </div>
      ) : props.error ? (
        <div class="transaction-records-state transaction-records-error" role="status">
          <p>{t('Failed to load transaction records.')}</p>
          <Button size="sm" ariaLabel={t('Retry transaction records')} onClick={props.onRetry}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <table class="transaction-records-table" aria-label={t('Transaction records')}>
          <thead>
            <tr>
              <th scope="col">{t('Date Time')}</th>
              <th scope="col">{t('Amount')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr class="transaction-records-empty-row">
                <td colSpan={2}>
                  <div
                    class="transaction-records-state"
                    role="status"
                  >
                    {t('No transaction records')}
                  </div>
                </td>
              </tr>
            ) : rows.map((row) => (
              <tr key={row.id}>
                <td>{row.dateTime}</td>
                <td>
                  <ul class="transaction-records-amount-list" aria-label={t('Amount')}>
                    {row.amounts.map((amount) => {
                      const sign = amount.direction === 'in' ? '+' : '−';
                      return (
                        <li class="transaction-records-amount-item" key={amount.id}>
                          <span class={`transaction-records-amount transaction-records-amount-${amount.direction}`}>
                            {sign}{formatRecordAmount(amount.amount)} {amount.symbol}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <nav class="transaction-records-pagination" aria-label={t('Transaction record pagination')}>
        <Button
          size="sm"
          variant="ghost"
          ariaLabel={t('Previous page')}
          disabled={props.loading || props.page <= 1}
          onClick={props.onPreviousPage}
        >
          ‹
        </Button>
        <span>{t('Page {{page}} of {{maxPage}}', { page: props.page, maxPage })}</span>
        <Button
          size="sm"
          variant="ghost"
          ariaLabel={t('Next page')}
          disabled={props.loading || props.page >= maxPage}
          onClick={props.onNextPage}
        >
          ›
        </Button>
      </nav>
    </div>
  );
}

function ConnectedTransactionRecordsPage(props: ConnectedTransactionRecordsPageProps) {
  const [statistics, setStatistics] = useState<TransactionRecordStatistics>();
  const [statisticsLoading, setStatisticsLoading] = useState(true);
  const [statisticsError, setStatisticsError] = useState(false);
  const [statisticsRetry, setStatisticsRetry] = useState(0);
  const [page, setPage] = useState(1);
  const [pageResult, setPageResult] = useState<TransactionRecordPageResult>();
  const [pageLoading, setPageLoading] = useState(true);
  const [pageError, setPageError] = useState(false);
  const [pageRetry, setPageRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setStatistics(undefined);
    setStatisticsLoading(true);
    setStatisticsError(false);

    void props.client.getStatistics({
      chainId: props.chainId,
      address: props.walletAddress,
      signal: controller.signal,
    }).then((result) => {
      if (active) setStatistics(result);
    }).catch((error: unknown) => {
      if (active && !controller.signal.aborted && !isAbortError(error)) {
        setStatisticsError(true);
      }
    }).finally(() => {
      if (active) setStatisticsLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [props.chainId, props.client, props.walletAddress, statisticsRetry]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let handingOffToClampedPage = false;
    setPageLoading(true);
    setPageError(false);

    void props.client.getPage({
      chainId: props.chainId,
      address: props.walletAddress,
      page,
      signal: controller.signal,
    }).then((result) => {
      if (!active) return;
      const maxPage = maxTransactionRecordPage(result.total);
      if (page > maxPage) {
        handingOffToClampedPage = true;
        setPage(maxPage);
        return;
      }
      setPageResult(result);
    }).catch((error: unknown) => {
      if (active && !controller.signal.aborted && !isAbortError(error)) {
        setPageError(true);
      }
    }).finally(() => {
      if (active && !handingOffToClampedPage) setPageLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [page, pageRetry, props.chainId, props.client, props.walletAddress]);

  const changePage = (nextPage: number) => {
    if (pageLoading || nextPage < 1) return;
    const maxPage = maxTransactionRecordPage(pageResult?.total ?? 0);
    if (nextPage > maxPage) return;
    setPageLoading(true);
    setPage(nextPage);
  };

  return (
    <>
      <StatisticsPanel
        statistics={statistics}
        loading={statisticsLoading}
        error={statisticsError}
        onRetry={() => {
          setStatisticsLoading(true);
          setStatisticsRetry((current) => current + 1);
        }}
      />
      <p class="transaction-records-tip">
        {t("The system updates the previous day's points data at 1:30 AM Beijing Time.")}
      </p>
      <RecordsPanel
        result={pageResult}
        page={page}
        loading={pageLoading}
        error={pageError}
        onRetry={() => {
          setPageLoading(true);
          setPageRetry((current) => current + 1);
        }}
        onPreviousPage={() => changePage(page - 1)}
        onNextPage={() => changePage(page + 1)}
      />
    </>
  );
}

export function TransactionRecordsPage(props: TransactionRecordsPageProps) {
  return (
    <section
      class="transaction-records-page"
      role="region"
      aria-label={t('Transaction records')}
      data-chain-id={props.chainId}
    >
      <h1 class="sr-only">{t('Transaction records')}</h1>
      {!props.walletAddress ? (
        <div class="transaction-records-connect-state w-panel">
          <p>{t('Connect your wallet to view points and transaction records.')}</p>
          <Button variant="primary" ariaLabel={t('Connect Wallet')} onClick={props.onConnectWallet}>
            {t('Connect Wallet')}
          </Button>
        </div>
      ) : (
        <ConnectedTransactionRecordsPage
          key={`${props.chainId}:${props.walletAddress}`}
          chainId={props.chainId}
          walletAddress={props.walletAddress}
          client={props.client ?? getDefaultTransactionRecordsClient()}
        />
      )}
    </section>
  );
}
