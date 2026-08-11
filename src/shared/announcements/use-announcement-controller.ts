import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useFirstScreenIdleReady } from '../hooks/use-first-screen-idle-ready';
import { t, type Locale } from '../i18n';
import type {
  AnnouncementDialogComponent,
  AnnouncementDialogProps,
  AnnouncementDialogStateProps,
  AnnouncementSession,
  AnnouncementSessionSnapshot,
} from './announcement-view-model';

interface UseAnnouncementControllerOptions {
  locale: Locale;
  firstScreenContentReady: boolean;
  blockingModalOpen: boolean;
  autoLoadReady?: boolean;
}

export interface AnnouncementControllerHostProps {
  locale: Locale;
  idle: boolean;
  blocked: boolean;
  request: number;
}

export interface AnnouncementController {
  Dialog?: AnnouncementDialogComponent;
  dialogProps: AnnouncementDialogProps;
  unread: boolean;
  loading: boolean;
  openFromHeader: () => void;
}

interface AnnouncementFeatureBridge {
  AnnouncementDialog: AnnouncementDialogComponent;
  getAnnouncementSession: () => AnnouncementSession;
}

const EMPTY_DIALOG_PROPS: AnnouncementDialogStateProps = {
  open: false,
  loading: false,
  onClose: () => undefined,
  onRetry: () => undefined,
  onViewed: () => undefined,
};
const EMPTY_SNAPSHOT: AnnouncementSessionSnapshot = {
  dialogProps: EMPTY_DIALOG_PROPS,
  unread: false,
  loading: false,
};
const defaultAnnouncementFeatureLoader = (): Promise<AnnouncementFeatureBridge> => import('./announcement-feature');
let announcementFeatureLoader = defaultAnnouncementFeatureLoader;
let announcementSessionPromise: Promise<AnnouncementSession> | undefined;
let announcementSession: AnnouncementSession | undefined;
let unsubscribeSession: (() => void) | undefined;
let currentDialog: AnnouncementDialogComponent | undefined;
let currentSnapshot = EMPTY_SNAPSHOT;
let currentBlockingModalOpen = false;
const listeners = new Set<() => void>();

function publish(snapshot = currentSnapshot): void {
  currentSnapshot = snapshot;
  listeners.forEach((listener) => listener());
}

function ensureSession(): Promise<AnnouncementSession> {
  if (announcementSession) return Promise.resolve(announcementSession);
  announcementSessionPromise ??= announcementFeatureLoader().then((feature) => {
    currentDialog = feature.AnnouncementDialog;
    announcementSession = feature.getAnnouncementSession();
    unsubscribeSession = announcementSession.subscribe(publish);
    announcementSession.setBlockingModalOpen(currentBlockingModalOpen);
    publish();
    return announcementSession;
  }).catch((error) => {
    announcementSessionPromise = undefined;
    throw error;
  });
  return announcementSessionPromise;
}

function openFromHeader(): void {
  void ensureSession().then((session) => session.openFromHeader());
}

export function useAnnouncementController(options: UseAnnouncementControllerOptions): AnnouncementController {
  const scheduledIdleReady = useFirstScreenIdleReady(
    options.autoLoadReady === undefined && options.firstScreenContentReady,
  );
  const idleReady = options.autoLoadReady ?? scheduledIdleReady;
  const [, render] = useState(0);
  currentBlockingModalOpen = options.blockingModalOpen;

  useEffect(() => {
    const listener = () => render((revision) => revision + 1);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  useEffect(() => {
    if (!idleReady) return;
    void ensureSession().then((session) => session.autoLoad());
  }, [idleReady]);

  useEffect(() => {
    announcementSession?.setBlockingModalOpen(options.blockingModalOpen);
  }, [options.blockingModalOpen]);

  return {
    Dialog: currentDialog,
    dialogProps: { ...currentSnapshot.dialogProps, locale: options.locale },
    unread: currentSnapshot.unread,
    loading: currentSnapshot.loading,
    openFromHeader,
  };
}

export function AnnouncementControllerHost(props: AnnouncementControllerHostProps) {
  const announcement = useAnnouncementController({
    locale: props.locale,
    firstScreenContentReady: false,
    autoLoadReady: props.idle,
    blockingModalOpen: props.blocked,
  });
  const Dialog = announcement.Dialog;

  useEffect(() => {
    const label = announcement.unread ? t('Unread announcements') : t('Announcements');
    document.querySelectorAll('.announcement-bell-button').forEach((element) => {
      element.classList.toggle('is-unread', announcement.unread);
      element.setAttribute('aria-label', label);
      element.setAttribute('title', label);
    });
  }, [announcement.unread, props.locale]);
  useEffect(() => {
    if (props.request > 0) announcement.openFromHeader();
  }, [props.request]);

  return Dialog ? h(Dialog, announcement.dialogProps) : null;
}

export { AnnouncementControllerHost as Host };

export function clearAnnouncementControllerSessionForTests(): void {
  unsubscribeSession?.();
  unsubscribeSession = undefined;
  announcementSessionPromise = undefined;
  announcementSession = undefined;
  currentDialog = undefined;
  currentSnapshot = EMPTY_SNAPSHOT;
  currentBlockingModalOpen = false;
  listeners.clear();
  announcementFeatureLoader = defaultAnnouncementFeatureLoader;
}

export function setAnnouncementFeatureLoaderForTests(loader: () => Promise<AnnouncementFeatureBridge>): void {
  announcementSessionPromise = undefined;
  announcementFeatureLoader = loader;
}
