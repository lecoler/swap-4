import type { Address, Hex } from 'viem';

// Sample-proven encoding only; acceptance is still checked for each request.
const EMPTY_DATA_HOOKS = new Set([
  '0x0000000000000000000000000000000000000000',
  '0x594e8e6281edf2d363a0293a50004cf868e7a080',
  '0x08e52564bad99e05a694b4809f397edca417a080',
  '0xe5e702641ea86f4ae6cc3cdaed2b886f976be044',
  '0xc52fc52698479e42f0da9a8a75296ec3871454c0',
  '0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544',
  '0xf1ee073811b14359d850825e48d200483200edcd',
]);

export function robinhoodHookData(hook: Address): Hex | undefined {
  return EMPTY_DATA_HOOKS.has(hook.toLowerCase()) ? '0x' : undefined;
}
