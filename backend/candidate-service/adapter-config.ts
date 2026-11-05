import addresses from './adapter-addresses.json';
import { installQuoteConfig, validateQuoteConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/adapter-config';
import { pinnedQuoteConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-config-schema';

// Shared by HTTP, compute workers and verification. No secrets, RPC or database access.
export const quoteConfig = validateQuoteConfig(addresses, pinnedQuoteConfig());
installQuoteConfig(quoteConfig);
