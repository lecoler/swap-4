interface SwapSettingsDialogProps {
  open: boolean;
  slippageBps: number;
  onClose: () => void;
  onSlippage: (bps: number) => void;
}

export function SwapSettingsDialog(props: SwapSettingsDialogProps) {
  if (!props.open) return null;
  return (
    <div class="dialog-backdrop" role="dialog" aria-label="交易设置">
      <div class="dialog">
        <div class="dialog-header">
          <h2>交易设置</h2>
          <button class="icon-button" type="button" onClick={props.onClose}>
            x
          </button>
        </div>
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
      </div>
    </div>
  );
}
