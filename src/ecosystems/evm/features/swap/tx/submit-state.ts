import type { Token } from '../../../domains/routefi/types';
import type { SwapStatus } from './swap-machine';

export type SubmitBlockReason =
  | 'selectToken'
  | 'inputAmount'
  | 'invalidAmount'
  | 'insufficientBalance'
  | 'balanceLoading'
  | 'quoteRefreshing'
  | 'allowanceLoading'
  | 'gasPriceLoading'
  | 'capabilityLoading'
  | 'connectWallet'
  | 'previewLoading'
  | 'quoteUnavailable';

export interface SubmitStateInput {
  status: SwapStatus;
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  payBalance?: string;
  walletConnected?: boolean;
  tokenSymbol?: string;
  quoteBlockingMessage?: string;
  hasPendingQuoteEstimate?: boolean;
  balanceReady?: boolean;
  executableQuoteReady?: boolean;
  allowanceReady?: boolean;
  gasPriceReady?: boolean;
  capabilityReady?: boolean;
  text: {
    submit: string;
    finalLoading: string;
    needApprove: string;
    batchSubmitting: string;
    approve: string;
    approving: string;
    approvalPending: string;
    ready: string;
    swapSubmitting: string;
    selectToken: string;
    inputAmount: string;
    invalidAmount: string;
    insufficientBalance: string;
    balanceLoading: string;
    quoteRefreshing: string;
    allowanceLoading: string;
    gasPriceLoading: string;
    capabilityLoading: string;
    connectWallet: string;
    routeSearching: string;
    quoteUnavailable: string;
    launched: string;
    tradingUnavailable: string;
  };
}

export interface SubmitState {
  text: string;
  disabled: boolean;
  reason?: SubmitBlockReason;
}

type ParsedAmount = { whole: string; fraction: string };

function parsePositiveDecimal(value: string): ParsedAmount | 'empty' | 'invalid' {
  const trimmed = value.trim();
  if (!trimmed) return 'empty';
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) return 'invalid';
  const [rawWhole = '0', rawFraction = ''] = trimmed.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '') || '0';
  const fraction = rawFraction.replace(/0+$/, '');
  if (whole === '0' && !fraction) return 'empty';
  return { whole, fraction };
}

function isGreaterDecimal(left: { whole: string; fraction: string }, right: { whole: string; fraction: string }): boolean {
  if (left.whole.length !== right.whole.length) return left.whole.length > right.whole.length;
  if (left.whole !== right.whole) return left.whole > right.whole;
  const maxFractionLength = Math.max(left.fraction.length, right.fraction.length);
  return left.fraction.padEnd(maxFractionLength, '0') > right.fraction.padEnd(maxFractionLength, '0');
}

function hasInsufficientBalance(amount: { whole: string; fraction: string }, balance: string | undefined): boolean {
  if (balance === undefined) return false;
  const parsedBalance = parsePositiveDecimal(balance);
  if (parsedBalance === 'empty' || parsedBalance === 'invalid') return false;
  return isGreaterDecimal(amount, parsedBalance);
}

export function resolveSubmitState(input: SubmitStateInput): SubmitState {
  if (input.walletConnected === false) {
    return { text: input.text.connectWallet, disabled: false, reason: 'connectWallet' };
  }

  if (input.status === 'finalLoading') return { text: input.text.finalLoading, disabled: true };
  if (input.status === 'batchSubmitting') return { text: input.text.batchSubmitting, disabled: true };
  if (input.status === 'approving') return { text: input.text.approving, disabled: true };
  if (input.status === 'approvalPending') return { text: input.text.approvalPending, disabled: true };
  if (input.status === 'swapSubmitting') return { text: input.text.swapSubmitting, disabled: true };

  if (!input.tokenIn || !input.tokenOut) {
    return { text: input.text.selectToken, disabled: true, reason: 'selectToken' };
  }

  const amount = parsePositiveDecimal(input.payAmount);
  if (amount === 'invalid') {
    return { text: input.text.invalidAmount, disabled: true, reason: 'invalidAmount' };
  }
  if (amount === 'empty') {
    return { text: input.text.inputAmount, disabled: true, reason: 'inputAmount' };
  }

  if (hasInsufficientBalance(amount, input.payBalance)) {
    return { text: input.text.insufficientBalance, disabled: true, reason: 'insufficientBalance' };
  }

  if (input.status === 'previewLoading' && !input.hasPendingQuoteEstimate) {
    // 另一边没有非 0 预估值时不允许提交，避免用户用空 preview 进入链上交易流程。
    return { text: input.text.routeSearching, disabled: true, reason: 'previewLoading' };
  }

  if (input.quoteBlockingMessage) {
    // 询价失败时直接把阻断原因放到主按钮，避免用户点击没有可执行 quote 的交易。
    return { text: input.quoteBlockingMessage, disabled: true, reason: 'quoteUnavailable' };
  }

  if (input.status === 'quoteUnavailable') {
    return { text: input.text.quoteUnavailable, disabled: true, reason: 'quoteUnavailable' };
  }
  if (input.status === 'launched') {
    return { text: input.text.launched, disabled: true, reason: 'quoteUnavailable' };
  }
  if (input.status === 'tradingUnavailable') {
    return { text: input.text.tradingUnavailable, disabled: true, reason: 'quoteUnavailable' };
  }

  if (input.balanceReady === false) {
    return { text: input.text.balanceLoading, disabled: true, reason: 'balanceLoading' };
  }
  if (input.executableQuoteReady === false) {
    return { text: input.text.quoteRefreshing, disabled: true, reason: 'quoteRefreshing' };
  }
  if (input.allowanceReady === false) {
    return { text: input.text.allowanceLoading, disabled: true, reason: 'allowanceLoading' };
  }
  if (input.capabilityReady === false) {
    return { text: input.text.capabilityLoading, disabled: true, reason: 'capabilityLoading' };
  }
  if (input.gasPriceReady === false) {
    return { text: input.text.gasPriceLoading, disabled: true, reason: 'gasPriceLoading' };
  }

  if (input.status === 'batchReady') return { text: input.text.needApprove, disabled: false };
  if (input.status === 'approveReady') return { text: input.text.approve, disabled: false };
  if (input.status === 'needApprove') return { text: input.text.needApprove, disabled: false };
  if (input.status === 'readyToSwap') return { text: input.text.ready, disabled: false };

  // 默认提交态允许页面传入更具体的业务文案，例如 native wrap/unwrap。
  return { text: input.text.submit, disabled: false };
}
