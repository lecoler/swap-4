import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import type { SwapApprovalPlan } from '../../src/ecosystems/evm/domains/wallet/swap-approval-mode';
import { useSwapApprovalUiState } from '../../src/ecosystems/evm/features/swap/page/use-swap-approval-ui-state';

const requiredPlan: SwapApprovalPlan = {
  kind: 'approve',
  strategy: 'direct',
  status: 'action-required',
  reason: 'insufficient',
  currentAllowance: 0n,
  requiredAmount: 100n,
  targetAmount: 100n,
  steps: [{ kind: 'approve', amount: 100n }],
  approvalAmounts: [100n],
};

function Harness(props: {
  contextKey: string;
  plan?: SwapApprovalPlan;
  allowanceReady?: boolean;
}) {
  const state = useSwapApprovalUiState(
    props.contextKey,
    props.plan,
    props.allowanceReady !== false,
  );
  return (
    <output
      data-testid="approval-state"
      data-kind={state.kind}
      data-refreshing={state.kind === 'required' ? String(state.refreshing) : ''}
    />
  );
}

describe('useSwapApprovalUiState', () => {
  it('retains the confirmed required plan while the same context refreshes', () => {
    const view = render(
      <Harness contextKey="trade-a" plan={requiredPlan} />,
    );
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('required');
    expect(screen.getByTestId('approval-state').getAttribute('data-refreshing')).toBe('false');

    view.rerender(
      <Harness contextKey="trade-a" allowanceReady={false} />,
    );
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('required');
    expect(screen.getByTestId('approval-state').getAttribute('data-refreshing')).toBe('true');
  });

  it('does not carry a required plan into a different trade context', () => {
    const view = render(
      <Harness contextKey="trade-a" plan={requiredPlan} />,
    );

    view.rerender(
      <Harness contextKey="trade-b" allowanceReady={false} />,
    );
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('checking');
  });

  it('clears the retained required plan after allowance is satisfied', () => {
    const satisfiedPlan: SwapApprovalPlan = {
      ...requiredPlan,
      kind: 'none',
      status: 'satisfied',
      reason: undefined,
      currentAllowance: 100n,
      steps: [],
      approvalAmounts: [],
    };
    const view = render(
      <Harness contextKey="trade-a" plan={requiredPlan} />,
    );

    view.rerender(
      <Harness contextKey="trade-a" plan={satisfiedPlan} />,
    );
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('satisfied');

    view.rerender(
      <Harness contextKey="trade-a" allowanceReady={false} />,
    );
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('refreshing-satisfied');
    view.rerender(<Harness contextKey="trade-b" allowanceReady={false} />);
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('checking');
  });

  it('replaces a retained trade intent as soon as the new amount requires approval', () => {
    const view = render(<Harness contextKey="trade-a" plan={{ ...requiredPlan, status: 'satisfied' }} />);
    view.rerender(<Harness contextKey="trade-a" allowanceReady={false} />);
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('refreshing-satisfied');
    view.rerender(<Harness contextKey="trade-a" plan={requiredPlan} />);
    expect(screen.getByTestId('approval-state').getAttribute('data-kind')).toBe('required');
  });
});
