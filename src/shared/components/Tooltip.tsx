import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { HelpCircleIcon } from './HelpCircleIcon';
import './tooltip.css';

interface TooltipProps {
  label: string;
  content: ComponentChildren;
  children?: ComponentChildren;
  className?: string;
  placement?: TooltipPreferredPlacement;
  popoverClassName?: string;
  touchBehavior?: 'press' | 'toggle';
  autoOpen?: boolean;
}

let tooltipIdSeed = 0;
type TooltipPortalRenderer = typeof import('./tooltip-portal').renderTooltipPortal;
let tooltipPortalRendererPromise: Promise<TooltipPortalRenderer> | undefined;

function loadTooltipPortalRenderer(): Promise<TooltipPortalRenderer> {
  tooltipPortalRendererPromise ??= import('./tooltip-portal')
    .then((module) => module.renderTooltipPortal)
    .catch((error) => {
      tooltipPortalRendererPromise = undefined;
      throw error;
    });
  return tooltipPortalRendererPromise;
}

type TooltipPlacement = 'top' | 'bottom';
export type TooltipPreferredPlacement =
  | 'auto'
  | 'top-start'
  | 'top'
  | 'top-end'
  | 'bottom-start'
  | 'bottom'
  | 'bottom-end';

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
  placement?: TooltipPreferredPlacement;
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
  const preferredPlacement = input.placement ?? 'auto';
  const viewportGap = input.viewportGap ?? 24;
  const popoverWidth = Math.min(input.popover.width, Math.max(160, input.viewport.width - viewportGap * 2));
  const maxLeft = Math.max(viewportGap, input.viewport.width - popoverWidth - viewportGap);
  const horizontalAlignment = preferredPlacement.endsWith('-end')
    ? 'end'
    : preferredPlacement.endsWith('-start')
      ? 'start'
      : preferredPlacement === 'auto'
        ? 'start'
        : 'center';
  const alignedLeft = horizontalAlignment === 'end'
    ? input.triggerRect.right - popoverWidth
    : horizontalAlignment === 'center'
      ? input.triggerRect.left + (input.triggerRect.width - popoverWidth) / 2
      : input.triggerRect.left;
  const left = Math.min(Math.max(viewportGap, alignedLeft), maxLeft);
  const availableHeight = Math.max(80, input.viewport.height - viewportGap * 2);
  const popoverHeight = Math.min(input.popover.height, availableHeight);
  const bottomTop = input.triggerRect.bottom + gap;
  const topTop = input.triggerRect.top - popoverHeight - gap;
  const shouldUseTop = preferredPlacement.startsWith('top')
    || (preferredPlacement === 'auto'
      && bottomTop + popoverHeight > input.viewport.height - viewportGap
      && topTop >= viewportGap);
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
  const explicitLines = content.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  if (explicitLines.length > 1) {
    return explicitLines.map((line, index) => (
      <span class="tooltip-line" key={`${line}-${index}`}>
        {line}
      </span>
    ));
  }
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
  const [portalRenderer, setPortalRenderer] = useState<TooltipPortalRenderer>();
  const [positionReady, setPositionReady] = useState(false);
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
  const showFromFocusRef = useRef<() => void>(() => undefined);
  const showRequestRef = useRef(0);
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
        placement: props.placement,
      }),
    );
    setPositionReady(true);
  };

  const show = () => {
    if (open) {
      updatePosition();
      return;
    }
    setPositionReady(false);
    const request = ++showRequestRef.current;
    void (portalRenderer ? Promise.resolve(portalRenderer) : loadTooltipPortalRenderer())
      .then((renderer) => {
        if (showRequestRef.current !== request) return;
        setPortalRenderer(() => renderer);
        setOpen(true);
      })
      .catch(() => undefined);
  };

  const hide = useCallback(() => {
    showRequestRef.current += 1;
    setOpen(false);
  }, []);

  const showFromTouch = (pointerType: string) => {
    if (pointerType === 'touch' || pointerType === 'pen') {
      ignoreNextFocusRef.current = true;
      if (props.touchBehavior === 'toggle') {
        if (open) {
          hide();
        } else {
          show();
        }
        return;
      }
      show();
    }
  };

  const hideFromTouch = (pointerType: string) => {
    if (props.touchBehavior === 'toggle') return;
    if (pointerType === 'touch' || pointerType === 'pen') hide();
  };

  const showFromFocus = () => {
    if (ignoreNextFocusRef.current) {
      ignoreNextFocusRef.current = false;
      return;
    }
    show();
  };
  showFromFocusRef.current = showFromFocus;

  useEffect(() => {
    if (props.autoOpen) showFromFocusRef.current();
  }, [props.autoOpen]);

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;
    updatePosition();
  }, [open, props.placement]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, props.placement]);

  useEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const onFocus = () => showFromFocusRef.current();
    const onBlur = hide;
    trigger.addEventListener('focus', onFocus);
    trigger.addEventListener('blur', onBlur);
    return () => {
      trigger.removeEventListener('focus', onFocus);
      trigger.removeEventListener('blur', onBlur);
    };
  }, [hide]);

  useEffect(() => {
    if (!open || props.touchBehavior !== 'toggle') return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && triggerRef.current?.contains(target)) return;
      hide();
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
  }, [hide, open, props.touchBehavior]);

  const popover =
    open && portalRenderer && typeof document !== 'undefined'
      ? portalRenderer(
          <span
            ref={popoverRef}
            class={`tooltip-popover ${props.popoverClassName ?? ''}`}
            data-placement={position.placement}
            data-position-ready={positionReady ? 'true' : 'false'}
            id={tooltipIdRef.current}
            role="tooltip"
            style={{
              left: `${position.left}px`,
              maxHeight: `${position.maxHeight}px`,
              top: `${position.top}px`,
              visibility: positionReady ? 'visible' : 'hidden',
            }}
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
        onMouseEnter={show}
        onMouseLeave={hide}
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
