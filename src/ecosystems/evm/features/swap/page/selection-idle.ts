import { requestDelayedRefreshIdleCallback } from '../../../../../shared/scheduler/global-refresh-scheduler';
import {
  SEED_QUOTE_FALLBACK_DELAY_MS,
  SEED_QUOTE_IDLE_TIMEOUT_MS,
  SEED_QUOTE_MIN_DELAY_MS,
} from './swap-page-constants';

export function scheduleSelectionOrchestratorIdle(callback: () => void): () => void {
  // 选币总事件在首屏稳定后的 idle 阶段执行，避免链上读取抢占初始渲染。
  return requestDelayedRefreshIdleCallback(
    callback,
    SEED_QUOTE_IDLE_TIMEOUT_MS,
    SEED_QUOTE_FALLBACK_DELAY_MS,
    SEED_QUOTE_MIN_DELAY_MS,
    'selection-orchestrator',
  );
}

export function scheduleSelectionOrchestrator(callback: () => void, interactive: boolean): () => void {
  if (!interactive) return scheduleSelectionOrchestratorIdle(callback);
  const handle = window.setTimeout(callback, 0);
  return () => window.clearTimeout(handle);
}
