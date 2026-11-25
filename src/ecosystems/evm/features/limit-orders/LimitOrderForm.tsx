import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { maxUint256, zeroAddress, type Hex } from 'viem';
import { t } from '../../../../shared/i18n';
import { decimalToUnits, limitDecimalPlaces, percentDecimalAmount, unitsToDecimal } from '../../../../shared/amount';
import { formatUsdAmount } from '../../../../shared/format/number';
import { Button } from '../../../../shared/components/Button';
import { SelectControl } from '../../../../shared/components/SelectControl';
import { SwapPanelView } from '../../../../shared/components/swap/SwapPanelView';
import { SwapTradeDetailsCard } from '../../../../shared/components/swap/SwapTradeDetailsView';
import '../../../../shared/components/swap/swap-trade-details.css';
import { toSwapTokenView } from '../../components/evm-token-view';
import { getTokenPrices } from '../swap/modes/swap-aggregator/market-prices';
import { isCurrentQuoteAmount } from '../swap/quote/quote-display';
import { BSC_TOKEN_PROFILE, BSC_WRAPPED_NATIVE_TOKEN } from '../../config/profiles/bsc/tokens';
import { resolveNativeMaxAmount, buildNativeMaxGasProfileKey } from '../swap/core/native-max-amount';
import { formatEvmExecutionError } from '../../domains/wallet/execution-errors';
import { safeDecimalToUnits } from '../swap/page/swap-display-helpers';
import { calculateUsdValuation } from '../../domains/market/usd-valuation';
import type { QuoteResult } from '../../domains/quotes/quote-source';
import { type Token } from '../../domains/trading/types';
import { type WalletState } from '../../domains/wallet/wallet-types';
import { waitForSubmittedTxReceipt } from '../../domains/wallet/transactions';
import { notifyTxFailed, notifyTxSubmitted, notifyTxSuccess } from '../../domains/tx/tx-notifications';
import { ApiError, type PrepareRequest } from '../../domains/limit-orders/client';
import { saveOrderTargetPrice } from '../../domains/limit-orders/target-price';
import { displayLimitUsdPrice, emptyLimitDraft, limitAmounts, LIMIT_DURATIONS, limitValueStatus, reverseLimitPrice, type LimitDraft } from '../../domains/limit-orders/model';
import { createPrepareKey, deliverSignedOrder, errorText, prepareAttempt, readFunding, type LimitClient, type OrderAttempt } from '../../domains/limit-orders/workflow';
import { LimitPriceField } from './LimitPriceField';
import { LimitOrderConfirmation, type ConfirmationStep } from './LimitOrderConfirmation';
import { confirmLimitWrap, pendingLimitWrap, sendLimitWrap } from './quick-wrap';

export interface PairProps {
  tokenIn?: Token; tokenOut?: Token; payBalance?: string; receiveBalance?: string;
  priceQuote?: QuoteResult;
  currentQuote?: QuoteResult;
  gasPriceWei?: string;
  slippageBps: number; protectionDetails: ComponentChildren; protectionError?: string;
  onQuoteAmount: (pay: string) => void;
  onSelect: (side: 'pay' | 'receive') => void; onSwitch: () => void;
}
type Props = PairProps & {
  initialDraft?: LimitDraft; onWrapped: (draft: LimitDraft) => void;
  wallet?: WalletState; client?: LimitClient; loggedIn: boolean; ready: boolean;
  onLogin: () => Promise<void>; onAccepted: (orderHash: Hex) => void; onUnauthorized: () => void;
  onBusy: (busy: boolean) => void;
};

// Keep the original signature in memory until delivery is resolved, even if the form is reopened.
const unresolved = new Map<string, OrderAttempt>();
const pendingApprovals = new Map<string, Hex>();
const priceReviewChanged = new Error('The quote became marketable before signing');
const usdTokenAddresses = new Set<string>(BSC_TOKEN_PROFILE.commonTokens
  .filter((token) => ['USDT', 'USDC', 'USD1'].includes(token.symbol))
  .map((token) => token.address.toLowerCase()));

function marketDecimal(value?: number) {
  if (!value || !Number.isFinite(value) || value <= 0) return '';
  return value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 16 });
}

