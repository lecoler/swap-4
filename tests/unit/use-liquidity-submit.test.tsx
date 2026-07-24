import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { useLiquiditySubmit, type LiquiditySubmitTask } from '../../src/ecosystems/evm/features/liquidity/use-liquidity-submit';

const labels = {
  submitting: 'submitting',
  approvingTokens: 'approving',
  initializingPool: 'initializing',
  burningEmptyPosition: 'burning',
  submitted: 'submitted',
  actionFailed: 'failed',
};

function Harness(props: {
  task: LiquiditySubmitTask;
  formatError?: (error: unknown, fallback: string) => string | Promise<string>;
}) {
  const submit = useLiquiditySubmit({ labels, formatError: props.formatError });
  return (
    <section>
      <button type="button" onClick={() => void submit.runLiquiditySubmit(props.task)}>
        run
      </button>
      <output aria-label="status">{submit.actionStatus || '-'}</output>
      <output aria-label="error">{submit.actionError || '-'}</output>
      <output aria-label="hash">{submit.actionHash || '-'}</output>
      <output aria-label="submitting">{submit.liquiditySubmitting ? 'yes' : 'no'}</output>
      <output aria-label="visible-status">{submit.shouldShowActionStatus ? 'yes' : 'no'}</output>
    </section>
  );
}

describe('useLiquiditySubmit', () => {
  it('sets submitted status and hash after a successful submit task', async () => {
    const task = vi.fn<LiquiditySubmitTask>(async () => ({
      hash: '0x1111111111111111111111111111111111111111111111111111111111111111',
    }));

    render(<Harness task={task} />);
    fireEvent.click(screen.getByRole('button', { name: 'run' }));

    await waitFor(() => expect(screen.getByLabelText('status').textContent).toBe(labels.submitted));
    expect(screen.getByLabelText('hash').textContent).toBe('0x1111111111111111111111111111111111111111111111111111111111111111');
    expect(screen.getByLabelText('visible-status').textContent).toBe('yes');
  });

  it('formats thrown errors and clears the submitting status', async () => {
    const task = vi.fn<LiquiditySubmitTask>(async () => {
      throw new Error('rpc failed');
    });
    const formatError = vi.fn(() => 'formatted error');

    render(<Harness task={task} formatError={formatError} />);
    fireEvent.click(screen.getByRole('button', { name: 'run' }));

    await waitFor(() => expect(screen.getByLabelText('error').textContent).toBe('formatted error'));
    expect(formatError).toHaveBeenCalledWith(expect.any(Error), labels.actionFailed);
    expect(screen.getByLabelText('status').textContent).toBe('-');
    expect(screen.getByLabelText('submitting').textContent).toBe('no');
  });

  it('allows a task to expose intermediate liquidity submitting states', async () => {
    let release!: () => void;
    const task = vi.fn<LiquiditySubmitTask>(
      (controls) =>
        new Promise((resolve) => {
          controls.setStatus(labels.approvingTokens);
          release = () => resolve({ status: '' });
        }),
    );

    render(<Harness task={task} />);
    fireEvent.click(screen.getByRole('button', { name: 'run' }));

    await waitFor(() => expect(screen.getByLabelText('status').textContent).toBe(labels.approvingTokens));
    expect(screen.getByLabelText('submitting').textContent).toBe('yes');
    release();
    await waitFor(() => expect(screen.getByLabelText('status').textContent).toBe('-'));
  });
});
