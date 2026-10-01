import type { GoPlusReader, GoPlusData } from '../../../../../domains/token-security/goplus-source';
import type { WorkerInput, WorkerOutput } from './types';
import { checkAborted } from './compat';

export function createGoPlusBridge(post: (message: WorkerOutput) => void) {
  let sequence = 0;
  const pending = new Map<number, { resolve: (data: GoPlusData) => void; reject: (error: Error) => void; cleanup: () => void }>();
  const read: GoPlusReader = (chainId, token, maxAgeMs, signal) => {
    checkAborted(signal);
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const abort = () => {
        pending.delete(id);signal.removeEventListener('abort', abort);
        post({ kind: 'goplus-cancel', id });reject(new DOMException('Source request cancelled', 'AbortError'));
      };
      pending.set(id, { resolve, reject, cleanup: () => signal.removeEventListener('abort', abort) });
      signal.addEventListener('abort', abort);
      try { post({ kind: 'goplus-read', id, chainId, token, maxAgeMs }); } catch (error) { pending.delete(id);signal.removeEventListener('abort', abort);reject(error); }
    });
  };
  return { read, receive(message: Extract<WorkerInput, { kind: 'goplus-result' }>) {
    const item = pending.get(message.id);if (!item) return;
    pending.delete(message.id);item.cleanup();
    if (message.result) item.resolve(message.result);else item.reject(new Error(message.error ?? 'GOPLUS_BRIDGE_FAILED'));
  } };
}
