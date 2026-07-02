export function compactTxId(txId: string, head = 6, tail = 8): string {
  if (txId.length <= head + tail + 3) return txId;
  return `${txId.slice(0, head)}...${txId.slice(-tail)}`;
}

export function formatTradeTime(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}
