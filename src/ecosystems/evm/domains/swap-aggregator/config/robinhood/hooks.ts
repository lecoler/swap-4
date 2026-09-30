import type { Address, Hex } from 'viem';

// Explicit frontend payloads use lowercase Hook addresses; missing entries default to empty.
// The chosen payload is retained in the quoted plan for simulation and execution.
export const ROBINHOOD_HOOK_DATA: Readonly<Record<string, Hex>> = {};

export function robinhoodHookData(hook: Address, configured = ROBINHOOD_HOOK_DATA): Hex {
  return configured[hook.toLowerCase()] ?? '0x';
}
