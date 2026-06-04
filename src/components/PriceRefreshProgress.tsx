interface PriceRefreshProgressProps {
  intervalMs: number;
}

export function PriceRefreshProgress(props: PriceRefreshProgressProps) {
  return (
    <span class="price-refresh-progress" aria-hidden="true">
      <svg class="price-refresh-progress-icon" viewBox="0 0 16 16">
        <circle class="price-refresh-progress-track" cx="8" cy="8" r="6" />
        <circle
          class="price-refresh-progress-bar"
          cx="8"
          cy="8"
          r="6"
          pathLength="100"
          style={{ animationDuration: `${props.intervalMs}ms` }}
        />
      </svg>
    </span>
  );
}
