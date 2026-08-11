interface MobileDialogDragExpandOptions {
  backdrop: HTMLDivElement;
  body: HTMLDivElement;
  frame: HTMLDivElement;
  panel: HTMLDivElement;
  initialHeight: number;
  maxHeight: number;
}

interface DragPoint {
  x: number;
  y: number;
}

const MOBILE_DIALOG_BREAKPOINT = 640;
const MOBILE_DIALOG_VIEWPORT_MARGIN = 8;
const DIALOG_ENTRY_FALLBACK_MS = 240;
const DRAG_AXIS_THRESHOLD = 4;
const HEIGHT_EPSILON = 0.5;
const INTERACTIVE_DRAG_TARGET = 'a, button, input, textarea, select, [contenteditable="true"]';

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function formatPixelValue(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

function setStyleProperty(style: CSSStyleDeclaration, property: string, value: string): void {
  if (style.getPropertyValue(property) !== value) style.setProperty(property, value);
}

function getViewportHeight(): number {
  return window.visualViewport?.height ?? window.innerHeight;
}

function getViewportWidth(): number {
  return window.visualViewport?.width ?? window.innerWidth;
}

function getAvailableHeight(maxHeight: number): number {
  const viewportLimit = Math.max(0, Math.floor(getViewportHeight() - MOBILE_DIALOG_VIEWPORT_MARGIN));
  return Math.min(Math.max(0, Math.floor(maxHeight)), viewportLimit);
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(INTERACTIVE_DRAG_TARGET));
}

