import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { HelpCircleIcon } from './HelpCircleIcon';

interface TooltipProps {
  label: string;
  content: ComponentChildren;
  children?: ComponentChildren;
  className?: string;
  popoverClassName?: string;
}

let tooltipIdSeed = 0;

type TooltipPlacement = 'top' | 'bottom';

interface TooltipRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface TooltipPositionInput {
  triggerRect: TooltipRectLike;
  viewport: { width: number; height: number };
  popover: { width: number; height: number };
  gap?: number;
  viewportGap?: number;
}

export interface TooltipPosition {
  left: number;
  top: number;
  placement: TooltipPlacement;
  maxHeight: number;
}

export function computeTooltipPosition(input: TooltipPositionInput): TooltipPosition {
  const gap = input.gap ?? 8;
  const viewportGap = input.viewportGap ?? 24;
  const popoverWidth = Math.min(input.popover.width, Math.max(160, input.viewport.width - viewportGap * 2));
  const maxLeft = Math.max(viewportGap, input.viewport.width - popoverWidth - viewportGap);
  const left = Math.min(Math.max(viewportGap, input.triggerRect.left), maxLeft);
  const availableHeight = Math.max(80, input.viewport.height - viewportGap * 2);
  const popoverHeight = Math.min(input.popover.height, availableHeight);
  const bottomTop = input.triggerRect.bottom + gap;
  const topTop = input.triggerRect.top - popoverHeight - gap;
  const shouldUseTop = bottomTop + popoverHeight > input.viewport.height - viewportGap && topTop >= viewportGap;
  const unclampedTop = shouldUseTop ? topTop : bottomTop;
  const top = Math.min(Math.max(viewportGap, unclampedTop), input.viewport.height - viewportGap - popoverHeight);

  return {
    left,
    top,
    placement: shouldUseTop ? 'top' : 'bottom',
    maxHeight: availableHeight,
  };
}

function renderTooltipContent(content: ComponentChildren): ComponentChildren {
  if (typeof content !== 'string') return content;
  const normalized = content.replace(/\s*\n+\s*/g, '').trim();
  const sentences = normalized.match(/[^。]+。?|。/g)?.map((sentence) => sentence.trim()).filter(Boolean) ?? [];
  if (sentences.length <= 1) return normalized || content;

  return sentences.map((sentence, index) => (
    <span class="tooltip-line" key={`${sentence}-${index}`}>
      {sentence}
    </span>
  ));
}

export function Tooltip(props: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<TooltipPosition>({
    left: 24,
    top: 24,
    placement: 'bottom',
    maxHeight: 240,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const tooltipIdRef = useRef('');
  const ignoreNextFocusRef = useRef(false);
  if (!tooltipIdRef.current) tooltipIdRef.current = `tooltip-${++tooltipIdSeed}`;

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const popoverRect = popoverRef.current?.getBoundingClientRect();
    setPosition(
      computeTooltipPosition({
        triggerRect: rect,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        popover: {
          width: popoverRect?.width ?? Math.min(310, Math.max(160, window.innerWidth - 48)),
          height: popoverRect?.height ?? 40,
        },
      }),
    );
  };

  const show = () => {
    updatePosition();
    setOpen(true);
  };

  const showFromTouch = (pointerType: string) => {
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
            ref={popoverRef}
            class={`tooltip-popover ${props.popoverClassName ?? ''}`}
            data-placement={position.placement}
            id={tooltipIdRef.current}
            role="tooltip"
            style={{ left: `${position.left}px`, top: `${position.top}px`, maxHeight: `${position.maxHeight}px` }}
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
        {props.children ?? <HelpCircleIcon />}
      </button>
      {popover}
    </span>
  );
}
