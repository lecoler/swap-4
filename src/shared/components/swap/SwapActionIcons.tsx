interface IconProps {
  className?: string;
}

export function ChartIcon(props: IconProps) {
  return <span class={props.className ?? 'swap-action-icon swap-tool-icon-chart'} aria-hidden="true" />;
}

export function RankingIcon(props: IconProps) {
  return <span class={props.className ?? 'swap-action-icon swap-tool-icon-ranking'} aria-hidden="true" />;
}

export function HistoryIcon(props: IconProps) {
  return <span class={props.className ?? 'history-action-icon'} aria-hidden="true" />;
}
