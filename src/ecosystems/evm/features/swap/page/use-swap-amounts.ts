import { useMemo, useState } from 'preact/hooks';
import { percentDecimalAmount } from '../../../../../shared/amount';
import type { EditedSide } from '../core/quote-mode';

/** Owns user drafts. Quote writeback never changes the user's editing side. */
export function useSwapAmounts() {
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [editedSide, setEditedSide] = useState<EditedSide>('pay');
  const [payInputIssue, setPayInputIssue] = useState(false);
  const [receiveInputIssue, setReceiveInputIssue] = useState(false);
  const actions = useMemo(() => ({
    edit(side: EditedSide, value: string) {
      setEditedSide(side);
      (side === 'pay' ? setPayAmount : setReceiveAmount)(value);
    },
    clear() {
      setPayAmount('');
      setReceiveAmount('');
      setEditedSide('pay');
    },
    // Invalidation may queue a passive-field clear in the same event. Always
    // reverse the values visible when the user clicked, using editable precision.
    reverse(snapshot: { payAmount: string; receiveAmount: string }, payDecimals?: number, receiveDecimals?: number) {
      setPayAmount(payDecimals === undefined ? snapshot.receiveAmount
        : percentDecimalAmount(snapshot.receiveAmount, payDecimals, 100));
      setReceiveAmount(receiveDecimals === undefined ? snapshot.payAmount
        : percentDecimalAmount(snapshot.payAmount, receiveDecimals, 100));
    },
    setPayAmount, setReceiveAmount, setEditedSide, setPayInputIssue, setReceiveInputIssue,
  }), []);
  return { payAmount, receiveAmount, editedSide, invalidInput: payInputIssue || receiveInputIssue, ...actions };
}
