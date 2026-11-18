import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { zeroAddress, type Hex } from 'viem';
import { t } from '../../../../shared/i18n';
import { limitSignificantFractionDigits, percentDecimalAmount, unitsToDecimal } from '../../../../shared/amount';
import { BaseDialog } from '../../../../shared/components/BaseDialog';
import { Button } from '../../../../shared/components/Button';
import { SelectControl } from '../../../../shared/components/SelectControl';
import { SwapPanelView } from '../../../../shared/components/swap/SwapPanelView';
import { toSwapTokenView } from '../../components/evm-token-view';
import { getTokenPrices } from '../swap/modes/swap-aggregator/market-prices';
import { type Token } from '../../domains/trading/types';
import { type WalletState } from '../../domains/wallet/wallet-types';
import { waitForSubmittedTxReceipt } from '../../domains/wallet/transactions';
import { ApiError, LIMIT_CONTRACT, type PrepareRequest } from '../../domains/limit-orders/client';
import { displayLimitUsdPrice, emptyLimitDraft, limitAmounts, LIMIT_DURATIONS, limitValueStatus, reverseLimitPrice } from '../../domains/limit-orders/model';
import { deliverSignedOrder, errorText, prepareAttempt, readFunding, type LimitClient, type OrderAttempt } from '../../domains/limit-orders/workflow';
import { LimitPriceField } from './LimitPriceField';

export interface PairProps {
  tokenIn?: Token; tokenOut?: Token; payBalance?: string; receiveBalance?: string;
  onSelect: (side: 'pay' | 'receive') => void; onSwitch: () => void;
}
type Props = PairProps & {
  wallet?: WalletState; client?: LimitClient; loggedIn: boolean; ready: boolean;
  onLogin: () => Promise<void>; onAccepted: () => void; onUnauthorized: () => void;
  onBusy: (busy: boolean) => void;
};

// Keep the original signature in memory until delivery is resolved, even if the form is reopened.
const unresolved = new Map<string, OrderAttempt>();
const pendingApprovals = new Map<string, Hex>();

function marketDecimal(value?: number) {
  if (!value || !Number.isFinite(value) || value <= 0) return '';
  return value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 16 });
}

