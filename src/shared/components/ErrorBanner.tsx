export interface ErrorBannerProps {
  message?: string;
  className?: string;
}

export function ErrorBanner({ message, className }: ErrorBannerProps) {
  if (!message) return null;
  const classes = ['error', className].filter(Boolean).join(' ');
  return (
    <div class={classes} role="alert">
      {message}
    </div>
  );
}
