import type { StaticDataResult, AnnouncementsPayload, StaticDataSource } from '../static-data/types';
import {
  isAnnouncementUnread,
  markAnnouncementRead,
  readAnnouncementLatestReadId,
} from './announcement-read-state';
import type { AnnouncementSession, AnnouncementSessionSnapshot } from './announcement-view-model';

type LoadAnnouncements = (options: {
  signal?: AbortSignal;
  revalidate?: boolean;
}) => Promise<StaticDataResult<AnnouncementsPayload>>;

let sessionAutoLatestId: string | undefined;

function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && error.name === 'AbortError';
}

export function createAnnouncementSession(loadAnnouncements: LoadAnnouncements): AnnouncementSession {
  const listeners = new Set<(snapshot: AnnouncementSessionSnapshot) => void>();
  let payload: AnnouncementsPayload | undefined;
  let source: StaticDataSource | undefined;
  let error = '';
  let loading = false;
  let open = false;
  let unread = false;
  let blockingModalOpen = false;
  let pendingAutoId: string | undefined;
  let generation = 0;
  let controller: AbortController | undefined;
  let requestPromise: Promise<void> | undefined;

  const close = () => {
    open = false;
    notify();
  };
  const onViewed = (latestId: string) => {
    markAnnouncementRead(latestId);
    unread = false;
    notify();
  };
  const retry = () => {
    void request('manual');
  };
  const snapshot = (): AnnouncementSessionSnapshot => ({
    dialogProps: {
      open,
      loading,
      payload,
      source,
      error: error || undefined,
      onClose: close,
      onRetry: retry,
      onViewed,
    },
    unread,
    loading,
  });
  function notify(): void {
    const next = snapshot();
    listeners.forEach((listener) => listener(next));
  }

  function request(reason: 'auto' | 'manual'): Promise<void> {
    if (requestPromise) return requestPromise;
    generation += 1;
    const requestGeneration = generation;
    controller?.abort();
    controller = new AbortController();
    loading = true;
    error = '';
    notify();
    const pending = loadAnnouncements({ signal: controller.signal, revalidate: true })
      .then((result) => {
        if (requestGeneration !== generation) return;
        payload = result.data;
        source = result.source;
        if (result.source === 'unavailable') {
          error = 'Failed to load announcements';
          unread = false;
          return;
        }
        const latestId = result.data.announcements[0]?.id;
        unread = isAnnouncementUnread(latestId, readAnnouncementLatestReadId());
        if (reason !== 'auto' || !latestId || !unread || sessionAutoLatestId === latestId) return;
        if (blockingModalOpen) {
          pendingAutoId = latestId;
          return;
        }
        sessionAutoLatestId = latestId;
        open = true;
      })
      .catch((requestError: unknown) => {
        if (requestGeneration !== generation || isAbortError(requestError)) return;
        error = 'Failed to load announcements';
        unread = false;
      })
      .finally(() => {
        if (requestGeneration === generation) {
          loading = false;
          notify();
        }
        if (requestPromise === pending) requestPromise = undefined;
      });
    requestPromise = pending;
    return pending;
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0 || !requestPromise) return;
        generation += 1;
        controller?.abort();
        requestPromise = undefined;
        loading = false;
      };
    },
    setBlockingModalOpen(nextOpen) {
      blockingModalOpen = nextOpen;
      if (!pendingAutoId || nextOpen || sessionAutoLatestId === pendingAutoId) return;
      sessionAutoLatestId = pendingAutoId;
      pendingAutoId = undefined;
      open = true;
      notify();
    },
    autoLoad: () => request('auto'),
    async openFromHeader() {
      open = true;
      notify();
      await request('manual');
    },
  };
}

export function clearAnnouncementRuntimeSessionForTests(): void {
  sessionAutoLatestId = undefined;
}
