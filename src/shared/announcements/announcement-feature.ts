import { loadAnnouncements } from '../static-data/announcement-runtime';
import { AnnouncementDialog } from './AnnouncementDialog';
import { createAnnouncementSession } from './announcement-controller-runtime';
import type { AnnouncementSession } from './announcement-view-model';
import './announcement.css';

let session: AnnouncementSession | undefined;

export function getAnnouncementSession(): AnnouncementSession {
  session ??= createAnnouncementSession(loadAnnouncements);
  return session;
}

export { AnnouncementDialog };
