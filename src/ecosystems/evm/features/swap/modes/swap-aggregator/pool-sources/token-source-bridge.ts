import type { TokenSourceData, WorkerInput, WorkerOutput } from './types';
import { checkAborted } from './compat';

export function createTokenSourceBridge(post: (message: WorkerOutput) => void) {
  let sequence = 0;
  const pending = new Map<number, { resolve: (data: TokenSourceData[keyof TokenSourceData]) => void; reject: (error: Error) => void; cleanup: () => void }>();
  const reader = <K extends keyof TokenSourceData>(source: K) => (chainId: number, token: string, maxAgeMs: number, signal: AbortSignal): Promise<TokenSourceData[K]> => {
    checkAborted(signal);
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const abort = () => {
        pending.delete(id);signal.removeEventListener('abort', abort);
        post({ kind: 'token-cancel', id });reject(new DOMException('Source request cancelled', 'AbortError'));
      };
      pending.set(id, { resolve: (data) => resolve(data as TokenSourceData[K]), reject, cleanup: () => signal.removeEventListener('abort', abort) });
      signal.addEventListener('abort', abort);
      try { post({ kind: 'token-read', source, id, chainId, token, maxAgeMs }); } catch (error) { pending.delete(id);signal.removeEventListener('abort', abort);reject(error); }
    });
  };
  return { goPlus: reader('goplus'), honeypot: reader('honeypot'), receive(message: Extract<WorkerInput, { kind: 'token-result' }>) {
    const item = pending.get(message.id);if (!item) return;
    pending.delete(message.id);item.cleanup();
    if (message.result) item.resolve(message.result);else item.reject(new Error(message.error ?? 'TOKEN_SOURCE_UNAVAILABLE'));
  } };
}
