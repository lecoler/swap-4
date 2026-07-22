import type { ComponentType } from 'preact';
import type { AnnouncementsPayload, StaticDataSource } from '../static-data/types';

export interface AnnouncementDialogProps {
  open: boolean;
  loading: boolean;
  payload?: AnnouncementsPayload;
  source?: StaticDataSource;
  error?: string;
  onClose: () => void;
  onRetry: () => void;
  onViewed: (latestId: string) => void;
}

export type AnnouncementDialogComponent = ComponentType<AnnouncementDialogProps>;

export interface AnnouncementSessionSnapshot {
  dialogProps: AnnouncementDialogProps;
  unread: boolean;
  loading: boolean;
}

export interface AnnouncementSession {
  subscribe: (listener: (snapshot: AnnouncementSessionSnapshot) => void) => () => void;
  setBlockingModalOpen: (open: boolean) => void;
  autoLoad: () => Promise<void>;
  openFromHeader: () => Promise<void>;
}
