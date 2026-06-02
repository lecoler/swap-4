import { useEffect, useMemo, useState } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../config/chains';
import { getEnv } from '../config/env';
import { GeckoTerminalClient } from '../market/geckoterminal';
import { buildPriceCacheKey, getCachedPrices, setCachedPrices } from '../market/price-cache';
import { calculateUsdValuation, type ValuationResult } from '../market/usd-valuation';
import type { TradeRecord } from '../history/trade-history';
import { GoPlusClient } from '../risk/goplus';
import { t } from '../i18n';
import { buildRiskCacheKey, getCachedRisk, setCachedRisk } from '../risk/risk-cache';
import { summarizeTokenRisk, type TokenRiskSummary } from '../risk/token-risk';
import { RouteFiClient } from '../routefi/client';
import { friendlyError } from '../routefi/errors';
import type { FinalQuote, PreviewQuote, Token } from '../routefi/types';
import { decimalToUnits, unitsToDecimal } from '../swap/amount';
import { buildQuoteCacheKey, getCachedPreview, setCachedPreview } from '../swap/quote-cache';
import { deriveQuoteDisplayState } from '../swap/quote-display';
import {
  buildQuoteRate,
  estimateAmountIn,
  estimateAmountOut,
  isQuoteRateUsable,
  type QuoteRate,
} from '../swap/quote-estimate';
import { buildFinalQuoteRequest, buildPreviewRequest } from '../swap/quote-mapping';
import { quoteSideFromEditedSide, type EditedSide } from '../swap/quote-mode';
import { finishQuoteTiming, startQuoteTiming } from '../swap/quote-timing';
import { resolveSeedAmount } from '../swap/seed-amount';
import type { SwapStatus } from '../swap/swap-machine';
import {
  clearCustomTokens,
  getCustomTokens,
  mergeTokens,
  removeCustomToken,
  saveCustomToken,
} from '../tokens/custom-tokens';
import { switchWalletChain } from '../wallet/eip1193';
import type { WalletState } from '../wallet/wallet-types';
import { submitFinalQuote } from '../wallet/transactions';
import { readTokenBalance } from '../wallet/balances';
import { ManageTokensDialog } from './ManageTokensDialog';
import { QuoteDetails } from './QuoteDetails';
import { SwapPanel } from './SwapPanel';
import { SwapSettingsDialog } from './SwapSettingsDialog';
import { TokenSelector } from './TokenSelector';

const env = getEnv();
const routeFi = new RouteFiClient(env.routeFiBaseUrl);
const gecko = new GeckoTerminalClient(env.geckoTerminalBaseUrl);
const goPlus = new GoPlusClient(env.riskApiBaseUrl);
const QUOTE_DEBOUNCE_MS = 200;
const SEED_QUOTE_DELAY_MS = 300;

function fallbackTokens(chainId: number): Token[] {
  const chain = getChain(chainId);
  const native: Token = {
    chainId,
    address: ZERO_ADDRESS,
    symbol: chain.nativeCurrency.symbol,
    name: chain.nativeCurrency.name,
    decimals: chain.nativeCurrency.decimals,
  };
  const stable: Token = {
    chainId,
    address:
      chainId === 56
        ? '0x55d398326f99059ff775485246999027b3197955'
        : '0xdac17f958d2ee523a2206206994597c13d831ec7',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: chainId === 1 ? 6 : 18,
  };
  return [native, stable];
}

function firstOutputToken(tokens: Token[], tokenIn?: Token): Token | undefined {
  return tokens.find((token) => token.address.toLowerCase() !== tokenIn?.address.toLowerCase());
}

function previewOutput(preview: PreviewQuote | undefined, tokenOut: Token | undefined): string {
  const value = preview?.expectedAmountOut ?? preview?.requestedAmountOut;
  return value && tokenOut ? unitsToDecimal(value, tokenOut.decimals) : '';
}

function previewInput(preview: PreviewQuote | undefined, tokenIn: Token | undefined): string {
  const value = preview?.requiredAmountIn ?? preview?.maxAmountIn;
  return value && tokenIn ? unitsToDecimal(value, tokenIn.decimals) : '';
}

