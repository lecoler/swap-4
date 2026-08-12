import { getLoadedEvmFeatureProfiles } from '../../config/chain-feature-profiles';
import type {
  EvmHandlerProfile,
  EvmV2RoutingHandlerProfile,
} from '../../config/chain-registration';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import type { RouteFiOnchainEnabledConfig } from '../routefi/onchain/types';

export type HandlerRouteFiContracts = RouteFiOnchainEnabledConfig['contracts'];

// 宽松测税的最小输出值，避免 minOut=0 触发合约侧保护。
export const HANDLER_TAX_MIN_OUT = 1n;

// 转账税探针地址只在 eth_call 临时状态里接收测试转账。
// 不用 0 / dead，避免代币把销毁地址列入免税名单后把普通转账税误判为 0。
export const HANDLER_TAX_TRANSFER_PROBE_ADDRESS = '0x7a6f5c1000000000000000000000000000000000';

export type HandlerChainCapabilities = EvmHandlerProfile;

export function getHandlerCapabilities(chainId: number): HandlerChainCapabilities | undefined {
  return getLoadedEvmFeatureProfiles(chainId).handlerProfile;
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

export function getV2RoutingHandlerConfig(chainId: number): EvmV2RoutingHandlerProfile | undefined {
  return getHandlerCapabilities(chainId)?.v2RoutingHandler;
}

export function getV2RoutingHandlerAddress(chainId: number): `0x${string}` | undefined {
  const config = getV2RoutingHandlerConfig(chainId);
  return config?.status === 'deployed' ? config.address : undefined;
}

export function handlerSupportsV2Routing(chainId: number): boolean {
  return getV2RoutingHandlerAddress(chainId) !== undefined;
}

export function handlerSupportsLegacyPrice(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.priceMode === 'legacy';
}

export function handlerSupportsInternalAnchorPrice(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.priceMode === 'internal-anchor';
}

export function handlerUsesScientificPrice(chainId: number): boolean {
  return getHandlerCapabilities(chainId)?.priceFormat === 'usd-scientific-v2';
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

export function getHandlerIndependentTaxProtocolTypes(chainId: number): readonly number[] {
  return getHandlerCapabilities(chainId)?.independentTaxProtocolTypes ?? [];
}

export function handlerSupportsIndependentTaxProtocols(
  chainId: number,
  protocolTypes: readonly number[],
): boolean {
  if (!handlerSupportsIndependentTax(chainId) || protocolTypes.length === 0) return false;
  const supported = new Set(getHandlerIndependentTaxProtocolTypes(chainId));
  return protocolTypes.every((protocolType) => supported.has(protocolType));
}

export function handlerAllowsUnscopedIndependentTax(chainId: number): boolean {
  const capabilities = getHandlerCapabilities(chainId);
  return capabilities?.independentTax === true
    && capabilities.allowUnscopedIndependentTax === true;
}

export function getHandlerRouteFiContracts(chainId: number): HandlerRouteFiContracts | undefined {
  if (!isHandlerSupportedChain(chainId)) return undefined;
  const config = getRouteFiOnchainConfig(chainId);
  return config.enabled ? config.contracts : undefined;
}
