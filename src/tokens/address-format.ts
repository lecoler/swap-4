export function compactAddress(address: string, head = 6, tail = 8): string {
  if (address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}...${address.slice(-tail)}`;
}

export function compactWalletAddress(address: string): string {
  // 钱包地址在按钮和详情里空间更窄，只保留末尾 4 位。
  return compactAddress(address, 6, 4);
}

export function isHexAddress(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && /^0x[a-fA-F0-9]{40}$/.test(value);
}
