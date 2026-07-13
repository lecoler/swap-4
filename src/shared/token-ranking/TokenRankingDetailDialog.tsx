import type { ComponentChildren } from 'preact';
import { BaseDialog } from '../components/BaseDialog';
import { CopyIconButton } from '../components/CopyIconButton';
import { t } from '../i18n';
import type { ActiveStaticTokenRankingItem } from '../static-data';
import { buildQQGroupLink } from './qq-group-link';

interface TokenRankingDetailDialogProps {
  item?: ActiveStaticTokenRankingItem;
  onClose: () => void;
}

type DetailInfoKind = 'contract' | 'x' | 'telegram' | 'qq' | 'other';

const DETAIL_ICON_SRC: Record<DetailInfoKind, string> = {
  contract: '/assets/icons/token-ranking-detail/contract.png',
  x: '/assets/icons/token-ranking-detail/x.png',
  telegram: '/assets/icons/token-ranking-detail/telegram.png',
  qq: '/assets/icons/token-ranking-detail/qq.png',
  other: '/assets/icons/token-ranking-detail/other-link.png',
};

interface DetailInfoRowProps {
  kind: DetailInfoKind;
  label: string;
  value: string;
  copyLabel: string;
  href?: string;
  openInNewTab?: boolean;
}

function DetailInfoContent(props: { label: string; value: string; external?: boolean }) {
  return (
    <>
      <span class="token-ranking-detail-info-label">{props.label}</span>
      <span class="token-ranking-detail-info-value" title={props.value}>
        {props.value}
        {props.external ? <span class="token-ranking-detail-external" aria-hidden="true">↗</span> : null}
      </span>
    </>
  );
}

function DetailInfoRow(props: DetailInfoRowProps) {
  let content: ComponentChildren;
  if (props.href) {
    content = (
      <a
        class="token-ranking-detail-info-content"
        href={props.href}
        target={props.openInNewTab === false ? undefined : '_blank'}
        rel={props.openInNewTab === false ? undefined : 'noopener noreferrer'}
        aria-label={t('Open {{label}}', { label: props.label })}
      >
        <DetailInfoContent label={props.label} value={props.value} external />
      </a>
    );
  } else {
    content = (
      <div class="token-ranking-detail-info-content">
        <DetailInfoContent label={props.label} value={props.value} />
      </div>
    );
  }

  return (
    <div class="token-ranking-detail-info-row" data-kind={props.kind}>
      <img class="token-ranking-detail-info-icon" src={DETAIL_ICON_SRC[props.kind]} alt="" />
      {content}
      <CopyIconButton value={props.value} ariaLabel={props.copyLabel} />
    </div>
  );
}

function ExternalInfoRows(props: { kind: 'x' | 'telegram' | 'other'; label: string; urls?: string[] }) {
  return props.urls?.map((url, index) => {
    const label = index === 0 ? props.label : `${props.label} ${index + 1}`;
    return (
      <DetailInfoRow
        kind={props.kind}
        label={label}
        value={url}
        href={url}
        copyLabel={t('Copy {{label}}', { label })}
        key={`${props.kind}-${url}`}
      />
    );
  }) ?? null;
}

export function TokenRankingDetailDialog(props: TokenRankingDetailDialogProps) {
  const item = props.item;
  return (
    <BaseDialog
      open={Boolean(item)}
      title={item ? t('{{symbol}} details', { symbol: item.symbol }) : t('Token details')}
      hideTitle
      panelClassName="token-ranking-detail-dialog"
      bodyClassName="token-ranking-detail-body"
      onClose={props.onClose}
    >
      {item ? (
        <>
          <div class="token-ranking-detail-token">
            <img src={item.logoUrl} alt="" class="token-ranking-detail-logo" />
            <div class="token-ranking-detail-token-copy">
              <strong>{item.symbol}</strong>
              <span class={`token-ranking-status token-ranking-status-${item.status}`}>
                {translateStatus(item.status)}
              </span>
            </div>
          </div>
          <div class="token-ranking-detail-info-card">
            <DetailInfoRow
              kind="contract"
              label={t('Contract address')}
              value={item.address}
              copyLabel={t('Copy contract address')}
            />
            <ExternalInfoRows kind="x" label="Twitter / X" urls={item.twitterUrls} />
            <ExternalInfoRows kind="telegram" label="Telegram" urls={item.telegramUrls} />
            {item.qqGroups?.map((group, index) => {
              const label = index === 0 ? t('QQ group') : `${t('QQ group')} ${index + 1}`;
              return (
                <DetailInfoRow
                  kind="qq"
                  label={label}
                  value={group}
                  href={buildQQGroupLink(group)}
                  openInNewTab={false}
                  copyLabel={t('Copy QQ group {{group}}', { group })}
                  key={`qq-${group}`}
                />
              );
            })}
            <ExternalInfoRows kind="other" label={t('Other link')} urls={item.otherUrls} />
          </div>
          <div class="token-ranking-description token-ranking-description-panel">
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
