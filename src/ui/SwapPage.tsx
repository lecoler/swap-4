import { useEffect, useMemo, useState } from 'preact/hooks';
import { getChain, SUPPORTED_CHAINS, ZERO_ADDRESS } from '../config/chains';
import { getEnv } from '../config/env';
import { GeckoTerminalClient } from '../market/geckoterminal';
import { calculateUsdValuation, type ValuationResult } from '../market/usd-valuation';
import { GoPlusClient } from '../risk/goplus';
import { summarizeTokenRisk, type TokenRiskSummary } from '../risk/token-risk';
import { RouteFiClient } from '../routefi/client';
import { friendlyError } from '../routefi/errors';
import type { FinalQuote, PreviewQuote, Token } from '../routefi/types';
import { decimalToUnits, unitsToDecimal } from '../swap/amount';
import { buildFinalQuoteRequest, buildPreviewRequest } from '../swap/quote-mapping';
import { quoteSideFromEditedSide, type EditedSide } from '../swap/quote-mode';
import type { SwapStatus } from '../swap/swap-machine';
import { getCustomTokens, mergeTokens, removeCustomToken, saveCustomToken } from '../tokens/custom-tokens';
import { detectWalletProviders } from '../wallet/providers';
import { requestWalletConnection, switchWalletChain } from '../wallet/eip1193';
import { getWalletLaunchGuidance } from '../wallet/wallet-launch';
import type { WalletState, WalletTarget } from '../wallet/wallet-types';
import { submitFinalQuote } from '../wallet/transactions';
import { readTokenBalance } from '../wallet/balances';
import { Header } from './Header';
import { ImportTokenDialog } from './ImportTokenDialog';
import { ManageTokensDialog } from './ManageTokensDialog';
import { QuoteDetails } from './QuoteDetails';
import { SwapPanel } from './SwapPanel';
import { SwapSettingsDialog } from './SwapSettingsDialog';
import { TokenRiskPanel } from './TokenRiskPanel';
import { TokenSelector } from './TokenSelector';
import { WalletDialog } from './WalletDialog';

const env = getEnv();
const routeFi = new RouteFiClient(env.routeFiBaseUrl);
const gecko = new GeckoTerminalClient(env.geckoTerminalBaseUrl);
const goPlus = new GoPlusClient(env.riskApiBaseUrl);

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

