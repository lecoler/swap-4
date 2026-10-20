import type { Address } from 'viem';
import deployments from './fast-quoters.json';

/** Populated only after deployment receipt and runtime verification. */
export const FAST_QUOTERS: Readonly<Record<number, { address: Address; revision: string }>> = deployments as Record<number, { address: Address; revision: string }>;
