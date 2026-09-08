import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../../shared/i18n';
import type { SolanaQuoteRequest } from '../domains/quote';
import type { SolanaToken, SolanaTrade } from '../domains/types';
import { formatSolanaUnits } from '../domains/amount';
import { isSolanaWrapPair } from '../domains/wrap-pair';
import { registerSolanaRefreshTask } from './solana-refresh-task';

const SOLANA_QUOTE_DEBOUNCE_MS = 350;
const SOLANA_QUOTE_REFRESH_INTERVAL_MS = 1500;
const SOLANA_QUOTE_CRITICAL_WINDOW_MS = 12_000;
const loadSolanaQuoteRuntime = () => import('../domains/quote');
interface ActiveSolanaQuoteRequest {
  key: string;
  request: SolanaQuoteRequest;
  outputToken: SolanaToken;
}

function formatTokenAmount(raw: string | undefined, token: SolanaToken | undefined): string {
  if (!raw || !token) return '';
  return formatSolanaUnits(BigInt(raw), token.decimals);
}

interface SolanaQuoteInput {
  payToken?: SolanaToken;
  receiveToken?: SolanaToken;
  rawPayAmount?: bigint;
  slippageBps: number;
  autoSlippage: boolean;
  setReceiveAmount: (amount: string) => void;
}

