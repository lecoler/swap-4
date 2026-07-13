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
  footer?: ComponentChildren;
  children: ComponentChildren;
  onClose: () => void;
}

export function BaseDialog(props: BaseDialogProps) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const initialFocusRef = useRef(props.initialFocusRef);
  const onCloseRef = useRef(props.onClose);
  const closeDisabledRef = useRef(props.closeDisabled);
  const closeOnBackdrop = props.closeOnBackdrop ?? true;
  initialFocusRef.current = props.initialFocusRef;
  onCloseRef.current = props.onClose;
  closeDisabledRef.current = props.closeDisabled;

  useEffect(() => {
    if (!props.open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timeout = window.setTimeout(() => initialFocusRef.current?.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeDisabledRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('keydown', onKeyDown);
      // 弹层关闭后把焦点还给触发按钮，键盘用户不会迷失位置。
      previousFocusRef.current?.focus();
    };
  }, [props.open]);

  if (!props.open) return null;

  const closeFromBackdrop = () => {
    if (closeOnBackdrop && !props.closeDisabled) props.onClose();
  };

  return (
    <div
      class="dialog-backdrop"
      role="dialog"
      aria-label={props.ariaLabel ?? props.title}
      aria-modal="true"
      onClick={closeFromBackdrop}
    >
      <div class={`dialog dialog-panel ${props.panelClassName ?? ''}`} onClick={(event) => event.stopPropagation()}>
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
              <button class="icon-button" type="button" aria-label={props.closeLabel ?? t('Close')} onClick={props.onClose}>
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
