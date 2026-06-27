import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';

type FourMemeModeModule = typeof import('../modes/fourmeme/fourmeme-mode');
type FlapModeModule = typeof import('../modes/flap/flap-mode');
type OpenFourModeModule = typeof import('../modes/openfour/openfour-mode');

export type LoadedInternalMode =
  | { kind: 'fourmeme'; module: FourMemeModeModule }
  | { kind: 'flap'; module: FlapModeModule }
  | { kind: 'openfour'; module: OpenFourModeModule };

const internalModeLoaders: Record<InternalPoolKind, () => Promise<LoadedInternalMode>> = {
  fourmeme: () => import('../modes/fourmeme/fourmeme-mode').then((module) => ({ kind: 'fourmeme', module })),
  flap: () => import('../modes/flap/flap-mode').then((module) => ({ kind: 'flap', module })),
  openfour: () => import('../modes/openfour/openfour-mode').then((module) => ({ kind: 'openfour', module })),
};

const internalModeLoaderCache: Partial<Record<InternalPoolKind, Promise<LoadedInternalMode>>> = {};

export function loadInternalMode(kind: InternalPoolKind): Promise<LoadedInternalMode> {
  internalModeLoaderCache[kind] ??= internalModeLoaders[kind]();
  return internalModeLoaderCache[kind];
}

export function clearInternalModeLoaderCacheForTests(): void {
  delete internalModeLoaderCache.fourmeme;
  delete internalModeLoaderCache.flap;
  delete internalModeLoaderCache.openfour;
}
