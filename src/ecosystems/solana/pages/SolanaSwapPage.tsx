import type { Connection } from '@solana/web3.js';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { SwapPanelView } from '../../../shared/components/swap';
import { formatOnChainError } from '../../../shared/errors/onchain-error';
import { formatBalanceAmount, formatUsdAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { parseSolanaUnits, formatSolanaUnits } from '../domains/amount';
import { getSolanaTokenIdentityKey } from '../domains/address';
import { buildSolanaNativeBalanceMap, readSolanaNativeBalance, readSolanaTokenBalances } from '../domains/balances';
import { SOL_NATIVE_TOKEN_ID } from '../domains/config';
import { fetchSolanaQuote } from '../domains/quote';
import { fetchSolanaTokenRiskComparisonCached } from '../domains/risk-cache';
import { executeSolanaSwap } from '../domains/swap';
import {
  applySolanaTokenPairSelection,
  getSolanaTokenList,
  isSolanaCommonToken,
  readSolanaCustomTokens,
  restoreSolanaTokenPair,
  type SolanaTokenBalanceInfo,
  writeSolanaCustomTokens,
} from '../domains/tokens';
import type { SolanaRiskComparison } from '../domains/risk';
import type { SolanaPriorityLevel, SolanaToken, SolanaTrade } from '../domains/types';
import {
  sendSolanaTransaction,
  type SolanaWalletProvider,
} from '../domains/wallet';
import { createUnwrapSolTransaction, createWrapSolTransaction, isSolanaWrapPair } from '../domains/wrap';
import { SolanaManageTokensDialog } from '../components/SolanaManageTokensDialog';
import { SolanaRiskDialog } from '../components/SolanaRiskDialog';
import { SolanaRouteDetailsDialog } from '../components/SolanaRouteDetailsDialog';
import { SolanaSettingsDialog } from '../components/SolanaSettingsDialog';
import { SolanaSwapChartDialog } from '../components/SolanaSwapChartDialog';
import { SolanaTokenSelector } from '../components/SolanaTokenSelector';
import { SolanaTradeDetails } from '../components/SolanaTradeDetails';
import { formatSolanaPriceImpactPercent } from '../components/solana-trade-display';
import { toSolanaRiskView, toSolanaSwapTokenView } from '../components/solana-ui-adapters';

interface SolanaSwapPageProps {
  walletAddress?: string;
  provider?: SolanaWalletProvider;
  connection: Connection;
  themeMode: 'light' | 'dark';
  onThemeChange: (mode: 'light' | 'dark') => void;
  onConnectWallet: () => void;
  onOpenHistory?: () => void;
  onTransaction: (input: {
    status: 'submitting' | 'submitted' | 'success' | 'failed';
    title: string;
    description?: string;
    signature?: string;
    trade?: SolanaTrade;
    type: 'swap' | 'wrap' | 'unwrap';
  }) => void;
}

type TokenSide = 'pay' | 'receive';

const DEFAULT_SLIPPAGE_BPS = 500;

function tokenKey(token: SolanaToken): string {
  return getSolanaTokenIdentityKey(token.mint);
}

function parseAmount(value: string, token: SolanaToken | undefined): bigint | undefined {
  if (!token || !value.trim()) return undefined;
  try {
    return parseSolanaUnits(value, token.decimals);
  } catch {
    return undefined;
  }
}

function formatTokenBalance(balance: SolanaTokenBalanceInfo | undefined): string | undefined {
  if (!balance) return undefined;
  return formatBalanceAmount(balance.formatted) ?? balance.formatted;
}

function formatTokenAmount(raw: string | undefined, token: SolanaToken | undefined): string {
  if (!raw || !token) return '';
  return formatSolanaUnits(BigInt(raw), token.decimals);
}

function priceImpactLevel(priceImpactPct: string | undefined): 'low' | 'medium' | 'high' | undefined {
  const numeric = Math.abs(Number(priceImpactPct));
  if (!Number.isFinite(numeric)) return undefined;
  if (numeric >= 5) return 'high';
  if (numeric >= 1) return 'medium';
  return 'low';
}

export function SolanaSwapPage(props: SolanaSwapPageProps) {
  const [importedTokens, setImportedTokens] = useState<SolanaToken[]>([]);
  const tokens = useMemo(() => getSolanaTokenList(importedTokens), [importedTokens]);
  const restoredPair = useMemo(() => restoreSolanaTokenPair(tokens), [tokens]);
  const [payToken, setPayToken] = useState<SolanaToken | undefined>(() => restoredPair.payToken);
  const [receiveToken, setReceiveToken] = useState<SolanaToken | undefined>(() => restoredPair.receiveToken);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [balances, setBalances] = useState<Record<string, SolanaTokenBalanceInfo>>({});
  const [quote, setQuote] = useState<SolanaTrade>();
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [slippageBps, setSlippageBps] = useState(DEFAULT_SLIPPAGE_BPS);
  const [autoSlippage, setAutoSlippage] = useState(false);
  const [priorityLevel, setPriorityLevel] = useState<SolanaPriorityLevel>('medium');
  const [selectorSide, setSelectorSide] = useState<TokenSide>();
  const [manageOpen, setManageOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [riskSide, setRiskSide] = useState<TokenSide>();
  const [chartOpen, setChartOpen] = useState(false);
  const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
  const [riskByMint, setRiskByMint] = useState<Record<string, SolanaRiskComparison>>({});
  const [riskLoadingByMint, setRiskLoadingByMint] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (props.walletAddress) {
      setImportedTokens(readSolanaCustomTokens(localStorage, props.walletAddress));
    } else {
      setImportedTokens([]);
    }
  }, [props.walletAddress]);

  useEffect(() => {
    if (!payToken && restoredPair.payToken) setPayToken(restoredPair.payToken);
    if (!receiveToken && restoredPair.receiveToken) setReceiveToken(restoredPair.receiveToken);
  }, [payToken, receiveToken, restoredPair.payToken, restoredPair.receiveToken]);

  useEffect(() => {
    if (!props.walletAddress) {
      setBalances({});
      return;
    }
    let ignore = false;
    async function loadBalances() {
      const [nativeResult, tokenBalancesResult] = await Promise.allSettled([
        readSolanaNativeBalance(props.connection, props.walletAddress!),
        readSolanaTokenBalances(props.connection, props.walletAddress!, tokens),
      ]);
      if (ignore) return;
      const nextBalances = tokenBalancesResult.status === 'fulfilled' ? tokenBalancesResult.value : {};
      if (nativeResult.status !== 'fulfilled') {
        setBalances(nextBalances);
        return;
      }
      const nativeRaw = nativeResult.value;
      setBalances({
        ...nextBalances,
        ...buildSolanaNativeBalanceMap(nativeRaw),
      });
    }
    void loadBalances().catch(() => {
      if (!ignore) setBalances({});
    });
    return () => {
      ignore = true;
    };
  }, [props.connection, props.walletAddress, tokens]);

  useEffect(() => {
    const watched = [payToken, receiveToken].filter(Boolean) as SolanaToken[];
    for (const token of watched) {
      if (token.isNative || token.mint === SOL_NATIVE_TOKEN_ID || isSolanaCommonToken(token.mint)) continue;
      const mint = token.mint;
      if (riskByMint[mint] || riskLoadingByMint[mint]) continue;
      setRiskLoadingByMint((state) => ({ ...state, [mint]: true }));
      void fetchSolanaTokenRiskComparisonCached(mint)
        .then((risk) => setRiskByMint((state) => ({ ...state, [mint]: risk })))
        .finally(() => setRiskLoadingByMint((state) => ({ ...state, [mint]: false })));
    }
  }, [payToken, receiveToken, riskByMint, riskLoadingByMint]);

  useEffect(() => {
    const rawAmount = parseAmount(payAmount, payToken);
    if (!rawAmount || rawAmount <= 0n || !payToken || !receiveToken) {
      setQuote(undefined);
      setReceiveAmount('');
      setQuoteError('');
      setQuoteLoading(false);
      return;
    }
    if (isSolanaWrapPair(payToken.mint, receiveToken.mint)) {
      setQuote(undefined);
      setReceiveAmount(formatSolanaUnits(rawAmount, receiveToken.decimals));
      setQuoteError('');
      setQuoteLoading(false);
      return;
    }

    let ignore = false;
    setQuoteLoading(true);
    setQuoteError('');
    const timeout = window.setTimeout(() => {
      void fetchSolanaQuote({
        inputMint: payToken.mint,
        outputMint: receiveToken.mint,
        rawAmount: rawAmount.toString(),
        slippageBps,
        dynamicSlippage: autoSlippage,
        inputToken: payToken,
        outputToken: receiveToken,
        hasToken2022: Boolean(payToken.isToken2022 || receiveToken.isToken2022),
      })
        .then((trade) => {
          if (ignore) return;
          setQuote(trade);
          setReceiveAmount(formatTokenAmount(trade.outputAmount, receiveToken));
        })
        .catch((error) => {
          if (ignore) return;
          setQuote(undefined);
          setReceiveAmount('');
          setQuoteError(error instanceof Error ? error.message : t('No quote'));
        })
        .finally(() => {
          if (!ignore) setQuoteLoading(false);
        });
    }, 350);

    return () => {
      ignore = true;
      window.clearTimeout(timeout);
    };
  }, [payAmount, payToken, receiveToken, slippageBps, autoSlippage]);

  const payBalance = payToken ? balances[tokenKey(payToken)] : undefined;
  const receiveBalance = receiveToken ? balances[tokenKey(receiveToken)] : undefined;
  const rawPayAmount = parseAmount(payAmount, payToken);
  const insufficientBalance = Boolean(rawPayAmount && payBalance && rawPayAmount > payBalance.raw);
  const payRisk = payToken ? riskByMint[payToken.mint] : undefined;
  const receiveRisk = receiveToken ? riskByMint[receiveToken.mint] : undefined;
  const riskToken = riskSide === 'pay' ? payToken : riskSide === 'receive' ? receiveToken : undefined;
  const selectedRisk = riskSide === 'pay' ? payRisk : riskSide === 'receive' ? receiveRisk : undefined;
  const selectedRiskLoading = riskToken ? riskLoadingByMint[riskToken.mint] : false;
  const priceImpactText = formatSolanaPriceImpactPercent(quote?.priceImpactPct);
  const submitDisabled = submitting || !payToken || !receiveToken || !rawPayAmount || rawPayAmount <= 0n || insufficientBalance || Boolean(quoteError && !quote);
  const submitText = !props.walletAddress
    ? t('Connect wallet first')
    : !payToken || !receiveToken
      ? t('Select token')
      : !rawPayAmount || rawPayAmount <= 0n
        ? t('Enter amount')
        : insufficientBalance
          ? t('Insufficient balance')
          : quoteLoading
            ? t('Finding the best route')
            : quoteError && !quote
              ? t('No quote')
              : submitting
                ? t('Submitting swap')
                : t('Confirm Swap');

  const selectToken = (side: TokenSide, token: SolanaToken) => {
    const next = applySolanaTokenPairSelection({ payToken, receiveToken }, side, token);
    setPayToken(next.payToken);
    setReceiveToken(next.receiveToken);
    setSelectorSide(undefined);
    setQuote(undefined);
    setReceiveAmount('');
  };

  const importToken = (token: SolanaToken) => {
    if (!props.walletAddress) return;
    const next = writeSolanaCustomTokens(localStorage, props.walletAddress, [
      token,
      ...importedTokens.filter((item) => tokenKey(item) !== tokenKey(token)),
    ]);
    setImportedTokens(next);
  };

  const removeImportedToken = (token: SolanaToken) => {
    if (!props.walletAddress) return;
    const next = writeSolanaCustomTokens(localStorage, props.walletAddress, importedTokens.filter((item) => tokenKey(item) !== tokenKey(token)));
    setImportedTokens(next);
  };

  const submit = async () => {
    if (!props.walletAddress || !props.provider) {
      props.onConnectWallet();
      return;
    }
    if (!payToken || !receiveToken || !rawPayAmount || submitDisabled) return;

    setSubmitting(true);
    props.onTransaction({ status: 'submitting', title: t('Submitting swap'), trade: quote, type: 'swap' });
    try {
      let signature: string;
      let type: 'swap' | 'wrap' | 'unwrap' = 'swap';
      const submittedTrade = quote ?? {
        inputToken: payToken,
        outputToken: receiveToken,
        inputAmount: rawPayAmount.toString(),
        outputAmount: parseSolanaUnits(receiveAmount || '0', receiveToken.decimals).toString(),
      };
      if (isSolanaWrapPair(payToken.mint, receiveToken.mint)) {
        type = payToken.mint === SOL_NATIVE_TOKEN_ID ? 'wrap' : 'unwrap';
        const transaction = type === 'wrap'
          ? await createWrapSolTransaction(props.connection, props.walletAddress, rawPayAmount)
          : await createUnwrapSolTransaction(props.connection, props.walletAddress);
        signature = await sendSolanaTransaction(props.provider, transaction, props.connection as never, {
          onSubmitted: (submittedSignature) => {
            props.onTransaction({ status: 'submitted', title: t('Submitted'), signature: submittedSignature, trade: submittedTrade, type });
          },
        });
      } else {
        if (!quote?.quoteResponse) throw new Error(t('No quote'));
        signature = await executeSolanaSwap({
          quoteResponse: quote.quoteResponse,
          userPublicKey: props.walletAddress,
          inputMint: payToken.mint,
          outputMint: receiveToken.mint,
          priorityLevel: priorityLevel === 'auto' ? undefined : priorityLevel,
          dynamicSlippage: autoSlippage,
          hasToken2022: Boolean(payToken.isToken2022 || receiveToken.isToken2022),
          connection: props.connection as never,
          provider: props.provider,
          sendTransaction: (provider, transaction, connection) => sendSolanaTransaction(provider, transaction, connection, {
            onSubmitted: (submittedSignature) => {
              props.onTransaction({ status: 'submitted', title: t('Submitted'), signature: submittedSignature, trade: submittedTrade, type });
            },
          }),
        });
      }
      props.onTransaction({ status: 'success', title: t('Success'), signature, trade: submittedTrade, type });
      setQuote(undefined);
    } catch (error) {
      props.onTransaction({
        status: 'failed',
        title: t('Failed'),
        description: formatOnChainError(error),
        trade: quote,
        type: 'swap',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section class="swap-layout">
      <SwapPanelView
        title={t('Swap tokens')}
        pay={{
          label: t('Pay'),
          name: 'solana-swap-pay-amount',
          amount: payAmount,
          token: toSolanaSwapTokenView(payToken),
          balance: formatTokenBalance(payBalance),
          risk: toSolanaRiskView(payRisk, payToken ? riskLoadingByMint[payToken.mint] : false),
          onAmount: setPayAmount,
          onToken: () => setSelectorSide('pay'),
          onOpenRisk: () => setRiskSide('pay'),
          onQuick: (percent) => {
            if (!payBalance || !payToken) return;
            const raw = (payBalance.raw * BigInt(percent)) / 100n;
            setPayAmount(formatSolanaUnits(raw, payToken.decimals));
          },
        }}
        receive={{
          label: t('Receive'),
          name: 'solana-swap-receive-amount',
          amount: receiveAmount,
          token: toSolanaSwapTokenView(receiveToken),
          balance: formatTokenBalance(receiveBalance),
          readonly: true,
          loading: quoteLoading,
          usdText: quote?.swapUsdValue ? formatUsdAmount(Number(quote.swapUsdValue)) : undefined,
          priceImpactText: priceImpactText ? `-${priceImpactText}` : undefined,
          priceImpactLevel: priceImpactLevel(quote?.priceImpactPct),
          risk: toSolanaRiskView(receiveRisk, receiveToken ? riskLoadingByMint[receiveToken.mint] : false),
          onAmount: setReceiveAmount,
          onToken: () => setSelectorSide('receive'),
          onOpenRisk: () => setRiskSide('receive'),
        }}
        submitText={submitText}
        submitDisabled={!props.walletAddress ? false : submitDisabled}
        submitLoading={submitting}
        error={quoteError}
        showDetails={Boolean(payAmount.trim() || quote)}
        details={
          <SolanaTradeDetails
            trade={quote}
            tokenIn={payToken}
            tokenOut={receiveToken}
            tokens={tokens}
            slippageBps={slippageBps}
            slippageAuto={autoSlippage}
            token2022FeeHint={payToken?.isToken2022 || receiveToken?.isToken2022 ? t('Token2022 transfer fee may apply') : undefined}
            onEditSlippage={() => setSettingsOpen(true)}
            onOpenRouteDetails={() => setRouteDetailsOpen(true)}
          />
        }
        onSwitchTokens={() => {
          setPayToken(receiveToken);
          setReceiveToken(payToken);
          setPayAmount(receiveAmount);
          setReceiveAmount(payAmount);
          setQuote(undefined);
        }}
        onSubmit={submit}
        onSettings={() => setSettingsOpen(true)}
        onOpenHistory={props.onOpenHistory}
        onOpenChart={() => setChartOpen(true)}
      />
      <SolanaTokenSelector
        open={Boolean(selectorSide)}
        title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
        selectedToken={selectorSide === 'pay' ? payToken : receiveToken}
        importedTokens={importedTokens}
        balances={balances}
        onClose={() => setSelectorSide(undefined)}
        onSelect={(token) => selectorSide && selectToken(selectorSide, token)}
        onImportToken={importToken}
        onManage={() => {
          setSelectorSide(undefined);
          setManageOpen(true);
        }}
      />
      <SolanaManageTokensDialog
        open={manageOpen}
        tokens={importedTokens}
        onClose={() => setManageOpen(false)}
        onClear={() => {
          if (!props.walletAddress) return;
          setImportedTokens(writeSolanaCustomTokens(localStorage, props.walletAddress, []));
        }}
        onRemove={removeImportedToken}
      />
      <SolanaSettingsDialog
        open={settingsOpen}
        themeMode={props.themeMode}
        slippageBps={slippageBps}
        autoSlippageEnabled={autoSlippage}
        priorityLevel={priorityLevel}
        onClose={() => setSettingsOpen(false)}
        onThemeChange={props.onThemeChange}
        onSlippage={setSlippageBps}
        onAutoSlippageChange={setAutoSlippage}
        onPriorityLevel={setPriorityLevel}
      />
      <SolanaRiskDialog
        open={Boolean(riskSide)}
        token={riskToken}
        comparison={selectedRisk}
        loading={selectedRiskLoading}
        onClose={() => setRiskSide(undefined)}
        onRefresh={() => {
          if (!riskToken) return;
          setRiskLoadingByMint((state) => ({ ...state, [riskToken.mint]: true }));
          void fetchSolanaTokenRiskComparisonCached(riskToken.mint, fetch, Number.MAX_SAFE_INTEGER)
            .then((risk) => setRiskByMint((state) => ({ ...state, [riskToken.mint]: risk })))
            .finally(() => setRiskLoadingByMint((state) => ({ ...state, [riskToken.mint]: false })));
        }}
      />
      <SolanaSwapChartDialog open={chartOpen} tokenIn={payToken} tokenOut={receiveToken} onClose={() => setChartOpen(false)} />
      <SolanaRouteDetailsDialog open={routeDetailsOpen} routePlan={quote?.routePlan} tokens={tokens} onClose={() => setRouteDetailsOpen(false)} />
    </section>
  );
}
