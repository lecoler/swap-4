export function ErrorBanner({ message }: { message?: string }) {
  if (!message) return null;
  return <div class="error">{message}</div>;
}