export function SwapPage() {
  const [chainId, setChainId] = useState(56);
  const [tokens, setTokens] = useState<Token[]>(fallbackTokens(56));
  const [tokenIn, setTokenIn] = useState<Token | undefined>(tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token | undefined>(tokens[1]);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [editedSide, setEditedSide] = useState<EditedSide>('pay');
  const [slippageBps, setSlippageBps] = useState(50);
  const [status, setStatus] = useState<SwapStatus>('idle');
  const [preview, setPreview] = useState<PreviewQuote>();
  const [finalQuote, setFinalQuote] = useState<FinalQuote>();
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [risk, setRisk] = useState<TokenRiskSummary>();
  const [wallets, setWallets] = useState<WalletTarget[]>([]);
  const [wallet, setWallet] = useState<WalletState>();
  const [error, setError] = useState('');
  const [txStatus, setTxStatus] = useState('');
  const [txHash, setTxHash] = useState('');
  const [payBalance, setPayBalance] = useState<string>();
  const [receiveBalance, setReceiveBalance] = useState<string>();
  const [selectorSide, setSelectorSide] = useState<EditedSide | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);

  const customTokens = useMemo(() => getCustomTokens(chainId), [chainId, tokens.length]);
  const activeAmount = editedSide === 'pay' ? payAmount : receiveAmount;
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
    setWallets(detectWalletProviders());
  }, []);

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
    setFinalQuote(undefined);
    setPreview(undefined);
    setError('');

    if (!tokenIn || !tokenOut) return;
    if (!activeAmount || Number(activeAmount) <= 0) {
      setStatus('idle');
      return;
    }

    // 只接受当前输入对应的 preview，旧请求晚返回时不允许覆盖 UI 状态。
    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      setStatus('previewLoading');
      try {
        const quoteSide = quoteSideFromEditedSide(editedSide);
        const request = buildPreviewRequest({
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
        const nextPreview = await routeFi.previewSwap(request);
        if (cancelled) return;
        setPreview(nextPreview);
        if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(nextPreview, tokenOut));
        else setPayAmount(previewInput(nextPreview, tokenIn));
        setStatus('previewReady');
      } catch (quoteError) {
        if (cancelled) return;
        setStatus('error');
        setError(friendlyError(quoteError));
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [chainId, tokenIn, tokenOut, activeAmount, editedSide, slippageBps]);

  useEffect(() => {
    let ignore = false;
    setPrices({});
    if (!tokenIn || !tokenOut) return;
    const chain = getChain(chainId);
    if (!chain.geckoNetwork) return;
    // USD 估值是独立展示能力，不能依赖 RouteFi 报价成功，否则后端报价失败时现价也会丢失。
    gecko
      .getTokenPrices(chain.geckoNetwork, [tokenIn.address, tokenOut.address])
      .then((nextPrices) => {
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
    goPlus
      .getTokenSecurity(chainId, tokenOut.address)
      .then((payload) => {
        if (!ignore) setRisk(summarizeTokenRisk(payload));
      })
      .catch(() => {
        if (!ignore) setRisk(summarizeTokenRisk(null));
      });
    return () => {
      ignore = true;
    };
  }, [chainId, tokenOut]);

  const connectWallet = async (selected?: WalletTarget) => {
    setError('');
    const detected = selected ? wallets : detectWalletProviders();
    setWallets(detected);
    const target = selected ?? detected[0];
    if (!target) {
      setError(getWalletLaunchGuidance('injected'));
      return;
    }
    try {
      const nextWallet = await requestWalletConnection(target.provider, target.id);
      setWallet(nextWallet);
      setWalletOpen(false);
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : '连接钱包失败');
    }
  };

  const openWalletDialog = () => {
    const detected = detectWalletProviders();
    setWallets(detected);
    if (!detected.length) {
      setError(getWalletLaunchGuidance('injected'));
      return;
    }
    if (detected.length === 1) {
      void connectWallet(detected[0]);
      return;
    }
    setWalletOpen(true);
  };

  const submit = async () => {
    setError('');
    setTxStatus('');
    setTxHash('');
    if (!wallet) {
      await connectWallet();
      return;
    }
    try {
      let activeWallet = wallet;
      if (wallet.chainId !== chainId) {
        await switchWalletChain(wallet.provider, chainId);
        activeWallet = { ...wallet, chainId };
        setWallet(activeWallet);
      }
      if (!preview || !tokenIn || !tokenOut) {
        setError('请先输入金额并等待报价。');
        return;
      }
      if (risk?.severity === 'critical' && !confirm('第三方风险检查为高危，仍要继续交易吗？')) {
        return;
      }
      setStatus('finalLoading');
      const previewRequest = buildPreviewRequest({
        chainId,
        tokenIn,
          tokenOut,
          payAmount,
          receiveAmount,
          quoteSide: quoteSideFromEditedSide(editedSide),
          slippageBps,
          feeMode: 'FROM_INPUT',
          feeConfigVersion: getChain(chainId).feeConfigVersion,
          user: activeWallet.account,
        });
      const nextFinal =
        finalQuote ??
        (await routeFi.getSignedMultihopQuote(
          buildFinalQuoteRequest(previewRequest, preview, activeWallet.account),
        ));
      setFinalQuote(nextFinal);
      setStatus(nextFinal.needApprove ? 'needApprove' : 'readyToSwap');
      const result = await submitFinalQuote(activeWallet, nextFinal);
      setTxHash(result.swapHash);
      setTxStatus('交易已提交');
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

  const removeToken = (token: Token) => {
    const next = removeCustomToken(chainId, token.address);
    setTokens(mergeTokens(fallbackTokens(chainId), next));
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
  };

  return (
    <main class="app-shell">
      <Header
        chains={SUPPORTED_CHAINS}
        chainId={chainId}
        wallets={wallets}
        wallet={wallet}
        onChainChange={setChainId}
        onConnect={openWalletDialog}
      />
      <section class="swap-layout">
        <SwapPanel
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          payAmount={payAmount}
          receiveAmount={receiveAmount}
          payBalance={payBalance}
          receiveBalance={receiveBalance}
          status={status}
          error={error}
          valuation={valuation}
          txStatus={txStatus}
          txHash={txHash}
          onPayAmount={(value) => {
            setEditedSide('pay');
            setPayAmount(value);
          }}
          onReceiveAmount={(value) => {
            setEditedSide('receive');
            setReceiveAmount(value);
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
            tokenIn={tokenIn}
            tokenOut={tokenOut}
            slippageBps={slippageBps}
            valuation={valuation}
          />
          <TokenRiskPanel risk={risk} />
        </div>
      </section>
      <TokenSelector
        title={selectorSide === 'pay' ? '选择支付代币' : '选择接收代币'}
        open={selectorSide !== null}
        tokens={tokens}
        onClose={() => setSelectorSide(null)}
        onSelect={selectToken}
        onImport={() => {
          setSelectorSide(null);
          setImportOpen(true);
        }}
        onManage={() => {
          setSelectorSide(null);
          setManageOpen(true);
        }}
      />
      <ImportTokenDialog
        chainId={chainId}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={importToken}
      />
      <ManageTokensDialog
        open={manageOpen}
        tokens={customTokens}
        onClose={() => setManageOpen(false)}
        onRemove={removeToken}
      />
      <SwapSettingsDialog
        open={settingsOpen}
        slippageBps={slippageBps}
        onClose={() => setSettingsOpen(false)}
        onSlippage={(bps) => setSlippageBps(Math.max(0, Math.min(1000, bps)))}
      />
      <WalletDialog
        open={walletOpen}
        wallets={wallets}
        onClose={() => setWalletOpen(false)}
        onSelect={(target) => void connectWallet(target)}
      />
    </main>
  );
}
