import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Ref } from 'preact';
import { t, type Locale } from '../i18n';
import type { ActiveStaticTokenRankingItem } from '../static-data';
import { TokenRankingCard } from './TokenRankingCard';
import { TokenRankingDetailDialog } from './TokenRankingDetailDialog';
import './token-ranking.css';
import { TokenRankingLoading } from './TokenRankingLoading';

const PAGE_SIZE = 6;

export interface TokenRankingPanelProps {
  items: ActiveStaticTokenRankingItem[];
  locale?: Locale;
  loading: boolean;
  error?: string;
  onRetry: () => void;
  onBuy: (item: ActiveStaticTokenRankingItem) => void;
  viewportRef?: Ref<HTMLElement>;
}

export function TokenRankingPanel(props: TokenRankingPanelProps) {
  const [selectedItem, setSelectedItem] = useState<ActiveStaticTokenRankingItem>();
  const [page, setPage] = useState(1);
  const maxPage = Math.max(1, Math.ceil(props.items.length / PAGE_SIZE));
  const currentPage = Math.min(page, maxPage);
  useEffect(() => setPage((value) => Math.min(value, maxPage)), [maxPage]);
  const buyRef = useRef(props.onBuy);
  buyRef.current = props.onBuy;
  const locale = props.locale ?? 'en-US';
  // Quote, balance and price updates do not change ranking data. Reuse this
  // subtree, but resolve purchases through the current chain/pair callback.
  const cards = useMemo(() => props.items.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((item) => (
    <TokenRankingCard
      item={item}
      locale={locale}
      key={item.address}
      onOpenDetails={() => setSelectedItem(item)}
      onBuy={() => buyRef.current(item)}
    />
  )), [props.items, locale, currentPage]);
  const refreshLabel = props.loading ? t('Refreshing Musk lineup') : t('Refresh Musk lineup');

  if (props.loading && props.items.length === 0) return <TokenRankingLoading viewportRef={props.viewportRef} />;

  return (
    <>
      <section ref={props.viewportRef} class="token-ranking-panel" aria-label={t('Musk lineup')} aria-busy={props.loading}>
        <div class="token-ranking-header">
          <h2>{t('Musk lineup')}</h2>
          <button
            class={`icon-button panel-action-button token-ranking-refresh-button${props.loading ? ' is-loading' : ''}`}
            type="button"
            aria-label={refreshLabel}
            title={refreshLabel}
            disabled={props.loading}
            onClick={props.onRetry}
          >
            <svg class="token-ranking-refresh-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M20 11a8 8 0 1 0-2.34 5.66" />
              <path d="M20 4v7h-7" />
            </svg>
          </button>
        </div>
        {props.error ? (
          <div class="token-ranking-state token-ranking-error" role="status">
            <p>{props.error}</p>
            <button class="button secondary" type="button" onClick={props.onRetry}>{t('Retry')}</button>
          </div>
        ) : null}
        {props.items.length === 0 && !props.error ? (
          <div class="token-ranking-state" role="status">{t('No ranked tokens yet')}</div>
        ) : props.items.length > 0 ? (
          <div class="token-ranking-grid">
            {cards}
          </div>
        ) : null}
        {maxPage > 1 ? (
          <nav class="token-ranking-pagination" aria-label={t('Musk lineup')}>
            <button class="button secondary" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>{t('Previous page')}</button>
            <span role="status">{t('Page {{page}} of {{maxPage}}', { page: currentPage, maxPage })}</span>
            <button class="button secondary" type="button" disabled={currentPage === maxPage} onClick={() => setPage(currentPage + 1)}>{t('Next page')}</button>
          </nav>
        ) : null}
      </section>
      <TokenRankingDetailDialog
        item={selectedItem}
        locale={props.locale ?? 'en-US'}
        onClose={() => setSelectedItem(undefined)}
      />
    </>
  );
}