export function LimitOrderForm(props: Props) {
  const { wallet, client, tokenIn, tokenOut, priceQuote } = props;
  const [draft, setDraft] = useState(() => {
    if (props.initialDraft) return props.initialDraft;
    const priceBuyToken = !usdTokenAddresses.has(tokenOut?.address.toLowerCase() ?? '')
      || usdTokenAddresses.has(tokenIn?.address.toLowerCase() ?? '');
    return { ...emptyLimitDraft(), inverted: priceBuyToken, priceInverted: priceBuyToken };
  });
  const priceInput = useRef<HTMLInputElement>(null);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [priceIssue, setPriceIssue] = useState(false);
  const [payIssue, setPayIssue] = useState(false);
  const [receiveIssue, setReceiveIssue] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrapSlippage, setWrapSlippage] = useState<number>();
  const [submittedWrap, setSubmittedWrap] = useState(() => tokenIn?.address === zeroAddress ? pendingLimitWrap(wallet) : undefined);
  const [error, setError] = useState('');
  const ownerKey = wallet?.account.toLowerCase() ?? '';
  const [recovering, setRecovering] = useState(() => unresolved.has(ownerKey));
  const attempt = useRef<OrderAttempt>();
  const [step, setStep] = useState<ConfirmationStep>();
  const reviewSlippage = useRef(props.slippageBps);
  const slippageBps = step ? reviewSlippage.current : wrapSlippage ?? props.slippageBps;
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
      try {
        const result = await getTokenPrices(56, [tokenIn, tokenOut], { quoteResult: priceQuote });
        if (live) setPrices(result);
      } catch {
        if (live) setPrices({});
      } finally {
        running = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [tokenIn, tokenOut, priceQuote]);

  const targetToken = draft.inverted ? tokenOut : tokenIn;
  const opposite = draft.inverted ? tokenIn : tokenOut;
  const market = marketDecimal(targetToken && prices[targetToken.address.toLowerCase()]);
  const oppositeMarket = marketDecimal(opposite && prices[opposite.address.toLowerCase()]);
  const priceDecimals = targetToken?.decimals ?? 18;
  const referenceMarket = draft.priceInverted === draft.inverted ? oppositeMarket : market;
  useEffect(() => {
    if (draft.price && !draft.priceQuoteUsd && referenceMarket) {
      setDraft((d) => ({ ...d, priceQuoteUsd: referenceMarket }));
    }
  }, [referenceMarket, draft.price, draft.priceQuoteUsd]);

  let amounts, price = draft.price;
  try {
    if (draft.inverted !== draft.priceInverted) {
      price = '';
      if (oppositeMarket && draft.price) price = limitDecimalPlaces(displayLimitUsdPrice(draft, oppositeMarket), priceDecimals);
    }
    if (tokenIn && tokenOut && draft.priceQuoteUsd) amounts = limitAmounts(draft, tokenIn, tokenOut, slippageBps);
  } catch { /* An incomplete draft has no executable quantities. */ }
  const pay = amounts && tokenIn ? unitsToDecimal(amounts.pay.toString(), tokenIn.decimals) : '';
  const receive = amounts && tokenOut ? unitsToDecimal(amounts.receive.toString(), tokenOut.decimals) : '';
  const payAmount = draft.kind === 'EXACT_INPUT' ? draft.quantity : pay;
  const receiveAmount = draft.kind === 'EXACT_OUTPUT' ? draft.quantity : receive;
  useEffect(() => {
    props.onQuoteAmount(payIssue || receiveIssue ? '' : payAmount);
  }, [props.onQuoteAmount, payAmount, payIssue, receiveIssue]);
  const valuation = tokenIn && tokenOut ? calculateUsdValuation({
    tokenIn, tokenOut, prices, calculateImpact: false,
    amountInUnits: safeDecimalToUnits(payAmount, tokenIn.decimals),
    amountOutUnits: safeDecimalToUnits(receiveAmount, tokenOut.decimals),
  }) : undefined;
  const value = limitValueStatus(valuation?.amountInUsd);
  const native = tokenIn?.address === zeroAddress || tokenOut?.address === zeroAddress;
  const quickWrap = tokenIn?.address === zeroAddress && tokenOut && tokenOut.address !== zeroAddress
    && tokenOut.address.toLowerCase() !== BSC_WRAPPED_NATIVE_TOKEN.address.toLowerCase();
  const wrapUnits = quickWrap && !payIssue && !receiveIssue && !priceIssue ? safeDecimalToUnits(payAmount, 18) : undefined;
  const wrapAmount = BigInt(wrapUnits ?? '0');
  const insufficientBnb = wrapAmount > 0n && props.payBalance !== undefined && wrapAmount >= BigInt(decimalToUnits(props.payBalance, 18));
  const canWrap = Boolean(wallet?.chainId === 56 && client && (submittedWrap || wrapAmount > 0n && wrapAmount <= maxUint256 && !insufficientBnb));
  const activeWrapUnits = useRef(wrapUnits);
  activeWrapUnits.current = wrapUnits;
  const request: PrepareRequest | undefined = tokenIn && tokenOut && amounts && !native && !payIssue && !receiveIssue && !priceIssue && !props.protectionError && value === 'ready'
    && tokenIn.address.toLowerCase() !== tokenOut.address.toLowerCase()
    ? { amountIn: amounts.pay.toString(), minAmountOut: amounts.receive.toString(), tokenIn: tokenIn.address, tokenOut: tokenOut.address, lifetimeDays: draft.durationDays }
    : undefined;
  const { currentQuote } = props;
  const quotedOutput = amounts && tokenIn && tokenOut && !payIssue && !receiveIssue && !priceIssue
    && currentQuote?.outputAmount && currentQuote.previewRequest && isCurrentQuoteAmount({
      quoteResult: currentQuote, editedSide: 'pay', activeAmountUnits: amounts.pay.toString(),
      context: { chainId: 56, tokenIn: tokenIn.address, tokenOut: tokenOut.address },
    }) ? BigInt(currentQuote.outputAmount) : undefined;
  const mayFill = amounts !== undefined && quotedOutput !== undefined && quotedOutput >= amounts.receive;
  const latestMayFill = useRef(mayFill);
  latestMayFill.current = mayFill;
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
        const accepted = saved && await deliverSignedOrder(client, saved);
        unresolved.delete(ownerKey);
        if (alive.current) {
          setRecovering(false); attempt.current = undefined; setDraft((d) => ({ ...d, quantity: '' }));
          if (accepted) props.onAccepted(accepted.orderHash);
        }
        return;
      }
      if (!request || !props.ready) return;
      if (!attempt.current || JSON.stringify(attempt.current.request) !== JSON.stringify(request)) {
        attempt.current = { request, key: createPrepareKey() };
      }
      const approvalKey = ownerKey + ':' + request.tokenIn.toLowerCase();
      const waitForApproval = async (hash: Hex) => {
        const receipt = await waitForSubmittedTxReceipt(wallet, hash);
        pendingApprovals.delete(approvalKey);
        const id = 'limit:approval:' + hash;
        if (receipt.status !== 'success') {
          notifyTxFailed(id);
          throw Error('APPROVAL_FAILED');
        }
        notifyTxSuccess(id);
      };
      const pendingApproval = pendingApprovals.get(approvalKey);
      if (pendingApproval) { await waitForApproval(pendingApproval); checkIntent(); }
      const order = attempt.current;
      const prepared = await prepareAttempt(client, wallet.account, order);
      const funding = await readFunding(wallet.account, request.tokenIn, request.amountIn);
      if (!current()) return;
      const next = funding.needsApproval ? (step === 'reset' && funding.allowance > 0n ? 'reset' : 'approve') : 'sign';
      if (!confirm || next !== step) {
        if (!confirm) reviewSlippage.current = slippageBps;
        setStep(next); return;
      }
      if (next !== 'sign') {
        const hash = await client.approve(prepared, request, wallet.account, next === 'reset', checkIntent);
        notifyTxSubmitted({ id: 'limit:approval:' + hash, chainId: 56, txHash: hash,
          title: next === 'reset' ? t('Reset Approval Transaction') : t('Approval Transaction') });
        pendingApprovals.set(approvalKey, hash);
        await waitForApproval(hash);
        if (!current()) return;
        const after = await readFunding(wallet.account, request.tokenIn, request.amountIn);
        if (current()) setStep(after.needsApproval ? 'approve' : 'sign');
        return;
      }
      const signature = await client.signOrder(prepared, request, wallet.account, () => {
        checkIntent();
        // A newly marketable quote needs a click on the updated button before the wallet opens.
        if (!mayFill && latestMayFill.current) throw priceReviewChanged;
      });
      if (!current()) return;
      await client.assertWallet(wallet.account);
      if (!current()) return;
      order.signature = signature;
      unresolved.set(ownerKey, order); setRecovering(true); setStep(undefined);
      saveOrderTargetPrice(prepared.order.maker, prepared.orderHash, {
        tokenSide: draft.priceInverted ? 'tokenOut' : 'tokenIn', usd: draft.price,
      });
      const accepted = await client.submit(prepared.prepareId, signature);
      if (accepted.orderHash.toLowerCase() !== prepared.orderHash.toLowerCase()) throw Error('ORDER_HASH_MISMATCH');
      unresolved.delete(ownerKey);
      if (alive.current) { setRecovering(false); attempt.current = undefined; setDraft((d) => ({ ...d, quantity: '' })); props.onAccepted(accepted.orderHash); }
    } catch (e) {
      if (!alive.current || e === priceReviewChanged) return;
      if (e instanceof ApiError && e.status === 401) props.onUnauthorized();
      if (e instanceof ApiError && ['PREPARATION_EXPIRED', 'PREPARATION_NOT_FOUND', 'InvalidSignature', 'InvalidOrderNonce', 'OutsideOrderWindow', 'OrderUnavailable'].includes(e.code)) {
        unresolved.delete(ownerKey); setRecovering(false); attempt.current = undefined; setStep(undefined);
      }
      if (e instanceof Error && e.message === 'PREPARATION_EXPIRED') { attempt.current = undefined; setStep(undefined); }
      setError(errorText(e));
    } finally { lock.current = false; if (alive.current) { setBusy(false); props.onBusy(false); } }
  };

  const wrap = async () => {
    if (lock.current || !quickWrap || !wallet || !client || !canWrap) return;
    lock.current = true; setWrapSlippage(slippageBps); setBusy(true); props.onBusy(true); setError('');
    try {
      let record = submittedWrap ?? pendingLimitWrap(wallet);
      if (!record) {
        if (!wrapUnits) return;
        await client.assertWallet(wallet.account);
        const checkIntent = () => {
          if (!alive.current || activeWrapUnits.current !== wrapUnits) throw Error('WALLET_CHANGED');
        };
        checkIntent();
        record = await sendLimitWrap(wallet, tokenIn, payAmount, wrapUnits, props.gasPriceWei, checkIntent);
      }
      if (alive.current) setSubmittedWrap(record);
      let success: boolean;
      try {
        success = await confirmLimitWrap(wallet, record);
      } catch {
        if (alive.current) setError(t('Wrap submitted. Check its status before trying again.'));
        return;
      }
      if (!alive.current) return;
      setSubmittedWrap(undefined);
      if (!success) { setError(t('Transaction failed. Please retry.')); return; }
      if (activeWrapUnits.current && activeWrapUnits.current === safeDecimalToUnits(record.amountIn, 18)) {
        props.onWrapped(draft);
      }
    } catch (e) {
      if (alive.current) setError(formatEvmExecutionError(e) ?? errorText(e));
    } finally {
      lock.current = false;
      if (alive.current) { setWrapSlippage(undefined); setBusy(false); props.onBusy(false); }
    }
  };

  const label = !wallet ? t('Connect wallet') : wallet.chainId !== 56 ? t('Switch to BSC') : !props.loggedIn ? t('Sign in with wallet')
    : recovering ? t('Check submitted order') : mayFill ? t('May fill immediately · Continue order') : t('Create limit order');
  const frozen = busy || Boolean(step) || recovering;
  const edit = (kind: 'EXACT_INPUT' | 'EXACT_OUTPUT', quantity: string) => setDraft((d) => ({ ...d, kind, quantity }));
  const quickPay = (percent: number) => {
    if (!tokenIn || !props.payBalance) return;
    if (quickWrap && percent === 100) {
      if (!props.gasPriceWei) { setError(t('Gas price is unavailable. Try again.')); return; }
      const mode = 'native-wrap';
      const { amount } = resolveNativeMaxAmount({ balance: props.payBalance, decimals: 18, gasPriceWei: props.gasPriceWei,
        mode, profileKey: buildNativeMaxGasProfileKey({ chainId: 56, mode, tokenIn, tokenOut: BSC_WRAPPED_NATIVE_TOKEN }) });
      setError(amount ? '' : t('Insufficient native token balance for the value and gas. Try again.'));
      edit('EXACT_INPUT', amount);
    } else edit('EXACT_INPUT', percentDecimalAmount(props.payBalance, tokenIn.decimals, percent));
  };
  return <>
    <SwapPanelView title={t('Limit order')} pay={{
      label: t('Pay'), name: 'limit-pay', token: toSwapTokenView(tokenIn), balance: props.payBalance,
      amount: payAmount, usdText: payAmount ? formatUsdAmount(valuation?.amountInUsd) : undefined, readonly: frozen, tokenSelectionDisabled: frozen,
      maxSignificantFractionDigits: tokenIn?.decimals, onIssue: setPayIssue, onAmount: (v) => edit('EXACT_INPUT', v), onToken: () => props.onSelect('pay'),
      onQuick: !frozen && props.payBalance && tokenIn ? quickPay : undefined,
    }} receive={{ label: t('Minimum received'), name: 'limit-receive', token: toSwapTokenView(tokenOut), balance: props.receiveBalance,
      amount: receiveAmount, usdText: receiveAmount ? formatUsdAmount(valuation?.amountOutUsd) : undefined, readonly: frozen, tokenSelectionDisabled: frozen,
      maxSignificantFractionDigits: tokenOut?.decimals, onAmount: (v) => edit('EXACT_OUTPUT', v), onIssue: setReceiveIssue, onToken: () => props.onSelect('receive'),
    }} onSwitchTokens={() => { if (!frozen) props.onSwitch(); }} recipientField={<>
      <LimitPriceField key={targetToken?.address} symbol={targetToken?.symbol} decimals={priceDecimals} value={price} marketUsd={market}
        buying={draft.inverted} inputRef={priceInput} mayFill={mayFill} awaitingQuote={Boolean(request && quotedOutput === undefined)}
        disabled={frozen} onIssue={setPriceIssue} onInvert={() => setDraft(reverseLimitPrice)}
        onPrice={(p) => setDraft((d) => ({ ...d, price: p, priceQuoteUsd: oppositeMarket, priceInverted: d.inverted }))} />
      <SwapTradeDetailsCard>
        {tokenIn && tokenOut && <h2 class="limit-order-direction">
          {t('Sell {{sell}} · Buy {{buy}}', { sell: tokenIn.symbol, buy: tokenOut.symbol })}
        </h2>}
        <div class="detail-row limit-expiry-row"><span>{t('Expiry')}</span>
          <SelectControl value={String(draft.durationDays)} disabled={frozen} ariaLabel={t('Expiry')}
            options={LIMIT_DURATIONS.map((days) => ({ value: String(days), label: t('{{days}} days', { days }) }))}
            onChange={(v) => setDraft((d) => ({ ...d, durationDays: Number(v) as PrepareRequest['lifetimeDays'] }))} /></div>
        {props.protectionDetails}
        {quickWrap && <div class="limit-wrap-row">
          <span>{t('Wrap the BNB you pay into WBNB (1:1) to place this order.')}</span>
          <button type="button" class="limit-wrap-button" disabled={frozen || !canWrap} onClick={() => void wrap()}>
            {wrapSlippage !== undefined ? t('Wrapping BNB…') : submittedWrap ? t('Check wrap status') : t('Wrap BNB to WBNB')}
          </button>
        </div>}
      </SwapTradeDetailsCard>
      {quickWrap ? insufficientBnb && !submittedWrap && <p>{t('Insufficient native token balance for the value and gas. Try again.')}</p>
        : native ? <p>{t('Select WBNB instead of native BNB for limit orders.')}</p>
        : draft.quantity && value !== 'ready' && <p>{value === 'unknown' ? t('Waiting for market price') : t('Minimum order value is ${{minimum}}.', { minimum: __BSC_LIMIT_ORDER_MIN_USD__ })}</p>}
    </>} error={step ? undefined : quickWrap ? error : props.protectionError || error} submitAction={<Button block variant="primary" loading={busy && wrapSlippage === undefined}
      className={mayFill && props.loggedIn && !recovering ? 'swap-cta swap-cta-warning' : undefined}
      disabled={busy || (!!wallet && wallet.chainId === 56 && (!props.ready && !recovering || props.loggedIn && !recovering && !request))}
      onClick={() => void act(false)}>{label}</Button>} />
    {step && tokenIn && tokenOut && wallet && <LimitOrderConfirmation step={step} busy={busy} disabled={!request || !props.ready} mayFill={mayFill}
      pay={pay} receive={receive} tokenIn={tokenIn} tokenOut={tokenOut} targetUsd={draft.price}
      targetSymbol={draft.priceInverted ? tokenOut.symbol : tokenIn.symbol} slippageBps={slippageBps}
      days={draft.durationDays} recipient={wallet.account} error={props.protectionError || error}
      onClose={() => { if (!busy) setStep(undefined); }} onReset={() => { setStep('reset'); setError(''); }}
      onEditPrice={() => { setStep(undefined); setError(''); requestAnimationFrame(() => priceInput.current?.focus()); }}
      onConfirm={() => void act(true)} />}
  </>;
}