export function LimitOrderForm(props: Props) {
  const { wallet, client, tokenIn, tokenOut } = props;
  const [draft, setDraft] = useState(() => ({ ...emptyLimitDraft(), inverted: true, priceInverted: true }));
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [priceIssue, setPriceIssue] = useState(false);
  const [amountIssue, setAmountIssue] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ownerKey = wallet?.account.toLowerCase() ?? '';
  const [recovering, setRecovering] = useState(() => unresolved.has(ownerKey));
  const attempt = useRef<OrderAttempt>();
  const [step, setStep] = useState<'approve' | 'reset' | 'sign'>();
  const lock = useRef(false), alive = useRef(true);
  useEffect(() => {
    if (!props.loggedIn) { setStep(undefined); attempt.current = undefined; }
  }, [props.loggedIn]);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; props.onBusy(false); }; }, [props.onBusy]);
  useEffect(() => {
    if (!tokenIn || !tokenOut) return;
    let live = true, running = false;
    const refresh = async () => {
      if (document.hidden || running) return;
      running = true;
      try { const result = await getTokenPrices(56, [tokenIn, tokenOut]); if (live) setPrices(result); } catch { if (live) setPrices({}); } finally { running = false; }
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [tokenIn, tokenOut]);

  const inputMarket = tokenIn && prices[tokenIn.address.toLowerCase()];
  const targetToken = draft.inverted ? tokenOut : tokenIn;
  const opposite = draft.inverted ? tokenIn : tokenOut;
  const market = marketDecimal(targetToken && prices[targetToken.address.toLowerCase()]);
  const oppositeMarket = marketDecimal(opposite && prices[opposite.address.toLowerCase()]);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current && market && oppositeMarket) {
      touched.current = true;
      setDraft((d) => ({ ...d, price: market, priceQuoteUsd: oppositeMarket, priceInverted: d.inverted }));
    }
  }, [market, oppositeMarket]);

  let amounts, price = draft.price;
  try {
    if (draft.inverted !== draft.priceInverted) price = oppositeMarket ? displayLimitUsdPrice(draft, oppositeMarket) : '';
    if (tokenIn && tokenOut && draft.priceQuoteUsd) amounts = limitAmounts(draft, tokenIn, tokenOut);
  } catch { /* An incomplete draft has no executable quantities. */ }
  const pay = amounts && tokenIn ? unitsToDecimal(amounts.pay.toString(), tokenIn.decimals) : '';
  const receive = amounts && tokenOut ? unitsToDecimal(amounts.receive.toString(), tokenOut.decimals) : '';
  const value = limitValueStatus(inputMarket && pay ? inputMarket * Number(pay) : undefined);
  const native = tokenIn?.address === zeroAddress || tokenOut?.address === zeroAddress;
  const request: PrepareRequest | undefined = tokenIn && tokenOut && amounts && !native && !amountIssue && !priceIssue && value === 'ready'
    && tokenIn.address.toLowerCase() !== tokenOut.address.toLowerCase()
    ? { amountIn: amounts.pay.toString(), minAmountOut: amounts.receive.toString(), tokenIn: tokenIn.address, tokenOut: tokenOut.address, lifetimeDays: draft.durationDays }
    : undefined;
  const latest = useRef(request);
  latest.current = props.loggedIn && props.ready ? request : undefined;
  const act = async (confirm: boolean) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); props.onBusy(true); setError('');
    const current = () => alive.current && JSON.stringify(request) === JSON.stringify(latest.current);
    const checkIntent = () => { if (!current()) throw Error('WALLET_CHANGED'); };
    try {
      if (!client || !wallet || !props.loggedIn) { await props.onLogin(); return; }
      if (recovering) {
        const saved = unresolved.get(ownerKey);
        if (saved) await deliverSignedOrder(client, saved);
        unresolved.delete(ownerKey); if (alive.current) { setRecovering(false); attempt.current = undefined; setDraft((d) => ({ ...d, quantity: '' })); props.onAccepted(); }
        return;
      }
      if (!request || !props.ready) return;
      if (!attempt.current || JSON.stringify(attempt.current.request) !== JSON.stringify(request)) {
        attempt.current = { request, key: crypto.randomUUID() };
      }
      const approvalKey = ownerKey + ':' + request.tokenIn.toLowerCase();
      const waitForApproval = async (hash: Hex) => {
        const receipt = await waitForSubmittedTxReceipt(wallet, hash);
        pendingApprovals.delete(approvalKey);
        if (receipt.status !== 'success') throw Error('APPROVAL_FAILED');
      };
      const pendingApproval = pendingApprovals.get(approvalKey);
      if (pendingApproval) { await waitForApproval(pendingApproval); checkIntent(); }
      const order = attempt.current;
      const prepared = await prepareAttempt(client, wallet.account, order);
      const funding = await readFunding(wallet.account, request.tokenIn, request.amountIn);
      if (!current()) return;
      const next = funding.needsApproval ? (step === 'reset' && funding.allowance > 0n ? 'reset' : 'approve') : 'sign';
      if (!confirm || next !== step) { setStep(next); return; }
      if (next !== 'sign') {
        const hash = await client.approve(prepared, request, wallet.account, next === 'reset', checkIntent);
        pendingApprovals.set(approvalKey, hash);
        await waitForApproval(hash);
        if (!current()) return;
        const after = await readFunding(wallet.account, request.tokenIn, request.amountIn);
        if (current()) setStep(after.needsApproval ? 'approve' : 'sign');
        return;
      }
      const signature = await client.signOrder(prepared, request, wallet.account, checkIntent);
      if (!current()) return;
      await client.assertWallet(wallet.account);
      if (!current()) return;
      order.signature = signature;
      unresolved.set(ownerKey, order); setRecovering(true); setStep(undefined);
      const accepted = await client.submit(prepared.prepareId, signature);
      if (accepted.orderHash.toLowerCase() !== prepared.orderHash.toLowerCase()) throw Error('ORDER_HASH_MISMATCH');
      unresolved.delete(ownerKey);
      if (alive.current) { setRecovering(false); attempt.current = undefined; setDraft((d) => ({ ...d, quantity: '' })); props.onAccepted(); }
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiError && e.status === 401) props.onUnauthorized();
      if (e instanceof ApiError && ['PREPARATION_EXPIRED', 'PREPARATION_NOT_FOUND', 'InvalidSignature', 'InvalidOrderNonce', 'OutsideOrderWindow', 'OrderUnavailable'].includes(e.code)) {
        unresolved.delete(ownerKey); setRecovering(false); attempt.current = undefined; setStep(undefined);
      }
      if (e instanceof Error && e.message === 'PREPARATION_EXPIRED') { attempt.current = undefined; setStep(undefined); }
      setError(errorText(e));
    } finally { lock.current = false; if (alive.current) { setBusy(false); props.onBusy(false); } }
  };

  const label = !wallet ? t('Connect wallet') : wallet.chainId !== 56 ? t('Switch to BSC') : !props.loggedIn ? t('Sign in with wallet')
    : recovering ? t('Check submitted order') : t('Create limit order');
  const frozen = busy || Boolean(step) || recovering;
  const edit = (kind: 'EXACT_INPUT' | 'EXACT_OUTPUT', quantity: string) => setDraft((d) => ({ ...d, kind, quantity }));
  return <>
    <SwapPanelView title={t('Limit order')} pay={{
      label: t('Pay'), name: 'limit-pay', token: toSwapTokenView(tokenIn), balance: props.payBalance,
      amount: draft.kind === 'EXACT_INPUT' ? draft.quantity : pay, readonly: frozen, tokenSelectionDisabled: frozen,
      onIssue: setAmountIssue, onAmount: (v) => edit('EXACT_INPUT', v), onToken: () => props.onSelect('pay'),
      onQuick: !frozen && props.payBalance && tokenIn ? (p) => edit('EXACT_INPUT', percentDecimalAmount(props.payBalance!, tokenIn.decimals, p)) : undefined,
    }} receive={{ label: t('Minimum received'), name: 'limit-receive', token: toSwapTokenView(tokenOut), balance: props.receiveBalance,
      amount: draft.kind === 'EXACT_OUTPUT' ? draft.quantity : receive, readonly: frozen, tokenSelectionDisabled: frozen,
      onAmount: (v) => edit('EXACT_OUTPUT', v), onIssue: setAmountIssue, onToken: () => props.onSelect('receive'),
    }} onSwitchTokens={() => { if (!frozen) props.onSwitch(); }} recipientField={<>
      <LimitPriceField symbol={targetToken?.symbol} decimals={18} value={limitSignificantFractionDigits(price)} marketUsd={market}
        disabled={frozen} onIssue={setPriceIssue} onInvert={() => setDraft(reverseLimitPrice)}
        onPrice={(p) => { touched.current = true; setDraft((d) => ({ ...d, price: p, priceQuoteUsd: oppositeMarket, priceInverted: d.inverted })); }} />
      <div class="amount-box limit-row limit-expiry-row"><span>{t('Expiry')}</span>
        <SelectControl value={String(draft.durationDays)} disabled={frozen} ariaLabel={t('Expiry')}
          options={LIMIT_DURATIONS.map((days) => ({ value: String(days), label: t('{{days}} days', { days }) }))}
          onChange={(v) => setDraft((d) => ({ ...d, durationDays: Number(v) as PrepareRequest['lifetimeDays'] }))} /></div>
      {native ? <p>{t('Select WBNB instead of native BNB for limit orders.')}</p>
        : draft.quantity && value !== 'ready' && <p>{value === 'unknown' ? t('Waiting for market price') : t('Minimum order value is $20.')}</p>}
    </>} error={error} submitAction={<Button block variant="primary" loading={busy}
      disabled={busy || (!!wallet && wallet.chainId === 56 && (!props.ready && !recovering || props.loggedIn && !recovering && !request))}
      onClick={() => void act(false)}>{label}</Button>} />
    {step && <BaseDialog open title={step === 'sign' ? t('Confirm limit order') : step === 'reset' ? t('Reset approval') : t('Approve token')}
      mobileHeight="compact" onClose={() => { if (!busy) setStep(undefined); }} closeDisabled={busy}>
      <p>{t('Pay')} <strong>{pay} {tokenIn?.symbol}</strong></p>
      <p>{t('Minimum received')} <strong>{receive} {tokenOut?.symbol}</strong></p>
      <p>{t('Expiry')} · {t('{{days}} days', { days: draft.durationDays })}</p>
      <p class="limit-note">{t('Recipient')} · {wallet?.account}</p>
      {step !== 'sign' && <p class="limit-note">{t('Spender')} · {LIMIT_CONTRACT}<br/>
        {t('Approve token')} · {step === 'reset' ? '0' : pay} {tokenIn?.symbol}</p>}
      {error && <p role="alert">{error}</p>}
      {step === 'approve' && error && <button disabled={busy} onClick={() => { setStep('reset'); setError(''); }}>{t('Reset existing allowance first')}</button>}
      <Button block variant="primary" disabled={busy || !request || !props.ready} loading={busy} onClick={() => void act(true)}>
        {step === 'sign' ? t('Sign and submit order') : step === 'reset' ? t('Reset approval') : t('Approve token')}</Button>
    </BaseDialog>}
  </>;
}
