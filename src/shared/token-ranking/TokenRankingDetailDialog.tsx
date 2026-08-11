import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { CopyIconButton } from '../components/CopyIconButton';
import { MobileDragExpandableBaseDialog } from '../components/MobileDragExpandableBaseDialog';
import { t, type Locale } from '../i18n';
import {
  resolveTokenRankingDescription,
  type ActiveStaticTokenRankingItem,
} from '../static-data';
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
  locale: Locale;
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

const DETAIL_DIALOG_FIXED_MOBILE_HEIGHT = 230;
const DETAIL_DIALOG_INFO_ROW_HEIGHT = 48;
const DETAIL_DIALOG_MAX_MOBILE_HEIGHT = 600;
const DETAIL_INFO_CARD_BORDER_HEIGHT = 2;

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
  const openSessionRef = useRef(false);
  const openSessionPortalRendererRef = useRef<DialogPortalRenderer>();

  if (!item) {
    openSessionRef.current = false;
    openSessionPortalRendererRef.current = undefined;
  } else if (!openSessionRef.current) {
    openSessionRef.current = true;
    // 一次打开期间固定渲染目标，避免 portal chunk 到达时卸载并重建整棵弹层。
    openSessionPortalRendererRef.current = portalRenderer;
  }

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

  const description = resolveTokenRankingDescription(item, props.locale);

  const detailInfoRowCount = 1
    + (item.twitterUrls?.length ?? 0)
    + (item.telegramUrls?.length ?? 0)
    + (item.qqGroups?.length ?? 0)
    + (item.otherUrls?.length ?? 0);
  const detailDialogMobileHeight = Math.min(
    DETAIL_DIALOG_MAX_MOBILE_HEIGHT,
    DETAIL_DIALOG_FIXED_MOBILE_HEIGHT + detailInfoRowCount * DETAIL_DIALOG_INFO_ROW_HEIGHT,
  );
  const detailInfoCardMinHeight = DETAIL_INFO_CARD_BORDER_HEIGHT
    + detailInfoRowCount * DETAIL_DIALOG_INFO_ROW_HEIGHT;

  const dialog: ComponentChildren = (
    <MobileDragExpandableBaseDialog
      open
      title={title}
      ariaLabel={t('{{symbol}} details', { symbol: item.symbol })}
      leadingAction={<img src={item.logoUrl} alt="" class="token-ranking-detail-logo" />}
      panelClassName="token-ranking-detail-dialog"
      bodyClassName="token-ranking-detail-body"
      mobileHeight={detailDialogMobileHeight}
      mobileDragExpandMaxHeight={DETAIL_DIALOG_MAX_MOBILE_HEIGHT}
      onClose={props.onClose}
    >
      <span class={`token-ranking-detail-status-badge token-ranking-status token-ranking-status-${item.status}`}>
        {translateStatus(item.status)}
      </span>
      <div
        class="token-ranking-detail-info-card"
        style={{ minHeight: `${detailInfoCardMinHeight}px` }}
      >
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
        <p>{description || t('No token introduction')}</p>
      </div>
    </MobileDragExpandableBaseDialog>
  );

  // 旧 WebView 或弱网下 portal chunk 可能加载较慢/失败；当前打开保持就地展示。
  // renderer 成功后从下一次打开起直接挂到 body，既保留降级能力，也不在动效中途迁移节点。
  const openSessionPortalRenderer = openSessionPortalRendererRef.current;
  return openSessionPortalRenderer ? openSessionPortalRenderer(dialog, document.body) : dialog;
}

function translateStatus(status: ActiveStaticTokenRankingItem['status']): string {
  if (status === 'pending_launch') return t('Pending launch');
  if (status === 'presale') return t('Presale');
  return t('Token launched');
}
