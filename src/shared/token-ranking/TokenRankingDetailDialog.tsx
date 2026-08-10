import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { BaseDialog } from '../components/BaseDialog';
import { CopyIconButton } from '../components/CopyIconButton';
import { t } from '../i18n';
import type { ActiveStaticTokenRankingItem } from '../static-data';
import { buildQQGroupLink } from './qq-group-link';

type DialogPortalRenderer = typeof import('../components/tooltip-portal').renderDialogPortal;

let dialogPortalRendererPromise: Promise<DialogPortalRenderer> | undefined;

function loadDialogPortalRenderer(): Promise<DialogPortalRenderer> {
  dialogPortalRendererPromise ??= import('../components/tooltip-portal')
    .then((module) => module.renderDialogPortal)
    .catch((error) => {
      dialogPortalRendererPromise = undefined;
      throw error;
    });
  return dialogPortalRendererPromise;
}

interface TokenRankingDetailDialogProps {
  item?: ActiveStaticTokenRankingItem;
  onClose: () => void;
}

type DetailInfoKind = 'contract' | 'x' | 'telegram' | 'qq' | 'other';

const DETAIL_ICON_SRC: Record<DetailInfoKind, string> = {
  contract: '/assets/icons/token-ranking-detail/contract.webp',
  x: '/assets/icons/token-ranking-detail/x.webp',
  telegram: '/assets/icons/token-ranking-detail/telegram.webp',
  qq: '/assets/icons/token-ranking-detail/qq.webp',
  other: '/assets/icons/token-ranking-detail/other-link.webp',
};

interface DetailInfoRowProps {
  kind: DetailInfoKind;
  label: string;
  value: string;
  copyLabel: string;
  href?: string;
  openInNewTab?: boolean;
}

function DetailInfoContent(props: { label: string; value: string }) {
  return (
    <>
      <span class="token-ranking-detail-info-label">{props.label}</span>
      <span class="token-ranking-detail-info-value" title={props.value}>
        {props.value}
      </span>
    </>
  );
}

function DetailInfoRow(props: DetailInfoRowProps) {
  const openLink = props.href ? (
      <a
        class="token-ranking-detail-open-link"
        href={props.href}
        target={props.openInNewTab === false ? undefined : '_blank'}
        rel={props.openInNewTab === false ? undefined : 'noopener noreferrer'}
        aria-label={t('Open {{label}}', { label: props.label })}
      >
        <span class="token-ranking-detail-open-icon" aria-hidden="true" />
      </a>
  ) : null;

  return (
    <div class="token-ranking-detail-info-row" data-kind={props.kind}>
      <img class="token-ranking-detail-info-icon" src={DETAIL_ICON_SRC[props.kind]} alt="" />
      <div class="token-ranking-detail-info-content">
        <DetailInfoContent label={props.label} value={props.value} />
      </div>
      <div class="token-ranking-detail-info-actions">
        {openLink}
        <CopyIconButton value={props.value} ariaLabel={props.copyLabel} />
      </div>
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
  const title = item?.symbol ?? t('Token details');
  const [portalRenderer, setPortalRenderer] = useState<DialogPortalRenderer>();

  useEffect(() => {
    if (!item || portalRenderer || typeof document === 'undefined') return;
    let active = true;
    void loadDialogPortalRenderer()
      .then((renderer) => {
        if (active) setPortalRenderer(() => renderer);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [item, portalRenderer]);

  if (!item || typeof document === 'undefined') return null;

  const dialog: ComponentChildren = (
    <BaseDialog
      open
      title={title}
      ariaLabel={t('{{symbol}} details', { symbol: item.symbol })}
      leadingAction={<img src={item.logoUrl} alt="" class="token-ranking-detail-logo" />}
      panelClassName="token-ranking-detail-dialog"
      bodyClassName="token-ranking-detail-body"
      onClose={props.onClose}
    >
      <span class={`token-ranking-detail-status-badge token-ranking-status token-ranking-status-${item.status}`}>
        {translateStatus(item.status)}
      </span>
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
        <p>{item.description.trim() || t('No token introduction')}</p>
      </div>
    </BaseDialog>
  );

  // 旧 WebView 或弱网下 portal chunk 可能加载较慢/失败；先就地展示，成功后再挂到 body。
  // 这样首次点击始终有反馈，同时正常路径仍保持独立 portal 的层叠上下文。
  return portalRenderer ? portalRenderer(dialog, document.body) : dialog;
}

function translateStatus(status: ActiveStaticTokenRankingItem['status']): string {
  if (status === 'pending_launch') return t('Pending launch');
  if (status === 'presale') return t('Presale');
  return t('Token launched');
}
