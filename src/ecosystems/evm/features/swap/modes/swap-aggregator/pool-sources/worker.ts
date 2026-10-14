import { PoolSourceEngine } from './engine';
import type { WorkerInput, WorkerOutput } from './types';
import { createTokenSourceBridge } from './token-source-bridge';

const port = globalThis as unknown as { onmessage: (event: MessageEvent<WorkerInput>) => void; postMessage: (value: WorkerOutput) => void };
const bridge = createTokenSourceBridge((message) => port.postMessage(message));
const engine = new PoolSourceEngine(undefined, bridge.goPlus, bridge.honeypot), subscriptions = new Map<number, () => void>();
port.onmessage = ({ data }) => {
  if (data.kind === 'token-result') { bridge.receive(data);return; }
  if (data.kind === 'cancel') { subscriptions.get(data.id)?.();subscriptions.delete(data.id);return; }
  subscriptions.set(data.id, engine.subscribe(data.request, data.profile, (event) => {
    subscriptions.delete(data.id);port.postMessage({ kind: 'result', id: data.id, event });
  }));
};
port.postMessage({ kind: 'ready' });
