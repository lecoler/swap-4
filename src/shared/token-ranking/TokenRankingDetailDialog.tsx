import { BaseDialog } from '../components/BaseDialog';
import { CopyIconButton } from '../components/CopyIconButton';
import { t } from '../i18n';
import type { ActiveStaticTokenRankingItem } from '../static-data';

interface TokenRankingDetailDialogProps {
  item?: ActiveStaticTokenRankingItem;
  onClose: () => void;
}

function ExternalLinks(props: { label: string; urls?: string[] }) {
  if (!props.urls?.length) return null;
  return (
    <div class="token-ranking-detail-links">
      {props.urls.map((url, index) => (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={index === 0 ? props.label : `${props.label} ${index + 1}`}
          key={url}
        >
          <span>{index === 0 ? props.label : `${props.label} ${index + 1}`}</span>
          <span class="chevron-icon" aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}

export function TokenRankingDetailDialog(props: TokenRankingDetailDialogProps) {
  const item = props.item;
  return (
    <BaseDialog
      open={Boolean(item)}
      title={item ? t('{{symbol}} details', { symbol: item.symbol }) : t('Token details')}
      panelClassName="token-ranking-detail-dialog"
      bodyClassName="token-ranking-detail-body"
      onClose={props.onClose}
    >
      {item ? (
        <>
          <div class="token-ranking-detail-token">
            <img src={item.logoUrl} alt="" class="token-ranking-detail-logo" />
            <strong>{item.symbol}</strong>
            <span class={`token-ranking-status token-ranking-status-${item.status}`}>
              {translateStatus(item.status)}
            </span>
          </div>
          <div class="token-ranking-detail-address">
            <span>{item.address}</span>
            <CopyIconButton value={item.address} ariaLabel={t('Copy contract address')} />
          </div>
          <ExternalLinks label="Twitter / X" urls={item.twitterUrls} />
          <ExternalLinks label="Telegram" urls={item.telegramUrls} />
          {item.qqGroups?.map((group) => (
            <div class="token-ranking-qq" key={group}>
              <span>{t('QQ group')}</span>
              <span>{group}</span>
              <CopyIconButton value={group} ariaLabel={t('Copy QQ group {{group}}', { group })} />
            </div>
          ))}
          <ExternalLinks label={t('Other link')} urls={item.otherUrls} />
          <div class="token-ranking-description">
            <h3>{t('Token introduction')}</h3>
            <p>{item.description.trim() || t('No token introduction')}</p>
          </div>
        </>
      ) : null}
    </BaseDialog>
  );
}

function translateStatus(status: ActiveStaticTokenRankingItem['status']): string {
  if (status === 'pending_launch') return t('Pending launch');
  if (status === 'presale') return t('Presale');
  return t('Token launched');
}
