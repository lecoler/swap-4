import { t, type Locale } from '../i18n';
import { CopyIconButton } from '../components/CopyIconButton';
import {
  resolveTokenRankingDescription,
  type ActiveStaticTokenRankingItem,
} from '../static-data';
import { DeferredTokenImage } from './DeferredTokenImage';

function translateStatus(status: ActiveStaticTokenRankingItem['status']): string {
  if (status === 'pending_launch') return t('Pending launch');
  if (status === 'presale') return t('Presale');
  return t('Token launched');
}

function compactAddress(address: string): string {
  return address.length <= 16 ? address : `${address.slice(0, 8)}...${address.slice(-6)}`;
}

function buildSummary(description: string): string {
  return description.trim().replace(/\s+/gu, ' ') || t('View token details');
}

interface TokenRankingCardProps {
  item: ActiveStaticTokenRankingItem;
  locale: Locale;
  onOpenDetails: () => void;
  onBuy: () => void;
}

export function TokenRankingCard(props: TokenRankingCardProps) {
  const summary = buildSummary(resolveTokenRankingDescription(props.item, props.locale));

  return (
    <article class="token-ranking-card">
      {props.item.isInternal === true ? (
        <span class="token-ranking-internal-badge">{t('Internal listing')}</span>
      ) : null}
      <div class="token-ranking-card-head">
        <DeferredTokenImage src={props.item.logoUrl} symbol={props.item.symbol} />
        <div class="token-ranking-token-copy">
          <strong>{props.item.symbol}</strong>
          <span class="token-ranking-address" title={props.item.address}>
            <span class="token-ranking-address-text">{compactAddress(props.item.address)}</span>
            <CopyIconButton value={props.item.address} ariaLabel={t('Copy contract address')} />
          </span>
        </div>
        <span class={`token-ranking-status token-ranking-status-${props.item.status}`}>
          {translateStatus(props.item.status)}
        </span>
      </div>
      <div class="token-ranking-card-actions">
        <button
          class="token-ranking-summary"
          type="button"
          aria-label={t('View {{symbol}} details', { symbol: props.item.symbol })}
          onClick={props.onOpenDetails}
        >
          <span class="token-ranking-summary-copy">{summary}</span>
          <span class="token-ranking-summary-compact">{t('Details')}</span>
          <span class="token-ranking-summary-expand" aria-hidden="true">...{t('Expand')}</span>
        </button>
        <button
          class="button token-ranking-buy"
          type="button"
          aria-label={t('Buy {{symbol}} now', { symbol: props.item.symbol })}
          onClick={props.onBuy}
        >
          <span class="token-ranking-buy-full">{t('Buy now')}</span>
          <span class="token-ranking-buy-compact">{t('Purchase')}</span>
        </button>
      </div>
    </article>
  );
}
