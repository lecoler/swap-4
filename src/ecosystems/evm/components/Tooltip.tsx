import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';

interface TooltipProps {
  label: string;
  content: ComponentChildren;
  children: ComponentChildren;
  className?: string;
  popoverClassName?: string;
}

let tooltipIdSeed = 0;

function renderTooltipContent(content: ComponentChildren): ComponentChildren {
  if (typeof content !== 'string') return content;
  const normalized = content.replace(/\s*\n+\s*/g, '').trim();
  const sentences = normalized.match(/[^。]+。?|。/g)?.map((sentence) => sentence.trim()).filter(Boolean) ?? [];
  if (sentences.length <= 1) return normalized || content;

  return sentences.map((sentence, index) => (
    // 中文说明按句号分行，避免长 tooltip 挤成一整段。
    <span class="tooltip-line" key={`${sentence}-${index}`}>
      {sentence}
    </span>
  ));
}

export function Tooltip(props: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 24, top: 24 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tooltipIdRef = useRef('');
  const ignoreNextFocusRef = useRef(false);
  if (!tooltipIdRef.current) tooltipIdRef.current = `tooltip-${++tooltipIdSeed}`;

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const viewportGap = 24;
    const maxPopoverWidth = Math.min(310, Math.max(160, window.innerWidth - viewportGap * 2));
    const maxLeft = Math.max(viewportGap, window.innerWidth - maxPopoverWidth - viewportGap);
    const left = Math.min(Math.max(viewportGap, rect.left), maxLeft);
    setPosition({ left, top: rect.bottom + 8 });
  };

  const show = () => {
    updatePosition();
    setOpen(true);
  };

  const showFromTouch = (pointerType: string) => {
    // 移动端按住时临时展示，松开后隐藏，避免轻弹层常驻遮挡内容。
    if (pointerType === 'touch' || pointerType === 'pen') {
      ignoreNextFocusRef.current = true;
      show();
    }
  };

  const hideFromTouch = (pointerType: string) => {
    if (pointerType === 'touch' || pointerType === 'pen') setOpen(false);
  };

  const showFromFocus = () => {
    if (ignoreNextFocusRef.current) {
      ignoreNextFocusRef.current = false;
      return;
    }
    show();
  };

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const onFocus = () => showFromFocus();
    const onBlur = () => setOpen(false);
    trigger.addEventListener('focus', onFocus);
    trigger.addEventListener('blur', onBlur);
    return () => {
      trigger.removeEventListener('focus', onFocus);
      trigger.removeEventListener('blur', onBlur);
    };
  }, []);

  const popover =
    open && typeof document !== 'undefined'
      ? createPortal(
          <span
            class={`tooltip-popover ${props.popoverClassName ?? ''}`}
            id={tooltipIdRef.current}
            role="tooltip"
            style={{ left: `${position.left}px`, top: `${position.top}px` }}
          >
            {renderTooltipContent(props.content)}
          </span>,
          document.body,
        )
      : null;

  return (
    <span class="tooltip-root">
      <button
        ref={triggerRef}
        class={`tooltip-trigger ${props.className ?? ''}`}
        type="button"
        aria-label={props.label}
        aria-describedby={open ? tooltipIdRef.current : undefined}
        aria-expanded={open}
        onBlur={() => setOpen(false)}
        onFocus={showFromFocus}
        onFocusIn={showFromFocus}
        onFocusOut={() => setOpen(false)}
        onMouseEnter={show}
        onMouseLeave={() => setOpen(false)}
        onPointerCancel={(event) => hideFromTouch(event.pointerType)}
        onPointerDown={(event) => showFromTouch(event.pointerType)}
        onPointerLeave={(event) => hideFromTouch(event.pointerType)}
        onPointerUp={(event) => hideFromTouch(event.pointerType)}
      >
        {props.children}
      </button>
      {popover}
    </span>
  );
}
