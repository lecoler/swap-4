import { useEffect, useState } from 'preact/hooks';
import type { SwapStatus } from '../tx/swap-status';
import type { EditedSide } from '../core/quote-mode';

interface QuoteCriticalWindowInput {
  chainId: number;
  editedSide: EditedSide;
  tokenInAddress?: string;
  tokenOutAddress?: string;
  amount: string;
  currentQuoteKey: string;
  resultKey?: string;
  executablePreviewKey: string;
  status: SwapStatus;
  onChange?: (active: boolean) => void;
}

/** Pauses optional startup work until the user's quote settles or the bounded window ends. */
export function useQuoteCriticalWindow({
  chainId, editedSide, tokenInAddress, tokenOutAddress, amount,
  currentQuoteKey, resultKey, executablePreviewKey, status, onChange,
}: QuoteCriticalWindowInput): readonly [active: boolean, current: boolean] {
  const current = Boolean(currentQuoteKey && (
    resultKey === currentQuoteKey || executablePreviewKey === currentQuoteKey
  ));
  const terminal = ['quoteUnavailable', 'tradingUnavailable', 'rateLimited', 'error'].includes(status);
  const key = amount && Number(amount) > 0 && !current && !terminal
    ? currentQuoteKey || [chainId, editedSide, tokenInAddress?.toLowerCase() ?? '',
        tokenOutAddress?.toLowerCase() ?? '', amount].join(':')
    : '';
  const [timedOutKey, setTimedOutKey] = useState('');
  const active = Boolean(key && timedOutKey !== key);

  useEffect(() => { onChange?.(active); }, [onChange, active]);
  useEffect(() => () => onChange?.(false), [onChange]);
  useEffect(() => {
    if (!key) {
      setTimedOutKey('');
      return undefined;
    }
    const timeout = window.setTimeout(() => setTimedOutKey(key), 12_000);
    return () => window.clearTimeout(timeout);
  }, [key]);

  return [active, current];
}
