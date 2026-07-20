import { useEffect, useRef, useState } from 'preact/hooks';

const TOKEN_FALLBACK_SRC = '/assets/fallback/token.svg';
const loadedSources = new Set<string>();
const pendingSlots: Array<() => void> = [];
const MAX_CONCURRENT_IMAGES = 2;
let activeImages = 0;

function drainSlots(): void {
  while (activeImages < MAX_CONCURRENT_IMAGES && pendingSlots.length > 0) {
    const start = pendingSlots.shift();
    if (!start) return;
    activeImages += 1;
    start();
  }
}

function requestImageSlot(start: (release: () => void) => void): () => void {
  let queued = true;
  let released = false;
  const run = () => {
    if (!queued) {
      activeImages -= 1;
      drainSlots();
      return;
    }
    queued = false;
    start(() => {
      if (released) return;
      released = true;
      activeImages -= 1;
      drainSlots();
    });
  };
  pendingSlots.push(run);
  drainSlots();
  return () => {
    if (!queued) return;
    queued = false;
    const index = pendingSlots.indexOf(run);
    if (index >= 0) pendingSlots.splice(index, 1);
  };
}

function initials(symbol: string): string {
  return symbol.trim().slice(0, 2).toUpperCase() || '?';
}

interface DeferredTokenImageProps {
  src: string;
  symbol: string;
}

export function DeferredTokenImage({ src, symbol }: DeferredTokenImageProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const releaseRef = useRef<(() => void) | undefined>();
  const [activeSrc, setActiveSrc] = useState(() => loadedSources.has(src) ? src : '');
  const [loaded, setLoaded] = useState(() => loadedSources.has(src));

  useEffect(() => {
    releaseRef.current?.();
    releaseRef.current = undefined;
    setLoaded(loadedSources.has(src));
    setActiveSrc(loadedSources.has(src) ? src : '');
    if (loadedSources.has(src)) return undefined;

    let cancelled = false;
    let cancelSlot: (() => void) | undefined;
    const queue = () => {
      cancelSlot = requestImageSlot((release) => {
        if (cancelled) {
          release();
          return;
        }
        releaseRef.current = release;
        setActiveSrc(src);
      });
    };

    if (typeof IntersectionObserver === 'undefined' || !rootRef.current) {
      queue();
    } else {
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        queue();
      }, { rootMargin: '240px 0px' });
      observer.observe(rootRef.current);
      return () => {
        cancelled = true;
        observer.disconnect();
        cancelSlot?.();
        releaseRef.current?.();
        releaseRef.current = undefined;
      };
    }

    return () => {
      cancelled = true;
      cancelSlot?.();
      releaseRef.current?.();
      releaseRef.current = undefined;
    };
  }, [src]);

  const complete = () => {
    loadedSources.add(activeSrc);
    setLoaded(true);
    releaseRef.current?.();
    releaseRef.current = undefined;
  };

  const fail = () => {
    releaseRef.current?.();
    releaseRef.current = undefined;
    if (activeSrc !== TOKEN_FALLBACK_SRC) {
      setActiveSrc(TOKEN_FALLBACK_SRC);
      return;
    }
    setActiveSrc('');
  };

  return (
    <span ref={rootRef} class="token-ranking-logo-shell" aria-hidden={!activeSrc ? 'true' : undefined}>
      <span class="token-ranking-logo-placeholder">{initials(symbol)}</span>
      {activeSrc ? (
        <img
          class="token-ranking-logo"
          src={activeSrc}
          alt={symbol}
          width="38"
          height="38"
          decoding="async"
          loading="lazy"
          fetchPriority="low"
          data-loaded={loaded ? 'true' : 'false'}
          onLoad={complete}
          onError={fail}
        />
      ) : null}
    </span>
  );
}
