import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';

type LazyLoader<TProps> = () => Promise<ComponentType<TProps>>;

export function useLazyComponent<TProps>(
  enabled: boolean,
  loader: LazyLoader<TProps>,
  initialComponent?: ComponentType<TProps>,
) {
  const [Component, setComponent] = useState<ComponentType<TProps> | undefined>(() => initialComponent);

  useEffect(() => {
    if (!enabled || Component) return;
    let active = true;
    void loader()
      .then((LoadedComponent) => {
        if (active) setComponent(() => LoadedComponent);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [Component, enabled, loader]);

  return Component;
}
