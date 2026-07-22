import { readUserPreferences, setUserPreference } from '../preferences/user-preferences';

const ANNOUNCEMENT_ID_PATTERN = /^\d{13}$/;
let sessionLatestReadId: string | undefined;

function defaultStorage(): Storage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

export function readAnnouncementLatestReadId(storage: Storage | undefined = defaultStorage()): string | undefined {
  const stored = readUserPreferences(storage).ui.announcementLatestReadId;
  const validStored = typeof stored === 'string' && ANNOUNCEMENT_ID_PATTERN.test(stored) ? stored : undefined;
  if (!sessionLatestReadId) return validStored;
  if (!validStored) return sessionLatestReadId;
  return sessionLatestReadId > validStored ? sessionLatestReadId : validStored;
}

export function isAnnouncementUnread(latestId: string | undefined, latestReadId: string | undefined): boolean {
  if (!latestId || !ANNOUNCEMENT_ID_PATTERN.test(latestId)) return false;
  if (!latestReadId || !ANNOUNCEMENT_ID_PATTERN.test(latestReadId)) return true;
  return latestId > latestReadId;
}

export function markAnnouncementRead(id: string, storage: Storage | undefined = defaultStorage()): void {
  if (!ANNOUNCEMENT_ID_PATTERN.test(id)) return;
  if (!sessionLatestReadId || id > sessionLatestReadId) sessionLatestReadId = id;
  try {
    setUserPreference('ui', 'announcementLatestReadId', sessionLatestReadId, storage);
  } catch {
    // Session memory keeps read state available when localStorage is unavailable.
  }
}

export function clearAnnouncementReadStateForTests(): void {
  sessionLatestReadId = undefined;
}
