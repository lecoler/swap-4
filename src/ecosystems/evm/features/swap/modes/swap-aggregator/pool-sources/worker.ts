import { PoolSourceEngine } from './engine';
import type { WorkerInput, WorkerOutput } from './types';

const engine = new PoolSourceEngine(), subscriptions = new Map<number, () => void>();
const port = globalThis as unknown as { onmessage: (event: MessageEvent<WorkerInput>) => void; postMessage: (value: WorkerOutput) => void };
port.onmessage = ({ data }) => {
  if (data.kind === 'cancel') { subscriptions.get(data.id)?.();subscriptions.delete(data.id);return; }
  subscriptions.set(data.id, engine.subscribe(data.request, data.profile, event => {
    subscriptions.delete(data.id);port.postMessage({ kind: 'result', id: data.id, event });
  }));
};
port.postMessage({ kind: 'ready' });
