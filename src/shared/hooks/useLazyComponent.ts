import type { ComponentType } from 'preact';
import { useMemo } from 'preact/hooks';
import { createLazyModuleLoader } from '../async/lazy-module';
import { useAsyncResource } from './use-async-resource';

type LazyLoader<TProps> = () => Promise<ComponentType<TProps>>;

/** Visible lazy content can render status and a user-controlled retry action. */
export function useLazyComponentResource<TProps>(enabled: boolean, loader: LazyLoader<TProps>, initialComponent?: ComponentType<TProps>) {
  const load = useMemo(() => createLazyModuleLoader(loader), [loader]);
  const resource = useAsyncResource({ key: loader, enabled: enabled && !initialComponent,
    load, retryDelayMs: 1000, retryOnOnline: true });
  return { ...resource, Component: initialComponent ?? resource.value };
}

/** Nonvisual hosts use the same bounded loading lifecycle without rendering a fallback. */
export function useLazyComponent<TProps>(enabled: boolean, loader: LazyLoader<TProps>, initialComponent?: ComponentType<TProps>) {
  return useLazyComponentResource(enabled, loader, initialComponent).Component;
}
