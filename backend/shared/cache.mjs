/** Process-wide public data cache; callers supply a complete, user-independent identity. */
export function createSharedCache({ now = Date.now, ttlMs = 5000, maxEntries = 128, maxBytes = 16 * 1024 * 1024 } = {}) {
  const cache = new Map(), pending = new Map();let bytes = 0;
  const remove = (key) => { const item = cache.get(key);if (item) bytes -= item.bytes;cache.delete(key); };
  const get = (key) => {
    const item = cache.get(key), at = now();
    if (item && at >= item.at && at < item.expiresAt) return item;
    remove(key);
  };
  const set = (key, value, expiresAt = now() + ttlMs) => {
    const at = now(), expiry = Math.min(expiresAt, at + ttlMs);
    const size = Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(value));
    if (expiry <= at || size > maxBytes) return;
    remove(key);cache.set(key, { value, at, expiresAt: expiry, bytes: size });bytes += size;
    while (cache.size > maxEntries || bytes > maxBytes) remove(cache.keys().next().value);
  };
  const run = (key, signal, load) => {
    if (signal.aborted) return Promise.reject(signal.reason);
    const saved = get(key);
    if (saved) return Promise.resolve(saved.value);
    let job = pending.get(key);
    if (!job) {
      job = { controller: new AbortController(), consumers: 0, settled: false };
      const owner = job;
      job.promise = Promise.resolve().then(() => {
        owner.controller.signal.throwIfAborted();return load(owner.controller.signal);
      }).then(({ value, cacheable = true, expiresAt }) => {
        if (!owner.controller.signal.aborted && cacheable) set(key, value, expiresAt);
        return value;
      }).finally(() => { owner.settled = true;if (pending.get(key) === owner) pending.delete(key); });
      pending.set(key, job);
    }
    job.consumers++;
    return new Promise((resolve, reject) => {
      let released = false;
      const release = () => {
        if (released) return;released = true;signal.removeEventListener('abort', cancel);job.consumers--;
        if (!job.consumers && !job.settled) {
          if (pending.get(key) === job) pending.delete(key);
          job.controller.abort();
        }
      };
      const cancel = () => { release();reject(signal.reason); };
      signal.addEventListener('abort', cancel, { once: true });
      job.promise.then((value) => { release();resolve(value); }, (error) => { release();reject(error); });
      if (signal.aborted) cancel();
    });
  };
  return { get, set, run };
}
