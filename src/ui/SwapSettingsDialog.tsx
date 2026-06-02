import { BaseDialog } from './BaseDialog';

interface SwapSettingsDialogProps {
  open: boolean;
  slippageBps: number;
  onClose: () => void;
  onSlippage: (bps: number) => void;
}

export function SwapSettingsDialog(props: SwapSettingsDialogProps) {
  return (
    <BaseDialog open={props.open} title="交易设置" onClose={props.onClose}>
      <label class="field">
        <span class="muted">滑点 BPS</span>
        <input
          type="number"
          min="0"
          max="1000"
          value={String(props.slippageBps)}
          onInput={(event) => props.onSlippage(Number(event.currentTarget.value))}
        />
      </label>
      <div class="quick-row">
        {[30, 50, 100, 300].map((bps) => (
          <button key={bps} type="button" onClick={() => props.onSlippage(bps)}>
            {(bps / 100).toFixed(2)}%
          </button>
        ))}
      </div>
    </BaseDialog>
  );
}
