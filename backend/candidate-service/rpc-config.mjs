/** Operator configuration only; errors must never include URLs or credentials. */
export function candidateRpcUrls(value, name = 'CANDIDATE_RPC') {
  const urls = [...new Set(String(value ?? '').split(',').map(url => url.trim()).filter(Boolean))];
  if (!urls.length) throw Error(`${name} 未配置有效的 HTTP(S) RPC。`);
  for (const url of urls) {
    try {
      if (!['http:', 'https:'].includes(new URL(url).protocol)) throw Error();
    } catch { throw Error(`${name} 包含无效的 HTTP(S) RPC。`); }
  }
  return urls;
}
