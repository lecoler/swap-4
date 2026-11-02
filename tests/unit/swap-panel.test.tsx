import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SwapPanel } from '../../src/ecosystems/evm/features/swap/components/SwapPanel';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'W',
  decimals: 18,
};

describe('SwapPanel', () => {
  it('rejects manual amounts beyond the selected token precision', async () => {
    const token6 = { ...token, decimals: 6 };
    const onPayAmount = vi.fn();
    const onReceiveAmount = vi.fn();
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token6}
        tokenOut={token6}
        payAmount=""
        receiveAmount=""
        walletConnected={false}
        quoteAction={{ status: 'idle' }}
        onPayAmount={onPayAmount}
        onReceiveAmount={onReceiveAmount}
        onPayInputIssue={vi.fn()}
        onReceiveInputIssue={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0001.1234567' } });
    fireEvent.input(screen.getByLabelText('接收'), { target: { value: '2e3' } });

    await waitFor(() => expect(screen.getByText('最多支持 6 位小数')).toBeTruthy());
    expect(onPayAmount).not.toHaveBeenCalled();
    expect(onReceiveAmount).not.toHaveBeenCalled();
  });

  it('keeps the explicit manual-fallback slippage label ahead of warning copy', async () => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        payBalance="2"
        receiveAmount="1"
        walletConnected
        quoteAction={{ status: 'ready' }}
        submitText="以 0.5% 滑点执行交易"
        preserveSubmitTextOnWarning
        submitWarning={1}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(await screen.findByRole('button', { name: '以 0.5% 滑点执行交易' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '滑点较高，继续交易' })).toBeNull();
  });

  it('elevates price impact at or above 50% to an exact high-danger CTA', async () => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        payBalance="2"
        receiveAmount="1"
        walletConnected
        quoteAction={{ status: 'ready' }}
        valuation={{ estimatedImpactBps: 5125 }}
        submitText="以 0.5% 滑点执行交易"
        preserveSubmitTextOnWarning
        submitWarning={3}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const button = await screen.findByRole('button', {
      name: '价格影响高达51.25%，请谨慎交易。',
    });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.className).toContain('swap-cta-danger');
    expect(button.className).not.toContain('swap-cta-warning');
    expect(screen.queryByRole('button', { name: '以 0.5% 滑点执行交易' })).toBeNull();
  });

  it.each([
    { payAmount: '1', payBalance: '0', displayed: '1' },
    { payAmount: '1.123456789000000001', payBalance: '1.123456789', displayed: '1.123456789' },
  ])('checks the full EO payment of $payAmount before the price-impact warning', async ({ payAmount, payBalance, displayed }) => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        exactOutput
        payAmount={payAmount}
        payBalance={payBalance}
        receiveAmount="1"
        walletConnected
        quoteAction={{ status: 'ready' }}
        valuation={{ estimatedImpactBps: 5000 }}
        submitWarning={2}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe(displayed);
    const button = await screen.findByRole('button', { name: '余额不足' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.className).not.toContain('swap-cta-danger');
  });

  it('does not render a risk card when price impact is exactly 10%', async () => {
    const { container } = render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="100"
        payBalance="200"
        receiveAmount="90"
        walletConnected
        quoteAction={{ status: 'ready' }}
        submitText="10% 边界按钮"
        valuation={{
          amountInUsd: 100,
          amountOutUsd: 90,
          estimatedValueShortfallUsd: 10,
          estimatedImpactBps: 1000,
        }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(await screen.findByRole('button', { name: '10% 边界按钮' })).toBeTruthy();
    expect(container.querySelector('.price-impact-risk-card')).toBeNull();
  });

  it('renders the value-shortfall warning immediately above the unchanged trade button', async () => {
    const { container } = render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="100"
        payBalance="200"
        receiveAmount="75"
        walletConnected
        quoteAction={{ status: 'ready' }}
        submitText="现有交易按钮文案"
        valuation={{
          amountInUsd: 100,
          amountOutUsd: 75,
          estimatedValueShortfallUsd: 25,
          estimatedImpactBps: 2500,
        }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('.price-impact-risk-card')).toBeTruthy();
    });
    const card = container.querySelector('.price-impact-risk-card');
    const submitAction = container.querySelector('.swap-submit-action');
    expect(card).toBeTruthy();
    expect(card?.classList.contains('price-impact-risk-card-warning')).toBe(true);
    expect(card?.textContent).toContain('价格影响过高（25%）');
    expect(card?.textContent).toContain('预计少获得价值约 $25');
    expect(card?.textContent).toContain('支付价值 $100，预计收到价值 $75');
    expect(card?.nextElementSibling).toBe(submitAction);
    expect(card?.querySelector('button, input, a')).toBeNull();
    expect(await screen.findByRole('button', { name: '现有交易按钮文案' })).toBeTruthy();
  });

  it.each([
    [5000, 'warning', '价格影响过高（50%）'],
    [5001, 'danger', '价格影响极高（50.01%）'],
  ] as const)('renders %s bps with the %s risk-card style', async (bps, tone, title) => {
    const amountOutUsd = 100 - (bps / 100);
    const { container } = render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="100"
        payBalance="200"
        receiveAmount={String(amountOutUsd)}
        walletConnected
        quoteAction={{ status: 'ready' }}
        valuation={{
          amountInUsd: 100,
          amountOutUsd,
          estimatedValueShortfallUsd: 100 - amountOutUsd,
          estimatedImpactBps: bps,
        }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('.price-impact-risk-card')).toBeTruthy();
    });
    const card = container.querySelector('.price-impact-risk-card');
    expect(card?.classList.contains(`price-impact-risk-card-${tone}`)).toBe(true);
    expect(card?.textContent).toContain(title);
  });

  it('renders themed chart and token ranking tools independently', () => {
    const onOpenChart = vi.fn();
    const onToggleRanking = vi.fn();
    const { container } = render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount=""
        receiveAmount=""
        quoteAction={{ status: 'idle' }}
        rankingVisible={false}
        onToggleRanking={onToggleRanking}
        onOpenChart={onOpenChart}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const chartButton = screen.getByRole('button', { name: /Open K-line chart|打开K线图/ });
    expect(chartButton.querySelector('.swap-tool-icon-chart')).toBeTruthy();
    const rankingButton = screen.getByRole('button', { name: /Show token rankings|显示代币榜单/ });
    expect(rankingButton.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('.swap-tool-icon-ranking')).toBeTruthy();
    fireEvent.click(rankingButton);
    expect(onToggleRanking).toHaveBeenCalledOnce();
    expect(onOpenChart).not.toHaveBeenCalled();
  });

  it('omits chart and risk entry points when capability callbacks are absent', () => {
    render(
      <SwapPanel
        chainId={860621}
        tokenIn={{ ...token, chainId: 860621 }}
        tokenOut={{ ...token, chainId: 860621 }}
        payAmount=""
        receiveAmount=""
        quoteAction={{ status: 'idle' }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Open K-line chart|打开K线图/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Risk Check|风险检测/ })).toBeNull();
  });

  it('keeps the submit button concise and shows quote diagnostics in the error banner', async () => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount=""
        walletConnected
        quoteAction={{ status: 'unavailable' }}
        error="合约返回了无法识别的自定义错误（选择器 0x3baf1d2a）。"
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const button = await screen.findByRole('button', { name: /No quote|暂无报价/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.textContent).not.toContain('0x3baf1d2a');
    expect(screen.getByRole('alert').textContent).toBe(
      '合约返回了无法识别的自定义错误（选择器 0x3baf1d2a）。',
    );
  });

  it('does not duplicate submitted transaction status below the submit button', () => {
    const staleLocalTxProps = {
      txStatus: '交易已提交',
      txHash: `0x${'3'.repeat(64)}`,
    };

    render(
      <SwapPanel
        {...staleLocalTxProps}
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount=""
        walletConnected
        quoteAction={{ status: 'ready' }}
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.queryByText('交易已提交')).toBeNull();
    expect(screen.queryByRole('link', { name: '在区块浏览器查看交易' })).toBeNull();
  });

  it('shows wallet connection instead of stale loading states when disconnected', () => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount=""
        walletConnected={false}
        quoteAction={{ status: 'ready' }}
        submitAttemptPhase="swapSubmitting"
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: '请先连接钱包' });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('blocks swap submission when the connected wallet is on another network', async () => {
    const onSubmit = vi.fn();
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected={0}
        quoteAction={{ status: 'ready' }}
        submitAttemptPhase="swapSubmitting"
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const button = await screen.findByRole('button', { name: '网络不一致' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('blocks submit while allowance readiness is pending but keeps other readiness checks in the background', async () => {
    const onSubmit = vi.fn();
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        balanceReady={false}
        allowanceReady={false}
        approvalState={{ kind: 'checking' }}
        capabilityReady={false}
        gasPriceReady={false}
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const button = await screen.findByRole('button', { name: '检查授权中' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps submit actionable when allowance is ready and only non-allowance readiness is pending', async () => {
    const onSubmit = vi.fn();
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        balanceReady={false}
        allowanceReady
        approvalState={{ kind: 'satisfied' }}
        capabilityReady={false}
        gasPriceReady={false}
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const button = await screen.findByRole('button', { name: '交易' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('keeps preparing loading visible when a quote update changes the legacy status', () => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        submitAttemptPhase="waitingDependencies"
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const button = document.querySelector('.swap-cta') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.classList.contains('app-button-loading')).toBe(true);
  });

  it('replaces waiting loading with an insufficient-balance block once the balance resolves', async () => {
    const onSubmit = vi.fn();
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="1"
        payBalance="0"
        walletConnected
        quoteAction={{ status: 'ready' }}
        submitAttemptPhase="waitingDependencies"
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const button = await screen.findByRole('button', { name: '余额不足' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBeNull();
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('renders independent approval and trade actions for ordinary ERC-20 input', async () => {
    const onApprove = vi.fn();
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        allowanceReady
        approvalState={{
          kind: 'required',
          refreshing: false,
          plan: {
            kind: 'approve',
            strategy: 'direct',
            status: 'action-required',
            reason: 'insufficient',
            currentAllowance: 0n,
            requiredAmount: 100n,
            targetAmount: 100n,
            steps: [{ kind: 'approve', amount: 100n }],
            approvalAmounts: [100n],
          },
        }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
        onApprove={onApprove}
      />,
    );

    const approve = await screen.findByRole('button', { name: '授权 W' }) as HTMLButtonElement;
    const trade = screen.getByRole('button', { name: '请先授权' }) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    expect(trade.disabled).toBe(true);
    expect(document.querySelector('.swap-separated-actions-inline')).toBeTruthy();
    expect(document.querySelector('.swap-approval-actions')).toBeNull();
    fireEvent.click(approve);
    expect(onApprove).toHaveBeenCalledOnce();
  });

  it('routes the precise update-approval CTA to the approval submit handler', async () => {
    const onApprove = vi.fn();
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        allowanceReady
        approvalState={{
          kind: 'required',
          refreshing: false,
          plan: {
            kind: 'approve',
            strategy: 'direct',
            status: 'action-required',
            reason: 'exceeds-precision-range',
            currentAllowance: 200n,
            requiredAmount: 100n,
            targetAmount: 100n,
            steps: [{ kind: 'approve', amount: 100n }],
            approvalAmounts: [100n],
          },
        }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
        onApprove={onApprove}
      />,
    );

    const updateApproval = await screen.findByRole('button', { name: '更新授权 W' });
    fireEvent.click(updateApproval);

    expect(onApprove).toHaveBeenCalledOnce();
  });

  it('uses the two-row three-button layout only when reset is actually required', async () => {
    const ethereumUsdt: Token = {
      chainId: 1,
      address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      symbol: 'USDT',
      decimals: 6,
    };
    render(
      <SwapPanel
        chainId={1}
        tokenIn={ethereumUsdt}
        tokenOut={ethereumUsdt}
        payAmount="1"
        receiveAmount="1"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        allowanceReady
        approvalState={{
          kind: 'required',
          refreshing: false,
          plan: {
            kind: 'approve',
            strategy: 'reset-to-zero',
            status: 'action-required',
            reason: 'exceeds-precision-range',
            currentAllowance: 200n,
            requiredAmount: 100n,
            targetAmount: 100n,
            steps: [
              { kind: 'reset', amount: 0n },
              { kind: 'approve', amount: 100n },
            ],
            approvalAmounts: [0n, 100n],
          },
        }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(await screen.findByRole('button', { name: '重置授权' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '请先重置授权' })).toBeTruthy();
    expect(document.querySelector('.swap-approval-actions-paired')).toBeTruthy();
    expect(document.querySelector('.swap-separated-actions-inline')).toBeNull();
  });

  it('keeps the approval layout stable while allowance is being refreshed', async () => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        allowanceReady={false}
        approvalState={{
          kind: 'required',
          refreshing: true,
          plan: {
            kind: 'approve',
            strategy: 'direct',
            status: 'action-required',
            reason: 'insufficient',
            currentAllowance: 0n,
            requiredAmount: 100n,
            targetAmount: 100n,
            steps: [{ kind: 'approve', amount: 100n }],
            approvalAmounts: [100n],
          },
        }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const checking = await screen.findByRole('button', { name: '检查授权中' }) as HTMLButtonElement;
    expect(checking.disabled).toBe(true);
    expect(checking.getAttribute('aria-busy')).toBe('true');
    expect(checking.querySelector('.loading-inline')).toBeTruthy();
    expect(document.querySelector('.swap-separated-actions-inline')).toBeTruthy();
    expect(screen.getByRole('button', { name: '请先授权' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '授权 W' })).toBeNull();
  });

  it('keeps one CTA stage while approval checking resolves into separate actions', async () => {
    const commonProps = {
      chainId: 56,
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      receiveAmount: '2',
      payBalance: '10',
      walletConnected: true,
      quoteAction: { status: 'ready' as const },
      onPayAmount: vi.fn(),
      onReceiveAmount: vi.fn(),
      onSelectPayToken: vi.fn(),
      onSelectReceiveToken: vi.fn(),
      onSwitchTokens: vi.fn(),
      onSettings: vi.fn(),
      onQuickAmount: vi.fn(),
      onSubmit: vi.fn(),
    };
    const view = render(
      <SwapPanel
        {...commonProps}
        allowanceReady={false}
        approvalState={{ kind: 'checking' }}
      />,
    );

    const stage = await waitFor(() => {
      const current = document.querySelector('.swap-cta-stage');
      expect(current).toBeTruthy();
      return current as HTMLElement;
    });
    expect(await screen.findByRole('button', { name: '检查授权中' })).toBeTruthy();

    view.rerender(
      <SwapPanel
        {...commonProps}
        allowanceReady
        approvalState={{
          kind: 'required',
          refreshing: false,
          plan: {
            kind: 'approve',
            strategy: 'direct',
            status: 'action-required',
            reason: 'insufficient',
            currentAllowance: 0n,
            requiredAmount: 100n,
            targetAmount: 100n,
            steps: [{ kind: 'approve', amount: 100n }],
            approvalAmounts: [100n],
          },
        }}
      />,
    );

    expect(await screen.findByRole('button', { name: '授权 W' })).toBeTruthy();
    expect(document.querySelector('.swap-cta-stage')).toBe(stage);
    expect(stage.querySelector('.swap-separated-actions-inline')).toBeTruthy();
  });

  it('keeps one CTA stage while approval checking resolves as satisfied', async () => {
    const onSubmit = vi.fn();
    const commonProps = {
      chainId: 56,
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      receiveAmount: '2',
      payBalance: '10',
      walletConnected: true,
      quoteAction: { status: 'ready' as const },
      onPayAmount: vi.fn(),
      onReceiveAmount: vi.fn(),
      onSelectPayToken: vi.fn(),
      onSelectReceiveToken: vi.fn(),
      onSwitchTokens: vi.fn(),
      onSettings: vi.fn(),
      onQuickAmount: vi.fn(),
      onSubmit,
    };
    const view = render(
      <SwapPanel
        {...commonProps}
        allowanceReady={false}
        approvalState={{ kind: 'checking' }}
      />,
    );
    const stage = await waitFor(() => {
      const current = document.querySelector('.swap-cta-stage');
      expect(current).toBeTruthy();
      return current as HTMLElement;
    });

    view.rerender(
      <SwapPanel
        {...commonProps}
        allowanceReady
        approvalState={{ kind: 'satisfied' }}
      />,
    );

    const trade = await screen.findByRole('button', { name: '交易' }) as HTMLButtonElement;
    expect(document.querySelector('.swap-cta-stage')).toBe(stage);
    expect(trade.disabled).toBe(false);
    fireEvent.click(trade);
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it.each([
    {
      name: 'empty amount',
      props: { payAmount: '', payBalance: '10', walletConnected: true as const },
      button: '输入金额',
    },
    {
      name: 'disconnected wallet',
      props: { payAmount: '1', payBalance: '10', walletConnected: false as const },
      button: '请先连接钱包',
    },
    {
      name: 'insufficient balance',
      props: { payAmount: '2', payBalance: '1', walletConnected: true as const },
      button: '余额不足',
    },
  ])('does not expose approval actions while blocked by $name', async ({ props, button }) => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        receiveAmount="1"
        quoteAction={{ status: 'ready' }}
        allowanceReady
        balanceReady
        approvalState={{
          kind: 'required',
          refreshing: false,
          plan: {
            kind: 'approve',
            strategy: 'direct',
            status: 'action-required',
            reason: 'insufficient',
            currentAllowance: 0n,
            requiredAmount: 100n,
            targetAmount: 100n,
            steps: [{ kind: 'approve', amount: 100n }],
            approvalAmounts: [100n],
          },
        }}
        {...props}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(await screen.findByRole('button', { name: button })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '授权 W' })).toBeNull();
    expect(document.querySelector('.swap-separated-actions')).toBeNull();
  });

  it('uses a single trade button when allowance is already satisfied', async () => {
    render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount="2"
        payBalance="10"
        walletConnected
        quoteAction={{ status: 'ready' }}
        allowanceReady
        balanceReady
        approvalState={{ kind: 'satisfied' }}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(await screen.findByRole('button', { name: '交易' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '已授权' })).toBeNull();
    expect(document.querySelector('.swap-separated-actions')).toBeNull();
  });
});
