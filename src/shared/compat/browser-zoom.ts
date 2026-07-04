const zoomKeys = new Set(['+', '-', '=', '0']);

function preventDefault(event: Event): void {
  event.preventDefault();
}

function shouldBlockKeyboardZoom(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && zoomKeys.has(event.key);
}

export function installBrowserZoomGuard(targetWindow: Window = window): () => void {
  const targetDocument = targetWindow.document;
  const wheelOptions: AddEventListenerOptions = { passive: false };
  const gestureOptions: AddEventListenerOptions = { passive: false };

  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey) event.preventDefault();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (shouldBlockKeyboardZoom(event)) event.preventDefault();
  };

  targetWindow.addEventListener('wheel', onWheel, wheelOptions);
  targetWindow.addEventListener('keydown', onKeyDown);
  targetDocument.addEventListener('gesturestart', preventDefault, gestureOptions);
  targetDocument.addEventListener('gesturechange', preventDefault, gestureOptions);
  targetDocument.addEventListener('gestureend', preventDefault, gestureOptions);

  return () => {
    targetWindow.removeEventListener('wheel', onWheel, wheelOptions);
    targetWindow.removeEventListener('keydown', onKeyDown);
    targetDocument.removeEventListener('gesturestart', preventDefault, gestureOptions);
    targetDocument.removeEventListener('gesturechange', preventDefault, gestureOptions);
    targetDocument.removeEventListener('gestureend', preventDefault, gestureOptions);
  };
}
