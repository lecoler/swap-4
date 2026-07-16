interface ThemeModeIconProps {
  className?: string;
}

export function SunModeIcon(props: ThemeModeIconProps) {
  return (
    <svg class={props.className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4" />
      <path
        d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function MoonModeIcon(props: ThemeModeIconProps) {
  return (
    <svg class={props.className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M20.7 15.1A8.5 8.5 0 0 1 8.9 3.3a9 9 0 1 0 11.8 11.8Z" />
    </svg>
  );
}
