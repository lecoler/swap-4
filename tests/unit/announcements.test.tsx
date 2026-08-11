import { fireEvent, render, screen } from '@testing-library/preact';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnnouncementBellButton } from '../../src/shared/announcements/AnnouncementBellButton';
import { AnnouncementDialog } from '../../src/shared/announcements/AnnouncementDialog';
import {
  clearAnnouncementReadStateForTests,
  isAnnouncementUnread,
  markAnnouncementRead,
  readAnnouncementLatestReadId,
} from '../../src/shared/announcements/announcement-read-state';
import { parseAnnouncementsPayload } from '../../src/shared/static-data/announcement-schema';
import type { AnnouncementsPayload, StaticResourceEntry } from '../../src/shared/static-data/types';

const entry: StaticResourceEntry = {
  version: '2026-07-22.1',
  hash: 'a'.repeat(64),
  url: `/data/announcements/${'a'.repeat(64)}.json`,
};
const announcementCss = readFileSync(
  resolve(process.cwd(), 'src/shared/announcements/announcement.css'),
  'utf8',
);

const payload: AnnouncementsPayload = {
  schemaVersion: 1,
  version: entry.version,
  updatedAt: '2026-07-22T02:30:00Z',
  announcements: [{
    id: '1784687400000',
    content: '第一行\n\n<b>保持纯文本</b> 🔔',
    publishedAt: '2026/07/22 10:30',
  }],
};

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

afterEach(() => {
  clearAnnouncementReadStateForTests();
});

describe('announcement schema', () => {
  it('accepts newline and emoji content while keeping a strict timestamp contract', () => {
    expect(parseAnnouncementsPayload(payload, { entry })).toEqual(payload);
  });

  it('rejects mismatched Beijing time, duplicate ids, wrong order, and more than 30 items', () => {
    expect(() => parseAnnouncementsPayload({
      ...payload,
      announcements: [{ ...payload.announcements[0]!, publishedAt: '2026/07/22 10:31' }],
    }, { entry })).toThrow(/publishedAt/);
    expect(() => parseAnnouncementsPayload({
      ...payload,
      announcements: [payload.announcements[0], payload.announcements[0]],
    }, { entry })).toThrow(/duplicate/);
    expect(() => parseAnnouncementsPayload({
      ...payload,
      announcements: [
        { id: '1784510100000', content: 'old', publishedAt: '2026/07/20 09:15' },
        payload.announcements[0],
      ],
    }, { entry })).toThrow(/newest first/);
    expect(() => parseAnnouncementsPayload({
      ...payload,
      announcements: Array.from({ length: 31 }, () => payload.announcements[0]),
    }, { entry })).toThrow(/invalid/);
  });
});

describe('announcement read state', () => {
  it('stores the newest viewed id in user preferences and ignores older announcements', () => {
    const storage = memoryStorage();
    expect(isAnnouncementUnread(payload.announcements[0]!.id, readAnnouncementLatestReadId(storage))).toBe(true);

    markAnnouncementRead(payload.announcements[0]!.id, storage);

    expect(readAnnouncementLatestReadId(storage)).toBe(payload.announcements[0]!.id);
    expect(isAnnouncementUnread(payload.announcements[0]!.id, readAnnouncementLatestReadId(storage))).toBe(false);
    expect(isAnnouncementUnread('1784510100000', readAnnouncementLatestReadId(storage))).toBe(false);
  });

  it('keeps session read state when storage writes fail', () => {
    const storage = {
      ...memoryStorage(),
      setItem: vi.fn(() => {
        throw new DOMException('quota', 'QuotaExceededError');
      }),
    };

    markAnnouncementRead(payload.announcements[0]!.id, storage);

    expect(readAnnouncementLatestReadId(storage)).toBe(payload.announcements[0]!.id);
  });
});

