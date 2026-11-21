import { useEffect } from 'preact/hooks';
import { readUserPreferences } from '../../../../shared/preferences/user-preferences';
import { createScanAssist } from '../../domains/limit-orders/scan-assist/assist';

export function LimitScanHost() {
  useEffect(() => {
    const supported = Boolean(navigator.locks && typeof AbortSignal.any === 'function' && globalThis.crypto?.randomUUID);
    if (!supported || readUserPreferences().swap.limitScanEnabled === false) return;
    const worker = createScanAssist();
    worker.start();
    return worker.stop;
  }, []);
  return null;
}
