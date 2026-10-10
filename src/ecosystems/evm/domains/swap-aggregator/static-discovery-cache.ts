/** Bounded memory memo for deterministic structures, never pool state or quotes. */
export function createStaticDiscoveryCache<T>(limit: number) {
  const entries = new Map<string, T>();
  return (key: string, create: () => T): T => {
    const cached = entries.get(key);
    if (cached !== undefined) {
      entries.delete(key);
      entries.set(key, cached);
      return cached;
    }
    const value = create();
    entries.set(key, value);
    if (entries.size > limit) entries.delete(entries.keys().next().value!);
    return value;
  };
}
