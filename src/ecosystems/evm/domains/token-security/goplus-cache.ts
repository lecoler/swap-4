export interface GoPlusData { payload: Record<string, unknown> | null; fetchedAt: number }

/** Small synchronous store; importing risk state must not load HTTP providers. */
export const goPlusDataStore = new Map<string, GoPlusData>();
export function freshGoPlusData(store: Map<string, GoPlusData>, key: string, maxAge: number, now = Date.now()) {
  const entry = store.get(key);
  return entry && now >= entry.fetchedAt && now - entry.fetchedAt <= maxAge ? entry : undefined;
}
