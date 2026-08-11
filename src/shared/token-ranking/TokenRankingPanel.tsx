import { useState } from 'preact/hooks';
import type { Ref } from 'preact';
import { t, type Locale } from '../i18n';
import type { ActiveStaticTokenRankingItem } from '../static-data';
import { TokenRankingCard } from './TokenRankingCard';
import { TokenRankingDetailDialog } from './TokenRankingDetailDialog';
import './token-ranking.css';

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
  const refreshLabel = props.loading ? t('Refreshing Musk lineup') : t('Refresh Musk lineup');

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
        {props.loading ? (
          <div class="token-ranking-skeleton" aria-label={t('Loading token rankings')}>
            <span /><span /><span />
          </div>
        ) : props.error ? (
          <div class="token-ranking-state token-ranking-error" role="status">
            <p>{props.error}</p>
            <button class="button secondary" type="button" onClick={props.onRetry}>{t('Retry')}</button>
          </div>
        ) : props.items.length === 0 ? (
          <div class="token-ranking-state" role="status">{t('No ranked tokens yet')}</div>
        ) : (
          <div class="token-ranking-grid">
            {props.items.map((item) => (
              <TokenRankingCard
                item={item}
                locale={props.locale ?? 'en-US'}
                key={item.address}
                onOpenDetails={() => setSelectedItem(item)}
                onBuy={() => props.onBuy(item)}
              />
            ))}
          </div>
        )}
      </section>
      <TokenRankingDetailDialog
        item={selectedItem}
        locale={props.locale ?? 'en-US'}
        onClose={() => setSelectedItem(undefined)}
      />
    </>
  );
}