/** Owns Solana quote timing and latest-context checks; execution stays in the page. */
export function useSolanaQuote({ payToken, receiveToken, rawPayAmount, slippageBps, autoSlippage, setReceiveAmount }: SolanaQuoteInput) {
  const [quote, setQuote] = useState<SolanaTrade>();
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteRefreshing, setQuoteRefreshing] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [timedOutQuoteKey, setTimedOutQuoteKey] = useState('');
  const quoteRequestRef = useRef<ActiveSolanaQuoteRequest>();
  const quoteRef = useRef<SolanaTrade>();
  const quoteKeyRef = useRef('');
  const quoteInFlightKeyRef = useRef('');
  const quoteRefreshingKeyRef = useRef('');
  const activeQuoteRequest = useMemo<ActiveSolanaQuoteRequest | undefined>(() => {
    if (!rawPayAmount || rawPayAmount <= 0n || !payToken || !receiveToken) return undefined;
    if (isSolanaWrapPair(payToken.mint, receiveToken.mint)) return undefined;
    const rawAmount = rawPayAmount.toString();
    return {
      key: [
        payToken.mint,
        receiveToken.mint,
        rawAmount,
        slippageBps,
        autoSlippage ? 'auto' : 'manual',
        payToken.isToken2022 ? 'in-token2022' : '',
        receiveToken.isToken2022 ? 'out-token2022' : '',
      ].join('|'),
      outputToken: receiveToken,
      request: {
        inputMint: payToken.mint,
        outputMint: receiveToken.mint,
        rawAmount,
        slippageBps,
        dynamicSlippage: autoSlippage,
        inputToken: payToken,
        outputToken: receiveToken,
        hasToken2022: payToken.isToken2022 || receiveToken.isToken2022 ? true : undefined,
      },
    };
  }, [autoSlippage, payToken, rawPayAmount, receiveToken, slippageBps]);
  quoteRequestRef.current = activeQuoteRequest;
  const activeQuoteKey = activeQuoteRequest?.key ?? '';
  const quoteCriticalWindowActive = Boolean(activeQuoteKey && quoteLoading && timedOutQuoteKey !== activeQuoteKey);

  useEffect(() => {
    setTimedOutQuoteKey('');
    if (!activeQuoteKey) {
      return;
    }
    // Background refreshes and slow/failing services cannot indefinitely starve optional content.
    const timeout = window.setTimeout(() => setTimedOutQuoteKey(activeQuoteKey), SOLANA_QUOTE_CRITICAL_WINDOW_MS);
    return () => window.clearTimeout(timeout);
  }, [activeQuoteKey]);

  const runQuoteRequest = useCallback(async (mode: 'initial' | 'refresh') => {
    const active = quoteRequestRef.current;
    if (!active) return;
    const requestKey = active.key;
    if (quoteInFlightKeyRef.current === requestKey) return;
    quoteInFlightKeyRef.current = requestKey;
    if (mode === 'refresh') {
      quoteRefreshingKeyRef.current = requestKey;
      setQuoteRefreshing(true);
    }
    if (mode === 'initial' || !quoteRef.current) setQuoteLoading(true);
    if (mode === 'initial') setQuoteError('');

    try {
      const runtime = await loadSolanaQuoteRuntime();
      const trade = await runtime.fetchSolanaQuote(active.request);
      if (quoteRequestRef.current?.key !== requestKey) return;
      quoteRef.current = trade;
      quoteKeyRef.current = requestKey;
      setQuote(trade);
      setReceiveAmount(formatTokenAmount(trade.outputAmount, active.outputToken));
      setQuoteError('');
    } catch (error) {
      if (quoteRequestRef.current?.key !== requestKey) return;
      const hadCurrentQuote = Boolean(quoteRef.current && quoteKeyRef.current === requestKey);
      if (!hadCurrentQuote || mode === 'initial') {
        quoteRef.current = undefined;
        quoteKeyRef.current = '';
        setQuote(undefined);
        setReceiveAmount('');
      }
      setQuoteError(error instanceof Error ? error.message : t('No quote'));
    } finally {
      if (quoteInFlightKeyRef.current === requestKey) quoteInFlightKeyRef.current = '';
      if (mode === 'refresh' && quoteRefreshingKeyRef.current === requestKey) {
        quoteRefreshingKeyRef.current = '';
        setQuoteRefreshing(false);
      }
      if (quoteRequestRef.current?.key === requestKey) setQuoteLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!rawPayAmount || rawPayAmount <= 0n || !payToken || !receiveToken) {
      quoteRef.current = undefined;
      quoteKeyRef.current = '';
      quoteInFlightKeyRef.current = '';
      quoteRefreshingKeyRef.current = '';
      setQuote(undefined);
      setReceiveAmount('');
      setQuoteError('');
      setQuoteLoading(false);
      setQuoteRefreshing(false);
      return;
    }
    if (isSolanaWrapPair(payToken.mint, receiveToken.mint)) {
      quoteRef.current = undefined;
      quoteKeyRef.current = '';
      quoteInFlightKeyRef.current = '';
      quoteRefreshingKeyRef.current = '';
      setQuote(undefined);
      setReceiveAmount(formatSolanaUnits(rawPayAmount, receiveToken.decimals));
      setQuoteError('');
      setQuoteLoading(false);
      setQuoteRefreshing(false);
      return;
    }
    if (!activeQuoteRequest) return;

    let ignore = false;
    quoteRef.current = undefined;
    quoteKeyRef.current = '';
    quoteInFlightKeyRef.current = '';
    quoteRefreshingKeyRef.current = '';
    setQuote(undefined);
    setReceiveAmount('');
    setQuoteLoading(true);
    setQuoteRefreshing(false);
    setQuoteError('');
    const timeout = window.setTimeout(() => {
      if (!ignore) void runQuoteRequest('initial');
    }, SOLANA_QUOTE_DEBOUNCE_MS);

    return () => {
      ignore = true;
      window.clearTimeout(timeout);
    };
  }, [activeQuoteRequest, payToken, rawPayAmount, receiveToken, runQuoteRequest]);

  useEffect(() => {
    if (!activeQuoteRequest) return;
    return registerSolanaRefreshTask({
      id: 'solana-swap-quote-refresh',
      intervalMs: SOLANA_QUOTE_REFRESH_INTERVAL_MS,
      run: () => runQuoteRequest('refresh'),
      enabled: () => Boolean(quoteRequestRef.current),
      dependencyKey: () => quoteRequestRef.current?.key ?? '',
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
    });
  }, [activeQuoteRequest, runQuoteRequest]);

  return { quote, quoteLoading, quoteRefreshing, quoteCriticalWindowActive, quoteError,
    clearQuote: () => setQuote(undefined), reportQuoteError: setQuoteError };
}
