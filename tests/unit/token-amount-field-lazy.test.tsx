import { fireEvent, render, waitFor } from '@testing-library/preact';
import { expect, it, vi } from 'vitest';
import { TokenAmountField } from '../../src/shared/components/swap/TokenAmountField';

const deferred = vi.hoisted(() => {
  let resolve!: () => void;
  const ready = new Promise<void>((done) => { resolve = done; });
  return { ready, resolve };
});

vi.mock('../../src/shared/amount-input', async (importOriginal) => {
  await deferred.ready;
  return importOriginal();
});

it('preserves the latest draft across unrelated renders while validation loads, but cancels it on token changes', async () => {
  const onAmount = vi.fn();
  const onOtherAmount = vi.fn();
  const fields = (balance: string, otherToken: string) => <>
    <TokenAmountField label="Pay" name="pay" amount="" balance={balance}
      token={{ id: 'sol', symbol: 'SOL' }} onAmount={onAmount} onToken={vi.fn()} />
    <TokenAmountField label="Other" name="other" amount="" balance={balance}
      token={{ id: otherToken, symbol: otherToken }} onAmount={onOtherAmount} onToken={vi.fn()} />
  </>;
  const view = render(fields('1', 'sol'));
  fireEvent.input(view.getByLabelText('Pay'), { target: { value: '1' } });
  fireEvent.input(view.getByLabelText('Pay'), { target: { value: '12' } });
  fireEvent.input(view.getByLabelText('Other'), { target: { value: '5' } });
  view.rerender(fields('2', 'usdt'));
  expect((view.getByLabelText('Pay') as HTMLInputElement).value).toBe('12');
  expect((view.getByLabelText('Other') as HTMLInputElement).value).toBe('');
  expect(onAmount).not.toHaveBeenCalled();

  deferred.resolve();
  await waitFor(() => expect(onAmount).toHaveBeenCalledExactlyOnceWith('12'));
  expect(onOtherAmount).not.toHaveBeenCalled();
});
