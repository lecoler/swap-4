import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { loadSiteVersion } from '../release/site-version';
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
    iconSrc: '/assets/icons/token-ranking-detail/telegram.webp',
    label: 'Telegram',
  },
  {
    href: 'https://x.com/MuskSwapClub',
    iconSrc: '/assets/icons/token-ranking-detail/x.webp',
    label: 'X',
  },
  {
    href: 'https://skynet.certik.com/projects/muskswapclub',
    iconClassName: 'site-footer-community-icon-ck',
    iconSrc: '/assets/icons/footer/certik.webp',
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

type TooltipComponent = typeof import('./Tooltip').Tooltip;
let tooltipComponentPromise: Promise<TooltipComponent> | undefined;

function loadTooltipComponent(): Promise<TooltipComponent> {
  tooltipComponentPromise ??= import('./Tooltip')
    .then((module) => module.Tooltip)
    .catch((error) => {
      tooltipComponentPromise = undefined;
      throw error;
    });
  return tooltipComponentPromise;
}

function CommunityIcon(props: CommunityLink) {
  const className = `site-footer-community-icon ${props.iconClassName ?? ''}`;
  return (
    <img
      class={className}
      src={props.iconSrc}
      alt=""
      width="18"
      height="18"
      decoding="async"
      loading="lazy"
      fetchPriority="low"
    />
  );
}

function NodeTooltipContent(props: {
  status: SiteFooterNodeStatus;
  speed: ResolvedNodeSpeed;
  version?: string;
}) {
  const latency = props.status.latencyMs === undefined ? '--' : `${Math.round(props.status.latencyMs)} ms`;
  return (
    <span class="site-footer-node-details">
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
      <span class="site-footer-node-row">
        <span>{t('Version')}</span>
        <span class="site-footer-node-id">{props.version ?? '--'}</span>
      </span>
    </span>
  );
}

function resolveNodeSummary(status: SiteFooterNodeStatus, speed: ResolvedNodeSpeed): string {
  if (status.unavailable) return status.id ? `${speed.label} · ${status.id}` : speed.label;
  if (!status.id && status.latencyMs === undefined) return speed.label;
  const latency = status.latencyMs === undefined ? '--' : `${Math.round(status.latencyMs)}ms`;
  return `${latency} · ${status.id ?? '--'}`;
}

export function SiteFooter(props: SiteFooterProps) {
  const speed = props.nodeStatus ? resolveNodeSpeed(props.nodeStatus) : undefined;
  const currentYear = new Date().getFullYear();
  const [Tooltip, setTooltip] = useState<TooltipComponent>();
  const [tooltipAutoOpen, setTooltipAutoOpen] = useState(false);
  const [siteVersion, setSiteVersion] = useState<string>();
  const versionRequestStartedRef = useRef(false);

  const requestTooltip = (autoOpen: boolean) => {
    setTooltipAutoOpen(autoOpen);
    if (!versionRequestStartedRef.current) {
      versionRequestStartedRef.current = true;
      void loadSiteVersion().then(setSiteVersion);
    }
    if (Tooltip) return;
    void loadTooltipComponent()
      .then((component) => setTooltip(() => component))
      .catch(() => undefined);
  };

  return (
    <footer class="site-footer">
      <div class="site-footer-surface">
        <div class="site-footer-inner">
          <div class="site-footer-brand-community">
            <span class="site-footer-copyright">© {currentYear} MuskSwap</span>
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
          </div>
          {props.nodeStatus && speed ? (
            <span class="site-footer-node-tooltip">
              {Tooltip ? (
                <Tooltip
                  autoOpen={tooltipAutoOpen}
                  className={`site-footer-node-trigger ${speed.key}`}
                  popoverClassName="site-footer-node-popover"
                  placement="top-end"
                  touchBehavior="toggle"
                  label={t('Current node')}
                  content={(
                    <NodeTooltipContent
                      status={props.nodeStatus}
                      speed={speed}
                      version={siteVersion}
                    />
                  )}
                >
                  <span class={`site-footer-node-dot ${speed.key}`} aria-hidden="true" />
                  <span class="site-footer-node-summary">{resolveNodeSummary(props.nodeStatus, speed)}</span>
                </Tooltip>
              ) : (
                <button
                  class={`tooltip-trigger site-footer-node-trigger ${speed.key}`}
                  type="button"
                  aria-label={t('Current node')}
                  title={resolveNodeSummary(props.nodeStatus, speed)}
                  onFocus={() => requestTooltip(true)}
                  onMouseEnter={() => requestTooltip(true)}
                  onMouseLeave={() => setTooltipAutoOpen(false)}
                  onPointerDown={() => requestTooltip(true)}
                >
                  <span class={`site-footer-node-dot ${speed.key}`} aria-hidden="true" />
                  <span class="site-footer-node-summary">{resolveNodeSummary(props.nodeStatus, speed)}</span>
                </button>
              )}
            </span>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
