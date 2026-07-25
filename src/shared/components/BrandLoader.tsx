const mPath = 'M18 84V20L50 62L82 20V84';

export interface BrandLoaderProps {
  size?: number;
  ariaLabel: string;
}

export function BrandLoader(props: BrandLoaderProps) {
  const size = props.size ?? 236;

  return (
    <div
      class="brand-loader"
      style={`--brand-loader-size: ${size}px`}
      role="status"
      aria-label={props.ariaLabel}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient id="m-gradient" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stop-color="var(--m-loader-start)" />
            <stop offset="0.5" stop-color="var(--m-loader-mid)" />
            <stop offset="1" stop-color="var(--m-loader-end)" />
          </linearGradient>
        </defs>
        <path class="m-loader-shadow" d={mPath} />
        <path class="m-loader-base" d={mPath} />
        <path class="m-loader-pulse" d={mPath} pathLength="1000" stroke="url(#m-gradient)" />
        <path class="m-loader-echo" d={mPath} pathLength="1000" />
        <circle class="m-loader-dot m-loader-dot-1" cx="18" cy="84" r="2.1" />
        <circle class="m-loader-dot m-loader-dot-2" cx="50" cy="62" r="1.8" />
        <circle class="m-loader-dot m-loader-dot-3" cx="82" cy="20" r="1.6" />
      </svg>
      {size >= 64 ? (
        <div class="brand-loader-meter" aria-hidden="true" />
      ) : null}
    </div>
  );
}
