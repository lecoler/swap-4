export function TxProgress({ status, hash }: { status?: string; hash?: string }) {
  if (!status && !hash) return null;
  return (
    <div class="success">
      <strong>{status}</strong>
      {hash ? <div class="muted">{hash}</div> : null}
    </div>
  );
}
