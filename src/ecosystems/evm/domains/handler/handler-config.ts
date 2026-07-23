import { getAddress } from 'viem';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import type { RouteFiOnchainEnabledConfig } from '../routefi/onchain/types';
import {
  BASE_HANDLER_CHAIN_ID,
  BASE_HANDLER_SCHEMA_VERSION,
  BSC_HANDLER_CHAIN_ID,
  BSC_HANDLER_SCHEMA_VERSION,
} from './handler-schema';

export { BASE_HANDLER_CHAIN_ID, BSC_HANDLER_CHAIN_ID } from './handler-schema';

// BSC 主网 Handler 部署地址；来源：contracts/README.md。
// BscScan: https://bscscan.com/address/0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48
export const BSC_HANDLER_ADDRESS = getAddress('0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48');

// Base 主网 Handler 部署地址；runtime、owner 与非代理槽已在部署后验收。
// BaseScan: https://basescan.org/address/0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17
export const BASE_HANDLER_ADDRESS = getAddress('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');

export type HandlerRouteFiContracts = RouteFiOnchainEnabledConfig['contracts'];

// Handler 测税路径固定用合约预充值余额中的 0.001 BNB 样本做 eth_call 模拟。
export const HANDLER_TAX_SAMPLE_WEI = 1_000_000_000_000_000n;
// Base Handler 的预充值测税样本固定为 0.0001 ETH。
export const BASE_HANDLER_TAX_SAMPLE_WEI = 100_000_000_000_000n;

// 宽松测税的最小输出值，避免 minOut=0 触发合约侧保护。
export const HANDLER_TAX_MIN_OUT = 1n;

// 转账税探针地址只在 eth_call 临时状态里接收测试转账。
// 不用 0 / dead，避免代币把销毁地址列入免税名单后把普通转账税误判为 0。
export const HANDLER_TAX_TRANSFER_PROBE_ADDRESS = getAddress('0x7a6f5c1000000000000000000000000000000000');

export interface HandlerChainCapabilities {
  address: `0x${string}`;
  schemaVersion: string;
  priceMode: 'legacy' | 'route-aware';
  poolDetection: boolean;
  routedTax: boolean;
  independentTax: boolean;
  taxSampleWei: bigint;
}

const HANDLER_CHAIN_CAPABILITIES: Readonly<Record<number, HandlerChainCapabilities>> = {
  [BSC_HANDLER_CHAIN_ID]: {
    address: BSC_HANDLER_ADDRESS,
    schemaVersion: BSC_HANDLER_SCHEMA_VERSION,
    priceMode: 'legacy',
    poolDetection: true,
    routedTax: true,
    independentTax: true,
    taxSampleWei: HANDLER_TAX_SAMPLE_WEI,
  },
  [BASE_HANDLER_CHAIN_ID]: {
    address: BASE_HANDLER_ADDRESS,
    schemaVersion: BASE_HANDLER_SCHEMA_VERSION,
    priceMode: 'route-aware',
    poolDetection: false,
    routedTax: true,
    independentTax: false,
    taxSampleWei: BASE_HANDLER_TAX_SAMPLE_WEI,
  },
};

export function getHandlerCapabilities(chainId: number): HandlerChainCapabilities | undefined {
  return HANDLER_CHAIN_CAPABILITIES[chainId];
}

export function isHandlerSupportedChain(chainId: number): boolean {
  return getHandlerCapabilities(chainId) !== undefined;
}

export function getHandlerAddress(chainId: number): `0x${string}` | undefined {
  return getHandlerCapabilities(chainId)?.address;
}

export function getHandlerTaxSampleWei(chainId: number): bigint | undefined {
  return getHandlerCapabilities(chainId)?.taxSampleWei;
}

export function handlerSupportsLegacyPrice(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.priceMode === 'legacy';
}

export function handlerSupportsRouteAwarePrice(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.priceMode === 'route-aware';
}

export function handlerSupportsPoolDetection(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.poolDetection === true;
}

export function handlerSupportsRoutedTax(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.routedTax === true;
}

export function handlerSupportsIndependentTax(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.independentTax === true;
}

export function getHandlerRouteFiContracts(chainId: number): HandlerRouteFiContracts | undefined {
  if (!isHandlerSupportedChain(chainId)) return undefined;
  const config = getRouteFiOnchainConfig(chainId);
  return config.enabled ? config.contracts : undefined;
}
