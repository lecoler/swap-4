import { fireEvent, render, screen } from '@testing-library/preact';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRef } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { BaseDialog } from '../../src/shared/components/BaseDialog';

const componentCss = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
const dialogExtrasCss = readFileSync(resolve(process.cwd(), 'src/styles/dialog-extras.css'), 'utf8');
const flexGapFallbackCss = readFileSync(
  resolve(process.cwd(), 'src/styles/flex-gap-fallback.css'),
  'utf8',
);

describe('BaseDialog', () => {
  it('locks root and body scrolling whenever a shared dialog is mounted', () => {
    const { rerender } = render(
      <BaseDialog open title="测试弹层" onClose={vi.fn()}>
        内容
      </BaseDialog>,
    );

    expect(document.documentElement.classList.contains('dialog-open')).toBe(true);

    rerender(
      <BaseDialog open={false} title="测试弹层" onClose={vi.fn()}>
        内容
      </BaseDialog>,
    );

    expect(document.documentElement.classList.contains('dialog-open')).toBe(false);
  });

  it('keeps the shared scroll lock while another dialog owner is still open', () => {
    const { rerender } = render(
      <>
        <BaseDialog open title="弹层 A" onClose={vi.fn()}>A</BaseDialog>
        <BaseDialog open title="弹层 B" onClose={vi.fn()}>B</BaseDialog>
      </>,
    );

    rerender(
      <>
        <BaseDialog open={false} title="弹层 A" onClose={vi.fn()}>A</BaseDialog>
        <BaseDialog open title="弹层 B" onClose={vi.fn()}>B</BaseDialog>
      </>,
    );

    expect(document.documentElement.classList.contains('dialog-open')).toBe(true);

    rerender(
      <>
        <BaseDialog open={false} title="弹层 A" onClose={vi.fn()}>A</BaseDialog>
        <BaseDialog open={false} title="弹层 B" onClose={vi.fn()}>B</BaseDialog>
      </>,
    );

    expect(document.documentElement.classList.contains('dialog-open')).toBe(false);
  });

  it('syncs the visual viewport before paint and coalesces later viewport events', () => {
    const originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const originalRequestAnimationFrame = Object.getOwnPropertyDescriptor(window, 'requestAnimationFrame');
    const viewportState = Object.assign(new EventTarget(), {
      height: 468,
      width: 352,
      offsetTop: 12,
      offsetLeft: 4,
    });
    const visualViewport = viewportState as unknown as VisualViewport;
    const removeEventListener = vi.spyOn(viewportState, 'removeEventListener');
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 0;
    const requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
      const frameId = ++nextFrameId;
      pendingFrames.set(frameId, callback);
      return frameId;
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visualViewport });
    Object.defineProperty(window, 'requestAnimationFrame', { configurable: true, value: requestAnimationFrame });

    try {
      const { unmount } = render(
        <BaseDialog open title="测试弹层" onClose={vi.fn()}>
          内容
        </BaseDialog>,
      );
      const backdrop = screen.getByRole('dialog', { name: '测试弹层' });

      expect(backdrop.style.getPropertyValue('--dialog-viewport-height')).toBe('468px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-width')).toBe('352px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-top')).toBe('12px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-left')).toBe('4px');
      expect(backdrop.style.getPropertyValue('--dialog-sheet-body-max-height')).toBe('301px');
      expect(backdrop.style.getPropertyValue('--dialog-centered-body-max-height')).toBe('200px');
      const setProperty = vi.spyOn(backdrop.style, 'setProperty');

      viewportState.height = 420;
      viewportState.width = 340;
      viewportState.offsetTop = 18;
      viewportState.offsetLeft = 7;
      viewportState.dispatchEvent(new Event('scroll'));
      viewportState.dispatchEvent(new Event('resize'));

      expect(requestAnimationFrame).toHaveBeenCalledOnce();
      expect(backdrop.style.getPropertyValue('--dialog-viewport-height')).toBe('468px');
      act(() => {
        const callback = pendingFrames.get(1);
        pendingFrames.delete(1);
        callback?.(16);
      });

      expect(backdrop.style.getPropertyValue('--dialog-viewport-height')).toBe('420px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-width')).toBe('340px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-top')).toBe('18px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-left')).toBe('7px');
      expect(backdrop.style.getPropertyValue('--dialog-sheet-body-max-height')).toBe('261px');
      expect(backdrop.style.getPropertyValue('--dialog-centered-body-max-height')).toBe('172px');
      expect(setProperty).toHaveBeenCalledTimes(6);

      setProperty.mockClear();
      viewportState.dispatchEvent(new Event('scroll'));
      act(() => {
        const callback = pendingFrames.get(2);
        pendingFrames.delete(2);
        callback?.(32);
      });
      expect(setProperty).not.toHaveBeenCalled();

      unmount();
      expect(removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
      expect(removeEventListener).toHaveBeenCalledWith('scroll', expect.any(Function));
    } finally {
      if (originalVisualViewport) Object.defineProperty(window, 'visualViewport', originalVisualViewport);
      else Reflect.deleteProperty(window, 'visualViewport');
      if (originalRequestAnimationFrame) {
        Object.defineProperty(window, 'requestAnimationFrame', originalRequestAnimationFrame);
      } else {
        Reflect.deleteProperty(window, 'requestAnimationFrame');
      }
    }
  });

  it('closes when the backdrop is clicked', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByRole('dialog', { name: '测试弹层' }));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not close when the panel content is clicked', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByText('内容按钮'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('renders header actions without closing the dialog', () => {
    const onClose = vi.fn();
    const onAction = vi.fn();
    render(
      <BaseDialog
        open
        title="测试弹层"
        headerActions={
          <button type="button" onClick={onAction}>
            操作
          </button>
        }
        onClose={onClose}
      >
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByText('操作'));

    expect(onAction).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders a leading title action', () => {
    const onBack = vi.fn();
    render(
      <BaseDialog
        open
        title="测试弹层"
        leadingAction={
          <button type="button" aria-label="返回" onClick={onBack}>
            ←
          </button>
        }
        onClose={vi.fn()}
      >
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByRole('button', { name: '返回' }));

    expect(onBack).toHaveBeenCalledOnce();
  });

  it('uses the localized close label by default', () => {
    render(
      <BaseDialog open title="测试弹层" onClose={vi.fn()}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    expect(screen.getByRole('button', { name: '关闭' }).classList.contains('dialog-close-button')).toBe(true);
  });

  it('normalizes the close button box so its icon stays centered across browser controls', () => {
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*appearance:\s*none;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*display:\s*grid;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*flex:\s*0 0 36px;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*line-height:\s*0;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*padding:\s*0;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*place-items:\s*center;/s);
    expect(componentCss).toMatch(
      /\.dialog-close-button:hover\s*\{[^}]*transform:\s*none;/s,
    );
    expect(componentCss).toMatch(/button:focus-visible:not\(:disabled\)\s*\{[^}]*transform:\s*none;/s);
  });

  it('stages mobile token sheets without transforming their complex legacy compositor tree', () => {
    expect(componentCss).toMatch(
      /@keyframes dialogSheetSlideUp\s*\{[^}]*transform:\s*translateY\(var\(--dialog-sheet-entry-offset, 20px\)\);/s,
    );
    expect(componentCss).toMatch(
      /(?:^|\n)\.dialog\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*min-height:\s*0;/s,
    );
    expect(componentCss).toMatch(/animation:\s*dialogSheetSlideUp var\(--motion-normal\) both;/);
    expect(componentCss).toMatch(
      /\.dialog\.token-dialog-flow\s*\{[^}]*--dialog-sheet-entry-offset:\s*var\(--dialog-viewport-height, 100vh\);/s,
    );
    expect(componentCss).toMatch(
      /html\.no-flex-gap \.dialog\.token-dialog-flow\s*\{[^}]*animation-name:\s*none;[^}]*margin-bottom:\s*-100vh;[^}]*transition:\s*margin-bottom var\(--motion-normal\);/s,
    );
    expect(componentCss).toMatch(
      /html\.no-flex-gap \.dialog\.token-dialog-flow-entry-ready\s*\{[^}]*margin-bottom:\s*0;/s,
    );
    expect(componentCss).toMatch(/\.token-dialog\s*\{[^}]*max-width:\s*460px;[^}]*padding:\s*18px;/s);
    expect(dialogExtrasCss).not.toMatch(/(?:^|\n)\.token-dialog\s*\{/);
    expect(componentCss).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.dialog-backdrop\s*\{[^}]*align-items:\s*flex-end;/s);
    expect(componentCss).toMatch(/\.dialog-backdrop\.dialog-backdrop-centered\s*\{[^}]*align-items:\s*center;/s);
    expect(componentCss).toMatch(
      /html\.no-flex-gap \.dialog-backdrop\s*\{[^}]*flex-direction:\s*column;[^}]*justify-content:\s*flex-end;/s,
    );
    expect(componentCss).toMatch(
      /html\.no-flex-gap \.dialog-backdrop\.dialog-backdrop-centered\s*\{[^}]*justify-content:\s*center;/s,
    );
    expect(componentCss).toMatch(/\.dialog-backdrop\s*\{[^}]*left:\s*var\(--dialog-viewport-left, 0px\);[^}]*right:\s*auto;[^}]*width:\s*var\(--dialog-viewport-width, 100%\);/s);
    expect(componentCss).toMatch(/\.dialog-panel:focus\s*\{[^}]*outline:\s*0;/s);
    expect(componentCss).toMatch(/html\.pointer-input button:focus:not\(:disabled\)[\s\S]*?outline:\s*0;/);
  });

  it('gives tall dialog content an explicit legacy-safe scrolling flex area', () => {
    expect(componentCss).toMatch(
      /\.dialog-body\s*\{[^}]*-webkit-overflow-scrolling:\s*touch;[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*min-width:\s*0;[^}]*overflow-x:\s*hidden;[^}]*overflow-y:\s*auto;[^}]*touch-action:\s*pan-y;/s,
    );
    expect(flexGapFallbackCss).not.toMatch(
      /html\.no-flex-gap \.dialog-backdrop:not\(\.dialog-backdrop-centered\) \.dialog-panel\s*\{[^}]*height:/s,
    );
    expect(flexGapFallbackCss).toMatch(
      /html\.no-flex-gap \.dialog-backdrop:not\(\.dialog-backdrop-centered\) \.dialog-body\s*\{[^}]*flex:\s*0 1 auto;[^}]*height:\s*auto;[^}]*max-height:\s*calc\(85vh - 96px\);[^}]*max-height:\s*var\(--dialog-sheet-body-max-height,/s,
    );
    expect(componentCss).toMatch(
      /@media \(max-width: 640px\)[\s\S]*?\.dialog-body\s*\{[^}]*max-height:\s*calc\(85vh - 96px\);[^}]*max-height:\s*var\(--dialog-sheet-body-max-height,/,
    );
    expect(flexGapFallbackCss).toMatch(
      /html\.no-flex-gap \.dialog-backdrop-centered \.dialog-body\s*\{[^}]*flex:\s*0 1 auto;[^}]*height:\s*auto;[^}]*max-height:\s*calc\(60vh - 80px\);[^}]*max-height:\s*var\(--dialog-centered-body-max-height,/s,
    );
  });

  it('can hide the visual title without removing the accessible dialog name', () => {
    render(
      <BaseDialog open title="代币详情" hideTitle onClose={vi.fn()}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    const dialog = screen.getByRole('dialog', { name: '代币详情' });
    expect(dialog.querySelector('h2')).toBeNull();
    expect(dialog.querySelector('.dialog-header-title-hidden')).toBeTruthy();
    expect(screen.getByRole('button', { name: '关闭' })).toBeTruthy();
  });

  it('does not refocus the initial field on open-dialog rerenders', async () => {
    vi.useFakeTimers();
    const focusSpy = vi.spyOn(HTMLInputElement.prototype, 'focus');
    const searchRef = createRef<HTMLInputElement>();
    const firstClose = vi.fn();
    const secondClose = vi.fn();

    const { rerender } = render(
      <BaseDialog open title="测试弹层" initialFocusRef={searchRef} onClose={firstClose}>
        <input ref={searchRef} aria-label="搜索" />
      </BaseDialog>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(focusSpy).toHaveBeenCalledTimes(1);

    rerender(
      <BaseDialog open title="测试弹层" initialFocusRef={searchRef} onClose={secondClose}>
        <input ref={searchRef} aria-label="搜索" />
      </BaseDialog>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(focusSpy).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(firstClose).not.toHaveBeenCalled();
    expect(secondClose).toHaveBeenCalledOnce();

    focusSpy.mockRestore();
    vi.useRealTimers();
  });

  it('can focus the panel instead of the initial field', async () => {
    vi.useFakeTimers();
    const searchRef = createRef<HTMLInputElement>();

    render(
      <BaseDialog open title="测试弹层" initialFocusRef={searchRef} focusPanelOnOpen onClose={vi.fn()}>
        <input ref={searchRef} aria-label="搜索" />
      </BaseDialog>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(document.activeElement).toBe(screen.getByRole('dialog').querySelector('.dialog-panel'));
    expect(document.activeElement).not.toBe(screen.getByRole('textbox', { name: '搜索' }));
    vi.useRealTimers();
  });
});
