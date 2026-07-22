import type { AnnouncementsPayload, StaticAnnouncement, StaticResourceEntry } from './types';

const RFC3339_SECONDS_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ANNOUNCEMENT_ID_PATTERN = /^\d{13}$/;
const PUBLISHED_AT_PATTERN = /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/;

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const keys = Object.keys(value);
  const extra = keys.find((key) => !allowed.includes(key));
  const missing = allowed.find((key) => !Object.prototype.hasOwnProperty.call(value, key));
  if (extra) throw new Error(`${label}.${extra} is not allowed`);
  if (missing) throw new Error(`${label}.${missing} is required`);
}

function string(value: unknown, label: string, min = 1, max = 200): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw new Error(`${label} must be a string`);
  }
  return value;
}

function timestamp(value: unknown, label: string): string {
  const result = string(value, label, 20, 20);
  if (!RFC3339_SECONDS_PATTERN.test(result) || Number.isNaN(Date.parse(result))) throw new Error(`${label} is invalid`);
  return result;
}

function publishedAtForId(id: string): string {
  const date = new Date(Number(id));
  if (Number.isNaN(date.getTime())) throw new Error('announcement.id is invalid');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}/${values.month}/${values.day} ${values.hour}:${values.minute}`;
}

function parseAnnouncement(value: unknown): StaticAnnouncement {
  const input = record(value, 'announcement');
  exactKeys(input, ['id', 'content', 'publishedAt'], 'announcement');
  const id = string(input.id, 'announcement.id', 13, 13);
  const publishedAt = string(input.publishedAt, 'announcement.publishedAt', 16, 16);
  if (!ANNOUNCEMENT_ID_PATTERN.test(id)) throw new Error('announcement.id is invalid');
  if (!PUBLISHED_AT_PATTERN.test(publishedAt) || publishedAtForId(id) !== publishedAt) {
    throw new Error('announcement.publishedAt is invalid');
  }
  if (typeof input.content !== 'string') throw new Error('announcement.content must be a string');
  return { id, content: input.content, publishedAt };
}

export function parseAnnouncementsPayload(
  value: unknown,
  expected: { entry: StaticResourceEntry },
): AnnouncementsPayload {
  const input = record(value, 'announcements');
  exactKeys(input, ['schemaVersion', 'version', 'updatedAt', 'announcements'], 'announcements');
  if (!Number.isInteger(input.schemaVersion) || Number(input.schemaVersion) < 1) {
    throw new Error('announcements.schemaVersion must be a positive integer');
  }
  const version = string(input.version, 'announcements.version', 1, 40);
  if (version !== expected.entry.version) throw new Error('announcements.version mismatch');
  if (!Array.isArray(input.announcements) || input.announcements.length > 30) {
    throw new Error('announcements.announcements is invalid');
  }
  const announcements = input.announcements.map(parseAnnouncement);
  const ids = new Set<string>();
  for (let index = 0; index < announcements.length; index += 1) {
    const item = announcements[index]!;
    if (ids.has(item.id)) throw new Error('announcements contains duplicate ids');
    ids.add(item.id);
    if (index > 0 && announcements[index - 1]!.id <= item.id) {
      throw new Error('announcements must be ordered newest first');
    }
  }
  return {
    schemaVersion: input.schemaVersion as number,
    version,
    updatedAt: timestamp(input.updatedAt, 'announcements.updatedAt'),
    announcements,
  };
}
