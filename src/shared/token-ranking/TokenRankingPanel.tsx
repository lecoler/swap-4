import { useState } from 'preact/hooks';
import type { Ref } from 'preact';
import { t } from '../i18n';
import type { ActiveStaticTokenRankingItem } from '../static-data';
import { TokenRankingCard } from './TokenRankingCard';
import { TokenRankingDetailDialog } from './TokenRankingDetailDialog';
import './token-ranking.css';

export interface TokenRankingPanelProps {
  items: ActiveStaticTokenRankingItem[];
  loading: boolean;
  error?: string;
  onRetry: () => void;
  onBuy: (item: ActiveStaticTokenRankingItem) => void;
  viewportRef?: Ref<HTMLElement>;
}

export function TokenRankingPanel(props: TokenRankingPanelProps) {
  const [selectedItem, setSelectedItem] = useState<ActiveStaticTokenRankingItem>();

  return (
    <section ref={props.viewportRef} class="token-ranking-panel" aria-label={t('Token rankings')}>
      <div class="token-ranking-header">
        <h2>{t('Token rankings')}</h2>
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
              key={item.address}
              onOpenDetails={() => setSelectedItem(item)}
              onBuy={() => props.onBuy(item)}
            />
          ))}
        </div>
      )}
      <TokenRankingDetailDialog item={selectedItem} onClose={() => setSelectedItem(undefined)} />
    </section>
  );
}
