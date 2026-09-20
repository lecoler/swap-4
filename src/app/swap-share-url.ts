import { SELECTABLE_NETWORKS, type SelectableNetwork } from '../config/networks';

export type SwapSharePair =
  | { kind: 'absent' }
  | { kind: 'invalid' }
  | { kind: 'pair'; input?: string; output?: string };

function normalizedPath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export function swapNetworkFromPath(pathname: string): SelectableNetwork | undefined {
  const path = normalizedPath(pathname);
  return SELECTABLE_NETWORKS.find((network) => path === `/${network.key}`);
}

export function isSwapPath(pathname: string): boolean {
  const path = normalizedPath(pathname);
  return path === '/' || path === '/swap' || Boolean(swapNetworkFromPath(path));
}

export function swapPathForNetwork(network: SelectableNetwork): string {
  return `/${network.key}`;
}

export function swapNetworkForEvmChain(chainId: number): SelectableNetwork | undefined {
  return SELECTABLE_NETWORKS.find((network) => network.networkKind === 'evm' && network.chainId === chainId);
}

export function solanaSwapNetwork(): SelectableNetwork {
  return SELECTABLE_NETWORKS.find((network) => network.networkKind === 'solana')!;
}

export function readSwapSharePair(pathname: string, search: string): SwapSharePair {
  if (!swapNetworkFromPath(pathname)) return { kind: 'absent' };
  const params = new URLSearchParams(search);
  const inputs = params.getAll('i');
  const outputs = params.getAll('o');
  if (!inputs.length && !outputs.length) return { kind: 'absent' };
  if (inputs.length > 1 || outputs.length > 1) return { kind: 'invalid' };
  const input = inputs[0];
  const output = outputs[0];
  if ((input !== undefined && (!input || input.length > 128))
    || (output !== undefined && (!output || output.length > 128))) {
    return { kind: 'invalid' };
  }
  return { kind: 'pair', input, output };
}

export function matchesSwapSharePair(
  pair: SwapSharePair,
  input: string,
  output: string,
  nativeId: string,
  fallbackInput?: string,
  fallbackOutput?: string,
  ignoreCase = false,
): boolean {
  const expectedInput = pair.kind === 'pair' ? pair.input ?? nativeId : fallbackInput;
  const expectedOutput = pair.kind === 'pair' ? pair.output ?? nativeId : fallbackOutput;
  if (!expectedInput || !expectedOutput) return false;
  return ignoreCase
    ? input.toLowerCase() === expectedInput.toLowerCase() && output.toLowerCase() === expectedOutput.toLowerCase()
    : input === expectedInput && output === expectedOutput;
}

function replaceUrl(url: URL): void {
  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(window.history.state, '', next);
}

export function replaceSwapNetworkUrl(network: SelectableNetwork): void {
  if (!isSwapPath(window.location.pathname)) return;
  const url = new URL(window.location.href);
  url.pathname = swapPathForNetwork(network);
  url.searchParams.delete('i');
  url.searchParams.delete('o');
  replaceUrl(url);
}

export function replaceSwapPairUrl(
  network: SelectableNetwork,
  input: string,
  output: string,
  nativeId: string,
): void {
  if (!isSwapPath(window.location.pathname)) return;
  const url = new URL(window.location.href);
  url.pathname = swapPathForNetwork(network);
  url.searchParams.delete('i');
  url.searchParams.delete('o');
  if (input !== nativeId) url.searchParams.set('i', input);
  if (output !== nativeId) url.searchParams.set('o', output);
  replaceUrl(url);
}

export function syncSwapSharePairUrl(options: {
  network: SelectableNetwork | undefined;
  input: string | undefined;
  output: string | undefined;
  nativeId: string;
  ready: boolean;
  pendingHistoryPairRef: { current: SwapSharePair | null };
  fallbackInput?: string;
  fallbackOutput?: string;
  ignoreCase?: boolean;
}): void {
  const { network, input, output, pendingHistoryPairRef } = options;
  if (!options.ready || !network || !input || !output) return;
  const linkedNetwork = swapNetworkFromPath(window.location.pathname);
  if (linkedNetwork && linkedNetwork.key !== network.key) return;
  const pending = pendingHistoryPairRef.current;
  if (pending && !matchesSwapSharePair(
    pending, input, output, options.nativeId,
    options.fallbackInput, options.fallbackOutput, options.ignoreCase,
  )) return;
  pendingHistoryPairRef.current = null;
  replaceSwapPairUrl(network, input, output, options.nativeId);
}
