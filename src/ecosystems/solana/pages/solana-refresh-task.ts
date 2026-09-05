import type { RefreshTask } from '../../../shared/scheduler/global-refresh-scheduler';

export function registerSolanaRefreshTask(task: RefreshTask): () => void {
  let active = true;
  let unregister: (() => void) | undefined;
  void import('../../../shared/scheduler/global-refresh-scheduler')
    .then(({ globalRefreshScheduler }) => {
      if (!active) return;
      const handle = globalRefreshScheduler.register(task);
      unregister = () => handle.unregister();
    })
    .catch(() => undefined);
  return () => {
    active = false;
    unregister?.();
  };
}
