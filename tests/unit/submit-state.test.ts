import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { resolveSubmitState } from '../../src/ecosystems/evm/features/swap/tx/submit-state';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'W',
  decimals: 18,
};

const text = {
  submit: '交易',
  finalLoading: '准备交易中',
  needApprove: '授权并交易',
  batchSubmitting: '批量交易中',
  approve: '授权 W',
  approving: '授权中',
  approvalPending: '授权已提交，等待确认',
  ready: '确认交易',
  swapSubmitting: '交易提交中',
  selectToken: '选择代币',
  inputAmount: '输入金额',
  invalidAmount: '请输入有效金额',
  insufficientBalance: '余额不足',
  balanceLoading: '余额加载中',
  quoteRefreshing: '刷新最终报价中',
  allowanceLoading: '检查授权中',
  gasPriceLoading: '准备 Gas 价格中',
  capabilityLoading: '检查钱包能力中',
  connectWallet: '请先连接钱包',
  routeSearching: '正在寻找最优交易路径',
  quoteUnavailable: '暂无报价',
  launched: '已发射',
  tradingUnavailable: '暂不可交易',
};

describe('resolveSubmitState', () => {
  it.each([
    ['balanceReady', '余额加载中', 'balanceLoading'],
    ['executableQuoteReady', '刷新最终报价中', 'quoteRefreshing'],
    ['allowanceReady', '检查授权中', 'allowanceLoading'],
    ['capabilityReady', '检查钱包能力中', 'capabilityLoading'],
    ['gasPriceReady', '准备 Gas 价格中', 'gasPriceLoading'],
  ] as const)('blocks RouteFi submission while %s is not ready', (field, expectedText, reason) => {
    expect(resolveSubmitState({
      status: 'previewReady',
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      payBalance: '2',
      [field]: false,
      text,
    })).toEqual({ text: expectedText, disabled: true, reason });
  });

  it('keeps a submitted RouteFi approval disabled while its receipt is pending', () => {
    expect(resolveSubmitState({
      status: 'approvalPending',
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      payBalance: '1.5',
      text,
    })).toEqual({
      text: '授权已提交，等待确认',
      disabled: true,
    });
  });
  it('blocks submission when token selection is incomplete', () => {
    expect(resolveSubmitState({ status: 'idle', tokenIn: token, payAmount: '1', text })).toMatchObject({
      text: '选择代币',
      disabled: true,
      reason: 'selectToken',
    });
  });

  it('blocks empty or zero amounts', () => {
    expect(resolveSubmitState({ status: 'idle', tokenIn: token, tokenOut: token, payAmount: '', text })).toMatchObject({
      text: '输入金额',
      disabled: true,
      reason: 'inputAmount',
    });
    expect(resolveSubmitState({ status: 'idle', tokenIn: token, tokenOut: token, payAmount: '0', text })).toMatchObject({
      text: '输入金额',
      disabled: true,
      reason: 'inputAmount',
    });
  });

  it('blocks malformed decimal amounts', () => {
    expect(resolveSubmitState({ status: 'idle', tokenIn: token, tokenOut: token, payAmount: '0.0.1212', text })).toMatchObject({
      text: '请输入有效金额',
      disabled: true,
      reason: 'invalidAmount',
    });
  });

  it('blocks amounts larger than the available pay balance', () => {
    expect(
      resolveSubmitState({ status: 'idle', tokenIn: token, tokenOut: token, payAmount: '2', payBalance: '1.5', text }),
    ).toMatchObject({
      text: '余额不足',
      disabled: true,
      reason: 'insufficientBalance',
    });
  });

  it('compares high precision balances without floating point rounding', () => {
    expect(
      resolveSubmitState({
        status: 'idle',
        tokenIn: token,
        tokenOut: token,
        payAmount: '0.100000000000000002',
        payBalance: '0.100000000000000001',
        text,
      }),
    ).toMatchObject({
      text: '余额不足',
      disabled: true,
      reason: 'insufficientBalance',
    });
  });

  it('allows submission when form values are valid', () => {
    expect(
      resolveSubmitState({ status: 'idle', tokenIn: token, tokenOut: token, payAmount: '1', payBalance: '1.5', text }),
    ).toEqual({
      text: '交易',
      disabled: false,
    });
  });

  it('uses custom submit text when form values are valid', () => {
    expect(
      resolveSubmitState({
        status: 'idle',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        text: { ...text, submit: '包装 BNB' },
      }),
    ).toEqual({
      text: '包装 BNB',
      disabled: false,
    });
  });

  it('prompts wallet connection while keeping the button clickable', () => {
    expect(
      resolveSubmitState({
        status: 'idle',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        walletConnected: false,
        text,
      }),
    ).toEqual({
      text: '请先连接钱包',
      disabled: false,
      reason: 'connectWallet',
    });
  });

  it('prompts wallet connection before basic form blockers', () => {
    const disconnectedCases = [
      { status: 'idle' as const, tokenIn: undefined, tokenOut: token, payAmount: '1', payBalance: '1.5' },
      { status: 'idle' as const, tokenIn: token, tokenOut: token, payAmount: '', payBalance: '1.5' },
      { status: 'idle' as const, tokenIn: token, tokenOut: token, payAmount: '0.0.1', payBalance: '1.5' },
      { status: 'idle' as const, tokenIn: token, tokenOut: token, payAmount: '2', payBalance: '1.5' },
    ];

    for (const input of disconnectedCases) {
      expect(resolveSubmitState({ ...input, walletConnected: false, text })).toEqual({
        text: '请先连接钱包',
        disabled: false,
        reason: 'connectWallet',
      });
    }
  });

  it('prompts wallet connection before stale loading states', () => {
    for (const status of ['finalLoading', 'batchSubmitting', 'approving', 'swapSubmitting'] as const) {
      expect(
        resolveSubmitState({
          status,
          tokenIn: token,
          tokenOut: token,
          payAmount: '1',
          payBalance: '1.5',
          walletConnected: false,
          text,
        }),
      ).toEqual({
        text: '请先连接钱包',
        disabled: false,
        reason: 'connectWallet',
      });
    }
  });

  it('blocks submission while the first quote preview is still loading', () => {
    expect(
      resolveSubmitState({
        status: 'previewLoading',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        walletConnected: true,
        text,
      }),
    ).toEqual({
      text: '正在寻找最优交易路径',
      disabled: true,
      reason: 'previewLoading',
    });
  });

  it('keeps wallet connect clickable ahead of quote loading', () => {
    expect(
      resolveSubmitState({
        status: 'previewLoading',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        walletConnected: false,
        text,
      }),
    ).toEqual({
      text: '请先连接钱包',
      disabled: false,
      reason: 'connectWallet',
    });
  });

  it('keeps submission available during quote loading when a local estimate exists', () => {
    expect(
      resolveSubmitState({
        status: 'previewLoading',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        walletConnected: true,
        hasPendingQuoteEstimate: true,
        text,
      }),
    ).toEqual({
      text: '交易',
      disabled: false,
    });
  });

  it('uses quote blocking message as a disabled submit label after form validation', () => {
    expect(
      resolveSubmitState({
        status: 'quoteUnavailable',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        walletConnected: true,
        quoteBlockingMessage: '暂无可用流动性。',
        text,
      }),
    ).toEqual({
      text: '暂无可用流动性。',
      disabled: true,
      reason: 'quoteUnavailable',
    });
  });

  it('keeps basic validation labels ahead of quote blocking message', () => {
    expect(
      resolveSubmitState({
        status: 'quoteUnavailable',
        tokenIn: token,
        tokenOut: token,
        payAmount: '',
        quoteBlockingMessage: '暂无可用流动性。',
        text,
      }),
    ).toMatchObject({
      text: '输入金额',
      disabled: true,
      reason: 'inputAmount',
    });
  });

  it('keeps wallet connect clickable ahead of quote blocking message', () => {
    expect(
      resolveSubmitState({
        status: 'quoteUnavailable',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        walletConnected: false,
        quoteBlockingMessage: '暂无可用流动性。',
        text,
      }),
    ).toEqual({
      text: '请先连接钱包',
      disabled: false,
      reason: 'connectWallet',
    });
  });

  it('blocks submission when the selected source cannot be submitted yet', () => {
    expect(
      resolveSubmitState({
        status: 'quoteUnavailable',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        text,
      }),
    ).toEqual({
      text: '暂无报价',
      disabled: true,
      reason: 'quoteUnavailable',
    });
  });

  it('blocks launched or unavailable internal pools with dedicated labels', () => {
    expect(
      resolveSubmitState({
        status: 'launched',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        text,
      }),
    ).toEqual({
      text: '已发射',
      disabled: true,
      reason: 'quoteUnavailable',
    });
    expect(
      resolveSubmitState({
        status: 'tradingUnavailable',
        tokenIn: token,
        tokenOut: token,
        payAmount: '1',
        payBalance: '1.5',
        text,
      }),
    ).toEqual({
      text: '暂不可交易',
      disabled: true,
      reason: 'quoteUnavailable',
    });
  });
});
