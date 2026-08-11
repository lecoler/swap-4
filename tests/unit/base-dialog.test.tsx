import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRef } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { BaseDialog } from '../../src/shared/components/BaseDialog';
import { MobileDragExpandableBaseDialog } from '../../src/shared/components/MobileDragExpandableBaseDialog';

const componentCss = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
const dialogExtrasCss = readFileSync(resolve(process.cwd(), 'src/styles/dialog-extras.css'), 'utf8');
const baseDialogSource = readFileSync(
  resolve(process.cwd(), 'src/shared/components/BaseDialog.tsx'),
  'utf8',
);
const dragExpandSource = readFileSync(
  resolve(process.cwd(), 'src/shared/components/mobile-dialog-drag-expand.ts'),
  'utf8',
);
const flexGapFallbackCss = readFileSync(
  resolve(process.cwd(), 'src/styles/flex-gap-fallback.css'),
  'utf8',
);

describe('BaseDialog', () => {
  it('locks root and body scrolling whenever a shared dialog is mounted', () => {
    const { rerender } = render(
      <BaseDialog open title="测试弹层" mobileHeight="standard" onClose={vi.fn()}>
        内容
      </BaseDialog>,
    );

    expect(document.documentElement.classList.contains('dialog-open')).toBe(true);

    rerender(
      <BaseDialog open={false} title="测试弹层" mobileHeight="standard" onClose={vi.fn()}>
        内容
      </BaseDialog>,
    );

    expect(document.documentElement.classList.contains('dialog-open')).toBe(false);
  });

  it('keeps the shared scroll lock while another dialog owner is still open', () => {
    const { rerender } = render(
      <>
        <BaseDialog open title="弹层 A" mobileHeight="standard" onClose={vi.fn()}>A</BaseDialog>
        <BaseDialog open title="弹层 B" mobileHeight="standard" onClose={vi.fn()}>B</BaseDialog>
      </>,
    );

    rerender(
      <>
        <BaseDialog open={false} title="弹层 A" mobileHeight="standard" onClose={vi.fn()}>A</BaseDialog>
        <BaseDialog open title="弹层 B" mobileHeight="standard" onClose={vi.fn()}>B</BaseDialog>
      </>,
    );

    expect(document.documentElement.classList.contains('dialog-open')).toBe(true);

    rerender(
      <>
        <BaseDialog open={false} title="弹层 A" mobileHeight="standard" onClose={vi.fn()}>A</BaseDialog>
        <BaseDialog open={false} title="弹层 B" mobileHeight="standard" onClose={vi.fn()}>B</BaseDialog>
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
        <BaseDialog open title="测试弹层" mobileHeight="standard" onClose={vi.fn()}>
          内容
        </BaseDialog>,
      );
      const backdrop = screen.getByRole('dialog', { name: '测试弹层' });

      expect(backdrop.style.getPropertyValue('--dialog-viewport-height')).toBe('468px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-width')).toBe('352px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-top')).toBe('12px');
      expect(backdrop.style.getPropertyValue('--dialog-viewport-left')).toBe('4px');
      expect(backdrop.style.getPropertyValue('--dialog-target-height')).toBe('351px');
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
      expect(backdrop.style.getPropertyValue('--dialog-target-height')).toBe('315px');
      expect(setProperty).toHaveBeenCalledTimes(5);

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

  it('resolves preset and explicit mobile heights without measuring content', () => {
    const originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const visualViewport = Object.assign(new EventTarget(), {
      height: 800,
      width: 390,
      offsetTop: 0,
      offsetLeft: 0,
    }) as unknown as VisualViewport;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visualViewport });

    try {
      const { unmount } = render(
        <>
          <BaseDialog open title="紧凑" mobileHeight="compact" onClose={vi.fn()}>内容</BaseDialog>
          <BaseDialog open title="标准" mobileHeight="standard" onClose={vi.fn()}>内容</BaseDialog>
          <BaseDialog open title="高屏" mobileHeight="tall" onClose={vi.fn()}>内容</BaseDialog>
          <BaseDialog open title="指定高度" mobileHeight={580} onClose={vi.fn()}>内容</BaseDialog>
          <BaseDialog open title="视口上限" mobileHeight={900} onClose={vi.fn()}>内容</BaseDialog>
          <BaseDialog open title="居中" mobileHeight="tall" mobilePlacement="center" onClose={vi.fn()}>内容</BaseDialog>
        </>,
      );

      expect(screen.getByRole('dialog', { name: '紧凑' }).style.getPropertyValue('--dialog-target-height')).toBe('420px');
      expect(screen.getByRole('dialog', { name: '标准' }).style.getPropertyValue('--dialog-target-height')).toBe('600px');
      expect(screen.getByRole('dialog', { name: '高屏' }).style.getPropertyValue('--dialog-target-height')).toBe('680px');
      expect(screen.getByRole('dialog', { name: '指定高度' }).style.getPropertyValue('--dialog-target-height')).toBe('580px');
      expect(screen.getByRole('dialog', { name: '视口上限' }).style.getPropertyValue('--dialog-target-height')).toBe('792px');
      expect(screen.getByRole('dialog', { name: '居中' }).style.getPropertyValue('--dialog-target-height')).toBe('480px');
      expect(baseDialogSource).not.toMatch(/scrollHeight|offsetHeight|getBoundingClientRect|ResizeObserver/);
      unmount();
    } finally {
      if (originalVisualViewport) Object.defineProperty(window, 'visualViewport', originalVisualViewport);
      else Reflect.deleteProperty(window, 'visualViewport');
    }
  });

  it('measures one expanded height after entry and caps drag expansion to the visual viewport', async () => {
    const originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const originalPointerEvent = Object.getOwnPropertyDescriptor(window, 'PointerEvent');
    const viewportState = Object.assign(new EventTarget(), {
      height: 568,
      width: 390,
      offsetTop: 0,
      offsetLeft: 0,
    });
    const visualViewport = viewportState as unknown as VisualViewport;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visualViewport });
    Object.defineProperty(window, 'PointerEvent', { configurable: true, value: undefined });

    const rendered = render(
      <MobileDragExpandableBaseDialog
        open
        title="可拉伸弹层"
        mobileHeight={278}
        mobileDragExpandMaxHeight={600}
        onClose={vi.fn()}
      >
        长内容
      </MobileDragExpandableBaseDialog>,
    );

    try {
      const dialog = screen.getByRole('dialog', { name: '可拉伸弹层' });
      const frame = dialog.querySelector<HTMLElement>('.dialog-motion-frame')!;
      const panel = dialog.querySelector<HTMLElement>('.dialog-panel')!;
      const body = dialog.querySelector<HTMLElement>('.dialog-body')!;
      Object.defineProperty(panel, 'clientHeight', { configurable: true, value: 278 });
      Object.defineProperty(body, 'clientHeight', { configurable: true, value: 180 });
      Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 700 });

      await waitFor(() => expect(dialog.dataset.dialogDragExpandReady).toBe('true'));
      fireEvent.animationEnd(frame, { animationName: 'dialogHeightOpen' });

      await waitFor(() => {
        expect(dialog.style.getPropertyValue('--dialog-max-height')).toBe('560px');
      });
      expect(dialog.style.getPropertyValue('--dialog-target-height')).toBe('278px');
      expect(dialog.style.getPropertyValue('--dialog-current-height')).toBe('278px');
      expect(dialog.dataset.dialogExpandable).toBe('true');

      fireEvent.touchStart(body, {
        touches: [{ identifier: 1, clientX: 100, clientY: 500, target: body }],
      });
      fireEvent.touchMove(window, {
        touches: [{ identifier: 1, clientX: 100, clientY: 300, target: body }],
      });
      fireEvent.touchEnd(window, { touches: [] });
      await waitFor(() => {
        expect(dialog.style.getPropertyValue('--dialog-current-height')).toBe('478px');
      });

      fireEvent.touchStart(body, {
        touches: [{ identifier: 1, clientX: 100, clientY: 500, target: body }],
      });
      fireEvent.touchMove(window, {
        touches: [{ identifier: 1, clientX: 100, clientY: 0, target: body }],
      });
      fireEvent.touchEnd(window, { touches: [] });
      await waitFor(() => {
        expect(dialog.style.getPropertyValue('--dialog-current-height')).toBe('560px');
      });
      expect(dialog.dataset.dialogExpanded).toBe('true');
      expect(dialog.dataset.dialogExpandable).toBe('false');

      viewportState.height = 420;
      viewportState.dispatchEvent(new Event('resize'));
      await waitFor(() => {
        expect(dialog.style.getPropertyValue('--dialog-max-height')).toBe('412px');
        expect(dialog.style.getPropertyValue('--dialog-current-height')).toBe('412px');
      });
      expect(dragExpandSource.match(/scrollHeight/g)).toHaveLength(1);
      expect(dragExpandSource).not.toMatch(/ResizeObserver|getBoundingClientRect|offsetHeight/);
    } finally {
      rendered.unmount();
      if (originalVisualViewport) Object.defineProperty(window, 'visualViewport', originalVisualViewport);
      else Reflect.deleteProperty(window, 'visualViewport');
      if (originalPointerEvent) Object.defineProperty(window, 'PointerEvent', originalPointerEvent);
      else Reflect.deleteProperty(window, 'PointerEvent');
    }
  });

  it('closes when the backdrop is clicked', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" mobileHeight="standard" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByRole('dialog', { name: '测试弹层' }));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not close when the panel content is clicked', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" mobileHeight="standard" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByText('内容按钮'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" mobileHeight="standard" onClose={onClose}>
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
        mobileHeight="standard"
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
        mobileHeight="standard"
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
      <BaseDialog open title="测试弹层" mobileHeight="standard" onClose={vi.fn()}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    expect(screen.getByRole('button', { name: '关闭' }).classList.contains('dialog-close-button')).toBe(true);
  });

  it('normalizes the close button box so its icon stays centered across browser controls', () => {
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*appearance:\s*none;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*align-items:\s*center;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*display:\s*flex;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*flex:\s*0 0 36px;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*justify-content:\s*center;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*line-height:\s*0;/s);
    expect(componentCss).toMatch(/\.dialog-close-button\s*\{[^}]*padding:\s*0;/s);
    expect(componentCss).toMatch(
      /\.dialog-close-button:hover\s*\{[^}]*transform:\s*none;/s,
    );
    expect(componentCss).toMatch(/button:focus-visible:not\(:disabled\)\s*\{[^}]*transform:\s*none;/s);
  });

  it('reveals every mobile bottom dialog through the fixed-height base frame', () => {
    expect(componentCss).toMatch(
      /@keyframes dialogHeightOpen\s*\{[^}]*height:\s*0;/s,
    );
    expect(componentCss).toMatch(
      /(?:^|\n)\.dialog\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*min-height:\s*0;/s,
    );
    expect(componentCss).toMatch(
      /@media \(max-width: 640px\)[\s\S]*?\.dialog-motion-frame\s*\{[^}]*animation:\s*dialogHeightOpen 200ms linear both;[^}]*height:\s*var\(--dialog-current-height,[^}]*max-height:\s*var\(--dialog-max-height,[^}]*overflow:\s*hidden;/s,
    );
    expect(componentCss).toMatch(/\.dialog-motion-frame\s*\{[^}]*transition:\s*none;/s);
    expect(componentCss).toMatch(
      /@media \(max-width: 640px\)[\s\S]*?\.dialog-motion-frame > \.dialog\s*\{[^}]*animation:\s*none;[^}]*height:\s*var\(--dialog-current-height,[^}]*max-height:\s*var\(--dialog-max-height,/s,
    );
    expect(componentCss).toMatch(/(?:^|\n)\.dialog\s*\{[^}]*transition:\s*none;/s);
    expect(componentCss).toMatch(
      /\.dialog-backdrop-centered \.dialog-motion-frame\s*\{[^}]*animation:\s*none;/s,
    );
    expect(componentCss).toMatch(
      /\.dialog-backdrop\[data-dialog-entry-complete='true'\] \.dialog-motion-frame\s*\{[^}]*animation:\s*none;/s,
    );
    expect(componentCss).toMatch(
      /\.dialog-backdrop\[data-dialog-expandable='true'\] \.dialog-body\s*\{[^}]*touch-action:\s*none;/s,
    );
    expect(componentCss).not.toMatch(/dialogSheetSlideUp|dialog-sheet-entry-offset|token-dialog-flow-entry-ready/);
    expect(componentCss).toMatch(/\.token-dialog\s*\{[^}]*max-width:\s*460px;[^}]*padding:\s*18px;/s);
    expect(dialogExtrasCss).not.toMatch(/(?:^|\n)\.token-dialog\s*\{/);
    expect(componentCss).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.dialog-backdrop\s*\{[^}]*align-items:\s*flex-end;/s);
    expect(componentCss).toMatch(/\.dialog-backdrop\.dialog-backdrop-centered\s*\{[^}]*align-items:\s*center;/s);
    expect(componentCss).toMatch(/\.dialog-backdrop\s*\{[^}]*left:\s*var\(--dialog-viewport-left, 0px\);[^}]*right:\s*auto;[^}]*width:\s*var\(--dialog-viewport-width, 100%\);/s);
    expect(componentCss).toMatch(/\.dialog-panel:focus\s*\{[^}]*outline:\s*0;/s);
    expect(componentCss).toMatch(/html\.pointer-input button:focus:not\(:disabled\)[\s\S]*?outline:\s*0;/);
  });

  it('keeps fixed panels on traditional flex while the body owns long-content scrolling', () => {
    expect(componentCss).toMatch(
      /\.dialog-body\s*\{[^}]*-webkit-overflow-scrolling:\s*touch;[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*min-width:\s*0;[^}]*overflow-x:\s*hidden;[^}]*overflow-y:\s*auto;[^}]*touch-action:\s*pan-y;/s,
    );
    expect(componentCss).toMatch(/\.dialog-header\s*\{[^}]*flex:\s*0 0 auto;/s);
    expect(componentCss).toMatch(/\.dialog-footer\s*\{[^}]*flex:\s*0 0 auto;/s);
    expect(flexGapFallbackCss).not.toMatch(/\.dialog(?:-|\s|\.)/);
    expect(componentCss).not.toMatch(/\.dialog(?:-motion-frame)?\s*\{[^}]*display:\s*grid;/s);
  });

  it('can hide the visual title without removing the accessible dialog name', () => {
    render(
      <BaseDialog open title="代币详情" hideTitle mobileHeight="standard" onClose={vi.fn()}>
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
      <BaseDialog open title="测试弹层" initialFocusRef={searchRef} mobileHeight="standard" onClose={firstClose}>
        <input ref={searchRef} aria-label="搜索" />
      </BaseDialog>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(focusSpy).toHaveBeenCalledTimes(1);

    rerender(
      <BaseDialog open title="测试弹层" initialFocusRef={searchRef} mobileHeight="standard" onClose={secondClose}>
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
      <BaseDialog open title="测试弹层" initialFocusRef={searchRef} focusPanelOnOpen mobileHeight="standard" onClose={vi.fn()}>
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
