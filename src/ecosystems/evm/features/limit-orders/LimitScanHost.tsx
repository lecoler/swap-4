import { useEffect, useState } from 'preact/hooks';
import { t } from '../../../../shared/i18n';
import { readUserPreferences, setUserPreference } from '../../../../shared/preferences/user-preferences';
import type { ScanState } from '../../domains/limit-orders/scan-assist/assist';

export function LimitScanHost({ showControl }: { showControl: boolean }) {
  const [enabled, setEnabled] = useState(() => readUserPreferences().swap.limitScanEnabled !== false);
  const [state, setState] = useState<ScanState>('idle');
  const supported = Boolean(navigator.locks && typeof AbortSignal.any === 'function' && globalThis.crypto?.randomUUID);
  useEffect(() => {
    if (!enabled || !supported) return;
    let active = true, stop: (() => void) | undefined;
    void import('../../domains/limit-orders/scan-assist/assist').then(({ createScanAssist }) => {
      if (!active) return;
      const worker = createScanAssist((s) => { if (active) setState(s); });
      stop = worker.stop; worker.start();
    }).catch(() => { if (active) setState('backoff'); });
    return () => { active = false; stop?.(); };
  }, [enabled, supported]);
  return showControl ? <label class="limit-note"><input type="checkbox" checked={enabled && supported} disabled={!supported}
    onChange={(e) => { const checked = e.currentTarget.checked; setEnabled(checked); setState('idle'); setUserPreference('swap', 'limitScanEnabled', checked); }} />
    {t('Participate in anonymous quote scanning')}
    {enabled && supported && state === 'backoff' && <> · {t('Quote scan temporarily unavailable')}</>}
  </label> : null;
}
