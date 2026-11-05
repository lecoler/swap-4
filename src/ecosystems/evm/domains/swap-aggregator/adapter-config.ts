import { keccak256, toHex, type Address } from 'viem';
import type { AggregatorDeployment } from './types';
import type { MarketConfig } from './market-types';
import { QuoteInvalidatedError } from '../quotes/quote-invalidated-error';

export interface AdapterConfig {
  executor: Address;
  adapters: Record<string, Address>;
}
export interface QuoteConfig { version: 1; chains: Record<number, AdapterConfig> }
export const ADAPTER_CONFIG_CHANGED = 'QUOTE_ADAPTER_CONFIG_CHANGED';
export class QuoteConfigError extends QuoteInvalidatedError {
  constructor(code = ADAPTER_CONFIG_CHANGED) { super(code); }
}
let configured: QuoteConfig | undefined;
const blocked = new Set<number>();
let ready: Promise<void> | undefined;
let readiness: 'pending' | 'ready' | 'failed' | undefined;

/** Addresses only: protocol encodings, spenders and helper contracts remain pinned. */
export function adapterRoles(deployment: AggregatorDeployment): Record<string, Address> {
  return Object.fromEntries([
    ...Object.entries(deployment.contracts).filter(([name, value]) => name.endsWith('Adapter') && value),
    ...(deployment.metric ? [['MetricAdapter', deployment.metric.adapter]] : []),
    ...(deployment.routerMarkets ?? []).map((m) => [`Router:${m.factory.toLowerCase()}`, m.adapter]),
  ]) as Record<string, Address>;
}

export function validateQuoteConfig(value: unknown, pinned: QuoteConfig): QuoteConfig {
  const config = value as QuoteConfig;
  if (!config || config.version !== 1 || !config.chains || typeof config.chains !== 'object') throw new QuoteConfigError('QUOTE_CONFIG_INVALID');
  const chains: QuoteConfig['chains'] = {};
  for (const [chain, expected] of Object.entries(pinned.chains)) {
    const entry = config.chains[Number(chain)];
    if (!entry || typeof entry.executor !== 'string' || entry.executor.toLowerCase() !== expected.executor.toLowerCase()
      || !entry.adapters || typeof entry.adapters !== 'object'
      || Object.keys(entry.adapters).length !== Object.keys(expected.adapters).length) throw new QuoteConfigError('QUOTE_CONFIG_INVALID');
    const adapters: Record<string, Address> = {}, aliases = new Map<string, string>();
    for (const [role, previous] of Object.entries(expected.adapters)) {
      const address = entry.adapters[role];
      if (typeof address !== 'string' || !/^0x[\da-f]{40}$/i.test(address) || /^0x0{40}$/i.test(address)) throw new QuoteConfigError('QUOTE_CONFIG_INVALID');
      const old = previous.toLowerCase(), next = address.toLowerCase() as Address;
      if (aliases.has(old) && aliases.get(old) !== next) throw new QuoteConfigError('QUOTE_CONFIG_INVALID');
      aliases.set(old, next);adapters[role] = next;
    }
    chains[Number(chain)] = { executor: expected.executor, adapters };
  }
  return { version: 1, chains };
}

export function installQuoteConfig(config: QuoteConfig) { configured = config; }
/** Called by the browser composition root. Node and isolated domain callers use their installed configuration. */
export function initializeQuoteConfig(load: () => Promise<QuoteConfig>): Promise<void> {
  if (!ready) {
    readiness = 'pending';
    ready = load().then((config) => { installQuoteConfig(config);readiness = 'ready'; }, (error) => {
      readiness = 'failed';throw error instanceof QuoteConfigError ? error : new QuoteConfigError('QUOTE_CONFIG_UNAVAILABLE');
    });
    void ready.catch(() => undefined);
  }
  return ready;
}
export async function waitForQuoteConfig(chainId: number) { await ready;assertAdapterConfig(chainId); }
export function quoteConfigReady() { return !readiness || readiness === 'ready'; }
export function rejectAdapterConfig(chainId: number): never { blocked.add(chainId);throw new QuoteConfigError(); }
export function assertAdapterConfig(chainId: number) {
  if (blocked.has(chainId)) throw new QuoteConfigError();
  if (readiness && readiness !== 'ready') throw new QuoteConfigError('QUOTE_CONFIG_UNAVAILABLE');
}

// Include only adapter addresses in cache identities. No v3 version handshake.
function revision(adapters: Record<string, Address>) { return keccak256(toHex(Object.keys(adapters).sort().map((role) => `${role}=${adapters[role]}`).join(','))); }
export function applyAdapterConfig(base: AggregatorDeployment): AggregatorDeployment {
  const entry = configured?.chains[base.chainId];if (!entry) return base;
  const roles = adapterRoles(base);
  if (Object.entries(roles).every(([role, address]) => entry.adapters[role]?.toLowerCase() === address.toLowerCase())) return base;
  const replacements = new Map(Object.entries(roles).map(([role, old]) => [old.toLowerCase(), entry.adapters[role]]));
  const replace = (address: Address) => replacements.get(address.toLowerCase()) ?? address;
  return { ...base, revision: `${base.revision}:${revision(entry.adapters)}`,
    contracts: Object.fromEntries(Object.entries(base.contracts).map(([name, value]) => [name, name.endsWith('Adapter') && value ? replace(value) : value])) as AggregatorDeployment['contracts'],
    sourceAdapters: base.sourceAdapters && Object.fromEntries(Object.entries(base.sourceAdapters).map(([source, address]) => [source, replace(address)])),
    adapterMetadata: base.adapterMetadata && Object.fromEntries(Object.entries(base.adapterMetadata).map(([address, meta]) => [replace(address as Address).toLowerCase(), meta])),
    metric: base.metric && { ...base.metric, adapter: replace(base.metric.adapter) },
    routerMarkets: base.routerMarkets?.map((market) => ({ ...market, adapter: replace(market.adapter) })),
  };
}
export function applyMarketAdapterConfig(config: MarketConfig): MarketConfig {
  const entry = configured?.chains[config.deployment.chainId];if (!entry) return config;
  if (Object.entries(config.deployment.contracts).every(([role, address]) => !entry.adapters[role] || entry.adapters[role].toLowerCase() === address?.toLowerCase())) return config;
  return { ...config, deployment: { ...config.deployment, revision: `${config.deployment.revision}:${revision(entry.adapters)}`,
    contracts: Object.fromEntries(Object.entries(config.deployment.contracts).map(([role, address]) => [role, entry.adapters[role] ?? address])) as MarketConfig['deployment']['contracts'] } };
}

export function resetQuoteConfigForTests() { configured = undefined;blocked.clear();ready = undefined;readiness = undefined; }
