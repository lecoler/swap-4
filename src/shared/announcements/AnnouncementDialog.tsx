import { useEffect } from 'preact/hooks';
import { BaseDialog } from '../components/BaseDialog';
import { BrandLoader } from '../components/BrandLoader';
import { t } from '../i18n';
import { resolveAnnouncementContent } from '../static-data';
import type { AnnouncementDialogProps } from './announcement-view-model';

function displayPublishedAt(value: string): string {
  return value.slice(0, 10).replace(/\//g, '.');
}

export function AnnouncementDialog(props: AnnouncementDialogProps) {
  const latestId = props.payload?.announcements[0]?.id;

  useEffect(() => {
    if (props.open && latestId && !props.loading) props.onViewed(latestId);
  }, [latestId, props.loading, props.onViewed, props.open]);

  return (
    <BaseDialog
      open={props.open}
      title={t('MuskSwap Updates')}
      panelClassName="announcement-dialog"
      bodyClassName="announcement-dialog-body"
      closeOnBackdrop={false}
      focusPanelOnOpen
      mobileHeight="standard"
      mobilePlacement="center"
      onClose={props.onClose}
    >
      {props.loading ? (
        <div class="announcement-status">
          <BrandLoader size={72} ariaLabel={t('Loading announcements')} />
        </div>
      ) : null}
      {!props.loading && props.error ? (
        <div class="announcement-status" role="alert">
          <p>{t('Failed to load announcements')}</p>
          <button class="button secondary" type="button" onClick={props.onRetry}>{t('Retry')}</button>
        </div>
      ) : null}
      {!props.loading && !props.error && !props.payload?.announcements.length ? (
        <div class="announcement-status">{t('No announcements yet')}</div>
      ) : null}
      {!props.loading && !props.error && props.payload?.announcements.length ? (
        <ol class="announcement-timeline">
          {props.payload.announcements.map((announcement) => (
            <li class="announcement-timeline-item" key={announcement.id}>
              <span class="announcement-timeline-rail" aria-hidden="true">
                <span class="announcement-timeline-node" />
              </span>
              <article class="announcement-timeline-card">
                <time
                  class="announcement-date"
                  dateTime={new Date(Number(announcement.id)).toISOString()}
                  title={announcement.publishedAt}
                >
                  {displayPublishedAt(announcement.publishedAt)}
                </time>
                <p class="announcement-content">
                  {resolveAnnouncementContent(announcement, props.locale)}
                </p>
              </article>
            </li>
          ))}
        </ol>
      ) : null}
    </BaseDialog>
  );
}
