import { open, stat } from 'node:fs/promises';
import { GraphError } from './errors.mjs';

export const GRAPH_KEYS_FILE = '/etc/muskswap-proxy/graph-keys.json';
export const MAX_CONFIG_BYTES = 16384;
const invalid = () => new Error('GRAPH_KEYS_CONFIG_INVALID');

export function validateKeys(keys) {
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > 32
    || keys.some((key) => typeof key !== 'string' || !/^[a-fA-F0-9]{32}$/.test(key))
    || new Set(keys.map((key) => key.toLowerCase())).size !== keys.length) throw invalid();
  return Object.freeze([...keys]);
}

export function parseKeyConfig(raw) {
  try {
    if (Buffer.byteLength(raw) > MAX_CONFIG_BYTES) throw invalid();
    const config = JSON.parse(raw);
    if (!config || config.version !== 1 || typeof config.revision !== 'string'
      || !/^[A-Za-z0-9-]{1,64}$/.test(config.revision)
      || Object.keys(config).some((key) => !['version', 'revision', 'keys'].includes(key))) throw invalid();
    return Object.freeze({ version: 1, revision: config.revision, keys: validateKeys(config.keys) });
  } catch { throw invalid(); }
}

export async function readKeyConfig(filename) {
  let file;
  try {
    file = await open(filename, 'r');
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_CONFIG_BYTES) throw invalid();
    const buffer = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_CONFIG_BYTES) throw invalid();
    return parseKeyConfig(buffer.subarray(0, bytesRead).toString('utf8'));
  } catch { throw invalid(); } finally { await file?.close(); }
}

// Request-driven reload: one metadata check/second, no idle polling or upstream probe.
// Atomic replacement is performed by the installer. Invalid changes keep last good config.
export function createKeyStore(filename = GRAPH_KEYS_FILE, { now = Date.now, intervalMs = 1000 } = {}) {
  let current, fingerprint, pending, nextCheck = 0, checked = false;
  return {
    async get() {
      if (!pending && (!checked || now() >= nextCheck)) {
        checked = true;nextCheck = now() + intervalMs;
        pending = (async () => {
          try {
            const info = await stat(filename);
            const next = `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
            if (next !== fingerprint) {
              const loaded = await readKeyConfig(filename);
              current = loaded;fingerprint = next;
            }
          } catch { /* Never log raw file content, parser errors or credentials. */ }
        })().finally(() => { pending = undefined; });
      }
      await pending;
      if (!current) throw new GraphError('SUBGRAPH_KEYS_UNAVAILABLE', 503);
      return current;
    },
  };
}
