export const QUOTE_DEBOUNCE_MS = 200;
export const SEED_QUOTE_IDLE_TIMEOUT_MS = 1500;
export const SEED_QUOTE_FALLBACK_DELAY_MS = 1000;
export const POST_TX_REFRESH_INTERVAL_MS = 1_500;
export const ROUTEFI_DISPLAY_OFFSET_BPS = 80n;
export const BPS_DENOMINATOR = 10_000n;
export const USE_DIRECT_SWAP_AGGREGATE = import.meta.env.MODE !== 'test';