export function attachMobileDialogDragExpand(options: MobileDialogDragExpandOptions): () => void {
  const { backdrop, body, frame, panel } = options;
  const style = backdrop.style;
  const visualViewport = window.visualViewport;
  const getInitialHeight = () => getAvailableHeight(options.initialHeight);
  let entryComplete = false;
  let measuredContentHeight: number | undefined;
  let currentHeight = getInitialHeight();
  let expandedHeight = currentHeight;
  let dragStartPoint: DragPoint | undefined;
  let dragStartHeight = currentHeight;
  let dragAxis: 'pending' | 'vertical' | 'cancelled' = 'pending';
  let pendingDragHeight = currentHeight;
  let entryFallbackTimer = 0;
  let measurementFrame = 0;
  let viewportFrame = 0;
  let dragFrame = 0;

  backdrop.dataset.dialogDragExpandReady = 'true';

  const syncDragState = () => {
    const canExpand = entryComplete && expandedHeight - currentHeight > HEIGHT_EPSILON;
    backdrop.dataset.dialogExpandable = canExpand ? 'true' : 'false';
    backdrop.dataset.dialogExpanded = entryComplete && !canExpand ? 'true' : 'false';
  };

  const writeCurrentHeight = (height: number) => {
    currentHeight = clamp(height, getInitialHeight(), expandedHeight);
    setStyleProperty(style, '--dialog-current-height', formatPixelValue(currentHeight));
    syncDragState();
  };

  const syncHeightRange = () => {
    const initialHeight = getInitialHeight();
    const availableHeight = Math.max(initialHeight, getAvailableHeight(options.maxHeight));
    expandedHeight = measuredContentHeight === undefined
      ? initialHeight
      : Math.max(initialHeight, Math.min(measuredContentHeight, availableHeight));
    setStyleProperty(style, '--dialog-max-height', formatPixelValue(expandedHeight));
    writeCurrentHeight(currentHeight || initialHeight);
  };

  const scheduleHeightRangeSync = () => {
    if (!entryComplete || viewportFrame) return;
    viewportFrame = window.requestAnimationFrame(() => {
      viewportFrame = 0;
      if (getViewportWidth() <= MOBILE_DIALOG_BREAKPOINT) syncHeightRange();
    });
  };

  const completeEntry = () => {
    if (entryComplete) return;
    entryComplete = true;
    backdrop.dataset.dialogEntryComplete = 'true';
    if (entryFallbackTimer) {
      window.clearTimeout(entryFallbackTimer);
      entryFallbackTimer = 0;
    }
    measurementFrame = window.requestAnimationFrame(() => {
      measurementFrame = 0;
      if (getViewportWidth() > MOBILE_DIALOG_BREAKPOINT) return;
      const initialHeight = getInitialHeight();
      const renderedPanelHeight = panel.clientHeight || initialHeight;
      const bodyOverflowHeight = Math.max(0, body.scrollHeight - body.clientHeight);
      measuredContentHeight = Math.ceil(renderedPanelHeight + bodyOverflowHeight);
      currentHeight = initialHeight;
      syncHeightRange();
    });
  };

  const onEntryAnimationEnd = (event: AnimationEvent) => {
    if (event.target === frame && event.animationName === 'dialogHeightOpen') completeEntry();
  };

  const canStartDrag = (target: EventTarget | null): boolean => (
    entryComplete
      && measuredContentHeight !== undefined
      && expandedHeight - currentHeight > HEIGHT_EPSILON
      && body.scrollTop <= HEIGHT_EPSILON
      && !isInteractiveTarget(target)
  );

  const startDrag = (point: DragPoint, target: EventTarget | null): void => {
    if (!canStartDrag(target)) return;
    dragStartPoint = point;
    dragStartHeight = currentHeight;
    dragAxis = 'pending';
    backdrop.dataset.dialogDragging = 'true';
  };

  const moveDrag = (point: DragPoint): boolean => {
    if (!dragStartPoint || dragAxis === 'cancelled') return false;
    const deltaX = point.x - dragStartPoint.x;
    const deltaY = dragStartPoint.y - point.y;
    if (dragAxis === 'pending') {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < DRAG_AXIS_THRESHOLD) return false;
      if (Math.abs(deltaX) > Math.abs(deltaY)) {
        dragAxis = 'cancelled';
        backdrop.dataset.dialogDragging = 'false';
        return false;
      }
      dragAxis = 'vertical';
    }

    pendingDragHeight = clamp(dragStartHeight + deltaY, getInitialHeight(), expandedHeight);
    if (!dragFrame) {
      dragFrame = window.requestAnimationFrame(() => {
        dragFrame = 0;
        writeCurrentHeight(pendingDragHeight);
      });
    }
    return true;
  };

  const endDrag = (): void => {
    dragStartPoint = undefined;
    dragAxis = 'pending';
    backdrop.dataset.dialogDragging = 'false';
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    startDrag({ x: event.clientX, y: event.clientY }, event.target);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!event.isPrimary || !moveDrag({ x: event.clientX, y: event.clientY })) return;
    event.preventDefault();
  };

  const onPointerEnd = (event: PointerEvent) => {
    if (event.isPrimary) endDrag();
  };

  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    startDrag({ x: touch.clientX, y: touch.clientY }, event.target);
  };

  const onTouchMove = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      endDrag();
      return;
    }
    const touch = event.touches[0];
    if (!moveDrag({ x: touch.clientX, y: touch.clientY })) return;
    event.preventDefault();
  };

  frame.addEventListener('animationend', onEntryAnimationEnd);
  visualViewport?.addEventListener('resize', scheduleHeightRangeSync);
  visualViewport?.addEventListener('scroll', scheduleHeightRangeSync);
  if (!visualViewport) window.addEventListener('resize', scheduleHeightRangeSync);

  const supportsPointerEvents = typeof window.PointerEvent === 'function';
  if (supportsPointerEvents) {
    body.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
  } else {
    body.addEventListener('touchstart', onTouchStart);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', endDrag);
    window.addEventListener('touchcancel', endDrag);
  }

  entryFallbackTimer = window.setTimeout(completeEntry, DIALOG_ENTRY_FALLBACK_MS);

  return () => {
    frame.removeEventListener('animationend', onEntryAnimationEnd);
    visualViewport?.removeEventListener('resize', scheduleHeightRangeSync);
    visualViewport?.removeEventListener('scroll', scheduleHeightRangeSync);
    if (!visualViewport) window.removeEventListener('resize', scheduleHeightRangeSync);
    if (supportsPointerEvents) {
      body.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
    } else {
      body.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', endDrag);
      window.removeEventListener('touchcancel', endDrag);
    }
    if (entryFallbackTimer) window.clearTimeout(entryFallbackTimer);
    if (measurementFrame) window.cancelAnimationFrame(measurementFrame);
    if (viewportFrame) window.cancelAnimationFrame(viewportFrame);
    if (dragFrame) window.cancelAnimationFrame(dragFrame);
    style.removeProperty('--dialog-current-height');
    style.removeProperty('--dialog-max-height');
    delete backdrop.dataset.dialogDragExpandReady;
    delete backdrop.dataset.dialogEntryComplete;
    delete backdrop.dataset.dialogExpandable;
    delete backdrop.dataset.dialogExpanded;
    delete backdrop.dataset.dialogDragging;
  };
}
