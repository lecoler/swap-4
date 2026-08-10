import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';

interface BaseDialogProps {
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
  focusPanelOnOpen?: boolean;
  mobilePlacement?: 'sheet' | 'center';
  footer?: ComponentChildren;
  children: ComponentChildren;
  onClose: () => void;
}

export function BaseDialog(props: BaseDialogProps) {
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

  useEffect(() => {
    if (!props.open) return;
    document.documentElement.classList.add('dialog-open');
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timeout = window.setTimeout(() => {
      const target = focusPanelOnOpenRef.current ? panelRef.current : initialFocusRef.current?.current;
      target?.focus();
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeDisabledRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('keydown', onKeyDown);
      document.documentElement.classList.remove('dialog-open');
      // 弹层关闭后把焦点还给触发按钮，键盘用户不会迷失位置。
      previousFocusRef.current?.focus();
    };
  }, [props.open]);

  useEffect(() => {
    if (!props.open) return;
    const backdrop = backdropRef.current;
    const visualViewport = window.visualViewport;
    if (!backdrop || !visualViewport) return;

    const syncVisualViewport = () => {
      backdrop.style.setProperty('--dialog-viewport-height', `${visualViewport.height}px`);
      backdrop.style.setProperty('--dialog-viewport-width', `${visualViewport.width}px`);
      backdrop.style.setProperty('--dialog-viewport-top', `${visualViewport.offsetTop}px`);
      backdrop.style.setProperty('--dialog-viewport-left', `${visualViewport.offsetLeft}px`);
      backdrop.style.setProperty(
        '--dialog-sheet-body-max-height',
        `${Math.max(0, Math.floor(visualViewport.height * 0.85 - 96))}px`,
      );
      backdrop.style.setProperty(
        '--dialog-centered-body-max-height',
        `${Math.max(0, Math.floor(visualViewport.height * 0.6 - 80))}px`,
      );
    };

    syncVisualViewport();
    visualViewport.addEventListener('resize', syncVisualViewport);
    visualViewport.addEventListener('scroll', syncVisualViewport);
    return () => {
      visualViewport.removeEventListener('resize', syncVisualViewport);
      visualViewport.removeEventListener('scroll', syncVisualViewport);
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
        <div class={`dialog-body ${props.bodyClassName ?? ''}`}>{props.children}</div>
        {props.footer ? <div class="dialog-footer">{props.footer}</div> : null}
      </div>
    </div>
  );
}
