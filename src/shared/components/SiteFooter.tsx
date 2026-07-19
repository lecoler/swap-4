import { t } from '../i18n';
import { useEffect, useRef } from 'preact/hooks';
import { Tooltip } from './Tooltip';
import './site-footer.css';

interface CommunityLink {
  href: string;
  iconClassName?: string;
  iconSrc: string;
  label: string;
}

const COMMUNITY_LINKS: readonly CommunityLink[] = [
  {
    href: 'https://t.me/MuskSwapFinance',
    iconSrc: '/assets/icons/token-ranking-detail/telegram.png',
    label: 'Telegram',
  },
  {
    href: 'https://x.com/MuskSwapClub',
    iconSrc: '/assets/icons/token-ranking-detail/x.png',
    label: 'X',
  },
  {
    href: 'https://skynet.certik.com/projects/muskswapclub',
    iconClassName: 'site-footer-community-icon-ck',
    iconSrc: '/assets/icons/footer/certik.png',
    label: 'CertiK',
  },
];

export interface SiteFooterNodeStatus {
  id?: string;
  latencyMs?: number;
  unavailable?: boolean;
}

interface SiteFooterProps {
  nodeStatus?: SiteFooterNodeStatus;
}

type NodeSpeed = 'checking' | 'lightning' | 'fast' | 'normal' | 'slow' | 'unavailable';

interface ResolvedNodeSpeed {
  key: NodeSpeed;
  label: string;
}

function resolveNodeSpeed(status: SiteFooterNodeStatus): ResolvedNodeSpeed {
  if (status.unavailable) return { key: 'unavailable', label: t('Node unavailable') };
  if (!status.id || status.latencyMs === undefined) return { key: 'checking', label: t('Checking node') };
  if (status.latencyMs < 350) return { key: 'lightning', label: t('Lightning-fast') };
  if (status.latencyMs < 550) return { key: 'fast', label: t('Very fast') };
  if (status.latencyMs < 800) return { key: 'normal', label: t('Acceptable') };
  return { key: 'slow', label: t('Slow node') };
}

function CommunityIcon(props: CommunityLink) {
  const className = `site-footer-community-icon ${props.iconClassName ?? ''}`;
  return <img class={className} src={props.iconSrc} alt="" width="18" height="18" decoding="async" />;
}

function NodeTooltipContent(props: { status: SiteFooterNodeStatus; speed: ResolvedNodeSpeed }) {
  const latency = props.status.latencyMs === undefined ? '--' : `${Math.round(props.status.latencyMs)} ms`;
  return (
    <span class="site-footer-node-details">
      <strong class="site-footer-node-title">{t('Current node')}</strong>
      <span class="site-footer-node-row">
        <span>{t('Status')}</span>
        <span>{props.speed.label}</span>
      </span>
      <span class="site-footer-node-row">
        <span>{t('Latency')}</span>
        <span>{latency}</span>
      </span>
      <span class="site-footer-node-row">
        <span>{t('Node')}</span>
        <span class="site-footer-node-id">{props.status.id ?? '--'}</span>
      </span>
    </span>
  );
}

export function SiteFooter(props: SiteFooterProps) {
  const speed = props.nodeStatus ? resolveNodeSpeed(props.nodeStatus) : undefined;
  const nodeTooltipRef = useRef<HTMLSpanElement>(null);
  const hasNodeStatus = Boolean(props.nodeStatus);

  useEffect(() => {
    if (!hasNodeStatus) return undefined;
    const closeTouchTooltip = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && nodeTooltipRef.current?.contains(target)) return;
      nodeTooltipRef.current?.querySelector<HTMLButtonElement>('button')?.blur();
    };
    document.addEventListener('pointerdown', closeTouchTooltip, true);
    return () => document.removeEventListener('pointerdown', closeTouchTooltip, true);
  }, [hasNodeStatus]);

  return (
    <footer class="site-footer">
      <div class="site-footer-surface">
        <div class="site-footer-inner">
          <nav class="site-footer-community" aria-label={t('Community links')}>
            {COMMUNITY_LINKS.map((link) => (
              <a
                class="site-footer-community-link"
                href={link.href}
                aria-label={t('Open {{label}}', { label: link.label })}
                key={link.label}
                rel="noopener noreferrer"
                target="_blank"
              >
                <CommunityIcon {...link} />
              </a>
            ))}
          </nav>
          {props.nodeStatus && speed ? (
            <span
              class="site-footer-node-tooltip"
              ref={nodeTooltipRef}
              onPointerUp={(event) => {
                if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
                queueMicrotask(() => {
                  const trigger = nodeTooltipRef.current?.querySelector<HTMLButtonElement>('button');
                  trigger?.blur();
                  trigger?.focus();
                });
              }}
            >
              <Tooltip
                className="site-footer-node-trigger"
                popoverClassName="site-footer-node-popover"
                label={t('Current node')}
                content={<NodeTooltipContent status={props.nodeStatus} speed={speed} />}
              >
                <span class={`site-footer-node-dot ${speed.key}`} aria-hidden="true" />
              </Tooltip>
            </span>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
