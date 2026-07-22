import { t } from '../i18n';

interface AnnouncementBellButtonProps {
  onClick: () => void;
}

export function AnnouncementBellButton(props: AnnouncementBellButtonProps) {
  return (
    <button
      class="icon-button announcement-bell-button"
      aria-label={t('Announcements')}
      onClick={props.onClick}
    />
  );
}
