import type { ComponentChildren, RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';

export interface BaseDialogProps {
  open: boolean;
  title: string;
  ariaLabel?: string;
  hideTitle?: boolean;
  panelClassName?: string;
  bodyClassName?: string;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  closeDisabled?: boolean;
  leadingAction?: ComponentChildren;
  headerActions?: ComponentChildren;
  initialFocusRef?: RefObject<HTMLElement>;
  bodyRef?: RefObject<HTMLDivElement>;
  focusPanelOnOpen?: boolean;
  mobileHeight: 'compact' | 'standard' | 'tall' | number;
  mobilePlacement?: 'bottom' | 'center';
  footer?: ComponentChildren;
  children: ComponentChildren;
  onClose: () => void;
}

const activeDialogLocks = new Set<object>();

function getMobileDialogHeight(
  viewportHeight: number,
  placement: BaseDialogProps['mobilePlacement'],
  profile: BaseDialogProps['mobileHeight'],
): number {
  const availableHeight = Math.max(0, Math.floor(viewportHeight - 8));
  if (placement === 'center') {
    return Math.min(560, Math.floor(viewportHeight * 0.6), availableHeight);
  }
  if (typeof profile === 'number') {
    return Math.min(Math.max(0, Math.floor(profile)), availableHeight);
  }
  if (profile === 'compact') return Math.min(420, availableHeight);
  if (profile === 'tall') return Math.min(Math.floor(viewportHeight * 0.85), availableHeight);
  return Math.min(600, Math.floor(viewportHeight * 0.75), availableHeight);
}

function acquireDialogLock(owner: object): void {
  activeDialogLocks.add(owner);
  document.documentElement.classList.add('dialog-open');
}

function releaseDialogLock(owner: object): boolean {
  activeDialogLocks.delete(owner);
  if (activeDialogLocks.size) return false;
  document.documentElement.classList.remove('dialog-open');
  return true;
}

export function BaseDialog(props: BaseDialogProps) {
  const dialogLockOwnerRef = useRef<object>({});
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const initialFocusRef = useRef(props.initialFocusRef);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusPanelOnOpenRef = useRef(props.focusPanelOnOpen);
  const onCloseRef = useRef(props.onClose);
  const closeDisabledRef = useRef(props.closeDisabled);
  const closeOnBackdrop = props.closeOnBackdrop ?? true;
  initialFocusRef.current = props.initialFocusRef;
  focusPanelOnOpenRef.current = props.focusPanelOnOpen;
  onCloseRef.current = props.onClose;
  closeDisabledRef.current = props.closeDisabled;

  useLayoutEffect(() => {
    if (!props.open) return;
    acquireDialogLock(dialogLockOwnerRef.current);
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timeout = window.setTimeout(() => {
      const target = focusPanelOnOpenRef.current ? panelRef.current : initialFocusRef.current?.current;
      target?.focus({ preventScroll: true });
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeDisabledRef.current) onCloseRef.current();
    };
    const style = backdropRef.current!.style;
    const visualViewport = window.visualViewport;
    let scheduledFrame = 0;
    const setViewportProperty = (property: string, value: string) => {
      if (style.getPropertyValue(property) !== value) style.setProperty(property, value);
    };
    const syncVisualViewport = () => {
      const viewportHeight = visualViewport?.height ?? window.innerHeight;
      const viewportWidth = visualViewport?.width ?? window.innerWidth;
      setViewportProperty('--dialog-viewport-height', `${viewportHeight}px`);
      setViewportProperty('--dialog-viewport-width', `${viewportWidth}px`);
      setViewportProperty('--dialog-viewport-top', `${visualViewport?.offsetTop ?? 0}px`);
      setViewportProperty('--dialog-viewport-left', `${visualViewport?.offsetLeft ?? 0}px`);
      setViewportProperty('--dialog-target-height', `${getMobileDialogHeight(
        viewportHeight,
        props.mobilePlacement,
        props.mobileHeight,
      )}px`);
    };
    const scheduleVisualViewportSync = () => {
      if (scheduledFrame) return;
      scheduledFrame = requestAnimationFrame(() => {
        scheduledFrame = 0;
        syncVisualViewport();
      });
    };

    // 首帧绘制前同步一次，避免旧 WebView 先按布局视口绘制、下一帧再跳到可视视口。
    syncVisualViewport();
    visualViewport?.addEventListener('resize', scheduleVisualViewportSync);
    visualViewport?.addEventListener('scroll', scheduleVisualViewportSync);
    if (!visualViewport) window.addEventListener('resize', scheduleVisualViewportSync);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('keydown', onKeyDown);
      visualViewport?.removeEventListener('resize', scheduleVisualViewportSync);
      visualViewport?.removeEventListener('scroll', scheduleVisualViewportSync);
      if (!visualViewport) window.removeEventListener('resize', scheduleVisualViewportSync);
      if (scheduledFrame) cancelAnimationFrame(scheduledFrame);
      // 仅最后一个共享弹层关闭时解锁并恢复焦点，避免弹层交接期间误解锁页面。
      if (releaseDialogLock(dialogLockOwnerRef.current)) previousFocusRef.current?.focus();
    };
  }, [props.open]);

  if (!props.open) return null;

  const closeFromBackdrop = () => {
    if (closeOnBackdrop && !props.closeDisabled) props.onClose();
  };

  return (
    <div
      ref={backdropRef}
      class={`dialog-backdrop${props.mobilePlacement === 'center' ? ' dialog-backdrop-centered' : ''}`}
      role="dialog"
      aria-label={props.ariaLabel ?? props.title}
      aria-modal="true"
      onClick={closeFromBackdrop}
    >
      <div class="dialog-motion-frame">
        <div
          ref={panelRef}
          class={`dialog dialog-panel ${props.panelClassName ?? ''}`}
          tabIndex={props.focusPanelOnOpen ? -1 : undefined}
          onClick={(event) => event.stopPropagation()}
        >
          <div class={`dialog-header w-row-between ${props.hideTitle ? 'dialog-header-title-hidden' : ''}`}>
            {props.hideTitle ? null : (
              <div class="dialog-title-group w-row">
                {props.leadingAction}
                <h2>{props.title}</h2>
              </div>
            )}
            <div class="dialog-header-actions w-row">
              {props.headerActions}
              {props.closeDisabled ? null : (
                <button
                  class="icon-button dialog-close-button"
                  type="button"
                  aria-label={props.closeLabel ?? t('Close')}
                  onClick={props.onClose}
                >
                  <span class="close-icon" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <div ref={props.bodyRef} class={`dialog-body ${props.bodyClassName ?? ''}`}>{props.children}</div>
          {props.footer ? <div class="dialog-footer">{props.footer}</div> : null}
        </div>
      </div>
    </div>
  );
}