function safeDecimalToUnits(value: string, decimals: number): string | undefined {
  if (!value || Number(value) <= 0) return undefined;
  try {
    return decimalToUnits(value, decimals);
  } catch {
    return undefined;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

interface SwapPageProps {
  chainId: number;
  wallet?: WalletState;
  onWalletChange: (wallet: WalletState) => void;
  connectWallet: () => Promise<WalletState>;
  onTradeRecorded?: (record: TradeRecord) => void;
}

export function SwapPage(props: SwapPageProps) {
  const { chainId, wallet } = props;
  const [tokens, setTokens] = useState<Token[]>(fallbackTokens(56));
  const [tokenIn, setTokenIn] = useState<Token | undefined>(tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token | undefined>(tokens[1]);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [editedSide, setEditedSide] = useState<EditedSide>('pay');
  const [slippageBps, setSlippageBps] = useState(50);
  const [status, setStatus] = useState<SwapStatus>('idle');
  const [preview, setPreview] = useState<PreviewQuote>();
  const [previewKey, setPreviewKey] = useState('');
  const [executablePreviewKey, setExecutablePreviewKey] = useState('');
  const [currentQuoteKey, setCurrentQuoteKey] = useState('');
  const [quoteRate, setQuoteRate] = useState<QuoteRate>();
  const [estimatedQuoteActive, setEstimatedQuoteActive] = useState(false);
  const [finalQuote, setFinalQuote] = useState<FinalQuote>();
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [risk, setRisk] = useState<TokenRiskSummary>();
  const [error, setError] = useState('');
  const [txStatus, setTxStatus] = useState('');
  const [txHash, setTxHash] = useState('');
  const [payBalance, setPayBalance] = useState<string>();
  const [receiveBalance, setReceiveBalance] = useState<string>();
  const [selectorSide, setSelectorSide] = useState<EditedSide | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [manageReturnSide, setManageReturnSide] = useState<EditedSide | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const customTokens = useMemo(() => getCustomTokens(chainId), [chainId, tokens.length]);
  const activeAmount = editedSide === 'pay' ? payAmount : receiveAmount;
  const isPreviewFresh = Boolean(
    preview &&
      previewKey &&
      previewKey === currentQuoteKey &&
      executablePreviewKey === currentQuoteKey &&
      status !== 'previewLoading',
  );
  const hasActiveAmount = Boolean(activeAmount && Number(activeAmount) > 0);
  const quoteDisplay = deriveQuoteDisplayState({
    hasActiveAmount,
    hasPreview: Boolean(preview),
    hasEstimate: estimatedQuoteActive,
    isPreviewExecutable: isPreviewFresh,
    isLoading: status === 'previewLoading',
    hasError: Boolean(error),
  });
  const valuation: ValuationResult | undefined = useMemo(() => {
    if (!tokenIn || !tokenOut) return undefined;
    return calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: safeDecimalToUnits(payAmount, tokenIn.decimals),
      amountOutUnits:
        safeDecimalToUnits(receiveAmount, tokenOut.decimals) ??
        preview?.expectedAmountOut ??
        preview?.requestedAmountOut,
      prices,
    });
  }, [tokenIn, tokenOut, payAmount, receiveAmount, preview, prices]);

  useEffect(() => {
    // session 只保存在内存中，符合后端文档建议，避免长期暴露给插件或 XSS。
    routeFi
      .createClientSession({ chainId, wallet: wallet?.account })
      .catch(() => routeFi.setSessionToken(null));
  }, [chainId, wallet?.account]);

  useEffect(() => {
    let ignore = false;
    routeFi
      .getTokens(chainId)
      .catch(() => fallbackTokens(chainId))
      .then((backendTokens) => {
        if (ignore) return;
        const merged = mergeTokens(backendTokens, getCustomTokens(chainId));
        setTokens(merged);
        setTokenIn(merged[0]);
        setTokenOut(firstOutputToken(merged, merged[0]));
      });
    return () => {
      ignore = true;
    };
  }, [chainId]);

  useEffect(() => {
    let ignore = false;
    setPayBalance(undefined);
    setReceiveBalance(undefined);
    if (!wallet) return;

    const loadBalances = async () => {
      try {
        const [nextPayBalance, nextReceiveBalance] = await Promise.all([
          tokenIn ? readTokenBalance(wallet.account, tokenIn) : Promise.resolve(undefined),
          tokenOut ? readTokenBalance(wallet.account, tokenOut) : Promise.resolve(undefined),
        ]);
        if (!ignore) {
          setPayBalance(nextPayBalance);
          setReceiveBalance(nextReceiveBalance);
        }
      } catch {
        if (!ignore) {
          setPayBalance(undefined);
          setReceiveBalance(undefined);
        }
      }
    };

    void loadBalances();
    return () => {
      ignore = true;
    };
  }, [wallet, tokenIn, tokenOut]);

  useEffect(() => {
    if (!tokenIn || !tokenOut || activeAmount) return;
    const quoteSide = 'EXACT_INPUT' as const;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      try {
        const request = buildPreviewRequest({
          chainId,
          tokenIn,
          tokenOut,
          payAmount: resolveSeedAmount(tokenIn),
          receiveAmount: '',
          quoteSide,
          slippageBps,
          feeMode: 'FROM_INPUT',
          feeConfigVersion: getChain(chainId).feeConfigVersion,
        });
        const quoteKey = buildQuoteCacheKey(request);
        const cachedSeed = getCachedPreview(quoteKey);
        if (cachedSeed) {
          const cachedRate = buildQuoteRate(request, cachedSeed, 'seed');
          if (cachedRate) setQuoteRate(cachedRate);
          return;
        }
        const seedPreview = await routeFi.previewSwap(request, { signal: controller.signal });
        const nextRate = buildQuoteRate(request, seedPreview, 'seed');
        if (!nextRate) return;
        setCachedPreview(quoteKey, seedPreview);
        setQuoteRate(nextRate);
      } catch (seedError) {
        // seed 预询价只用于体感优化，失败不能打断用户正常手动询价。
        if (!isAbortError(seedError)) return;
      }
    }, SEED_QUOTE_DELAY_MS);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [chainId, tokenIn, tokenOut, activeAmount, slippageBps]);

  useEffect(() => {
    setFinalQuote(undefined);
    setExecutablePreviewKey('');
    setError('');

    if (!tokenIn || !tokenOut) return;
    if (!activeAmount || Number(activeAmount) <= 0) {
      setStatus('idle');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setExecutablePreviewKey('');
      setEstimatedQuoteActive(false);
      return;
    }

    const quoteSide = quoteSideFromEditedSide(editedSide);
    let request;
    try {
      request = buildPreviewRequest({
        chainId,
        tokenIn,
        tokenOut,
        payAmount,
        receiveAmount,
        quoteSide,
        slippageBps,
        feeMode: 'FROM_INPUT',
        feeConfigVersion: getChain(chainId).feeConfigVersion,
      });
    } catch {
      setStatus('idle');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setExecutablePreviewKey('');
      setEstimatedQuoteActive(false);
      return;
    }
    const quoteKey = buildQuoteCacheKey(request);
    setCurrentQuoteKey(quoteKey);

    // 只接受当前输入对应的 preview，旧请求晚返回时不允许覆盖 UI 状态。
    let cancelled = false;
    const controller = new AbortController();
    setStatus('previewLoading');
    const cachedPreview = getCachedPreview(quoteKey);
    if (cachedPreview) {
      setPreview(cachedPreview);
      setPreviewKey(quoteKey);
      if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(cachedPreview, tokenOut));
      else setPayAmount(previewInput(cachedPreview, tokenIn));
    }
    const timeout = window.setTimeout(async () => {
      const timing = startQuoteTiming('swap-preview');
      try {
        const nextPreview = await routeFi.previewSwap(request, { signal: controller.signal });
        finishQuoteTiming(timing, {
          status: 'success',
          debounceMs: QUOTE_DEBOUNCE_MS,
          chainId,
          quoteSide,
          tokenIn: tokenIn.symbol,
          tokenOut: tokenOut.symbol,
          cacheStatus: cachedPreview ? 'hit' : 'miss',
        });
        if (cancelled) return;
        setCachedPreview(quoteKey, nextPreview);
        setPreview(nextPreview);
        setPreviewKey(quoteKey);
        setExecutablePreviewKey(quoteKey);
        setEstimatedQuoteActive(false);
        const nextRate = buildQuoteRate(request, nextPreview, 'confirmed');
        if (nextRate) setQuoteRate(nextRate);
        if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(nextPreview, tokenOut));
        else setPayAmount(previewInput(nextPreview, tokenIn));
        setStatus('previewReady');
      } catch (quoteError) {
        if (isAbortError(quoteError)) {
          finishQuoteTiming(timing, {
            status: 'aborted',
            debounceMs: QUOTE_DEBOUNCE_MS,
            chainId,
            tokenIn: tokenIn.symbol,
            tokenOut: tokenOut.symbol,
            cacheStatus: cachedPreview ? 'hit' : 'miss',
          });
          return;
        }
        finishQuoteTiming(timing, {
          status: 'error',
          debounceMs: QUOTE_DEBOUNCE_MS,
          chainId,
          tokenIn: tokenIn.symbol,
          tokenOut: tokenOut.symbol,
          cacheStatus: cachedPreview ? 'hit' : 'miss',
        });
        if (cancelled) return;
        setStatus('error');
        setError(friendlyError(quoteError));
      }
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [chainId, tokenIn, tokenOut, activeAmount, editedSide, slippageBps]);

  useEffect(() => {
    let ignore = false;
    setPrices({});
    if (!tokenIn || !tokenOut) return;
    const chain = getChain(chainId);
    if (!chain.geckoNetwork) return;
    const priceKey = buildPriceCacheKey(chain.geckoNetwork, [tokenIn.address, tokenOut.address]);
    const cachedPrices = getCachedPrices(priceKey);
    if (cachedPrices) {
      setPrices(cachedPrices);
      return;
    }
    // USD 估值是独立展示能力，不能依赖 RouteFi 报价成功，否则后端报价失败时现价也会丢失。
    gecko
      .getTokenPrices(chain.geckoNetwork, [tokenIn.address, tokenOut.address])
      .then((nextPrices) => {
        setCachedPrices(priceKey, nextPrices);
        if (!ignore) setPrices(nextPrices);
      })
      .catch(() => {
        if (!ignore) setPrices({});
      });
    return () => {
      ignore = true;
    };
  }, [chainId, tokenIn, tokenOut]);

  useEffect(() => {
    let ignore = false;
    setRisk(undefined);
    if (!tokenOut || tokenOut.address.toLowerCase() === ZERO_ADDRESS) return;
    const riskKey = buildRiskCacheKey(chainId, tokenOut.address);
    const cachedRisk = getCachedRisk(riskKey);
    if (cachedRisk !== undefined) {
      setRisk(summarizeTokenRisk(cachedRisk));
      return;
    }
    goPlus
      .getTokenSecurity(chainId, tokenOut.address)
      .then((payload) => {
        setCachedRisk(riskKey, payload);
        if (!ignore) setRisk(summarizeTokenRisk(payload));
      })
      .catch(() => {
        if (!ignore) setRisk(summarizeTokenRisk(null));
      });
    return () => {
      ignore = true;
    };
  }, [chainId, tokenOut]);

  // 复用当前表单状态生成预览请求，提交前刷新真实报价时也走同一套参数。
  const buildCurrentPreviewRequest = (user?: `0x${string}`) => {
    if (!tokenIn || !tokenOut) throw new Error('请先选择交易代币。');
    return buildPreviewRequest({
      chainId,
      tokenIn,
      tokenOut,
      payAmount,
      receiveAmount,
      quoteSide: quoteSideFromEditedSide(editedSide),
      slippageBps,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: getChain(chainId).feeConfigVersion,
      user,
    });
  };

  // 乐观估算只能用于展示；真正提交前必须静默刷新一次可执行预览报价。
  const refreshExecutablePreview = async (user?: `0x${string}`) => {
    const request = buildCurrentPreviewRequest(user);
    const quoteKey = buildQuoteCacheKey(request);
    const nextPreview = await routeFi.previewSwap(request);
    setCachedPreview(quoteKey, nextPreview);
    setPreview(nextPreview);
    setPreviewKey(quoteKey);
    setExecutablePreviewKey(quoteKey);
    setCurrentQuoteKey(quoteKey);
    setEstimatedQuoteActive(false);
    const nextRate = buildQuoteRate(request, nextPreview, 'confirmed');
    if (nextRate) setQuoteRate(nextRate);
    if (request.quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(nextPreview, tokenOut));
    else setPayAmount(previewInput(nextPreview, tokenIn));
    return { request, preview: nextPreview };
  };

  const submit = async () => {
    setError('');
    setTxStatus('');
    setTxHash('');
    if (!wallet) {
      try {
        await props.connectWallet();
      } catch (connectError) {
        setError(connectError instanceof Error ? connectError.message : '连接钱包失败');
      }
      return;
    }
    try {
      let activeWallet = wallet;
      if (wallet.chainId !== chainId) {
        await switchWalletChain(wallet.provider, chainId);
        activeWallet = { ...wallet, chainId };
        props.onWalletChange(activeWallet);
      }
      if (!hasActiveAmount) {
        setError('请先输入金额。');
        return;
      }
      setStatus('finalLoading');
      const refreshed = isPreviewFresh
        ? { request: buildCurrentPreviewRequest(activeWallet.account), preview: preview as PreviewQuote }
        : await refreshExecutablePreview(activeWallet.account);
      const nextFinal =
        finalQuote ??
        (await routeFi.getSignedMultihopQuote(
          buildFinalQuoteRequest(refreshed.request, refreshed.preview, activeWallet.account),
        ));
      setFinalQuote(nextFinal);
      setStatus(nextFinal.needApprove ? 'needApprove' : 'readyToSwap');
      const result = await submitFinalQuote(activeWallet, nextFinal);
      setTxHash(result.swapHash);
      setTxStatus('交易已提交');
      props.onTradeRecorded?.({
        id: `${Date.now()}-${result.swapHash}`,
        chainId,
        wallet: activeWallet.account,
        status: 'submitted',
        tokenInSymbol: tokenIn?.symbol ?? '',
        tokenOutSymbol: tokenOut?.symbol ?? '',
        amountIn: payAmount,
        amountOut: receiveAmount,
        routeLabel: refreshed.preview.route?.label ?? refreshed.preview.route?.protocols?.join(', '),
        txHash: result.swapHash,
        riskSeverity: risk?.severity,
        createdAt: Date.now(),
      });
    } catch (submitError) {
      setStatus('error');
      setError(friendlyError(submitError));
    }
  };

  const selectToken = (token: Token) => {
    if (selectorSide === 'pay') setTokenIn(token);
    if (selectorSide === 'receive') setTokenOut(token);
    setSelectorSide(null);
  };

  const importToken = (token: Token) => {
    const next = saveCustomToken(token);
    setTokens(mergeTokens(tokens, next));
  };

  const refreshTokensAfterCustomChange = (nextCustomTokens: Token[]) => {
    const baseTokens = tokens.filter((token) => !token.imported);
    setTokens(mergeTokens(baseTokens.length ? baseTokens : fallbackTokens(chainId), nextCustomTokens));
  };

  const removeToken = (token: Token) => {
    const next = removeCustomToken(chainId, token.address);
    refreshTokensAfterCustomChange(next);
  };

  const clearTokens = () => {
    clearCustomTokens(chainId);
    // 清空自定义代币后保留后端代币列表，避免管理动作意外回退到最小 fallback 列表。
    refreshTokensAfterCustomChange([]);
  };

  const switchTokens = () => {
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setPayAmount(receiveAmount);
    setReceiveAmount(payAmount);
  };

  const quickAmount = (percent: number) => {
    if (!payBalance || Number(payBalance) <= 0) return;
    const next = (Number(payBalance) * (percent / 100)).toString();
    setEditedSide('pay');
    setPayAmount(next);
    applyLocalEstimate('pay', next);
  };

  const applyLocalEstimate = (side: EditedSide, value: string) => {
    if (!tokenIn || !tokenOut || !quoteRate) {
      setEstimatedQuoteActive(false);
      if (side === 'pay') setReceiveAmount('');
      else setPayAmount('');
      return;
    }
    try {
      const usable = isQuoteRateUsable(quoteRate, {
        chainId,
        tokenIn: tokenIn.address,
        tokenOut: tokenOut.address,
      });
      if (!usable || !value || Number(value) <= 0) {
        setEstimatedQuoteActive(false);
        if (side === 'pay') setReceiveAmount('');
        else setPayAmount('');
        return;
      }
      if (side === 'pay') {
        const amountInUnits = decimalToUnits(value, tokenIn.decimals);
        const estimatedOut = estimateAmountOut(amountInUnits, quoteRate);
        setReceiveAmount(estimatedOut ? unitsToDecimal(estimatedOut, tokenOut.decimals) : '');
      } else {
        const amountOutUnits = decimalToUnits(value, tokenOut.decimals);
        const estimatedIn = estimateAmountIn(amountOutUnits, quoteRate);
        setPayAmount(estimatedIn ? unitsToDecimal(estimatedIn, tokenIn.decimals) : '');
      }
      // 本地估算只提升输入体感，最终可交易状态仍等待 RouteFi 确认报价。
      setEstimatedQuoteActive(true);
      setStatus('previewLoading');
    } catch {
      setEstimatedQuoteActive(false);
      if (side === 'pay') setReceiveAmount('');
      else setPayAmount('');
    }
  };

  return (
    <>
      <section class="swap-layout">
        <SwapPanel
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          payAmount={payAmount}
          receiveAmount={receiveAmount}
          payBalance={payBalance}
          receiveBalance={receiveBalance}
          payLoading={quoteDisplay.showInputSpinner && editedSide === 'receive'}
          receiveLoading={quoteDisplay.showInputSpinner && editedSide === 'pay'}
          status={status}
          error={error}
          valuation={valuation}
          risk={risk}
          txStatus={txStatus}
          txHash={txHash}
          onPayAmount={(value) => {
            setEditedSide('pay');
            setPayAmount(value);
            applyLocalEstimate('pay', value);
          }}
          onReceiveAmount={(value) => {
            setEditedSide('receive');
            setReceiveAmount(value);
            applyLocalEstimate('receive', value);
          }}
          onSelectPayToken={() => setSelectorSide('pay')}
          onSelectReceiveToken={() => setSelectorSide('receive')}
          onSwitchTokens={switchTokens}
          onSettings={() => setSettingsOpen(true)}
          onQuickAmount={quickAmount}
          onSubmit={submit}
        />
        <div>
          <QuoteDetails
            preview={preview}
            stale={Boolean(preview && !isPreviewFresh)}
            statusMessage={quoteDisplay.message}
            tokenIn={tokenIn}
            tokenOut={tokenOut}
            slippageBps={slippageBps}
            valuation={valuation}
          />
        </div>
      </section>
      <TokenSelector
        title={selectorSide === 'pay' ? t('tokenSelector.selectPay') : t('tokenSelector.selectReceive')}
        open={selectorSide !== null}
        chainId={chainId}
        walletAccount={wallet?.account}
        selectedToken={selectorSide === 'pay' ? tokenIn : tokenOut}
        tokens={tokens}
        onClose={() => setSelectorSide(null)}
        onSelect={selectToken}
        onImportToken={importToken}
        onManage={() => {
          setManageReturnSide(selectorSide);
          setSelectorSide(null);
          setManageOpen(true);
        }}
      />
      <ManageTokensDialog
        open={manageOpen}
        tokens={customTokens}
        onClose={() => {
          setManageOpen(false);
          setManageReturnSide(null);
        }}
        onBack={
          manageReturnSide
            ? () => {
                setManageOpen(false);
                setSelectorSide(manageReturnSide);
                setManageReturnSide(null);
              }
            : undefined
        }
        onRemove={removeToken}
        onClear={clearTokens}
      />
      <SwapSettingsDialog
        open={settingsOpen}
        slippageBps={slippageBps}
        onClose={() => setSettingsOpen(false)}
        onSlippage={(bps) => setSlippageBps(Math.max(0, Math.min(1000, bps)))}
      />
    </>
  );
}
