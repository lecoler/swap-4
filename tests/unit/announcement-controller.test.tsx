import { act, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAnnouncementControllerSessionForTests,
  AnnouncementControllerHost,
  setAnnouncementFeatureLoaderForTests,
  useAnnouncementController,
} from '../../src/shared/announcements/use-announcement-controller';
import { clearAnnouncementReadStateForTests } from '../../src/shared/announcements/announcement-read-state';
import { AnnouncementBellButton } from '../../src/shared/announcements/AnnouncementBellButton';
import { AnnouncementDialog } from '../../src/shared/announcements/AnnouncementDialog';
import {
  clearAnnouncementRuntimeSessionForTests,
  createAnnouncementSession,
} from '../../src/shared/announcements/announcement-controller-runtime';

const runtime = vi.hoisted(() => ({
  loadAnnouncements: vi.fn(),
}));

const result = {
  source: 'fresh' as const,
  data: {
    schemaVersion: 1,
    version: '2026-07-22.1',
    updatedAt: '2026-07-22T02:30:00Z',
    announcements: [{ id: '1784687400000', content: '测试公告', publishedAt: '2026/07/22 10:30' }],
  },
};

function Harness(props: { ready: boolean; blocked?: boolean }) {
  const announcement = useAnnouncementController({
    locale: 'zh-CN',
    firstScreenContentReady: props.ready,
    blockingModalOpen: props.blocked ?? false,
  });
  const Dialog = announcement.Dialog;
  return (
    <>
      <button type="button" onClick={announcement.openFromHeader}>open announcements</button>
      {Dialog ? <Dialog {...announcement.dialogProps} /> : null}
    </>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  clearAnnouncementControllerSessionForTests();
  clearAnnouncementRuntimeSessionForTests();
  clearAnnouncementReadStateForTests();
  runtime.loadAnnouncements.mockReset().mockResolvedValue(result);
  const session = createAnnouncementSession(runtime.loadAnnouncements);
  setAnnouncementFeatureLoaderForTests(async () => ({
    AnnouncementDialog,
    getAnnouncementSession: () => session,
  }));
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    value: (callback: IdleRequestCallback) => window.setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 50 }), 0),
  });
  Object.defineProperty(window, 'cancelIdleCallback', {
    configurable: true,
    value: (handle: number) => window.clearTimeout(handle),
  });
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: undefined });
  Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: undefined });
});

describe('announcement controller', () => {
  it('waits for primary content and a second idle gate before auto loading', async () => {
    const view = render(<Harness ready={false} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(runtime.loadAnnouncements).not.toHaveBeenCalled();

    view.rerender(<Harness ready />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(799);
    });
    expect(runtime.loadAnnouncements).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(runtime.loadAnnouncements).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'MuskSwap 动态' })).toBeTruthy();
  });

  it('defers auto opening behind another modal without repeating the request', async () => {
    const view = render(<Harness ready blocked />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    await act(async () => Promise.resolve());

    expect(runtime.loadAnnouncements).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();

    view.rerender(<Harness ready blocked={false} />);
    expect(screen.getByRole('dialog', { name: 'MuskSwap 动态' })).toBeTruthy();
    expect(runtime.loadAnnouncements).toHaveBeenCalledOnce();
  });

  it('lets an explicit Header click bypass the idle gate', async () => {
    render(<Harness ready={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'open announcements' }));
    await act(async () => Promise.resolve());

    expect(runtime.loadAnnouncements).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'MuskSwap 动态' })).toBeTruthy();
  });

  it('syncs unread styling and accessible labels to the static Header entry', async () => {
    render(
      <>
        <AnnouncementBellButton onClick={vi.fn()} />
        <AnnouncementControllerHost locale="zh-CN" idle blocked request={0} />
      </>,
    );
    await act(async () => {
      await vi.runAllTimersAsync();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const button = screen.getByRole('button', { name: '有未读公告' });
    expect(button.classList.contains('is-unread')).toBe(true);
    expect(button.getAttribute('title')).toBe('有未读公告');
  });
});