describe('announcement UI', () => {
  it('leaves centered mobile motion to BaseDialog and only owns announcement geometry', () => {
    const mobileStyles = announcementCss.slice(announcementCss.indexOf('@media (max-width: 640px)'));
    expect(mobileStyles).toMatch(/\.announcement-dialog\s*\{[^}]*border-radius:\s*18px;/s);
    expect(mobileStyles).toMatch(/\.announcement-dialog\s*\{[^}]*width:\s*calc\(100% - 20px\);/s);
    expect(mobileStyles).not.toMatch(/\.announcement-dialog\s*\{[^}]*animation:/s);
    expect(mobileStyles).not.toMatch(/\.announcement-dialog\s*\{[^}]*100vw/s);
    expect(mobileStyles).toMatch(/\.announcement-dialog::before\s*\{[^}]*display:\s*none;/s);
  });

  it('uses a subdued rail with only the latest node and date pill emphasized', () => {
    expect(announcementCss).toMatch(/\.announcement-dialog\s*\{[^}]*max-height:\s*60vh;[^}]*max-height:\s*60dvh;/s);
    expect(announcementCss).toMatch(/\.announcement-dialog-body\s*\{[^}]*padding:\s*6px 0;/s);
    expect(announcementCss).toMatch(/\.announcement-dialog \.dialog-title-group\s*\{[^}]*--w-gap:\s*0;[^}]*margin-left:\s*5\.5px;/s);
    expect(announcementCss).toMatch(/\.announcement-dialog \.dialog-title-group::before\s*\{[^}]*width:\s*5px;[^}]*height:\s*32px;[^}]*background:\s*var\(--accent\);[^}]*content:\s*'';[^}]*margin-right:\s*8px;/s);
    expect(announcementCss).toMatch(/\.announcement-timeline::before\s*\{[^}]*top:\s*10px;[^}]*background:\s*var\(--line\);/s);
    expect(announcementCss).toMatch(/\.announcement-timeline-item\s*\{[^}]*grid-template-columns:\s*24px minmax\(0, 1fr\);/s);
    expect(announcementCss).toMatch(/\.announcement-timeline-item:first-child:not\(:last-child\) \.announcement-timeline-rail::after\s*\{[^}]*top:\s*10px;[^}]*bottom:\s*-10px;[^}]*left:\s*8px;[^}]*width:\s*2px;[^}]*background:\s*var\(--accent\);/s);
    expect(announcementCss).toMatch(/\.announcement-timeline-node\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;[^}]*margin-top:\s*2px;[^}]*border:\s*4px solid var\(--line\);[^}]*background:\s*var\(--panel-elevated\);/s);
    expect(announcementCss).toMatch(/\.announcement-timeline-item:first-child \.announcement-timeline-node\s*\{[^}]*border-color:\s*var\(--accent\);/s);
    const dateRule = announcementCss.match(/\.announcement-date\s*\{[^}]*\}/s)?.[0] ?? '';
    expect(dateRule).toMatch(/padding:\s*3px 6px;/);
    expect(dateRule).toMatch(/background:\s*var\(--panel-2\);/);
    expect(dateRule).toMatch(/color:\s*var\(--muted\);/);
    expect(dateRule).toMatch(/font-size:\s*12px;/);
    expect(dateRule).not.toMatch(/min-height:/);
    expect(announcementCss).toMatch(/\.announcement-timeline-item:first-child \.announcement-date\s*\{[^}]*background:\s*var\(--accent-soft\);[^}]*color:\s*var\(--accent-strong\);/s);
    expect(announcementCss).toMatch(/\.announcement-timeline-card\s*\{[^}]*margin-bottom:\s*16px;\s*\}/s);
    expect(announcementCss).toMatch(/\.announcement-content\s*\{[^}]*margin-left:\s*12px;[^}]*color:\s*var\(--text\);[^}]*line-height:\s*1\.1;[^}]*white-space:\s*pre-wrap;/s);
    const mobileStyles = announcementCss.slice(announcementCss.indexOf('@media (max-width: 640px)'));
    expect(mobileStyles).not.toMatch(/\.announcement-dialog\s*\{[^}]*max-height:/s);
    expect(mobileStyles).toMatch(/\.announcement-timeline-item\s*\{[^}]*grid-template-columns:\s*20px minmax\(0, 1fr\);/s);
    expect(mobileStyles).toMatch(/\.announcement-content\s*\{[^}]*margin-left:\s*4px;/s);
  });

  it('renders a non-dismissible centered timeline and marks the latest item viewed after rendering', () => {
    const onViewed = vi.fn();
    const onClose = vi.fn();
    const { container } = render(
      <AnnouncementDialog
        open
        locale="zh-CN"
        loading={false}
        payload={payload}
        source="fresh"
        onClose={onClose}
        onRetry={vi.fn()}
        onViewed={onViewed}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'MuskSwap 动态' });
    expect(dialog.classList.contains('dialog-backdrop-centered')).toBe(true);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('2026.07.22').getAttribute('title')).toBe('2026/07/22 10:30');
    expect(container.querySelector('.announcement-content')?.textContent).toBe(payload.announcements[0]!.content);
    expect(container.querySelector('.announcement-content b')).toBeNull();
    expect(onViewed).toHaveBeenCalledWith(payload.announcements[0]!.id);
  });

  it('silently displays cached announcements and only reports failure without cached content', () => {
    const { container, rerender } = render(
      <AnnouncementDialog
        open
        locale="zh-CN"
        loading={false}
        payload={payload}
        source="stale"
        onClose={vi.fn()}
        onRetry={vi.fn()}
        onViewed={vi.fn()}
      />,
    );

    expect(screen.queryByText('当前显示已缓存的公告')).toBeNull();
    expect(container.querySelector('.announcement-timeline')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    rerender(
      <AnnouncementDialog
        open
        locale="zh-CN"
        loading={false}
        source="unavailable"
        error="Failed to load announcements"
        onClose={vi.fn()}
        onRetry={vi.fn()}
        onViewed={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert').textContent).toContain('公告加载失败');
    expect(container.querySelector('.announcement-timeline')).toBeNull();
  });

  it('updates v2 announcement text when locale changes and falls back to English', () => {
    const localizedPayload: AnnouncementsPayload = {
      schemaVersion: 2,
      defaultLocale: 'en-US',
      version: entry.version,
      updatedAt: payload.updatedAt,
      announcements: [{
        id: payload.announcements[0]!.id,
        contentI18n: {
          'en-US': 'English announcement content',
          'ja-JP': '日本語のお知らせ本文',
        },
        publishedAt: payload.announcements[0]!.publishedAt,
      }],
    };
    const props = {
      open: true,
      loading: false,
      payload: localizedPayload,
      source: 'fresh' as const,
      onClose: vi.fn(),
      onRetry: vi.fn(),
      onViewed: vi.fn(),
    };
    const { rerender } = render(<AnnouncementDialog {...props} locale="ja-JP" />);

    expect(screen.getByText('日本語のお知らせ本文')).toBeTruthy();
    rerender(<AnnouncementDialog {...props} locale="ko-KR" />);
    expect(screen.getByText('English announcement content')).toBeTruthy();
  });

  it('renders the bell entry and opens through its click handler', () => {
    const onClick = vi.fn();
    render(<AnnouncementBellButton onClick={onClick} />);

    const button = screen.getByRole('button', { name: '公告' });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
